import { useLocation } from 'react-router-dom';
import { Activity } from 'lucide-react';

// 顶部状态栏：显示当前模块名与系统状态（MVP 阶段为静态）
const titleMap: Record<string, { title: string; hint: string }> = {
  '/': { title: '星图', hint: '选择一条路线开始' },
  '/lab': { title: '3D 实验室', hint: '点击部件查看知识点' },
  '/knowledge': { title: '知识库', hint: '全部知识点索引' },
  '/interview': { title: '求职中心', hint: 'AI 模拟面试与历史会话' },
  '/community': { title: '社区广场', hint: '出题、互动作答与实时对战' },
};

export function TopBar() {
  const { pathname } = useLocation();
  const meta = pathname.startsWith('/route/')
    ? { title: '关卡导航', hint: '逐关进入，点击查看讲解' }
    : pathname.startsWith('/rooms/')
      ? { title: '实时对战', hint: '服务端权威计时与实时排名' }
      : titleMap[pathname] ?? { title: 'DroneLab', hint: '' };

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-line bg-panel/60 px-6 backdrop-blur">
      <div className="flex items-baseline gap-3">
        <h1 className="text-sm font-medium text-slate-100">{meta.title}</h1>
        <span className="text-xs text-slate-500">{meta.hint}</span>
      </div>
      <div className="flex items-center gap-2 text-xs text-emerald-400">
        <Activity size={14} />
        <span className="font-mono">SYSTEM READY</span>
      </div>
    </header>
  );
}
