from typing import Literal

from pydantic import BaseModel, Field


class UsbStepOut(BaseModel):
    id: str
    title: str
    detail: str
    snippet: str


class PreflightItemOut(BaseModel):
    id: str
    label: str
    detail: str


class TelemetryFieldOut(BaseModel):
    label: str
    value: str
    unit: str


class WebusbLabOut(BaseModel):
    steps: list[UsbStepOut]
    preflight: list[PreflightItemOut]
    telemetry: list[TelemetryFieldOut]
    notes: list[str]
    pass_line: int
    xp_per_drill: int
    solved: bool
    best_score: int
    attempts: int


class WebusbValidateIn(BaseModel):
    user_id: str | None = Field(default=None, max_length=64)
    # webserial：WebUSB 被驱动占用或浏览器不支持时，用 Web Serial 兜底
    mode: Literal["simulated", "webusb", "webserial"] = "simulated"
    steps: list[str] = Field(default_factory=list, max_length=20)
    preflight: list[str] = Field(default_factory=list, max_length=12)
    heartbeat: bool = False
    device_label: str | None = Field(default=None, max_length=80)


class WebusbValidateOut(BaseModel):
    score: int
    passed: bool
    first_pass: bool
    xp_awarded: int
    best_score: int
    attempts: int
    mode: str
    device_label: str | None
    heartbeat: bool
    missing_steps: list[str]
    out_of_order: list[str]
    missing_preflight: list[str]
    invalid_steps: list[str]
    invalid_preflight: list[str]
    suggestions: list[str]
    feedback: str
