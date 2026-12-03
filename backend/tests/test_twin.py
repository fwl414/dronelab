"""真机孪生流：日志解析、目录扫描、切换与最新帧广播。"""

import json

from app.core.config import Settings
from app.services.twin import DEFAULT_TWIN_LOG, TWIN_SCHEMA, TwinBridge, TwinLog


def _write_log(path, frames: int) -> None:
    with path.open("w", encoding="utf-8") as handle:
        for index in range(frames):
            handle.write(
                json.dumps(
                    {
                        "t": index * 0.1,
                        "pos_ned": [0.0, 0.0, -float(index) * 0.2],
                        "quat_wxyz": [1.0, 0.0, 0.0, 0.0],
                        "motors": [0.5, 0.5, 0.5, 0.5],
                    }
                )
                + "\n"
            )


def test_bundled_log_is_parsed():
    log = TwinLog(DEFAULT_TWIN_LOG)

    assert log.error is None
    assert log.has_data
    assert len(log.frames) > 100
    first = log.frames[0]
    assert len(first["pos_ned"]) == 3
    assert len(first["quat_wxyz"]) == 4
    assert len(first["motors"]) == 4
    # 内置样例约 86.5 s、10 Hz
    assert log.duration_s > 60
    assert 5 < log.hz < 20


def test_status_reports_frame_count_and_schema():
    bridge = TwinBridge(Settings(twin_log_dir=str(DEFAULT_TWIN_LOG.parent)))
    status = bridge.status()

    assert status["schema"] == TWIN_SCHEMA
    assert status["enabled"] is True
    assert status["running"] is False
    assert status["frames"] == len(bridge.log.frames)
    assert status["logs"], "目录里至少应有一份可用日志"
    assert status["dir"] == str(DEFAULT_TWIN_LOG.parent)


def test_scan_directory_skips_empty_and_selects_longest(tmp_path):
    _write_log(tmp_path / "short.jsonl", 3)
    _write_log(tmp_path / "long.jsonl", 8)
    (tmp_path / "empty.jsonl").write_text("", encoding="utf-8")

    bridge = TwinBridge(Settings(twin_log_dir=str(tmp_path)))

    assert set(bridge.logs) == {"short.jsonl", "long.jsonl"}
    # 默认挑帧数最多的一份
    assert bridge.log.name == "long.jsonl"
    assert [item["name"] for item in bridge.log_list()] == ["long.jsonl", "short.jsonl"]

    assert bridge.select("short.jsonl") is True
    assert bridge.log.name == "short.jsonl"
    assert bridge.select("missing.jsonl") is False
    assert bridge.log.name == "short.jsonl"


def test_refresh_reuses_unchanged_log(tmp_path):
    _write_log(tmp_path / "a.jsonl", 4)
    bridge = TwinBridge(Settings(twin_log_dir=str(tmp_path)))
    first = bridge.log

    bridge.refresh()

    assert bridge.log is first
    assert bridge.logs["a.jsonl"] is first


def test_publish_keeps_only_latest_frame(tmp_path):
    _write_log(tmp_path / "a.jsonl", 3)
    bridge = TwinBridge(Settings(twin_log_dir=str(tmp_path)))
    queue = bridge.subscribe()

    bridge._publish({"index": 1})
    bridge._publish({"index": 2})

    assert queue.get_nowait() == {"index": 2}
    bridge.unsubscribe(queue)


def test_missing_log_degrades_without_raising(tmp_path):
    log = TwinLog(tmp_path / "missing.jsonl")

    assert not log.has_data
    assert log.error
