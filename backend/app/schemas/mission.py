from pydantic import BaseModel, Field


class MissionPointOut(BaseModel):
    x: float
    y: float


class MissionPoiOut(BaseModel):
    id: str
    name: str
    x: float
    y: float
    hint: str


class MissionZoneOut(BaseModel):
    id: str
    label: str
    x: float
    y: float
    width: float
    height: float


class MissionScenarioOut(BaseModel):
    id: str
    title: str
    subtitle: str
    description: str
    difficulty: int
    width: float
    height: float
    home: MissionPointOut
    poi_radius: float
    return_radius: float
    max_range: float
    pass_line: int
    pois: list[MissionPoiOut]
    no_fly_zones: list[MissionZoneOut]
    solved: bool
    best_score: int
    attempts: int


class MissionOverviewOut(BaseModel):
    scenarios: list[MissionScenarioOut]
    solved_count: int
    total: int
    xp_per_scenario: int
    max_waypoints: int


class MissionPointIn(BaseModel):
    x: float = Field(ge=-50.0, le=150.0)
    y: float = Field(ge=-50.0, le=150.0)


class MissionValidateIn(BaseModel):
    scenario_id: str = Field(min_length=1, max_length=64)
    waypoints: list[MissionPointIn] = Field(default_factory=list, max_length=30)
    user_id: str | None = Field(default=None, max_length=64)


class MissionViolationOut(BaseModel):
    code: str
    message: str
    segment_index: int | None = None
    poi_id: str | None = None


class MissionValidateOut(BaseModel):
    scenario_id: str
    path_length: float
    visited_pois: list[str]
    missing_pois: list[str]
    violations: list[MissionViolationOut]
    score: int
    passed: bool
    first_pass: bool
    xp_awarded: int
    best_score: int
    attempts: int
    suggestions: list[str]
    feedback: str
