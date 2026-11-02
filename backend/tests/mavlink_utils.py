"""用 pymavlink 生成真实报文，交叉校验自研解析器。"""

from __future__ import annotations

from pymavlink.dialects.v10 import common as mavlink1
from pymavlink.dialects.v20 import common as mavlink2


def pack_v2(messages, src: int = 1, comp: int = 1) -> bytes:
    """按顺序打包一组 v2 报文，并为每帧写入连续 seq（模拟飞控真实输出）。"""
    mav = mavlink2.MAVLink(None, srcSystem=src, srcComponent=comp)
    chunks = []
    for index, message in enumerate(messages):
        mav.seq = index & 0xFF
        chunks.append(message.pack(mav))
    return b"".join(chunks)


def pack_v1(message, src: int = 1, comp: int = 1) -> bytes:
    mav = mavlink1.MAVLink(None, srcSystem=src, srcComponent=comp)
    return message.pack(mav)


def telemetry_messages() -> list:
    """一组覆盖仪表所需消息的样例，所有单位都用 MAVLink 原始单位。"""
    return [
        mavlink2.MAVLink_heartbeat_message(
            type=2,
            autopilot=3,
            base_mode=0x80,
            custom_mode=4,
            system_status=4,
            mavlink_version=3,
        ),
        mavlink2.MAVLink_sys_status_message(
            onboard_control_sensors_present=0,
            onboard_control_sensors_enabled=0,
            onboard_control_sensors_health=0,
            load=120,
            voltage_battery=12400,
            current_battery=1800,
            battery_remaining=76,
            drop_rate_comm=0,
            errors_comm=0,
            errors_count1=0,
            errors_count2=0,
            errors_count3=0,
            errors_count4=0,
        ),
        mavlink2.MAVLink_gps_raw_int_message(
            time_usec=0,
            fix_type=3,
            lat=int(47.397742 * 1e7),
            lon=int(8.545594 * 1e7),
            alt=488000,
            eph=70,
            epv=110,
            vel=300,
            cog=9000,
            satellites_visible=14,
        ),
        mavlink2.MAVLink_attitude_message(
            time_boot_ms=1000,
            roll=0.1,
            pitch=-0.05,
            yaw=1.57,
            rollspeed=0.0,
            pitchspeed=0.0,
            yawspeed=0.0,
        ),
        mavlink2.MAVLink_global_position_int_message(
            time_boot_ms=1000,
            lat=int(47.397742 * 1e7),
            lon=int(8.545594 * 1e7),
            alt=503000,
            relative_alt=15000,
            vx=300,
            vy=0,
            vz=0,
            hdg=9000,
        ),
        mavlink2.MAVLink_vfr_hud_message(
            airspeed=5.0,
            groundspeed=3.0,
            heading=90,
            throttle=45,
            alt=15.0,
            climb=0.0,
        ),
        mavlink2.MAVLink_statustext_message(severity=6, text=b"link stable"),
    ]
