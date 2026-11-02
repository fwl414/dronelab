from pydantic import BaseModel


class SitlReplayOut(BaseModel):
    file: str | None
    frames: int
    hz: float
    duration_ms: int | None


class SitlStatusOut(BaseModel):
    """桥接状态；遥测数据本身通过 WebSocket 推送，不放在这里。"""

    enabled: bool
    running: bool
    mode: str
    bind: str
    source: str | None
    packets: int
    frames: int
    rate: float
    dropped: int
    crc_errors: int
    last_packet_age_ms: int | None
    error: str | None
    replay: SitlReplayOut
    record_file: str | None
