"""进程内固定窗口频控。

一期后端为单进程单 worker，用内存计数即可满足发布/作答/举报/建房的防刷需求；
后续若扩到多 worker，需要替换为 Redis 等共享存储实现。
"""

from __future__ import annotations

import time
from dataclasses import dataclass

from fastapi import HTTPException

# 内存里最多保留的计数键数量，防止被大量随机 key 撑爆
MAX_TRACKED_KEYS = 4096


@dataclass
class _Window:
    expires_at: float
    count: int


class RateLimiter:
    def __init__(self) -> None:
        self._windows: dict[str, _Window] = {}

    def hit(
        self,
        bucket: str,
        key: str,
        *,
        limit: int,
        window_seconds: float,
        now: float | None = None,
    ) -> None:
        """记录一次调用；超过限额时抛 429。limit<=0 表示不限流。"""
        if limit <= 0:
            return

        current = time.monotonic() if now is None else now
        name = f"{bucket}:{key}"
        window = self._windows.get(name)
        if window is None or current >= window.expires_at:
            if len(self._windows) >= MAX_TRACKED_KEYS:
                self._evict(current)
            self._windows[name] = _Window(expires_at=current + window_seconds, count=1)
            return
        if window.count >= limit:
            raise HTTPException(status_code=429, detail="操作过于频繁，请稍后再试")
        window.count += 1

    def reset(self) -> None:
        """清空全部计数，供测试或运维手动解除限流。"""
        self._windows.clear()

    def _evict(self, now: float) -> None:
        expired = [name for name, window in self._windows.items() if now >= window.expires_at]
        if expired:
            for name in expired:
                self._windows.pop(name, None)
            return
        # 没有过期项时淘汰最早过期的一个，保证键数量不会无限增长
        oldest = min(self._windows, key=lambda name: self._windows[name].expires_at)
        self._windows.pop(oldest, None)


limiter = RateLimiter()
