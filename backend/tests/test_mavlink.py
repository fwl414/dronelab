"""MAVLink 解析器：用 pymavlink 生成真实报文做交叉校验。"""

from pymavlink.dialects.v20 import common as mavlink2

from app.services.mavlink import (
    MAGIC_V2,
    decode_message,
    parse_buffer,
    x25_crc,
)
from mavlink_utils import pack_v1, pack_v2, telemetry_messages


def test_parse_v2_telemetry_batch():
    payload = pack_v2(telemetry_messages())
    frames, rest = parse_buffer(payload)

    assert rest == b""
    assert [frame.msg_id for frame in frames] == [0, 1, 24, 30, 33, 74, 253]
    # pymavlink 自增 seq，解析器应原样保留
    assert [frame.seq for frame in frames] == list(range(len(frames)))
    assert all(frame.version == 2 for frame in frames)
    assert all(frame.crc_ok is True for frame in frames)


def test_decode_common_telemetry_values():
    frames, _ = parse_buffer(pack_v2(telemetry_messages()))
    decoded = {frame.msg_id: decode_message(frame) for frame in frames}

    heartbeat = decoded[0]
    assert heartbeat["armed"] is True
    assert heartbeat["custom_mode"] == 4
    assert heartbeat["autopilot"] == 3

    sys_status = decoded[1]
    assert sys_status["voltage"] == 12.4
    assert sys_status["current"] == 18.0
    assert sys_status["remaining"] == 76

    gps = decoded[24]
    assert round(gps["lat"], 6) == 47.397742
    assert gps["fix_type"] == 3
    assert gps["satellites"] == 14

    attitude = decoded[30]
    assert round(attitude["roll"], 4) == 0.1

    position = decoded[33]
    assert position["relative_alt"] == 15.0
    assert position["heading"] == 90.0

    vfr = decoded[74]
    assert vfr["throttle"] == 45
    assert vfr["groundspeed"] == 3.0

    status_text = decoded[253]
    assert status_text["severity"] == 6
    assert status_text["text"] == "link stable"


def test_incomplete_buffer_is_kept_for_next_datagram():
    payload = pack_v2(telemetry_messages()[:1])

    frames, rest = parse_buffer(payload[:8])
    assert frames == []
    assert rest == payload[:8]

    frames, rest = parse_buffer(rest + payload[8:])
    assert len(frames) == 1
    assert rest == b""
    assert frames[0].msg_id == 0


def test_noise_prefix_is_skipped():
    payload = pack_v2(telemetry_messages()[:1])
    frames, rest = parse_buffer(b"\x00\x11\x22" + payload)

    assert rest == b""
    assert len(frames) == 1
    assert frames[0].msg_id == 0


def test_crc_mismatch_is_flagged_not_crashing():
    payload = bytearray(pack_v2(telemetry_messages()[:1]))
    # v2 帧头 10 字节，改 payload 首字节即可破坏 CRC
    payload[10] ^= 0xFF

    frames, rest = parse_buffer(bytes(payload))
    assert rest == b""
    assert len(frames) == 1
    assert frames[0].crc_ok is False


def test_v1_frame_is_parsed():
    from pymavlink.dialects.v10 import common as mavlink1

    message = mavlink1.MAVLink_heartbeat_message(
        type=2,
        autopilot=3,
        base_mode=0x80,
        custom_mode=4,
        system_status=4,
        mavlink_version=3,
    )

    frames, rest = parse_buffer(pack_v1(message))
    assert rest == b""
    assert len(frames) == 1
    assert frames[0].version == 1
    assert frames[0].crc_ok is True


def test_unknown_message_keeps_frame_without_crc_check():
    frames, _ = parse_buffer(
        pack_v2([mavlink2.MAVLink_param_value_message(
            param_id=b"ACRO_YAW_P",
            param_value=1.0,
            param_type=9,
            param_count=10,
            param_index=0,
        )])
    )

    assert len(frames) == 1
    assert frames[0].msg_id == 22
    assert frames[0].crc_ok is None
    assert decode_message(frames[0]) is None


def test_x25_crc_matches_reference_frame_header():
    payload = pack_v2(telemetry_messages()[:1])
    assert payload[0] == MAGIC_V2
    # 直接用首帧 CRC 与库内实现对照：CRC_EXTRA 已内置，校验通过即说明实现一致
    frames, _ = parse_buffer(payload)
    assert frames[0].crc_ok is True
    assert x25_crc(b"") == 0xFFFF
