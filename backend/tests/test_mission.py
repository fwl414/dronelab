import pytest
from sqlalchemy import select

from app.models import ActionLog, User
from app.services.mission import (
    SCENARIOS,
    SCENARIOS_BY_ID,
    XP_PER_SCENARIO,
    NoFlyZone,
    Point,
    segment_hits_zone,
    segments_intersect,
    validate_route,
)


def _route(scenario_id: str, without_home: bool = False) -> list[dict]:
    scenario = SCENARIOS_BY_ID[scenario_id]
    points = scenario.reference_route[:-1] if without_home else scenario.reference_route
    return [{"x": point.x, "y": point.y} for point in points]


def test_list_scenarios_exposes_map_data_without_reference_route(client, seeded):
    response = client.get("/api/game/mission")

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == len(SCENARIOS) == 2
    assert data["solved_count"] == 0
    assert data["xp_per_scenario"] == XP_PER_SCENARIO
    assert data["max_waypoints"] == 30
    assert {item["id"] for item in data["scenarios"]} == set(SCENARIOS_BY_ID)

    substation = next(
        item for item in data["scenarios"] if item["id"] == "mission_substation"
    )
    assert substation["solved"] is False
    assert substation["attempts"] == 0
    assert substation["best_score"] == 0
    assert substation["width"] == 100
    assert substation["home"] == {"x": 10, "y": 90}
    assert substation["poi_radius"] == 5
    assert substation["max_range"] == 280
    assert len(substation["pois"]) == 4
    assert [poi["id"] for poi in substation["pois"]][0] == "poi_transformer"
    assert len(substation["no_fly_zones"]) == 2
    assert substation["no_fly_zones"][0]["label"] == "高压电缆走廊"
    # 参考航线只留在服务端
    assert "reference_route" not in substation
    assert "referenceRoute" not in substation


@pytest.mark.parametrize("scenario_id", list(SCENARIOS_BY_ID))
def test_reference_route_passes_without_user(client, seeded, scenario_id):
    scenario = SCENARIOS_BY_ID[scenario_id]
    response = client.post(
        "/api/game/mission/validate",
        json={"scenario_id": scenario_id, "waypoints": _route(scenario_id)},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["passed"] is True
    assert data["score"] == 100
    assert data["first_pass"] is False
    assert data["xp_awarded"] == 0
    assert data["attempts"] == 0
    assert data["path_length"] <= scenario.max_range
    assert data["violations"] == []
    assert data["missing_pois"] == []
    assert data["visited_pois"] == [poi.id for poi in scenario.pois]
    assert data["suggestions"]
    assert list(seeded.scalars(select(ActionLog))) == []


def test_empty_route_scores_zero_and_lists_all_missing_pois(client, seeded):
    response = client.post(
        "/api/game/mission/validate",
        json={"scenario_id": "mission_substation", "waypoints": []},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["passed"] is False
    assert data["score"] == 0
    assert data["path_length"] == 0
    assert data["visited_pois"] == []
    assert len(data["missing_pois"]) == 4
    assert [violation["code"] for violation in data["violations"]] == ["no_waypoints"]
    assert "巡检点列表加入航点" in data["suggestions"][0]


def test_partial_route_reports_missing_pois(client, seeded):
    scenario = SCENARIOS_BY_ID["mission_substation"]
    transformer = scenario.pois[0]
    response = client.post(
        "/api/game/mission/validate",
        json={
            "scenario_id": scenario.id,
            "waypoints": [
                {"x": transformer.x, "y": transformer.y},
                {"x": scenario.home.x, "y": scenario.home.y},
            ],
        },
    )

    data = response.json()
    assert data["passed"] is False
    assert data["score"] < scenario.pass_line
    assert data["visited_pois"] == ["poi_transformer"]
    assert set(data["missing_pois"]) == {
        "poi_switchyard",
        "poi_control",
        "poi_tower",
    }
    assert any(violation["code"] == "missing_poi" for violation in data["violations"])
    assert any("未覆盖 3 个巡检点" in suggestion for suggestion in data["suggestions"])


def test_route_through_no_fly_zone_is_flagged(client, seeded):
    # Home(10,90) → 北侧铁塔(58,28) 会直接穿过高压电缆走廊
    response = client.post(
        "/api/game/mission/validate",
        json={
            "scenario_id": "mission_substation",
            "waypoints": [
                {"x": 58, "y": 28},
                {"x": 30, "y": 40},
                {"x": 10, "y": 90},
            ],
        },
    )

    data = response.json()
    assert data["passed"] is False
    no_fly = [v for v in data["violations"] if v["code"] == "no_fly"]
    assert no_fly
    assert no_fly[0]["segment_index"] == 1
    assert "高压电缆走廊" in no_fly[0]["message"]
    assert any("绕飞" in suggestion for suggestion in data["suggestions"])


def test_out_of_bounds_waypoint_is_flagged(client, seeded):
    response = client.post(
        "/api/game/mission/validate",
        json={
            "scenario_id": "mission_substation",
            "waypoints": [
                {"x": 120, "y": 50},
                {"x": 10, "y": 90},
            ],
        },
    )

    data = response.json()
    assert data["passed"] is False
    out_of_bounds = [v for v in data["violations"] if v["code"] == "out_of_bounds"]
    assert out_of_bounds
    assert out_of_bounds[0]["segment_index"] == 1
    assert "越出地图边界" in out_of_bounds[0]["message"]


def test_route_over_range_is_flagged(client, seeded):
    scenario = SCENARIOS_BY_ID["mission_substation"]
    waypoints = []
    for _ in range(7):
        waypoints.append({"x": 12, "y": 88})
        waypoints.append({"x": 88, "y": 12})

    response = client.post(
        "/api/game/mission/validate",
        json={"scenario_id": scenario.id, "waypoints": waypoints},
    )

    data = response.json()
    assert data["path_length"] > scenario.max_range
    assert data["passed"] is False
    assert any(violation["code"] == "route_range" for violation in data["violations"])
    assert any("超出上限" in suggestion for suggestion in data["suggestions"])


def test_complete_route_without_return_is_not_passed(client, seeded):
    response = client.post(
        "/api/game/mission/validate",
        json={
            "scenario_id": "mission_substation",
            "waypoints": _route("mission_substation", without_home=True),
        },
    )

    data = response.json()
    assert data["missing_pois"] == []
    assert data["passed"] is False
    assert any(violation["code"] == "not_returned" for violation in data["violations"])
    assert any("落回 Home" in suggestion for suggestion in data["suggestions"])


def test_passing_route_awards_xp_once_and_records_log(client, seeded):
    payload = {
        "scenario_id": "mission_rescue",
        "waypoints": _route("mission_rescue"),
        "user_id": "u_1",
    }

    first = client.post("/api/game/mission/validate", json=payload).json()
    assert first["passed"] is True
    assert first["first_pass"] is True
    assert first["xp_awarded"] == XP_PER_SCENARIO
    assert first["attempts"] == 1
    assert first["best_score"] == 100
    assert seeded.get(User, "u_1").xp == XP_PER_SCENARIO

    logs = list(
        seeded.scalars(select(ActionLog).where(ActionLog.action_type == "MISSION_PLAN"))
    )
    assert len(logs) == 1
    assert logs[0].session_id == "s_mission"
    assert logs[0].payload["scenarioId"] == "mission_rescue"
    assert logs[0].payload["passed"] is True
    assert logs[0].payload["score"] == 100
    assert logs[0].payload["waypointCount"] == 7
    assert logs[0].payload["visitedCount"] == 5

    second = client.post("/api/game/mission/validate", json=payload).json()
    assert second["first_pass"] is False
    assert second["xp_awarded"] == 0
    assert second["attempts"] == 2
    assert seeded.get(User, "u_1").xp == XP_PER_SCENARIO

    listing = client.get("/api/game/mission", params={"user_id": "u_1"}).json()
    assert listing["solved_count"] == 1
    solved = next(
        item for item in listing["scenarios"] if item["id"] == "mission_rescue"
    )
    assert solved["solved"] is True
    assert solved["best_score"] == 100
    assert solved["attempts"] == 2


def test_failed_then_passing_attempt_awards_after_success(client, seeded):
    scenario_id = "mission_substation"
    client.post(
        "/api/game/mission/validate",
        json={"scenario_id": scenario_id, "waypoints": [], "user_id": "u_1"},
    )
    result = client.post(
        "/api/game/mission/validate",
        json={
            "scenario_id": scenario_id,
            "waypoints": _route(scenario_id),
            "user_id": "u_1",
        },
    ).json()

    assert result["attempts"] == 2
    assert result["first_pass"] is True
    assert result["xp_awarded"] == XP_PER_SCENARIO
    assert seeded.get(User, "u_1").xp == XP_PER_SCENARIO

    listing = client.get("/api/game/mission", params={"user_id": "u_1"}).json()
    substation = next(
        item for item in listing["scenarios"] if item["id"] == scenario_id
    )
    assert substation["best_score"] == 100
    assert substation["attempts"] == 2
    assert listing["solved_count"] == 1


def test_scenarios_are_scored_independently(client, seeded):
    for scenario_id in SCENARIOS_BY_ID:
        client.post(
            "/api/game/mission/validate",
            json={
                "scenario_id": scenario_id,
                "waypoints": _route(scenario_id),
                "user_id": "u_1",
            },
        )

    assert seeded.get(User, "u_1").xp == XP_PER_SCENARIO * 2
    listing = client.get("/api/game/mission", params={"user_id": "u_1"}).json()
    assert listing["solved_count"] == 2


@pytest.mark.parametrize(
    ("payload", "status"),
    [
        ({"scenario_id": "mission_not_exist", "waypoints": []}, 404),
        ({"waypoints": []}, 422),
        (
            {"scenario_id": "mission_substation", "waypoints": [{"x": 10}]},
            422,
        ),
        (
            {"scenario_id": "mission_substation", "waypoints": [{"x": 200, "y": 10}]},
            422,
        ),
        (
            {
                "scenario_id": "mission_substation",
                "waypoints": [{"x": 10, "y": 10}] * 31,
            },
            422,
        ),
        (
            {
                "scenario_id": "mission_substation",
                "waypoints": [],
                "user_id": "u_x",
            },
            404,
        ),
    ],
)
def test_invalid_validation_requests_are_rejected(client, seeded, payload, status):
    response = client.post("/api/game/mission/validate", json=payload)

    assert response.status_code == status


def test_unknown_user_cannot_list_scenarios(client, seeded):
    response = client.get("/api/game/mission", params={"user_id": "u_x"})

    assert response.status_code == 404


def test_segment_geometry_handles_crossing_and_touching():
    assert segments_intersect(Point(0, 0), Point(10, 10), Point(0, 10), Point(10, 0))
    assert segments_intersect(
        Point(0, 5), Point(10, 5), Point(8, 5), Point(12, 5)
    )
    assert not segments_intersect(
        Point(0, 0), Point(4, 4), Point(6, 0), Point(10, 4)
    )


def test_segment_hits_zone_for_inside_touching_and_clear_segments():
    zone = NoFlyZone("nf_test", "测试区", 10, 10, 20, 20)

    # 两端都在区内
    assert segment_hits_zone(Point(12, 12), Point(18, 18), zone)
    # 横穿矩形
    assert segment_hits_zone(Point(0, 20), Point(40, 20), zone)
    # 擦边（终点落在矩形角点）也算违规
    assert segment_hits_zone(Point(0, 10), Point(10, 10), zone)
    # 完全绕开
    assert not segment_hits_zone(Point(0, 5), Point(40, 5), zone)


def test_validation_is_deterministic_for_same_route():
    scenario = SCENARIOS_BY_ID["mission_substation"]
    route = list(scenario.reference_route)

    first = validate_route(scenario, route)
    second = validate_route(scenario, route)

    assert first == second
    assert first.passed is True
    assert first.violations == ()
