import { useLocation } from 'react-router-dom';
import { Activity, Moon, Sun, WifiOff } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { DEMO_MODE } from '../../api/demo';

// 顶部状态栏：显示当前模块名与后端连接状态
const titleMap: Record<string, { title: string; hint: string }> = {
  '/': { title: '星图', hint: '选择一条路线开始' },
  '/lab': { title: '3D 实验室', hint: '点击部件查看知识点' },
  '/knowledge': { title: '知识库', hint: '全部知识点索引' },
  '/interview': { title: '求职中心', hint: 'AI 模拟面试与历史会话' },
  '/community': { title: '社区广场', hint: '出题、互动作答与实时对战' },
};

export function TopBar() {
  const { pathname } = useLocation();
  const backendOnline = useAppStore((s) => s.backendOnline);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const meta = pathname.startsWith('/route/')
    ? { title: '关卡导航', hint: '逐关进入，点击查看讲解' }
    : pathname.startsWith('/rooms/')
      ? { title: '实时对战', hint: '服务端权威计时与实时排名' }
      : titleMap[pathname] ?? { title: 'DroneLab', hint: '' };

  // 顶部状态反映真实连接情况，而不是固定的 SYSTEM READY
  const status = DEMO_MODE
    ? { label: '静态演示 · 未同步', tone: 'text-amber-400', Icon: WifiOff }
    : backendOnline === false || syncStatus === 'offline'
      ? { label: '离线浏览', tone: 'text-amber-400', Icon: WifiOff }
      : syncStatus === 'partial'
        ? { label: '部分数据未同步', tone: 'text-amber-400', Icon: WifiOff }
        : syncStatus === 'loading'
          ? { label: '正在同步', tone: 'text-slate-400', Icon: Activity }
          : backendOnline === true
            ? { label: '进度已同步', tone: 'text-emerald-400', Icon: Activity }
            : { label: '正在连接', tone: 'text-slate-400', Icon: Activity };
  const { Icon } = status;

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line bg-panel/60 pl-14 pr-3 backdrop-blur md:px-6">
      <div className="flex min-w-0 items-baseline gap-3">
        <h1 className="shrink-0 text-sm font-medium text-slate-100">{meta.title}</h1>
        <span className="hidden truncate text-xs text-slate-500 lg:inline">{meta.hint}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
          title={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
          className="rounded-full border border-line p-1.5 text-slate-400 transition-colors hover:border-slate-500 hover:text-slate-200"
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
        </button>
        <div className={`flex items-center gap-1.5 text-[10px] sm:gap-2 sm:text-xs ${status.tone}`}>
          <Icon size={14} className="shrink-0" />
          <span className="whitespace-nowrap font-mono">{status.label}</span>
        </div>
      </div>
    </header>
  );
}
