/**
 * 创作工坊本地草稿：一期只做单机 UGC 编辑，不上传、不发布、不联机。
 * 所有草稿保存在当前浏览器的 localStorage，支持 JSON 备份与迁移。
 */

export const WORKSHOP_STORAGE_KEY = 'dfsils.workshop.drafts.v1';
export const MAX_DRAFTS = 20;
export const OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;

export interface WorkshopDraft {
  id: string;
  title: string;
  scenario: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  /** 可选：关联的知识库节点 key，便于把自制题挂到课程内容上 */
  nodeKey?: string | null;
  updatedAt: string;
}

const nowIso = () => new Date().toISOString();

const newId = () =>
  `draft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/** 新建一份空白草稿，默认四个选项 */
export function newDraft(): WorkshopDraft {
  return {
    id: newId(),
    title: '未命名草稿',
    scenario: '',
    question: '',
    options: ['', '', '', ''],
    correctIndex: 0,
    explanation: '',
    nodeKey: null,
    updatedAt: nowIso(),
  };
}

/** 校验草稿完整性，返回待修正项；空数组表示可预览/可导出 */
export function validateDraft(draft: WorkshopDraft): string[] {
  const errors: string[] = [];
  if (!draft.title.trim()) errors.push('标题不能为空');
  if (!draft.question.trim()) errors.push('题干不能为空');

  draft.options.forEach((option, index) => {
    if (!option.trim()) errors.push(`选项 ${OPTION_LABELS[index]} 不能为空`);
  });
  if (draft.correctIndex < 0 || draft.correctIndex >= draft.options.length) {
    errors.push('正确答案超出选项范围');
  } else if (!draft.options[draft.correctIndex]?.trim()) {
    errors.push(`正确答案指向的选项 ${OPTION_LABELS[draft.correctIndex]} 还是空的`);
  }
  return errors;
}

const normalizeDraft = (raw: unknown): WorkshopDraft | null => {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === 'string' ? item.id.trim() : '';
  if (!id) return null;

  const options = Array.isArray(item.options)
    ? item.options.map((option) => (typeof option === 'string' ? option : ''))
    : [];
  while (options.length < 4) options.push('');
  const correctIndex =
    typeof item.correctIndex === 'number' && Number.isInteger(item.correctIndex)
      ? item.correctIndex
      : 0;

  return {
    id,
    title: typeof item.title === 'string' ? item.title : '未命名草稿',
    scenario: typeof item.scenario === 'string' ? item.scenario : '',
    question: typeof item.question === 'string' ? item.question : '',
    options: options.slice(0, 4),
    correctIndex: Math.min(Math.max(correctIndex, 0), 3),
    explanation: typeof item.explanation === 'string' ? item.explanation : '',
    nodeKey: typeof item.nodeKey === 'string' && item.nodeKey.trim() ? item.nodeKey.trim() : null,
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : nowIso(),
  };
};

/** 读取本地草稿；数据损坏时返回空数组，不阻塞页面 */
export function loadDrafts(): WorkshopDraft[] {
  try {
    const raw = localStorage.getItem(WORKSHOP_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeDraft)
      .filter((draft): draft is WorkshopDraft => draft !== null)
      .slice(0, MAX_DRAFTS);
  } catch (error) {
    console.warn('本地草稿读取失败，按空列表处理', error);
    return [];
  }
}

/** 写入本地草稿；返回是否成功，失败通常来自存储空间不足或被禁用 */
export function saveDrafts(drafts: WorkshopDraft[]): boolean {
  try {
    localStorage.setItem(WORKSHOP_STORAGE_KEY, JSON.stringify(drafts));
    return true;
  } catch (error) {
    console.warn('本地草稿写入失败', error);
    return false;
  }
}

export function serializeDrafts(drafts: WorkshopDraft[]): string {
  return JSON.stringify({ version: 1, drafts }, null, 2);
}

/** 解析导入的 JSON（支持 {version, drafts} 或直接数组） */
export function parseDraftBundle(json: string): WorkshopDraft[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('JSON 解析失败，请检查括号与逗号是否完整。');
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { drafts?: unknown }).drafts)
      ? (parsed as { drafts: unknown[] }).drafts
      : null;
  if (!rawList) {
    throw new Error('未找到草稿数据，应为数组或 { drafts: [...] } 结构。');
  }

  const drafts = rawList
    .map(normalizeDraft)
    .filter((draft): draft is WorkshopDraft => draft !== null);
  if (drafts.length === 0) {
    throw new Error('JSON 中没有可导入的草稿。');
  }
  return drafts;
}

/** 按 id 合并：同 id 以导入版本为准，其余保留；结果受上限约束 */
export function mergeDrafts(
  current: WorkshopDraft[],
  incoming: WorkshopDraft[],
): { drafts: WorkshopDraft[]; added: number; updated: number } {
  const indexById = new Map(current.map((draft, index) => [draft.id, index]));
  const merged = [...current];
  let added = 0;
  let updated = 0;

  incoming.forEach((draft) => {
    const existing = indexById.get(draft.id);
    if (existing === undefined) {
      merged.push(draft);
      added += 1;
    } else {
      merged[existing] = draft;
      updated += 1;
    }
  });

  return { drafts: merged.slice(0, MAX_DRAFTS), added, updated };
}
