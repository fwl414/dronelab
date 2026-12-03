from pydantic import BaseModel, Field


class PidGainsOut(BaseModel):
    kp: float
    ki: float
    kd: float


class PidRangeOut(BaseModel):
    minimum: float
    maximum: float
    step: float
    default: float


class PidThresholdsOut(BaseModel):
    pass_line: int
    max_overshoot: float
    target_rise: float
    target_settle: float
    max_steady_error: float


class PidScenarioOut(BaseModel):
    id: str
    title: str
    subtitle: str
    description: str
    difficulty: int
    unit: str
    target: float
    target_label: str
    duration: float
    actuator_limit: float
    kp: PidRangeOut
    ki: PidRangeOut
    kd: PidRangeOut
    thresholds: PidThresholdsOut
    solved: bool
    best_score: int
    attempts: int


class PidLabOut(BaseModel):
    scenarios: list[PidScenarioOut]
    solved_count: int
    total: int
    xp_per_scenario: int


class PidSimulateIn(BaseModel):
    scenario_id: str = Field(min_length=1, max_length=64)
    kp: float = Field(ge=0.0, le=100.0)
    ki: float = Field(ge=0.0, le=100.0)
    kd: float = Field(ge=0.0, le=100.0)
    # 可选扰动：在指定时刻给被控对象一个速度冲量，用于观察抗扰能力
    disturbance_time: float | None = Field(default=None, ge=0.0, le=60.0)
    disturbance_magnitude: float | None = Field(default=None, ge=-100.0, le=100.0)
    user_id: str | None = Field(default=None, max_length=64)


class PidSampleOut(BaseModel):
    t: float
    output: float
    control: float


class PidMetricsOut(BaseModel):
    overshoot: float | None
    rise_time: float | None
    settling_time: float | None
    steady_state_error: float | None
    saturation: float | None
    final_value: float | None
    peak: float | None
    stable: bool


class PidSimulateOut(BaseModel):
    scenario_id: str
    unit: str
    target: float
    target_label: str
    gains: PidGainsOut
    metrics: PidMetricsOut
    samples: list[PidSampleOut]
    score: int
    passed: bool
    first_pass: bool
    xp_awarded: int
    best_score: int
    attempts: int
    suggestions: list[str]
    feedback: str
