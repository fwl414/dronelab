import { API_BASE } from './base';
import { apiFetch } from './http';

/** 与后端 app/schemas/pid_lab.py 保持同构 */
export interface PidGains {
  kp: number;
  ki: number;
  kd: number;
}

export interface PidRange {
  minimum: number;
  maximum: number;
  step: number;
  default: number;
}

export interface PidThresholds {
  passLine: number;
  maxOvershoot: number;
  targetRise: number;
  targetSettle: number;
  maxSteadyError: number;
}

export interface PidScenario {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  difficulty: number;
  unit: string;
  target: number;
  targetLabel: string;
  duration: number;
  actuatorLimit: number;
  kp: PidRange;
  ki: PidRange;
  kd: PidRange;
  thresholds: PidThresholds;
  solved: boolean;
  bestScore: number;
  attempts: number;
}

export interface PidLabOverview {
  scenarios: PidScenario[];
  solvedCount: number;
  total: number;
  xpPerScenario: number;
}

export interface PidSample {
  t: number;
  output: number;
  control: number;
}

export interface PidMetrics {
  overshoot: number | null;
  riseTime: number | null;
  settlingTime: number | null;
  steadyStateError: number | null;
  saturation: number | null;
  finalValue: number | null;
  peak: number | null;
  stable: boolean;
}

/** 扰动：在指定时刻给被控对象一个速度冲量 */
export interface PidDisturbance {
  time: number;
  magnitude: number;
}

export interface PidSimulateResult {
  scenarioId: string;
  unit: string;
  target: number;
  targetLabel: string;
  gains: PidGains;
  metrics: PidMetrics;
  samples: PidSample[];
  score: number;
  passed: boolean;
  firstPass: boolean;
  xpAwarded: number;
  bestScore: number;
  attempts: number;
  suggestions: string[];
  feedback: string;
}

interface ApiPidScenario {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  difficulty: number;
  unit: string;
  target: number;
  target_label: string;
  duration: number;
  actuator_limit: number;
  kp: PidRange;
  ki: PidRange;
  kd: PidRange;
  thresholds: {
    pass_line: number;
    max_overshoot: number;
    target_rise: number;
    target_settle: number;
    max_steady_error: number;
  };
  solved: boolean;
  best_score: number;
  attempts: number;
}

interface ApiPidLabOverview {
  scenarios: ApiPidScenario[];
  solved_count: number;
  total: number;
  xp_per_scenario: number;
}

interface ApiPidSimulateResult {
  scenario_id: string;
  unit: string;
  target: number;
  target_label: string;
  gains: PidGains;
  metrics: {
    overshoot: number | null;
    rise_time: number | null;
    settling_time: number | null;
    steady_state_error: number | null;
    saturation: number | null;
    final_value: number | null;
    peak: number | null;
    stable: boolean;
  };
  samples: PidSample[];
  score: number;
  passed: boolean;
  first_pass: boolean;
  xp_awarded: number;
  best_score: number;
  attempts: number;
  suggestions: string[];
  feedback: string;
}

const parseScenario = (data: ApiPidScenario): PidScenario => ({
  id: data.id,
  title: data.title,
  subtitle: data.subtitle,
  description: data.description,
  difficulty: data.difficulty,
  unit: data.unit,
  target: data.target,
  targetLabel: data.target_label,
  duration: data.duration,
  actuatorLimit: data.actuator_limit,
  kp: data.kp,
  ki: data.ki,
  kd: data.kd,
  thresholds: {
    passLine: data.thresholds.pass_line,
    maxOvershoot: data.thresholds.max_overshoot,
    targetRise: data.thresholds.target_rise,
    targetSettle: data.thresholds.target_settle,
    maxSteadyError: data.thresholds.max_steady_error,
  },
  solved: data.solved,
  bestScore: data.best_score,
  attempts: data.attempts,
});

export async function fetchPidLab(userId?: string | null): Promise<PidLabOverview> {
  const query = userId ? `?user_id=${encodeURIComponent(userId)}` : '';
  const response = await apiFetch(`${API_BASE}/api/game/pidlab${query}`);
  if (!response.ok) throw new Error(`GET /api/game/pidlab failed: ${response.status}`);
  const data = (await response.json()) as ApiPidLabOverview;
  return {
    scenarios: data.scenarios.map(parseScenario),
    solvedCount: data.solved_count,
    total: data.total,
    xpPerScenario: data.xp_per_scenario,
  };
}

export async function simulatePid(
  scenarioId: string,
  gains: PidGains,
  userId?: string | null,
  disturbance?: PidDisturbance | null,
): Promise<PidSimulateResult> {
  const response = await apiFetch(`${API_BASE}/api/game/pidlab/simulate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      scenario_id: scenarioId,
      kp: gains.kp,
      ki: gains.ki,
      kd: gains.kd,
      disturbance_time: disturbance?.time ?? null,
      disturbance_magnitude: disturbance?.magnitude ?? null,
      user_id: userId ?? null,
    }),
  });
  if (!response.ok) throw new Error(`POST /api/game/pidlab/simulate failed: ${response.status}`);
  const data = (await response.json()) as ApiPidSimulateResult;
  return {
    scenarioId: data.scenario_id,
    unit: data.unit,
    target: data.target,
    targetLabel: data.target_label,
    gains: data.gains,
    metrics: {
      overshoot: data.metrics.overshoot,
      riseTime: data.metrics.rise_time,
      settlingTime: data.metrics.settling_time,
      steadyStateError: data.metrics.steady_state_error,
      saturation: data.metrics.saturation,
      finalValue: data.metrics.final_value,
      peak: data.metrics.peak,
      stable: data.metrics.stable,
    },
    samples: data.samples,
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
