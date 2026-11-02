import { API_BASE } from './base';
import { apiFetch } from './http';

/** 与后端 app/schemas/wiring.py 保持同构 */
export interface WiringPort {
  id: string;
  label: string;
  /** 沙盘画布坐标，取值 0–100（百分比） */
  x: number;
  y: number;
}

export interface WiringTask {
  id: string;
  title: string;
  scenario: string;
  hint: string;
  leftLabel: string;
  rightLabel: string;
  leftPorts: WiringPort[];
  rightPorts: WiringPort[];
  /** 设计要求保持悬空的引脚，不参与任何正确连线 */
  floatingPorts: WiringPort[];
  /** 已接对的对子（无序），刷新后由后端按黑匣子还原 */
  connectedPairs: string[][];
  completed: boolean;
  totalPairs: number;
}

export interface WiringResult {
  taskId: string;
  correct: boolean;
  feedback: string;
  xpAwarded: number;
  taskCompleted: boolean;
  connectedPairs: string[][];
  totalPairs: number;
}

interface ApiWiringTask {
  id: string;
  title: string;
  scenario: string;
  hint: string;
  left_label: string;
  right_label: string;
  left_ports: WiringPort[];
  right_ports: WiringPort[];
  floating_ports: WiringPort[];
  connected_pairs: string[][];
  completed: boolean;
  total_pairs: number;
}

interface ApiWiringResult {
  task_id: string;
  correct: boolean;
  feedback: string;
  xp_awarded: number;
  task_completed: boolean;
  connected_pairs: string[][];
  total_pairs: number;
}

const parseTask = (task: ApiWiringTask): WiringTask => ({
  id: task.id,
  title: task.title,
  scenario: task.scenario,
  hint: task.hint,
  leftLabel: task.left_label,
  rightLabel: task.right_label,
  leftPorts: task.left_ports,
  rightPorts: task.right_ports,
  floatingPorts: task.floating_ports,
  connectedPairs: task.connected_pairs,
  completed: task.completed,
  totalPairs: task.total_pairs,
});

export async function fetchWiringTasks(userId?: string | null): Promise<WiringTask[]> {
  const query = userId ? `?user_id=${encodeURIComponent(userId)}` : '';
  const response = await apiFetch(`${API_BASE}/api/game/wiring/tasks${query}`);
  if (!response.ok) throw new Error(`GET /api/game/wiring/tasks failed: ${response.status}`);
  const tasks = (await response.json()) as ApiWiringTask[];
  return tasks.map(parseTask);
}

export async function validateWiring(input: {
  taskId: string;
  startPort: string;
  endPort: string;
  userId?: string | null;
}): Promise<WiringResult> {
  const response = await apiFetch(`${API_BASE}/api/game/validate-wiring`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      task_id: input.taskId,
      start_port: input.startPort,
      end_port: input.endPort,
      user_id: input.userId ?? null,
    }),
  });
  if (!response.ok) throw new Error(`POST /api/game/validate-wiring failed: ${response.status}`);
  const result = (await response.json()) as ApiWiringResult;
  return {
    taskId: result.task_id,
    correct: result.correct,
    feedback: result.feedback,
    xpAwarded: result.xp_awarded,
    taskCompleted: result.task_completed,
    connectedPairs: result.connected_pairs,
    totalPairs: result.total_pairs,
  };
}

/* ------------------------------ Mock 终端 ------------------------------ */

export interface TerminalTask {
  id: string;
  title: string;
  hint: string;
  solved: boolean;
}

export interface TerminalStatus {
  hostname: string;
  user: string;
  cwd: string;
  intro: string;
  tasks: TerminalTask[];
  completed: number;
  totalTasks: number;
}

export interface TerminalRunResult {
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  cwd: string;
  solvedTaskIds: string[];
  newlySolvedTaskIds: string[];
  xpAwarded: number;
  bonusAwarded: boolean;
  completed: number;
  totalTasks: number;
}

interface ApiTerminalStatus {
  hostname: string;
  user: string;
  cwd: string;
  intro: string;
  tasks: TerminalTask[];
  completed: number;
  total_tasks: number;
}

interface ApiTerminalRunResult {
  command: string;
  stdout: string;
  stderr: string;
  exit_code: number;
  cwd: string;
  solved_task_ids: string[];
  newly_solved_task_ids: string[];
  xp_awarded: number;
  bonus_awarded: boolean;
  completed: number;
  total_tasks: number;
}

const parseTerminalStatus = (data: ApiTerminalStatus): TerminalStatus => ({
  hostname: data.hostname,
  user: data.user,
  cwd: data.cwd,
  intro: data.intro,
  tasks: data.tasks,
  completed: data.completed,
  totalTasks: data.total_tasks,
});

const parseTerminalRun = (data: ApiTerminalRunResult): TerminalRunResult => ({
  command: data.command,
  stdout: data.stdout,
  stderr: data.stderr,
  exitCode: data.exit_code,
  cwd: data.cwd,
  solvedTaskIds: data.solved_task_ids,
  newlySolvedTaskIds: data.newly_solved_task_ids,
  xpAwarded: data.xp_awarded,
  bonusAwarded: data.bonus_awarded,
  completed: data.completed,
  totalTasks: data.total_tasks,
});

export async function fetchTerminalStatus(userId?: string | null): Promise<TerminalStatus> {
  const query = userId ? `?user_id=${encodeURIComponent(userId)}` : '';
  const response = await apiFetch(`${API_BASE}/api/game/terminal${query}`);
  if (!response.ok) throw new Error(`GET /api/game/terminal failed: ${response.status}`);
  return parseTerminalStatus((await response.json()) as ApiTerminalStatus);
}

export async function runTerminalCommand(
  command: string,
  userId?: string | null,
): Promise<TerminalRunResult> {
  const response = await apiFetch(`${API_BASE}/api/game/terminal/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ command, user_id: userId ?? null }),
  });
  if (!response.ok) throw new Error(`POST /api/game/terminal/run failed: ${response.status}`);
  return parseTerminalRun((await response.json()) as ApiTerminalRunResult);
}

/* ------------------------------- Boss 战 ------------------------------- */

export interface BossProfile {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  passLine: number;
  xpPerCorrect: number;
  clearBonusXp: number;
}

export interface BossQuestion {
  quizId: string;
  nodeId: string;
  nodeTitle: string;
  category: string;
  categoryLabel: string;
  difficulty: number;
  question: string;
  options: string[];
}

export interface BossState {
  defeated: boolean;
  attempts: number;
  bestScore: number;
  clearedAt: string | null;
}

export interface BossOverview {
  boss: BossProfile;
  questions: BossQuestion[];
  state: BossState;
  available: boolean;
  message: string | null;
}

export interface BossQuestionResult {
  quizId: string;
  question: string;
  selectedIndex: number;
  answerIndex: number;
  correct: boolean;
  explanation: string | null;
}

export interface BossAttemptResult {
  bossId: string;
  score: number;
  correctCount: number;
  total: number;
  passLine: number;
  passed: boolean;
  firstClear: boolean;
  defeated: boolean;
  bestScore: number;
  xpAwarded: number;
  bonusXp: number;
  details: BossQuestionResult[];
  feedback: string;
}

interface ApiBossOverview {
  boss: {
    id: string;
    name: string;
    subtitle: string;
    description: string;
    pass_line: number;
    xp_per_correct: number;
    clear_bonus_xp: number;
  };
  questions: {
    quiz_id: string;
    node_id: string;
    node_title: string;
    category: string;
    category_label: string;
    difficulty: number;
    question: string;
    options: string[];
  }[];
  state: {
    defeated: boolean;
    attempts: number;
    best_score: number;
    cleared_at: string | null;
  };
  available: boolean;
  message: string | null;
}

interface ApiBossAttemptResult {
  boss_id: string;
  score: number;
  correct_count: number;
  total: number;
  pass_line: number;
  passed: boolean;
  first_clear: boolean;
  defeated: boolean;
  best_score: number;
  xp_awarded: number;
  bonus_xp: number;
  details: {
    quiz_id: string;
    question: string;
    selected_index: number;
    answer_index: number;
    correct: boolean;
    explanation: string | null;
  }[];
  feedback: string;
}

export async function fetchBoss(userId?: string | null): Promise<BossOverview> {
  const query = userId ? `?user_id=${encodeURIComponent(userId)}` : '';
  const response = await apiFetch(`${API_BASE}/api/game/boss${query}`);
  if (!response.ok) throw new Error(`GET /api/game/boss failed: ${response.status}`);
  const data = (await response.json()) as ApiBossOverview;
  return {
    boss: {
      id: data.boss.id,
      name: data.boss.name,
      subtitle: data.boss.subtitle,
      description: data.boss.description,
      passLine: data.boss.pass_line,
      xpPerCorrect: data.boss.xp_per_correct,
      clearBonusXp: data.boss.clear_bonus_xp,
    },
    questions: data.questions.map((question) => ({
      quizId: question.quiz_id,
      nodeId: question.node_id,
      nodeTitle: question.node_title,
      category: question.category,
      categoryLabel: question.category_label,
      difficulty: question.difficulty,
      question: question.question,
      options: question.options,
    })),
    state: {
      defeated: data.state.defeated,
      attempts: data.state.attempts,
      bestScore: data.state.best_score,
      clearedAt: data.state.cleared_at,
    },
    available: data.available,
    message: data.message,
  };
}

export async function submitBossAttempt(
  userId: string,
  answers: { quizId: string; selectedIndex: number }[],
  bossId = 'boss_link_master',
): Promise<BossAttemptResult> {
  const response = await apiFetch(`${API_BASE}/api/game/boss/attempt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      user_id: userId,
      boss_id: bossId,
      answers: answers.map((answer) => ({
        quiz_id: answer.quizId,
        selected_index: answer.selectedIndex,
      })),
    }),
  });
  if (!response.ok) throw new Error(`POST /api/game/boss/attempt failed: ${response.status}`);
  const data = (await response.json()) as ApiBossAttemptResult;
  return {
    bossId: data.boss_id,
    score: data.score,
    correctCount: data.correct_count,
    total: data.total,
    passLine: data.pass_line,
    passed: data.passed,
    firstClear: data.first_clear,
    defeated: data.defeated,
    bestScore: data.best_score,
    xpAwarded: data.xp_awarded,
    bonusXp: data.bonus_xp,
    details: data.details.map((detail) => ({
      quizId: detail.quiz_id,
      question: detail.question,
      selectedIndex: detail.selected_index,
      answerIndex: detail.answer_index,
      correct: detail.correct,
      explanation: detail.explanation,
    })),
    feedback: data.feedback,
  };
}

/* -------------------------------- 徽章 -------------------------------- */

export interface Badge {
  code: string;
  name: string;
  description: string;
  requirement: string;
  icon: string;
  target: number;
  progress: number;
  earned: boolean;
}

export interface BadgeList {
  badges: Badge[];
  earnedCount: number;
  total: number;
}

interface ApiBadgeList {
  badges: Badge[];
  earned_count: number;
  total: number;
}

export async function fetchBadges(userId: string): Promise<BadgeList> {
  const query = `?user_id=${encodeURIComponent(userId)}`;
  const response = await apiFetch(`${API_BASE}/api/game/badges${query}`);
  if (!response.ok) throw new Error(`GET /api/game/badges failed: ${response.status}`);
  const data = (await response.json()) as ApiBadgeList;
  return { badges: data.badges, earnedCount: data.earned_count, total: data.total };
}

/* ------------------------------- 疑难解析 ------------------------------ */

export interface BugCheck {
  id: string;
  label: string;
  /** 未执行过检查时为 null，避免在场景列表里提前泄露线索 */
  output: string | null;
  clue: boolean;
}

export interface BugCause {
  id: string;
  label: string;
}

export interface BugScenario {
  id: string;
  title: string;
  category: string;
  categoryLabel: string;
  difficulty: number;
  symptom: string;
  hint: string;
  checks: BugCheck[];
  causes: BugCause[];
  solved: boolean;
}

export interface BugcatcherOverview {
  scenarios: BugScenario[];
  solvedCount: number;
  total: number;
  xpPerScenario: number;
}

export interface BugCheckResult {
  scenarioId: string;
  checkId: string;
  label: string;
  output: string;
  clue: boolean;
}

export interface BugDiagnoseResult {
  scenarioId: string;
  causeId: string;
  correct: boolean;
  answerCauseId: string;
  answerLabel: string;
  explanation: string;
  fix: string;
  xpAwarded: number;
  firstSolved: boolean;
  solved: boolean;
  attempts: number;
}

interface ApiBugcatcherOverview {
  scenarios: {
    id: string;
    title: string;
    category: string;
    category_label: string;
    difficulty: number;
    symptom: string;
    hint: string;
    checks: BugCheck[];
    causes: BugCause[];
    solved: boolean;
  }[];
  solved_count: number;
  total: number;
  xp_per_scenario: number;
}

interface ApiBugCheckResult {
  scenario_id: string;
  check_id: string;
  label: string;
  output: string;
  clue: boolean;
}

interface ApiBugDiagnoseResult {
  scenario_id: string;
  cause_id: string;
  correct: boolean;
  answer_cause_id: string;
  answer_label: string;
  explanation: string;
  fix: string;
  xp_awarded: number;
  first_solved: boolean;
  solved: boolean;
  attempts: number;
}

export async function fetchBugScenarios(userId?: string | null): Promise<BugcatcherOverview> {
  const query = userId ? `?user_id=${encodeURIComponent(userId)}` : '';
  const response = await apiFetch(`${API_BASE}/api/game/bugcatcher${query}`);
  if (!response.ok) throw new Error(`GET /api/game/bugcatcher failed: ${response.status}`);
  const data = (await response.json()) as ApiBugcatcherOverview;
  return {
    scenarios: data.scenarios.map((scenario) => ({
      id: scenario.id,
      title: scenario.title,
      category: scenario.category,
      categoryLabel: scenario.category_label,
      difficulty: scenario.difficulty,
      symptom: scenario.symptom,
      hint: scenario.hint,
      checks: scenario.checks,
      causes: scenario.causes,
      solved: scenario.solved,
    })),
    solvedCount: data.solved_count,
    total: data.total,
    xpPerScenario: data.xp_per_scenario,
  };
}

export async function runBugCheck(
  scenarioId: string,
  checkId: string,
  userId?: string | null,
): Promise<BugCheckResult> {
  const response = await apiFetch(`${API_BASE}/api/game/bugcatcher/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenario_id: scenarioId, check_id: checkId, user_id: userId ?? null }),
  });
  if (!response.ok) throw new Error(`POST /api/game/bugcatcher/check failed: ${response.status}`);
  const data = (await response.json()) as ApiBugCheckResult;
  return {
    scenarioId: data.scenario_id,
    checkId: data.check_id,
    label: data.label,
    output: data.output,
    clue: data.clue,
  };
}

export async function submitBugDiagnosis(
  scenarioId: string,
  causeId: string,
  userId: string,
): Promise<BugDiagnoseResult> {
  const response = await apiFetch(`${API_BASE}/api/game/bugcatcher/diagnose`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenario_id: scenarioId, cause_id: causeId, user_id: userId }),
  });
  if (!response.ok) throw new Error(`POST /api/game/bugcatcher/diagnose failed: ${response.status}`);
  const data = (await response.json()) as ApiBugDiagnoseResult;
  return {
    scenarioId: data.scenario_id,
    causeId: data.cause_id,
    correct: data.correct,
    answerCauseId: data.answer_cause_id,
    answerLabel: data.answer_label,
    explanation: data.explanation,
    fix: data.fix,
    xpAwarded: data.xp_awarded,
    firstSolved: data.first_solved,
    solved: data.solved,
    attempts: data.attempts,
  };
}
