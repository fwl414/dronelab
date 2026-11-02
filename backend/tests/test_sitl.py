"""SITL 桥接：遥测合并、丢包统计、超时回放与状态接口。"""

import json
import time

from pymavlink.dialects.v20 import common as mavlink2

from app.core.config import Settings
from app.services.sitl import DEFAULT_REPLAY_PATH, ReplayTrack, SitlBridge
from mavlink_utils import pack_v2, telemetry_messages


def make_bridge(**overrides) -> SitlBridge:
    settings = Settings(**overrides)
    return SitlBridge(settings)


def test_ingest_merges_telemetry_into_snapshot():
    bridge = make_bridge()
    bridge.ingest(pack_v2(telemetry_messages()), ("127.0.0.1", 14550))

    snapshot = bridge.state.snapshot("live", "127.0.0.1:14550", time.time())

    assert snapshot["mode"] == "live"
    assert snapshot["source"] == "127.0.0.1:14550"
    assert snapshot["flight"] == {
        "armed": True,
        "mode": "GUIDED",
        "custom_mode": 4,
        "autopilot": "ArduPilot",
        "system_status": 4,
    }
    assert snapshot["attitude"]["roll"] == 5.73
    assert snapshot["position"]["relative_alt"] == 15.0
    assert snapshot["gps"]["fix_label"] == "3D 定位"
    assert snapshot["velocity"]["groundspeed"] == 3.0
    assert snapshot["battery"]["voltage"] == 12.4
    assert snapshot["link"]["frames"] == 7
    assert snapshot["link"]["packets"] == 1
    assert snapshot["link"]["crc_errors"] == 0
    assert [event["text"] for event in snapshot["events"]] == ["link stable"]


def test_sequence_gap_counts_dropped_frames():
    bridge = make_bridge()

    first_mav = mavlink2.MAVLink(None, srcSystem=1, srcComponent=1)
    first_mav.seq = 1
    heartbeat = mavlink2.MAVLink_heartbeat_message(
        type=2, autopilot=3, base_mode=0x80, custom_mode=4,
        system_status=4, mavlink_version=3,
    )
    bridge.ingest(heartbeat.pack(first_mav), ("127.0.0.1", 14550))

    second_mav = mavlink2.MAVLink(None, srcSystem=1, srcComponent=1)
    second_mav.seq = 5
    bridge.ingest(heartbeat.pack(second_mav), ("127.0.0.1", 14550))

    # 期望 2、3、4，共丢 3 帧
    assert bridge.state.link.dropped == 3


def test_crc_error_frame_is_counted_but_not_applied():
    bridge = make_bridge()
    payload = bytearray(pack_v2(telemetry_messages()[:1]))
    payload[10] ^= 0xFF

    bridge.ingest(bytes(payload), ("127.0.0.1", 14550))

    assert bridge.state.link.crc_errors == 1
    # 坏帧不能污染仪表
    assert bridge.state.heartbeat is None


def test_tick_uses_replay_when_no_live_data():
    bridge = make_bridge()
    snapshot = bridge._tick(time.time(), time.monotonic(), 0.2)

    assert snapshot["mode"] == "replay"
    assert snapshot["flight"]["mode"] == "GUIDED"
    assert snapshot["position"]["relative_alt"] == 0.0
    assert snapshot["source"].startswith("回放 · ")
    assert snapshot["link"]["rate"] == 5.0
    # 连续 tick 会推进回放位置
    assert bridge._replay_pos_ms > 0


def test_tick_switches_to_live_after_datagram():
    bridge = make_bridge()
    bridge.ingest(pack_v2(telemetry_messages()), ("127.0.0.1", 14550))

    snapshot = bridge._tick(time.time(), time.monotonic(), 0.2)
    assert snapshot["mode"] == "live"
    assert snapshot["source"] == "127.0.0.1:14550"


def test_replay_track_samples_by_timeline(tmp_path):
    path = tmp_path / "track.jsonl"
    rows = [
        {"t_ms": 0, "flight": {"armed": False}},
        {"t_ms": 400, "flight": {"armed": True}},
        {"t_ms": 800, "flight": {"armed": True}},
    ]
    path.write_text("\n".join(json.dumps(row) for row in rows) + "\n", encoding="utf-8")

    track = ReplayTrack(path, 5)
    assert track.frames == 3
    assert track.duration_ms == 1000.0
    assert track.sample(150)["t_ms"] == 0
    assert track.sample(500)["t_ms"] == 400
    assert track.sample(999)["t_ms"] == 800


def test_bundled_replay_file_is_loadable():
    track = ReplayTrack(DEFAULT_REPLAY_PATH, 5)
    assert track.has_data
    assert track.frames >= 200
    assert track.duration_ms > 50_000
    assert track.error is None


def test_recording_writes_jsonl(tmp_path):
    record_path = tmp_path / "record.jsonl"
    bridge = make_bridge(sitl_record_file=str(record_path))

    bridge._record({"flight": {"armed": True}, "events": []}, 100.0)
    bridge._record({"flight": {"armed": True}, "events": []}, 100.2)

    rows = [json.loads(line) for line in record_path.read_text(encoding="utf-8").splitlines()]
    assert [row["t_ms"] for row in rows] == [0, 200]
    assert rows[0]["flight"] == {"armed": True}


def test_status_endpoint_reports_replay_ready(client):
    response = client.get("/api/sitl/status")
    assert response.status_code == 200

    body = response.json()
    assert body["enabled"] is True
    assert body["mode"] == "idle"
    assert body["replay"]["file"] == DEFAULT_REPLAY_PATH.name
    assert body["replay"]["frames"] >= 200
    assert body["bind"] == "127.0.0.1:14560"
