import { create } from 'zustand';
import { fetchProgress, type ProgressNode } from '../api/review';
import { mockKnowledge } from '../data/mockKnowledge';
import { applyTheme, loadTheme, saveTheme, type Theme } from '../lib/theme';
import type { KnowledgeNode } from '../types';

// 每一级所需的 XP 经验值
export const XP_PER_LEVEL = 100;

/** 装配台落本地：后端离线或刷新页面时，已装部件不会丢 */
const ASSEMBLY_KEY = 'dfsils.assembly.v1';

const loadAssembly = (): string[] => {
  try {
    const raw = window.localStorage.getItem(ASSEMBLY_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
};

const saveAssembly = (ids: string[]) => {
  try {
    window.localStorage.setItem(ASSEMBLY_KEY, JSON.stringify(ids));
  } catch {
    // 无痕模式或配额不足时忽略，装配台仍可正常使用
  }
};

type KnowledgeSource = 'mock' | 'api';
export type SyncStatus = 'idle' | 'loading' | 'ready' | 'partial' | 'offline';

interface AppState {
  /** 当前选中的 3D 部件 ID；null 表示信息抽屉关闭 */
  activePartId: string | null;
  setActivePartId: (id: string | null) => void;

  /** 知识点列表：默认本地 Mock，App 启动拉取后端成功后整体替换 */
  knowledgeNodes: KnowledgeNode[];
  knowledgeSource: KnowledgeSource;
  setKnowledgeNodes: (nodes: KnowledgeNode[]) => void;

  /** 玩家等级，从 1 开始 */
  playerLevel: number;
  /** 当前累计经验值 */
  xp: number;
  /** 增加经验值，并按 100 点一级自动升级 */
  addXp: (amount: number) => void;

  /** 后端用户 ID；null 表示尚未注册或后端不可用 */
  userId: string | null;
  /** 用后端返回值校准 XP 与等级（服务端为准） */
  setUser: (user: { id: string; xp: number; level: number }) => void;
  /** 已发现部件 ID，来自后端 PART_DISCOVER 记录 */
  discoveredPartIds: string[];
  setDiscoveredPartIds: (ids: string[]) => void;
  markDiscovered: (id: string) => void;

  /** 配件库装配台中已安装的部件 ID；Lab 的整机模型不受影响 */
  installedPartIds: string[];
  installPart: (id: string) => void;
  uninstallPart: (id: string) => void;
  /** 清空装配台，重新从零件开始装 */
  resetAssembly: () => void;

  /** 后端连通性：null 未探测、true 在线、false 离线（页面自动降级为本地数据） */
  backendOnline: boolean | null;
  setBackendOnline: (online: boolean) => void;
  /** 启动同步状态：只有发现记录与进度都成功才算 ready */
  syncStatus: SyncStatus;
  setSyncStatus: (status: SyncStatus) => void;

  /** AI 导师悬浮窗是否打开；侧栏入口与悬浮窗共用这份状态 */
  mentorOpen: boolean;
  setMentorOpen: (open: boolean) => void;
  /** 教程中心带入的预填问题；导师读取后清空，避免再次打开时重复填入 */
  mentorPrefill: string | null;
  /** 打开导师并带上预填问题（教程页使用） */
  openMentorWithQuestion: (question: string) => void;
  /** 导师把预填问题填进输入框后调用，清空待消费内容 */
  clearMentorPrefill: () => void;

  /** 关卡进度：解锁 / 通关 / 待巩固，全部由后端按黑匣子推导 */
  progressNodes: ProgressNode[];
  setProgressNodes: (nodes: ProgressNode[]) => void;
  /** 重新拉取关卡进度（练习提交后调用，让解锁状态即时生效）；返回是否成功 */
  refreshProgress: (userId: string) => Promise<boolean>;

  /** 界面主题：默认深色，选择写入本地，刷新后保持 */
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  activePartId: null,
  setActivePartId: (id) => set({ activePartId: id }),

  knowledgeNodes: mockKnowledge,
  knowledgeSource: 'mock',
  setKnowledgeNodes: (nodes) => set({ knowledgeNodes: nodes, knowledgeSource: 'api' }),

  playerLevel: 1,
  xp: 0,
  addXp: (amount) =>
    set((state) => {
      const nextXp = state.xp + amount;
      return {
        xp: nextXp,
        playerLevel: Math.floor(nextXp / XP_PER_LEVEL) + 1,
      };
    }),

  userId: null,
  setUser: ({ id, xp, level }) => set({ userId: id, xp, playerLevel: level }),

  discoveredPartIds: [],
  setDiscoveredPartIds: (ids) => set({ discoveredPartIds: ids }),
  markDiscovered: (id) =>
    set((state) =>
      state.discoveredPartIds.includes(id)
        ? state
        : { discoveredPartIds: [...state.discoveredPartIds, id] },
    ),

  installedPartIds: loadAssembly(),
  installPart: (id) =>
    set((state) => {
      if (state.installedPartIds.includes(id)) return state;
      const next = [...state.installedPartIds, id];
      saveAssembly(next);
      return { installedPartIds: next };
    }),
  uninstallPart: (id) =>
    set((state) => {
      const next = state.installedPartIds.filter((item) => item !== id);
      saveAssembly(next);
      return { installedPartIds: next };
    }),
  resetAssembly: () => {
    saveAssembly([]);
    set({ installedPartIds: [] });
  },

  backendOnline: null,
  setBackendOnline: (online) => set({ backendOnline: online }),
  syncStatus: 'idle',
  setSyncStatus: (status) => set({ syncStatus: status }),

  mentorOpen: false,
  setMentorOpen: (open) => set({ mentorOpen: open }),
  mentorPrefill: null,
  openMentorWithQuestion: (question) => {
    const trimmed = question.trim();
    if (!trimmed) {
      set({ mentorOpen: true });
      return;
    }
    set({ mentorOpen: true, mentorPrefill: trimmed });
  },
  clearMentorPrefill: () => set({ mentorPrefill: null }),

  progressNodes: [],
  setProgressNodes: (nodes) => set({ progressNodes: nodes }),
  refreshProgress: async (userId) => {
    try {
      set({ progressNodes: await fetchProgress(userId) });
      return true;
    } catch (error) {
      // 保留空数组，关卡页按“全部可进入”降级，但顶栏不能继续声称已同步
      set({ syncStatus: 'partial' });
      console.warn('关卡进度接口不可用，暂按全部解锁处理', error);
      return false;
    }
  },

  theme: loadTheme(),
  setTheme: (theme) => {
    applyTheme(theme);
    saveTheme(theme);
    set({ theme });
  },
  toggleTheme: () =>
    set((state) => {
      const next: Theme = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      saveTheme(next);
      return { theme: next };
    }),
}));

/** 供 UI 计算当前等级内的进度百分比 */
export const getLevelProgress = (xp: number): number => (xp % XP_PER_LEVEL) / XP_PER_LEVEL;
