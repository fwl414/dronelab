"""航线沙盘：在抽象俯视地图上规划无人机巡检/搜救航线并判卷。

设计约束（对应设计文档「六大进阶模块」中的航线沙盘）：
- 地图、巡检点、禁飞区与航程上限全部静态给出，不接真实地图服务；
- 判卷为纯 Python 几何计算：线段与矩形相交、航点覆盖、航程与返航；
- 是否达标由服务端判定，同一场景只有第一次达标才发 XP。
"""

from __future__ import annotations

from dataclasses import dataclass
from math import hypot

MISSION_ACTION = "MISSION_PLAN"
MISSION_SESSION_ID = "s_mission"
XP_PER_SCENARIO = 40
MAX_WAYPOINTS = 30

# 四项得分：覆盖巡检点、避让约束、航程控制、闭环返航
COVERAGE_POINTS = 50
SAFETY_POINTS = 25
RANGE_POINTS = 15
RETURN_POINTS = 10
SAFETY_PENALTY = 8

EPS = 1e-9


@dataclass(frozen=True)
class Point:
    x: float
    y: float


@dataclass(frozen=True)
class Poi:
    id: str
    name: str
    x: float
    y: float
    hint: str


@dataclass(frozen=True)
class NoFlyZone:
    id: str
    label: str
    x: float
    y: float
    width: float
    height: float


@dataclass(frozen=True)
class MissionScenario:
    id: str
    title: str
    subtitle: str
    description: str
    difficulty: int
    width: float
    height: float
    home: Point
    poi_radius: float
    return_radius: float
    max_range: float
    pass_line: int
    pois: tuple[Poi, ...]
    no_fly_zones: tuple[NoFlyZone, ...]
    reference_route: tuple[Point, ...]


@dataclass(frozen=True)
class Violation:
    code: str
    message: str
    segment_index: int | None = None
    poi_id: str | None = None


@dataclass(frozen=True)
class MissionResult:
    path_length: float
    visited_poi_ids: tuple[str, ...]
    missing_poi_ids: tuple[str, ...]
    violations: tuple[Violation, ...]
    score: int
    passed: bool
    suggestions: tuple[str, ...]
    feedback: str


SCENARIOS: tuple[MissionScenario, ...] = (
    MissionScenario(
        id="mission_substation",
        title="变电站巡检：四个点位一次覆盖",
        subtitle="100 × 100 平原场地 · 3 处禁飞区边界约束",
        description=(
            "从西南角基地出发，依次检查主变、开关场、控制楼与北侧铁塔，再回到基地。"
            "高压电缆走廊与东侧检修区不能穿越，总航程要控制在电池返航余量内。"
        ),
        difficulty=2,
        width=100,
        height=100,
        home=Point(10, 90),
        poi_radius=5,
        return_radius=5,
        max_range=280,
        pass_line=75,
        pois=(
            Poi("poi_transformer", "变电站主变", 30, 72, "设备温度与油位"),
            Poi("poi_switchyard", "开关场", 52, 82, "刀闸与母线状态"),
            Poi("poi_control", "控制楼", 78, 60, "继保屏与通信柜"),
            Poi("poi_tower", "北侧铁塔", 58, 28, "绝缘子与接地线"),
        ),
        no_fly_zones=(
            NoFlyZone("nf_corridor", "高压电缆走廊", 38, 45, 20, 18),
            NoFlyZone("nf_maintenance", "东侧检修区", 68, 18, 16, 20),
        ),
        reference_route=(
            Point(30, 72),
            Point(52, 82),
            Point(78, 60),
            Point(58, 28),
            Point(30, 40),
            Point(10, 90),
        ),
    ),
    MissionScenario(
        id="mission_rescue",
        title="山地搜救：五个信标全部确认",
        subtitle="100 × 100 山地场地 · 雷暴区与管制区不可进入",
        description=(
            "从南侧营地起飞，确认山脊、溪谷、密林、断崖与东坡的五个求救信标。"
            "雷暴云团与临时管制区会随时间移动，规划时宁可绕飞也不要贴着边界走。"
        ),
        difficulty=3,
        width=100,
        height=100,
        home=Point(50, 92),
        poi_radius=5,
        return_radius=5,
        max_range=300,
        pass_line=75,
        pois=(
            Poi("poi_ridge", "山脊信号点", 18, 68, "失联登山队最后位置"),
            Poi("poi_valley", "溪谷营地", 36, 42, "被困人员临时避难点"),
            Poi("poi_forest", "密林岔口", 58, 55, "搜索队集合点"),
            Poi("poi_cliff", "断崖信标", 78, 32, "坠机信标信号"),
            Poi("poi_east", "东坡补给点", 82, 72, "补给与医疗物资"),
        ),
        no_fly_zones=(
            NoFlyZone("nf_storm", "雷暴云团", 28, 52, 18, 16),
            NoFlyZone("nf_control", "临时管制区", 60, 15, 16, 18),
        ),
        reference_route=(
            Point(18, 68),
            Point(22, 48),
            Point(36, 42),
            Point(58, 55),
            Point(82, 72),
            Point(78, 32),
            Point(50, 92),
        ),
    ),
)

SCENARIOS_BY_ID: dict[str, MissionScenario] = {
    scenario.id: scenario for scenario in SCENARIOS
}


def get_scenario(scenario_id: str) -> MissionScenario | None:
    return SCENARIOS_BY_ID.get(scenario_id)


def distance(a: Point, b: Point) -> float:
    return hypot(a.x - b.x, a.y - b.y)


def _point_in_zone(point: Point, zone: NoFlyZone) -> bool:
    return (
        zone.x - EPS <= point.x <= zone.x + zone.width + EPS
        and zone.y - EPS <= point.y <= zone.y + zone.height + EPS
    )


def _cross(a: Point, b: Point, c: Point) -> float:
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)


def _on_segment(a: Point, b: Point, point: Point) -> bool:
    """point 与 a-b 共线时，判断是否落在线段内。"""
    return (
        min(a.x, b.x) - EPS <= point.x <= max(a.x, b.x) + EPS
        and min(a.y, b.y) - EPS <= point.y <= max(a.y, b.y) + EPS
    )


def segments_intersect(a: Point, b: Point, c: Point, d: Point) -> bool:
    """标准线段相交判定，端点落在另一条线段上也视为相交。"""
    d1 = _cross(a, b, c)
    d2 = _cross(a, b, d)
    d3 = _cross(c, d, a)
    d4 = _cross(c, d, b)

    if ((d1 > EPS and d2 < -EPS) or (d1 < -EPS and d2 > EPS)) and (
        (d3 > EPS and d4 < -EPS) or (d3 < -EPS and d4 > EPS)
    ):
        return True
    if abs(d1) <= EPS and _on_segment(a, b, c):
        return True
    if abs(d2) <= EPS and _on_segment(a, b, d):
        return True
    if abs(d3) <= EPS and _on_segment(c, d, a):
        return True
    if abs(d4) <= EPS and _on_segment(c, d, b):
        return True
    return False


def segment_hits_zone(a: Point, b: Point, zone: NoFlyZone) -> bool:
    """航段与矩形禁飞区相交（含穿入内部与擦边）。"""
    if _point_in_zone(a, zone) or _point_in_zone(b, zone):
        return True

    corners = (
        Point(zone.x, zone.y),
        Point(zone.x + zone.width, zone.y),
        Point(zone.x + zone.width, zone.y + zone.height),
        Point(zone.x, zone.y + zone.height),
    )
    return any(
        segments_intersect(a, b, corners[index], corners[(index + 1) % 4])
        for index in range(4)
    )


def _coverage(scenario: MissionScenario, waypoints: list[Point]) -> tuple[list[Poi], list[Poi]]:
    visited: list[Poi] = []
    missing: list[Poi] = []
    for poi in scenario.pois:
        covered = any(
            distance(Point(poi.x, poi.y), waypoint) <= scenario.poi_radius + EPS
            for waypoint in waypoints
        )
        if covered:
            visited.append(poi)
        else:
            missing.append(poi)
    return visited, missing


def _build_violations(
    scenario: MissionScenario,
    waypoints: list[Point],
    path_length: float,
    returned: bool,
    missing: list[Poi],
) -> list[Violation]:
    violations: list[Violation] = []

    if not waypoints:
        violations.append(
            Violation("no_waypoints", "还没有规划任何航点，航线为空。")
        )
        return violations

    for index, point in enumerate(waypoints, start=1):
        if not (
            -EPS <= point.x <= scenario.width + EPS
            and -EPS <= point.y <= scenario.height + EPS
        ):
            violations.append(
                Violation(
                    "out_of_bounds",
                    f"航点 {index}（{point.x:.1f}, {point.y:.1f}）越出地图边界。",
                    segment_index=index,
                )
            )

    path = [scenario.home, *waypoints]
    for index in range(len(path) - 1):
        for zone in scenario.no_fly_zones:
            if segment_hits_zone(path[index], path[index + 1], zone):
                violations.append(
                    Violation(
                        "no_fly",
                        f"第 {index + 1} 段航线穿过禁飞区「{zone.label}」，需要增加绕飞航点。",
                        segment_index=index + 1,
                    )
                )

    if missing:
        names = "、".join(poi.name for poi in missing)
        violations.append(
            Violation("missing_poi", f"还有 {len(missing)} 个必巡检点未覆盖：{names}。")
        )

    if path_length > scenario.max_range + EPS:
        violations.append(
            Violation(
                "route_range",
                f"总航程 {path_length:.1f} 超出上限 {scenario.max_range:.0f}，"
                "需要删减折返或合并邻近巡检点。",
            )
        )

    if not returned:
        last = waypoints[-1]
        distance_home = distance(last, scenario.home)
        violations.append(
            Violation(
                "not_returned",
                f"航线终点距 Home {distance_home:.1f}，需要回到出发点形成闭环。",
            )
        )

    return violations


def _score(
    scenario: MissionScenario,
    waypoints: list[Point],
    path_length: float,
    returned: bool,
    visited: list[Poi],
    violations: list[Violation],
) -> tuple[int, bool]:
    total_pois = len(scenario.pois)
    coverage_points = (
        COVERAGE_POINTS * len(visited) / total_pois if total_pois else COVERAGE_POINTS
    )
    safety_hits = sum(
        1 for violation in violations if violation.code in {"out_of_bounds", "no_fly"}
    )
    safety_points = (
        max(0, SAFETY_POINTS - SAFETY_PENALTY * safety_hits) if waypoints else 0
    )
    range_points = (
        RANGE_POINTS if waypoints and path_length <= scenario.max_range + EPS else 0
    )
    return_points = RETURN_POINTS if returned else 0

    score = int(round(coverage_points + safety_points + range_points + return_points))
    passed = bool(
        waypoints
        and len(visited) == total_pois
        and safety_hits == 0
        and path_length <= scenario.max_range + EPS
        and returned
        and score >= scenario.pass_line
    )
    return score, passed


def _suggestions(
    scenario: MissionScenario,
    waypoints: list[Point],
    path_length: float,
    returned: bool,
    visited: list[Poi],
    missing: list[Poi],
    violations: list[Violation],
    passed: bool,
) -> list[str]:
    if passed:
        suggestions = [
            "航线闭环、覆盖全部巡检点且避开禁飞区，可以交给飞控做仿真验证。"
        ]
        if path_length > scenario.max_range * 0.85:
            suggestions.append(
                f"航程已用到 {path_length:.1f}/{scenario.max_range:.0f}，"
                "实际飞行前记得预留返航与悬停余量。"
            )
        return suggestions

    suggestions: list[str] = []
    if not waypoints:
        suggestions.append("先从巡检点列表加入航点，或在右侧地图上点击规划航线。")

    if missing:
        suggestions.append(
            f"未覆盖 {len(missing)} 个巡检点："
            + "、".join(poi.name for poi in missing)
            + f"。航点与点位距离需 ≤{scenario.poi_radius:.0f}。"
        )

    out_of_bounds = [v for v in violations if v.code == "out_of_bounds"]
    if out_of_bounds:
        suggestions.append("把越界航点拖回地图范围内，越界航段不会被飞控接受。")

    no_fly = [v for v in violations if v.code == "no_fly"]
    for violation in no_fly[:2]:
        suggestions.append(violation.message)

    if path_length > scenario.max_range + EPS:
        suggestions.append(
            f"总航程 {path_length:.1f} 超出上限 {scenario.max_range:.0f}："
            "删减重复往返，或把相邻巡检点合并到同一航段。"
        )

    if waypoints and not returned:
        suggestions.append("最后把航线终点落回 Home，未闭环的航线无法自动返航。")

    if not suggestions:
        suggestions.append("航线基本可用，微调航点让每段更短即可达标。")
    return suggestions


def _feedback(score: int, passed: bool, missing: list[Poi]) -> str:
    if passed:
        return f"航线验证通过：闭环、覆盖全部巡检点且无禁飞区冲突，得分 {score} 分。"
    if missing:
        return f"航线验证未通过，得分 {score} 分：还有 {len(missing)} 个巡检点没有覆盖。"
    if score >= 60:
        return f"航线验证未通过，得分 {score} 分：覆盖已经完整，检查禁飞区、航程与返航约束。"
    return f"航线验证未通过，得分 {score} 分：先补齐巡检点并让航线回到 Home。"


def validate_route(scenario: MissionScenario, waypoints: list[Point]) -> MissionResult:
    """校验一条航线并返回距离、覆盖、违规、得分与规划建议。"""
    path = [scenario.home, *waypoints]
    path_length = sum(
        distance(path[index], path[index + 1]) for index in range(len(path) - 1)
    )
    returned = bool(waypoints) and (
        distance(waypoints[-1], scenario.home) <= scenario.return_radius + EPS
    )
    visited, missing = _coverage(scenario, waypoints)
    violations = _build_violations(scenario, waypoints, path_length, returned, missing)
    score, passed = _score(
        scenario, waypoints, path_length, returned, visited, violations
    )
    suggestions = _suggestions(
        scenario,
        waypoints,
        path_length,
        returned,
        visited,
        missing,
        violations,
        passed,
    )
    return MissionResult(
        path_length=round(path_length, 2),
        visited_poi_ids=tuple(poi.id for poi in visited),
        missing_poi_ids=tuple(poi.id for poi in missing),
        violations=tuple(violations),
        score=score,
        passed=passed,
        suggestions=tuple(suggestions),
        feedback=_feedback(score, passed, missing),
    )
