"""真机孪生数据流：把 ``aeromind.twin.pose/1`` 日志按时间轴广播到 WebSocket。

工作方式：
- 启动时扫描日志目录（默认 ``F:\\jianmo\\runs``），跳过空文件与坏行；
- 按日志里的 ``t`` 字段原速推进，循环播放，经 WebSocket 推给所有订阅者；
- 默认播放帧数最多的一份，前端可传 ``?log=<文件名>`` 切换；
- 队列只保留最新一帧：前端卡顿时宁可丢旧帧，也不积压。

这里只读日志、不连接真机，也不会向飞控下发任何指令。
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from pathlib import Path
from typing import Any

from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)

TWIN_SCHEMA = "aeromind.twin.pose/1"

# 内置回退目录：部署机上没有 F:\jianmo 时用仓库自带的样例日志
DEFAULT_TWIN_DIR = Path(__file__).resolve().parents[1] / "data"
DEFAULT_TWIN_LOG = DEFAULT_TWIN_DIR / "twin_log10.jsonl"

# 单帧最长等待：日志偶有断档，不能让播放线程睡太久
MAX_FRAME_GAP_S = 1.0
# 一轮播完后的间隔，给前端一个明确的「重新开始」节拍
LOOP_GAP_S = 0.4


class TwinLog:
    """twin 日志：逐行解析成统一帧，坏行跳过而不是整份放弃。"""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.size = 0
        self.mtime_ns = 0
        self.frames: list[dict[str, Any]] = []
        self.error: str | None = None
        self._load()

    def _load(self) -> None:
        try:
            stat = self.path.stat()
            self.size = stat.st_size
            self.mtime_ns = stat.st_mtime_ns
            with self.path.open("r", encoding="utf-8") as handle:
                for line in handle:
                    line = line.strip()
                    if not line:
                        continue
                    row = json.loads(line)
                    frame = self._normalize(row)
                    if frame is not None:
                        self.frames.append(frame)
            if len(self.frames) < 2:
                raise ValueError("孪生日志没有可用帧")
        except (OSError, ValueError, KeyError, TypeError) as exc:
            self.error = f"{type(exc).__name__}: {exc}"
            self.frames = []
            logger.warning("孪生日志载入失败：%s", self.error)

    @staticmethod
    def _normalize(row: dict[str, Any]) -> dict[str, Any] | None:
        position = row.get("pos_ned")
        quaternion = row.get("quat_wxyz")
        motors = row.get("motors")
        if (
            not isinstance(position, list)
            or not isinstance(quaternion, list)
            or not isinstance(motors, list)
            or len(position) != 3
            or len(quaternion) != 4
            or len(motors) != 4
        ):
            return None
        return {
            "t": float(row["t"]),
            "pos_ned": [float(value) for value in position],
            "quat_wxyz": [float(value) for value in quaternion],
            "motors": [float(value) for value in motors],
        }

    @property
    def has_data(self) -> bool:
        return len(self.frames) > 1

    @property
    def name(self) -> str:
        return self.path.name

    @property
    def duration_s(self) -> float:
        if not self.has_data:
            return 0.0
        return self.frames[-1]["t"] - self.frames[0]["t"]

    @property
    def hz(self) -> float:
        duration = self.duration_s
        if duration <= 0:
            return 0.0
        return (len(self.frames) - 1) / duration


class TwinBridge:
    """孪生流单例：目录扫描 + 日志切换 + 最新帧广播。"""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self.directory = DEFAULT_TWIN_DIR
        self.logs: dict[str, TwinLog] = {}
        # 先放一份占位日志，refresh() 会按目录扫描结果替换
        self.log = TwinLog(DEFAULT_TWIN_LOG)
        self._task: asyncio.Task[None] | None = None
        self._subscribers: set[asyncio.Queue[dict[str, Any]]] = set()
        self._index = 0
        self._error: str | None = None
        self.refresh()

    # --------------------------- 目录扫描与切换 ---------------------------

    def _candidates(self) -> tuple[Path, list[Path]]:
        """返回（日志目录，候选文件）：单文件配置优先，其次目录扫描。"""
        if self.settings.twin_log_file:
            path = Path(self.settings.twin_log_file)
            return path.parent, [path]
        directory = (
            Path(self.settings.twin_log_dir)
            if self.settings.twin_log_dir
            else DEFAULT_TWIN_DIR
        )
        if not directory.is_dir():
            directory = DEFAULT_TWIN_DIR
        return directory, sorted(directory.glob("*.jsonl"))

    def refresh(self) -> None:
        """重新扫描目录：已载入且文件未变化的日志直接复用，避免重复解析。"""
        directory, candidates = self._candidates()
        self.directory = directory
        previous = self.log.name
        logs: dict[str, TwinLog] = {}

        for path in candidates:
            try:
                stat = path.stat()
            except OSError:
                continue
            if stat.st_size == 0:
                continue
            cached = self.logs.get(path.name)
            if (
                cached is not None
                and cached.size == stat.st_size
                and cached.mtime_ns == stat.st_mtime_ns
            ):
                logs[path.name] = cached
                continue
            log = TwinLog(path)
            if log.has_data:
                logs[path.name] = log

        # 配置目录里没有可用日志时回退到内置样例，保证页面不至于完全没数据
        if not logs and DEFAULT_TWIN_LOG.exists() and DEFAULT_TWIN_LOG.parent != directory:
            sample = TwinLog(DEFAULT_TWIN_LOG)
            if sample.has_data:
                logs[sample.name] = sample
                self.directory = DEFAULT_TWIN_DIR

        self.logs = logs
        if previous in logs:
            self.log = logs[previous]
        elif logs:
            # 默认挑帧数最多的一份，一上来就是最完整的试飞
            self.log = max(logs.values(), key=lambda item: len(item.frames))
        self._error = None if logs else (self.log.error or "没有可用的孪生日志")

    def select(self, name: str) -> bool:
        """按文件名切换日志；未知文件返回 False，保持当前流不变。"""
        log = self.logs.get(name)
        if log is None:
            return False
        if log is not self.log:
            self.log = log
            self._index = 0
            self._error = None
            logger.info(
                "孪生流切换到：%s（%d 帧 / %.1f s）",
                log.name,
                len(log.frames),
                log.duration_s,
            )
        return True

    # ------------------------------ 生命周期 ------------------------------

    async def start(self) -> None:
        if self._task is not None and not self._task.done():
            return
        if not self.log.has_data:
            logger.warning("孪生流未启动：%s", self._error or "日志为空")
            return
        self._task = asyncio.create_task(self._run(), name="twin-stream")
        logger.info(
            "孪生流已启动：%s（%d 帧 / %.1f s，共 %d 份日志，目录 %s）→ ws /api/twin/ws",
            self.log.name,
            len(self.log.frames),
            self.log.duration_s,
            len(self.logs),
            self.directory,
        )

    async def stop(self) -> None:
        task, self._task = self._task, None
        if task is not None:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        for queue in list(self._subscribers):
            queue.put_nowait({"type": "__closed"})
        self._subscribers.clear()
        self._index = 0

    async def _run(self) -> None:
        speed = max(0.1, self.settings.twin_stream_speed)
        while True:
            frames = self.log.frames
            source = self.log.name
            if len(frames) < 2:
                await asyncio.sleep(1.0)
                continue
            previous_t = frames[0]["t"]
            for index, frame in enumerate(frames):
                # 播放途中切换日志时立刻退出内层循环，从新日志第一帧重新开始
                if self.log.frames is not frames:
                    break
                gap = max(0.0, (frame["t"] - previous_t) / speed)
                previous_t = frame["t"]
                if gap:
                    await asyncio.sleep(min(gap, MAX_FRAME_GAP_S))
                if self.log.frames is not frames:
                    break
                self._index = index
                self._publish(self._payload(frame, index, source))
            await asyncio.sleep(LOOP_GAP_S)

    # ------------------------------ 帧与广播 ------------------------------

    def _payload(
        self, frame: dict[str, Any], index: int, source: str
    ) -> dict[str, Any]:
        return {
            "schema": TWIN_SCHEMA,
            "source": source,
            "index": index,
            "ts": time.time(),
            **frame,
        }

    def _publish(self, payload: dict[str, Any]) -> None:
        for queue in list(self._subscribers):
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            queue.put_nowait(payload)

    def subscribe(self) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=1)
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[dict[str, Any]]) -> None:
        self._subscribers.discard(queue)

    def log_list(self) -> list[dict[str, Any]]:
        return [
            {
                "name": log.name,
                "frames": len(log.frames),
                "hz": round(log.hz, 1),
                "duration_s": round(log.duration_s, 2),
            }
            for log in sorted(self.logs.values(), key=lambda item: (-len(item.frames), item.name))
        ]

    def status(self) -> dict[str, Any]:
        return {
            "enabled": self.settings.twin_enabled,
            "running": self._task is not None and not self._task.done(),
            "schema": TWIN_SCHEMA,
            "dir": str(self.directory),
            "file": self.log.name if self.log.has_data else None,
            "frames": len(self.log.frames),
            "hz": round(self.log.hz, 1),
            "duration_s": round(self.log.duration_s, 2),
            "index": self._index,
            "error": self._error,
            "logs": self.log_list(),
        }


_bridge: TwinBridge | None = None


def get_twin_bridge() -> TwinBridge:
    """进程内单例：一份日志只解析一次。"""
    global _bridge
    if _bridge is None:
        _bridge = TwinBridge()
    return _bridge
