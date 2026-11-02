"""SITL 桥接服务：把 MAVLink UDP 遥测归一化成快照，经 WebSocket 推给前端。

工作方式：
- 监听 ``SITL_BIND_HOST:SITL_BIND_PORT`` 的 UDP 数据报，增量解析 MAVLink v1/v2；
- 每 ``1 / SITL_STREAM_HZ`` 秒生成一份统一格式的遥测快照广播给所有订阅者；
- 超过 ``SITL_IDLE_TIMEOUT_SECONDS`` 没收到真实数据时，自动切到内置样例回放；
- 配置 ``SITL_RECORD_FILE`` 后，实时快照会写成 JSONL，可直接当作回放素材。

这里只读遥测，不向飞控发送任何指令——训练场景下安全边界必须清晰。
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from bisect import bisect_right
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.core.config import Settings, get_settings
from app.services.mavlink import MavFrame, decode_message, parse_buffer

logger = logging.getLogger(__name__)

# 内置样例回放：由 scripts 生成的一段 ArduCopter 起降航段（5Hz）
DEFAULT_REPLAY_PATH = Path(__file__).resolve().parents[1] / "data" / "sitl_sample_flight.jsonl"

AUTOPILOT_LABELS = {
    0: "Generic",
    3: "ArduPilot",
    4: "OpenPilot",
    12: "PX4",
}

# ArduCopter 的 custom_mode 编号（只覆盖常见飞行模式）
ARDUCOPTER_MODES = {
    0: "STABILIZE",
    1: "ACRO",
    2: "ALT_HOLD",
    3: "AUTO",
    4: "GUIDED",
    5: "LOITER",
    6: "RTL",
    7: "CIRCLE",
    8: "POSITION",
    9: "LAND",
    11: "DRIFT",
    13: "SPORT",
    16: "POSHOLD",
    17: "BRAKE",
    21: "SMART_RTL",
    23: "FOLLOW",
    24: "ZIGZAG",
    27: "AUTO_RTL",
}

GPS_FIX_LABELS = {
    0: "无定位",
    1: "无差分",
    2: "2D 定位",
    3: "3D 定位",
    4: "DGPS",
    5: "RTK Float",
    6: "RTK Fixed",
}

STATUSTEXT_SEVERITY = {
    0: "EMERGENCY",
    1: "ALERT",
    2: "CRITICAL",
    3: "ERROR",
    4: "WARNING",
    5: "NOTICE",
    6: "INFO",
    7: "DEBUG",
}


@dataclass
class LinkStats:
    """链路计数：数据报/帧/字节、CRC 错误、序列号丢包与瞬时帧率。"""

    datagrams: int = 0
    frames: int = 0
    bytes: int = 0
    crc_errors: int = 0
    dropped: int = 0
    last_packet_at: float | None = None  # monotonic 秒
    source: str | None = None
    frame_times: deque[float] = field(default_factory=deque)
    last_seq: dict[tuple[int, int], int] = field(default_factory=dict)

    def mark_datagram(self, size: int, source: str, now: float) -> None:
        self.datagrams += 1
        self.bytes += size
        self.last_packet_at = now
        self.source = source

    def mark_frame(self, frame: MavFrame, now: float) -> None:
        self.frames += 1
        if frame.crc_ok is False:
            self.crc_errors += 1

        # MAVLink 的 seq 是每个 (sysid, compid) 独立自增的 uint8，用模差算丢包
        key = (frame.sys_id, frame.comp_id)
        previous = self.last_seq.get(key)
        if previous is not None:
            gap = (frame.seq - ((previous + 1) & 0xFF)) & 0xFF
            if gap:
                self.dropped += gap
        self.last_seq[key] = frame.seq

        self.frame_times.append(now)

    def rate(self, now: float) -> float:
        """最近 1 秒的帧率（不是配置值，用来反映真实链路）。"""
        while self.frame_times and now - self.frame_times[0] > 1.0:
            self.frame_times.popleft()
        return float(len(self.frame_times))


class TelemetryState:
    """把各条 MAVLink 消息合并成一份可序列化的遥测状态。"""

    def __init__(self) -> None:
        self.link = LinkStats()
        self.heartbeat: dict[str, Any] | None = None
        self.attitude: dict[str, Any] | None = None
        self.position: dict[str, Any] | None = None
        self.gps: dict[str, Any] | None = None
        self.velocity: dict[str, Any] | None = None
        self.battery: dict[str, Any] | None = None
        self.events: deque[dict[str, Any]] = deque(maxlen=8)

    def apply_frame(self, frame: MavFrame, now: float, wall_now: float) -> None:
        self.link.mark_frame(frame, now)
        if frame.crc_ok is False:
            # CRC 不通过说明报文已损坏，宁可丢帧也不要把错误姿态送上仪表
            return

        decoded = decode_message(frame)
        if decoded is None:
            return

        name = decoded["name"]

        if name == "HEARTBEAT":
            self.heartbeat = decoded

        elif name == "SYS_STATUS":
            self.battery = {
                "voltage": round(float(decoded["voltage"]), 2),
                "current": round(float(decoded["current"]), 2),
                "remaining": decoded["remaining"],
            }

        elif name == "GPS_RAW_INT":
            fix_type = int(decoded["fix_type"])
            self.gps = {
                "fix": fix_type,
                "fix_label": GPS_FIX_LABELS.get(fix_type, f"FIX {fix_type}"),
                "satellites": int(decoded["satellites"]),
                "eph": decoded["eph"],
                "epv": decoded["epv"],
            }

        elif name == "ATTITUDE":
            self.attitude = {
                "roll": round(float(decoded["roll"]) * 57.2958, 2),
                "pitch": round(float(decoded["pitch"]) * 57.2958, 2),
                "yaw": round(float(decoded["yaw"]) * 57.2958, 2),
                "roll_rate": round(float(decoded["roll_rate"]) * 57.2958, 2),
                "pitch_rate": round(float(decoded["pitch_rate"]) * 57.2958, 2),
                "yaw_rate": round(float(decoded["yaw_rate"]) * 57.2958, 2),
            }

        elif name == "GLOBAL_POSITION_INT":
            heading = float(decoded["heading"])
            self.position = {
                "lat": round(float(decoded["lat"]), 7),
                "lon": round(float(decoded["lon"]), 7),
                "alt": round(float(decoded["alt"]), 2),
                "relative_alt": round(float(decoded["relative_alt"]), 2),
                "vx": round(float(decoded["vx"]), 2),
                "vy": round(float(decoded["vy"]), 2),
                "vz": round(float(decoded["vz"]), 2),
                # 65535 是“航向未知”哨兵值
                "heading": round(heading, 1) if heading < 655.35 else None,
            }

        elif name == "VFR_HUD":
            self.velocity = {
                "airspeed": round(float(decoded["airspeed"]), 2),
                "groundspeed": round(float(decoded["groundspeed"]), 2),
                "heading": int(decoded["heading"]),
                "throttle": int(decoded["throttle"]),
                "climb": round(float(decoded["climb"]), 2),
            }

        elif name == "STATUSTEXT":
            text = str(decoded["text"]).strip()
            if text:
                severity = int(decoded["severity"])
                self.events.append(
                    {
                        "ts": int(wall_now * 1000),
                        "severity": STATUSTEXT_SEVERITY.get(severity, str(severity)),
                        "text": text,
                    }
                )

    @property
    def flight(self) -> dict[str, Any] | None:
        heartbeat = self.heartbeat
        if heartbeat is None:
            return None
        autopilot = int(heartbeat["autopilot"])
        custom_mode = int(heartbeat["custom_mode"])
        mode = (
            ARDUCOPTER_MODES.get(custom_mode, f"MODE {custom_mode}")
            if autopilot == 3
            else f"MODE {custom_mode}"
        )
        return {
            "armed": bool(heartbeat["armed"]),
            "mode": mode,
            "custom_mode": custom_mode,
            "autopilot": AUTOPILOT_LABELS.get(autopilot, f"AUTOPILOT {autopilot}"),
            "system_status": int(heartbeat["system_status"]),
        }

    def snapshot(self, mode: str, source: str, wall_now: float) -> dict[str, Any]:
        now = time.monotonic()
        last = self.link.last_packet_at
        return {
            "ts": int(wall_now * 1000),
            "mode": mode,
            "source": source,
            "flight": self.flight,
            "attitude": self.attitude,
            "position": self.position,
            "gps": self.gps,
            "velocity": self.velocity,
            "battery": self.battery,
            "link": {
                "packets": self.link.datagrams,
                "frames": self.link.frames,
                "rate": round(self.link.rate(now), 1),
                "dropped": self.link.dropped,
                "crc_errors": self.link.crc_errors,
                "last_packet_age_ms": int((now - last) * 1000) if last else None,
            },
            "events": list(self.events),
        }


class ReplayTrack:
    """JSONL 回放轨：每行一份快照（t_ms + flight/attitude/...），按时长循环。"""

    def __init__(self, path: Path, hz: float) -> None:
        self.path = path
        self.name = path.name
        self.hz = hz if hz > 0 else 5.0
        self.rows: list[dict[str, Any]] = []
        self.times: list[float] = []
        self.error: str | None = None
        self.duration_ms = 0.0

        try:
            if path.is_file():
                for line in path.read_text(encoding="utf-8").splitlines():
                    line = line.strip()
                    if not line:
                        continue
                    row = json.loads(line)
                    if isinstance(row, dict) and "t_ms" in row:
                        self.rows.append(row)
        except (OSError, ValueError) as exc:
            self.error = f"回放文件读取失败：{exc}"
            self.rows = []

        self.rows.sort(key=lambda row: float(row["t_ms"]))
        self.times = [float(row["t_ms"]) for row in self.rows]
        if self.times:
            self.duration_ms = self.times[-1] + 1000.0 / self.hz

    @property
    def has_data(self) -> bool:
        return bool(self.rows)

    @property
    def frames(self) -> int:
        return len(self.rows)

    def sample(self, position_ms: float) -> dict[str, Any]:
        if not self.rows:
            return {}
        index = bisect_right(self.times, position_ms) - 1
        return self.rows[max(index, 0)]


def replay_snapshot(
    row: dict[str, Any],
    source: str,
    wall_now: float,
    link: dict[str, Any],
) -> dict[str, Any]:
    """把回放行补成与实时快照同构的 payload。"""
    snapshot: dict[str, Any] = {"ts": int(wall_now * 1000), "mode": "replay", "source": source}
    for key in ("flight", "attitude", "position", "gps", "velocity", "battery"):
        snapshot[key] = row.get(key)
    snapshot["events"] = row.get("events") or []
    snapshot["link"] = link
    return snapshot


class _SitlProtocol(asyncio.DatagramProtocol):
    def __init__(self, bridge: SitlBridge) -> None:
        self.bridge = bridge

    def datagram_received(self, data: bytes, addr: tuple[str, int]) -> None:
        self.bridge.ingest(data, addr)

    def error_received(self, exc: Exception) -> None:
        self.bridge.note_error(f"UDP 错误：{exc}")


class SitlBridge:
    """桥接单例：UDP 入口 + 快照广播 + 回放兜底。"""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self.state = TelemetryState()
        replay_path = (
            Path(self.settings.sitl_replay_file)
            if self.settings.sitl_replay_file
            else DEFAULT_REPLAY_PATH
        )
        self.replay = ReplayTrack(replay_path, self.settings.sitl_stream_hz)
        self._buffer = b""
        self._task: asyncio.Task[None] | None = None
        self._transport: asyncio.DatagramTransport | None = None
        self._subscribers: set[asyncio.Queue[dict[str, Any]]] = set()
        self._mode = "idle"
        self._error: str | None = self.replay.error
        self._replay_pos_ms = 0.0
        self._record_path = (
            Path(self.settings.sitl_record_file) if self.settings.sitl_record_file else None
        )
        self._record_started: float | None = None

    # ------------------------------ 生命周期 ------------------------------

    async def start(self) -> None:
        if self._task is not None and not self._task.done():
            return
        self._task = asyncio.create_task(self._run(), name="sitl-bridge")
        logger.info(
            "SITL 桥接已启动：udp %s:%s → ws /api/sitl/ws",
            self.settings.sitl_bind_host,
            self.settings.sitl_bind_port,
        )

    async def stop(self) -> None:
        task, self._task = self._task, None
        if task is not None:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        if self._transport is not None:
            self._transport.close()
            self._transport = None
        for queue in list(self._subscribers):
            queue.put_nowait({"type": "__closed"})
        self._subscribers.clear()

    async def _run(self) -> None:
        loop = asyncio.get_running_loop()

        # UDP 端口可能被 QGC / mavlink-router 占用，绑定失败时保持回放可用并定期重试
        while self._transport is None:
            try:
                transport, _ = await loop.create_datagram_endpoint(
                    lambda: _SitlProtocol(self),
                    local_addr=(
                        self.settings.sitl_bind_host,
                        self.settings.sitl_bind_port,
                    ),
                )
                self._transport = transport
                self._error = None
            except OSError as exc:
                self.note_error(
                    f"UDP {self.settings.sitl_bind_host}:{self.settings.sitl_bind_port} "
                    f"绑定失败：{exc}"
                )
                logger.warning("SITL UDP 绑定失败，5 秒后重试：%s", exc)
                await asyncio.sleep(5)
                if self._task is None or self._task.cancelled():
                    return

        period = 1.0 / max(self.settings.sitl_stream_hz, 0.5)
        next_tick = loop.time()
        try:
            while True:
                now_wall = time.time()
                now_mono = time.monotonic()
                snapshot = self._tick(now_wall, now_mono, period)
                self._publish(snapshot)

                if self._mode == "live" and self._record_path is not None:
                    self._record(snapshot, now_wall)

                next_tick += period
                await asyncio.sleep(max(0.0, next_tick - loop.time()))
        finally:
            if self._transport is not None:
                self._transport.close()
                self._transport = None

    # ------------------------------ 数据入口 ------------------------------

    def ingest(self, data: bytes, addr: tuple[str, int]) -> None:
        now = time.monotonic()
        self.state.link.mark_datagram(len(data), f"{addr[0]}:{addr[1]}", now)
        try:
            frames, self._buffer = parse_buffer(self._buffer + data)
        except ValueError as exc:  # 防御性：解析器内部不应抛出，真出现就丢掉脏缓冲
            self._buffer = b""
            self.note_error(f"MAVLink 解析失败：{exc}")
            return

        # 半包最多保留 4KB；超过说明没有有效帧头，直接重置避免内存增长
        if len(self._buffer) > 4096:
            self._buffer = b""

        for frame in frames:
            self.state.apply_frame(frame, now, time.time())

    def note_error(self, message: str) -> None:
        self._error = message

    # ------------------------------ 快照广播 ------------------------------

    def _tick(self, wall_now: float, now_mono: float, period: float) -> dict[str, Any]:
        last_packet = self.state.link.last_packet_at
        live = (
            last_packet is not None
            and now_mono - last_packet <= self.settings.sitl_idle_timeout_seconds
        )

        if live:
            self._mode = "live"
            return self.state.snapshot(
                "live",
                self.state.link.source or self._bind_label(),
                wall_now,
            )

        if self.replay.has_data:
            if self._mode != "replay":
                self._replay_pos_ms = 0.0
            self._mode = "replay"
            row = self.replay.sample(self._replay_pos_ms)
            self._replay_pos_ms = (
                self._replay_pos_ms + period * 1000.0
            ) % self.replay.duration_ms
            return replay_snapshot(
                row,
                f"回放 · {self.replay.name}",
                wall_now,
                {
                    "packets": self.replay.frames,
                    "frames": self.replay.frames,
                    "rate": self.replay.hz,
                    "dropped": 0,
                    "crc_errors": 0,
                    "last_packet_age_ms": 0,
                },
            )

        self._mode = "idle"
        return self.state.snapshot("idle", self._bind_label(), wall_now)

    def _publish(self, snapshot: dict[str, Any]) -> None:
        for queue in list(self._subscribers):
            # 队列只保留最新一帧：前端卡顿时宁可丢旧数据也不积压
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            queue.put_nowait(snapshot)

    def subscribe(self) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=1)
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[dict[str, Any]]) -> None:
        self._subscribers.discard(queue)

    # ------------------------------ 状态与录制 ------------------------------

    def _bind_label(self) -> str:
        return f"{self.settings.sitl_bind_host}:{self.settings.sitl_bind_port}"

    def status(self) -> dict[str, Any]:
        now = time.monotonic()
        last = self.state.link.last_packet_at
        return {
            "enabled": self.settings.sitl_enabled,
            "running": self._task is not None and not self._task.done(),
            "mode": self._mode,
            "bind": self._bind_label(),
            "source": self.state.link.source,
            "packets": self.state.link.datagrams,
            "frames": self.state.link.frames,
            "rate": round(self.state.link.rate(now), 1),
            "dropped": self.state.link.dropped,
            "crc_errors": self.state.link.crc_errors,
            "last_packet_age_ms": int((now - last) * 1000) if last else None,
            "error": self._error,
            "replay": {
                "file": self.replay.name if self.replay.has_data else None,
                "frames": self.replay.frames,
                "hz": self.replay.hz,
                "duration_ms": int(self.replay.duration_ms) if self.replay.has_data else None,
            },
            "record_file": str(self._record_path) if self._record_path else None,
        }

    def _record(self, snapshot: dict[str, Any], wall_now: float) -> None:
        path = self._record_path
        if path is None:
            return
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            if self._record_started is None:
                self._record_started = wall_now
            row: dict[str, Any] = {"t_ms": int((wall_now - self._record_started) * 1000)}
            for key in ("flight", "attitude", "position", "gps", "velocity", "battery", "events"):
                row[key] = snapshot.get(key)
            with path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(row, ensure_ascii=False) + "\n")
        except OSError as exc:
            self.note_error(f"遥测录制失败：{exc}")
            self._record_path = None


_bridge: SitlBridge | None = None


def get_sitl_bridge() -> SitlBridge:
    """进程内单例：UDP 端口只能有一个监听者。"""
    global _bridge
    if _bridge is None:
        _bridge = SitlBridge()
    return _bridge
