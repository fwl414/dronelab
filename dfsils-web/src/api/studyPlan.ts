import { API_BASE } from './base';
import { apiFetch } from './http';

/** 任务类型：每周目标 / 实践 / 验收 */
export type StudyTaskKind = 'GOAL' | 'PRACTICE' | 'ACCEPTANCE';

export interface StudyTask {
  id: string;
  kind: StudyTaskKind;
  text: string;
  done: boolean;
  /** 关联的知识点；有值时计划页提供「去学习」入口 */
  nodeId?: string | null;
}

export interface StudyWeek {
  week: number;
  title: string;
  deliverable: string;
  note?: string | null;
  tasks: StudyTask[];
  completed: number;
  total: number;
  done: boolean;
}

export interface StudyDay {
  id: string;
  day: string;
  concept: string;
  practice: string;
  review: string;
  done: boolean;
}

export interface StudyBasic {
  id: string;
  text: string;
  done: boolean;
}

export interface StudyMaterial {
  topic: string;
  name: string;
  url: string;
  usage: string;
}

export interface StudyPlan {
  title: string;
  subtitle: string;
  totalWeeks: number;
  xpPerTask: number;
  completed: number;
  total: number;
  percent: number;
  weeks: StudyWeek[];
  daily: StudyDay[];
  dailyTerms: string[];
  basics: StudyBasic[];
  materials: StudyMaterial[];
  boundaries: string[];
  deferred: string[];
}

export interface StudyTaskToggleResult {
  taskId: string;
  completed: boolean;
  completedCount: number;
  total: number;
  percent: number;
  xpAwarded: number;
  userXp: number;
}

interface ApiStudyTask {
  id: string;
  kind: StudyTaskKind;
  text: string;
  done: boolean;
  node_id?: string | null;
}

interface ApiStudyWeek {
  week: number;
  title: string;
  deliverable: string;
  note?: string | null;
  tasks: ApiStudyTask[];
  completed: number;
  total: number;
  done: boolean;
}

interface ApiStudyDay {
  id: string;
  day: string;
  concept: string;
  practice: string;
  review: string;
  done: boolean;
}

interface ApiStudyBasic {
  id: string;
  text: string;
  done: boolean;
}

interface ApiStudyMaterial {
  topic: string;
  name: string;
  url: string;
  usage: string;
}

interface ApiStudyPlan {
  title: string;
  subtitle: string;
  total_weeks: number;
  xp_per_task: number;
  completed: number;
  total: number;
  percent: number;
  weeks: ApiStudyWeek[];
  daily: ApiStudyDay[];
  daily_terms: string[];
  basics: ApiStudyBasic[];
  materials: ApiStudyMaterial[];
  boundaries: string[];
  deferred: string[];
}

interface ApiStudyTaskToggleResult {
  task_id: string;
  completed: boolean;
  completed_count: number;
  total: number;
  percent: number;
  xp_awarded: number;
  user_xp: number;
}

export async function fetchStudyPlan(userId?: string | null): Promise<StudyPlan> {
  const params = userId ? `?${new URLSearchParams({ user_id: userId }).toString()}` : '';
  const response = await apiFetch(`${API_BASE}/api/study-plan${params}`);
  if (!response.ok) throw new Error(`GET /api/study-plan failed: ${response.status}`);
  const data = (await response.json()) as ApiStudyPlan;
  return {
    title: data.title,
    subtitle: data.subtitle,
    totalWeeks: data.total_weeks,
    xpPerTask: data.xp_per_task,
    completed: data.completed,
    total: data.total,
    percent: data.percent,
    weeks: data.weeks.map((week) => ({
      week: week.week,
      title: week.title,
      deliverable: week.deliverable,
      note: week.note ?? undefined,
      tasks: week.tasks.map((task) => ({
        id: task.id,
        kind: task.kind,
        text: task.text,
        done: task.done,
        nodeId: task.node_id ?? undefined,
      })),
      completed: week.completed,
      total: week.total,
      done: week.done,
    })),
    daily: data.daily.map((item) => ({
      id: item.id,
      day: item.day,
      concept: item.concept,
      practice: item.practice,
      review: item.review,
      done: item.done,
    })),
    dailyTerms: data.daily_terms,
    basics: data.basics.map((item) => ({ id: item.id, text: item.text, done: item.done })),
    materials: data.materials.map((item) => ({
      topic: item.topic,
      name: item.name,
      url: item.url,
      usage: item.usage,
    })),
    boundaries: data.boundaries,
    deferred: data.deferred,
  };
}

export async function toggleStudyTask(
  userId: string,
  taskId: string,
  completed: boolean,
): Promise<StudyTaskToggleResult> {
  const response = await apiFetch(`${API_BASE}/api/study-plan/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId, task_id: taskId, completed }),
  });
  if (!response.ok) {
    throw new Error(`POST /api/study-plan/tasks failed: ${response.status}`);
  }
  const data = (await response.json()) as ApiStudyTaskToggleResult;
  return {
    taskId: data.task_id,
    completed: data.completed,
    completedCount: data.completed_count,
    total: data.total,
    percent: data.percent,
    xpAwarded: data.xp_awarded,
    userXp: data.user_xp,
  };
}
