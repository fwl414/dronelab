import { API_BASE } from './base';
import { apiFetch } from './http';

/** 与后端 app/schemas/mission.py 保持同构 */
export interface MissionPoint {
  x: number;
  y: number;
}

export interface MissionPoi {
  id: string;
  name: string;
  x: number;
  y: number;
  hint: string;
}

export interface MissionZone {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MissionScenario {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  difficulty: number;
  width: number;
  height: number;
  home: MissionPoint;
  poiRadius: number;
  returnRadius: number;
  maxRange: number;
  passLine: number;
  pois: MissionPoi[];
  noFlyZones: MissionZone[];
  solved: boolean;
  bestScore: number;
  attempts: number;
}

export interface MissionOverview {
  scenarios: MissionScenario[];
  solvedCount: number;
  total: number;
  xpPerScenario: number;
  maxWaypoints: number;
}

export interface MissionViolation {
  code: string;
  message: string;
  segmentIndex: number | null;
  poiId: string | null;
}

export interface MissionValidateResult {
  scenarioId: string;
  pathLength: number;
  visitedPois: string[];
  missingPois: string[];
  violations: MissionViolation[];
  score: number;
  passed: boolean;
  firstPass: boolean;
  xpAwarded: number;
  bestScore: number;
  attempts: number;
  suggestions: string[];
  feedback: string;
}

interface ApiMissionScenario {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  difficulty: number;
  width: number;
  height: number;
  home: MissionPoint;
  poi_radius: number;
  return_radius: number;
  max_range: number;
  pass_line: number;
  pois: MissionPoi[];
  no_fly_zones: MissionZone[];
  solved: boolean;
  best_score: number;
  attempts: number;
}

interface ApiMissionOverview {
  scenarios: ApiMissionScenario[];
  solved_count: number;
  total: number;
  xp_per_scenario: number;
  max_waypoints: number;
}

interface ApiMissionValidateResult {
  scenario_id: string;
  path_length: number;
  visited_pois: string[];
  missing_pois: string[];
  violations: {
    code: string;
    message: string;
    segment_index: number | null;
    poi_id: string | null;
  }[];
  score: number;
  passed: boolean;
  first_pass: boolean;
  xp_awarded: number;
  best_score: number;
  attempts: number;
  suggestions: string[];
  feedback: string;
}

const parseScenario = (data: ApiMissionScenario): MissionScenario => ({
  id: data.id,
  title: data.title,
  subtitle: data.subtitle,
  description: data.description,
  difficulty: data.difficulty,
  width: data.width,
  height: data.height,
  home: data.home,
  poiRadius: data.poi_radius,
  returnRadius: data.return_radius,
  maxRange: data.max_range,
  passLine: data.pass_line,
  pois: data.pois,
  noFlyZones: data.no_fly_zones,
  solved: data.solved,
  bestScore: data.best_score,
  attempts: data.attempts,
});

export async function fetchMission(userId?: string | null): Promise<MissionOverview> {
  const query = userId ? `?user_id=${encodeURIComponent(userId)}` : '';
  const response = await apiFetch(`${API_BASE}/api/game/mission${query}`);
  if (!response.ok) throw new Error(`GET /api/game/mission failed: ${response.status}`);
  const data = (await response.json()) as ApiMissionOverview;
  return {
    scenarios: data.scenarios.map(parseScenario),
    solvedCount: data.solved_count,
    total: data.total,
    xpPerScenario: data.xp_per_scenario,
    maxWaypoints: data.max_waypoints,
  };
}

export async function validateMission(
  scenarioId: string,
  waypoints: MissionPoint[],
  userId?: string | null,
): Promise<MissionValidateResult> {
  const response = await apiFetch(`${API_BASE}/api/game/mission/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      scenario_id: scenarioId,
      waypoints,
      user_id: userId ?? null,
    }),
  });
  if (!response.ok) {
    throw new Error(`POST /api/game/mission/validate failed: ${response.status}`);
  }
  const data = (await response.json()) as ApiMissionValidateResult;
  return {
    scenarioId: data.scenario_id,
    pathLength: data.path_length,
    visitedPois: data.visited_pois,
    missingPois: data.missing_pois,
    violations: data.violations.map((violation) => ({
      code: violation.code,
      message: violation.message,
      segmentIndex: violation.segment_index,
      poiId: violation.poi_id,
    })),
    score: data.score,
    passed: data.passed,
    firstPass: data.first_pass,
    xpAwarded: data.xp_awarded,
    bestScore: data.best_score,
    attempts: data.attempts,
    suggestions: data.suggestions,
    feedback: data.feedback,
  };
}
