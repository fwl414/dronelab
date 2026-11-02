import { Fragment } from 'react';
import { NavLink } from 'react-router-dom';
import {
  BookOpen,
  Bot,
  Box,
  Briefcase,
  Bug,
  Cable,
  History,
  LayoutGrid,
  Map as MapIcon,
  Package,
  PenLine,
  Plane,
  Radio,
  SlidersHorizontal,
  Swords,
  Terminal,
  Usb,
  Users,
  Workflow,
} from 'lucide-react';
import { getLevelProgress, useAppStore } from '../../store/useAppStore';

// 左侧固定导航：一级入口 + 底部等级 / XP 进度
const navItems = [
  { to: '/', label: '星图', icon: LayoutGrid },
  { to: '/lab', label: '实验室', icon: Box },
  { to: '/parts', label: '配件库', icon: Package },
  { to: '/sandbox', label: '接线沙盘', icon: Cable },
  { to: '/terminal', label: 'Mock 终端', icon: Terminal },
  { to: '/sitl', label: 'SITL 遥测', icon: Radio },
  { to: '/boss', label: 'Boss 战', icon: Swords },
  { to: '/bugcatcher', label: '疑难解析', icon: Bug },
  { to: '/pidlab', label: 'PID 调参', icon: SlidersHorizontal },
  { to: '/mission', label: '航线沙盘', icon: MapIcon },
  { to: '/webusb', label: 'WebUSB 连接', icon: Usb },
  { to: '/workshop', label: '创作工坊', icon: PenLine },
  { to: '/review', label: '复盘', icon: History },
  { to: '/knowledge', label: '知识库', icon: BookOpen },
  { to: '/pipeline', label: '采集管道', icon: Workflow },
  { to: '/interview', label: '求职中心', icon: Briefcase },
  { to: '/community', label: '社区广场', icon: Users },
];

export function Sidebar() {
  const playerLevel = useAppStore((s) => s.playerLevel);
  const xp = useAppStore((s) => s.xp);
  const mentorOpen = useAppStore((s) => s.mentorOpen);
  const setMentorOpen = useAppStore((s) => s.setMentorOpen);
  const progress = Math.round(getLevelProgress(xp) * 100);

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-line bg-panel/80">
      {/* 品牌区 */}
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/15 text-accent shadow-glow">
          <Plane size={18} />
        </div>
        <div>
          <p className="text-sm font-semibold tracking-wide text-slate-100">DroneLab</p>
          <p className="text-[10px] uppercase tracking-[0.2em] text-slate-500">DFSILS · MVP</p>
        </div>
      </div>

      {/* 导航 */}
      <nav className="mt-2 flex flex-1 flex-col gap-1 px-3">
        {navItems.map(({ to, label, icon: Icon }) => (
          <Fragment key={to}>
            <NavLink
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                [
                  'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors',
                  isActive
                    ? 'bg-accent/10 text-accent'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200',
                ].join(' ')
              }
            >
              <Icon size={16} />
              <span>{label}</span>
            </NavLink>

            {/* AI 导师不再占独立页面，改为打开右下角悬浮窗 */}
            {to === '/bugcatcher' && (
              <button
                type="button"
                onClick={() => setMentorOpen(!mentorOpen)}
                aria-pressed={mentorOpen}
                className={[
                  'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors',
                  mentorOpen
                    ? 'bg-accent/10 text-accent'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200',
                ].join(' ')}
              >
                <Bot size={16} />
                <span>AI 导师</span>
              </button>
            )}
          </Fragment>
        ))}
      </nav>

      {/* 底部：等级与 XP */}
      <div className="border-t border-line px-5 py-4">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="text-slate-400">Lv.{playerLevel}</span>
          <span className="font-mono text-slate-500">{xp} XP</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-400 transition-all duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
    </aside>
  );
}
