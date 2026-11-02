"""数据源清单（设计文档 2.2）。"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Source:
    key: str
    name: str
    seeds: tuple[str, ...]
    # 只在该路径前缀下发现同站链接，避免抓到站点其他语言/资源页
    path_prefix: str = "/"
    max_depth: int = 2


SOURCES: dict[str, Source] = {
    "px4": Source(
        key="px4",
        name="PX4 User Guide",
        seeds=("https://docs.px4.io/main/en/",),
        path_prefix="/main/en/",
    ),
    "ardupilot": Source(
        key="ardupilot",
        name="ArduPilot Dev Docs",
        seeds=("https://ardupilot.org/dev/docs/",),
        path_prefix="/dev/docs/",
    ),
    "ros2": Source(
        key="ros2",
        name="ROS2 Tutorials",
        seeds=("https://docs.ros.org/en/jazzy/Tutorials.html",),
        path_prefix="/en/jazzy/",
    ),
}


def get_source(key: str) -> Source:
    try:
        return SOURCES[key]
    except KeyError as exc:
        raise ValueError(f"未知数据源 {key}，可选：{', '.join(SOURCES)}") from exc
