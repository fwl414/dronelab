"""MAVLink 最小解析器：只解出遥测驾驶舱需要的少量消息，不引入 pymavlink 运行依赖。

为什么自己写：
- 训练环境要求「零额外安装」，后端不应为一个只读遥测面板拖入整套 MAVLink 生成器；
- 需要理解并能测试协议本身（帧头、CRC_EXTRA、序列号丢包），而不只是调用库。

支持范围：
- MAVLink v1（0xFE）与 v2（0xFD，含签名帧跳过）；
- 逐字节增量解析，允许半包跨 UDP 数据报；
- CRC 校验只对已知 CRC_EXTRA 的消息生效，未知消息保留帧但不解码。

CRC_EXTRA 常量取自 MAVLink common.xml，已用 pymavlink 交叉核对。
"""

from __future__ import annotations

import struct
from dataclasses import dataclass

MAGIC_V1 = 0xFE
MAGIC_V2 = 0xFD
MAVLINK_IFLAG_SIGNED = 0x01

# 需要解码的消息 CRC_EXTRA（message id -> crc extra）
CRC_EXTRA: dict[int, int] = {
    0: 50,  # HEARTBEAT
    1: 124,  # SYS_STATUS
    24: 24,  # GPS_RAW_INT
    30: 39,  # ATTITUDE
    33: 104,  # GLOBAL_POSITION_INT
    74: 20,  # VFR_HUD
    253: 83,  # STATUSTEXT
}

# MAVLink v2 会截掉 payload 末尾的 0 字节，解码前需要补回到完整长度
DECODE_LENGTH: dict[int, int] = {
    0: 9,
    1: 31,
    24: 30,
    30: 28,
    33: 28,
    74: 20,
    253: 51,
}


@dataclass(frozen=True, slots=True)
class MavFrame:
    """一帧 MAVLink。crc_ok 为 None 表示该消息没有内置 CRC_EXTRA，无法校验。"""

    version: int
    msg_id: int
    sys_id: int
    comp_id: int
    seq: int
    payload: bytes
    crc_ok: bool | None


def x25_crc(data: bytes, crc: int = 0xFFFF) -> int:
    """MAVLink 使用的 X.25 CRC，初值 0xFFFF，不做最终取反。"""
    for byte in data:
        tmp = byte ^ (crc & 0xFF)
        tmp = (tmp ^ (tmp << 4)) & 0xFF
        crc = ((crc >> 8) ^ (tmp << 8) ^ (tmp << 3) ^ (tmp >> 4)) & 0xFFFF
    return crc


def parse_buffer(buffer: bytes) -> tuple[list[MavFrame], bytes]:
    """从缓冲区里尽可能多地解析帧，返回 (帧列表, 尚未拼好的尾部)。

    坏帧不是丢弃整段：从下一个字节重新找魔数，避免一串噪声把后续正常帧带走。
    """
    frames: list[MavFrame] = []
    index = 0
    length = len(buffer)

    while index < length:
        magic = buffer[index]

        if magic == MAGIC_V1:
            header_len = 5  # len, seq, sysid, compid, msgid
            if index + 1 + header_len > length:
                break
            payload_len = buffer[index + 1]
            end = index + 1 + header_len + payload_len + 2
            if end > length:
                break
            header = buffer[index + 1 : index + 1 + header_len]
            version = 1
            seq = buffer[index + 2]
            sys_id = buffer[index + 3]
            comp_id = buffer[index + 4]
            msg_id = buffer[index + 5]

        elif magic == MAGIC_V2:
            header_len = 9  # len, incompat, compat, seq, sysid, compid, msgid(3)
            if index + 1 + header_len > length:
                break
            payload_len = buffer[index + 1]
            incompat = buffer[index + 2]
            signature_len = 13 if incompat & MAVLINK_IFLAG_SIGNED else 0
            end = index + 1 + header_len + payload_len + 2 + signature_len
            if end > length:
                break
            header = buffer[index + 1 : index + 1 + header_len]
            version = 2
            seq = buffer[index + 4]
            sys_id = buffer[index + 5]
            comp_id = buffer[index + 6]
            msg_id = (
                buffer[index + 7]
                | (buffer[index + 8] << 8)
                | (buffer[index + 9] << 16)
            )

        else:
            # 不是帧头，跳过继续找
            index += 1
            continue

        payload_start = index + 1 + header_len
        payload = buffer[payload_start : payload_start + payload_len]
        stored_crc = int.from_bytes(
            buffer[payload_start + payload_len : payload_start + payload_len + 2],
            "little",
        )

        extra = CRC_EXTRA.get(msg_id)
        if extra is None:
            crc_ok: bool | None = None
        else:
            crc = x25_crc(header + payload)
            crc = x25_crc(bytes((extra,)), crc)
            crc_ok = crc == stored_crc

        frames.append(
            MavFrame(
                version=version,
                msg_id=msg_id,
                sys_id=sys_id,
                comp_id=comp_id,
                seq=seq,
                payload=payload,
                crc_ok=crc_ok,
            )
        )
        index = end

    return frames, buffer[index:]


def decode_message(frame: MavFrame) -> dict[str, object] | None:
    """把一帧解成扁平字典（原始单位）。不支持的消息返回 None。

    MAVLink 按字段宽度从大到小排列，这里直接用偏移读取，避免维护一长串 fmt。
    """
    payload = frame.payload
    msg_id = frame.msg_id

    # MAVLink 2 截断尾部的 0：补零后才能按固定偏移安全读取
    needed = DECODE_LENGTH.get(msg_id)
    if needed is not None and len(payload) < needed:
        payload = payload + b"\x00" * (needed - len(payload))

    if msg_id == 0 and len(payload) >= 9:  # HEARTBEAT
        custom_mode, mav_type, autopilot, base_mode, system_status, _version = struct.unpack_from(
            "<IBBBBB", payload
        )
        return {
            "name": "HEARTBEAT",
            "custom_mode": custom_mode,
            "type": mav_type,
            "autopilot": autopilot,
            "base_mode": base_mode,
            "armed": bool(base_mode & 0x80),
            "system_status": system_status,
        }

    if msg_id == 1 and len(payload) >= 31:  # SYS_STATUS
        voltage_mv = struct.unpack_from("<H", payload, 14)[0]
        current_ca = struct.unpack_from("<h", payload, 16)[0]
        remaining = struct.unpack_from("<b", payload, 30)[0]
        return {
            "name": "SYS_STATUS",
            "voltage": voltage_mv / 1000.0,
            "current": current_ca / 100.0,
            "remaining": remaining if remaining >= 0 else None,
        }

    if msg_id == 24 and len(payload) >= 30:  # GPS_RAW_INT
        lat, lon, alt, eph, epv, vel, cog, fix_type, satellites = struct.unpack_from(
            "<iiiHHHHBB", payload, 8
        )
        return {
            "name": "GPS_RAW_INT",
            "lat": lat / 1e7,
            "lon": lon / 1e7,
            "alt": alt / 1000.0,
            "eph": None if eph == 0xFFFF else eph / 100.0,
            "epv": None if epv == 0xFFFF else epv / 100.0,
            "groundspeed": vel / 100.0,
            "course": cog / 100.0,
            "fix_type": fix_type,
            "satellites": satellites,
        }

    if msg_id == 30 and len(payload) >= 28:  # ATTITUDE
        roll, pitch, yaw, rollspeed, pitchspeed, yawspeed = struct.unpack_from("<ffffff", payload, 4)
        return {
            "name": "ATTITUDE",
            "roll": roll,
            "pitch": pitch,
            "yaw": yaw,
            "roll_rate": rollspeed,
            "pitch_rate": pitchspeed,
            "yaw_rate": yawspeed,
        }

    if msg_id == 33 and len(payload) >= 28:  # GLOBAL_POSITION_INT
        lat, lon, alt, relative_alt, vx, vy, vz, hdg = struct.unpack_from("<iiiihhhH", payload, 4)
        return {
            "name": "GLOBAL_POSITION_INT",
            "lat": lat / 1e7,
            "lon": lon / 1e7,
            "alt": alt / 1000.0,
            "relative_alt": relative_alt / 1000.0,
            "vx": vx / 100.0,
            "vy": vy / 100.0,
            "vz": vz / 100.0,
            "heading": hdg / 100.0,
        }

    if msg_id == 74 and len(payload) >= 20:  # VFR_HUD
        # MAVLink 按字段宽度排序：4 个 float 在前，heading/throttle 在尾部
        airspeed, groundspeed, alt, climb, heading, throttle = struct.unpack_from("<ffffhH", payload)
        return {
            "name": "VFR_HUD",
            "airspeed": airspeed,
            "groundspeed": groundspeed,
            "heading": heading,
            "throttle": throttle,
            "alt": alt,
            "climb": climb,
        }

    if msg_id == 253 and len(payload) >= 1:  # STATUSTEXT
        severity = payload[0]
        text = payload[1:51].decode("utf-8", errors="ignore").rstrip("\x00 ").strip()
        return {"name": "STATUSTEXT", "severity": severity, "text": text}

    return None
