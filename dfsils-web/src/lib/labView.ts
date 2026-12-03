import { PRINCIPLES } from '../data/labPrinciples';
import { EXPLODE_LEVEL_MAX } from '../data/labLayers';
import { findPart } from '../data/labParts';

/**
 * 3D 实验室的会话内视图快照。
 * 离开 /lab（例如去 PID 实验台）时存进 sessionStorage，回来时恢复
 * 拆解层位、选中的部件、机位和每门课上次调到的参数。
 */

export const LAB_VIEW_KEY = 'dfsils.lab-view.v1';

/** 预设视角标签：和 Lab 里的 VIEWS 一致，未知值一律丢弃 */
const VIEW_LABELS = new Set(['等轴', '前视', '侧视', '俯视']);

export interface LabViewSnapshot {
  version: 1;
  /** 拆解层位：0 完整装配，12 全部展开 */
  explodeLevel: number;
  partId: string | null;
  position: [number, number, number];
  target: [number, number, number];
  view: string | null;
  folded: boolean;
  autoRotate: boolean;
  /** 每门原理课上次的参数值，返回后再次进课沿用 */
  courseValues: Record<string, number>;
}

const isVec3 = (value: unknown): value is [number, number, number] =>
  Array.isArray(value) &&
  value.length === 3 &&
  value.every((item) => typeof item === 'number' && Number.isFinite(item) && Math.abs(item) <= 40);

/** 课程参数只接受该课滑条范围内的有限数，越界的旧值直接丢掉 */
const sanitizeCourseValues = (value: unknown): Record<string, number> => {
  if (!value || typeof value !== 'object') return {};
  const result: Record<string, number> = {};
  for (const principle of PRINCIPLES) {
    const slider = principle.slider;
    if (!slider) continue;
    const raw = (value as Record<string, unknown>)[principle.id];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
    result[principle.id] = Math.min(slider.max, Math.max(slider.min, raw));
  }
  return result;
};

export function saveLabView(snapshot: LabViewSnapshot): void {
  try {
    window.sessionStorage.setItem(LAB_VIEW_KEY, JSON.stringify(snapshot));
  } catch {
    // 存不下时只影响跨页恢复，不影响当前浏览
  }
}

export function clearLabView(): void {
  try {
    window.sessionStorage.removeItem(LAB_VIEW_KEY);
  } catch {
    // 忽略
  }
}

/** 读取并校验快照：坐标有限、部件与课程 ID 合法，非法字段退回默认值 */
export function loadLabView(): LabViewSnapshot | null {
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(LAB_VIEW_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const data = parsed as Partial<LabViewSnapshot> & { exploded?: unknown };
  if (data.version !== 1 || !isVec3(data.position) || !isVec3(data.target)) return null;

  // 旧版快照只记了布尔拆解状态：true 视为全部展开
  const rawLevel =
    typeof data.explodeLevel === 'number' && Number.isFinite(data.explodeLevel)
      ? Math.round(data.explodeLevel)
      : data.exploded === true
        ? EXPLODE_LEVEL_MAX
        : 0;

  return {
    version: 1,
    explodeLevel: Math.min(EXPLODE_LEVEL_MAX, Math.max(0, rawLevel)),
    partId: typeof data.partId === 'string' && findPart(data.partId) ? data.partId : null,
    position: data.position,
    target: data.target,
    view: typeof data.view === 'string' && VIEW_LABELS.has(data.view) ? data.view : null,
    folded: data.folded === true,
    autoRotate: data.autoRotate === true,
    courseValues: sanitizeCourseValues(data.courseValues),
  };
}
