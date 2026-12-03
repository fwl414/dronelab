import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  Box,
  Briefcase,
  Bug,
  Cable,
  CalendarCheck,
  ChevronDown,
  Download,
  GraduationCap,
  History,
  Layers,
  LayoutGrid,
  Map as MapIcon,
  Menu,
  Package,
  PenLine,
  Plane,
  Radar,
  Radio,
  ShieldAlert,
  SlidersHorizontal,
  Swords,
  Terminal,
  Usb,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { getLevelProgress, useAppStore } from '../../store/useAppStore';
import { prefetchRoute } from '../../lib/prefetchRoute';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutGrid;
}

// 首屏只保留最常用的 7 个入口，其余功能按主题收进「更多工具」
const coreNavItems: NavItem[] = [
  { to: '/', label: '星图', icon: LayoutGrid },
  { to: '/sandbox', label: '接线模拟器', icon: Cable },
  { to: '/dataflow', label: '数据流', icon: Activity },
  { to: '/pidlab', label: 'PID 调参', icon: SlidersHorizontal },
  { to: '/lab', label: '3D 实验室', icon: Box },
  { to: '/knowledge', label: '知识库', icon: BookOpen },
  { to: '/review', label: '复盘', icon: History },
];

const moreNavGroups: { id: string; label: string; icon: typeof LayoutGrid; items: NavItem[] }[] = [
  {
    id: 'learn',
    label: '学习与资源',
    icon: GraduationCap,
    items: [
      { to: '/plan', label: '学习计划', icon: CalendarCheck },
      { to: '/tutorials', label: '教程中心', icon: GraduationCap },
      { to: '/parts', label: '配件库', icon: Package },
      { to: '/resources', label: '资源下载', icon: Download },
    ],
  },
  {
    id: 'challenge',
    label: '挑战与排故',
    icon: Swords,
    items: [
      { to: '/boss', label: 'Boss 战', icon: Swords },
      { to: '/bugcatcher', label: '疑难解析', icon: Bug },
      { to: '/mission', label: '航线沙盘', icon: MapIcon },
      { to: '/crash', label: '事故复盘', icon: ShieldAlert },
      { to: '/report', label: '学习成果', icon: BarChart3 },
      { to: '/workshop', label: '创作工坊', icon: PenLine },
    ],
  },
  {
    id: 'community',
    label: '社区与成长',
    icon: Users,
    items: [
      { to: '/community', label: '社区广场', icon: Users },
      { to: '/showcase', label: '方案广场', icon: Layers },
      { to: '/interview', label: '求职中心', icon: Briefcase },
    ],
  },
  {
    id: 'developer',
    label: '开发与连接',
    icon: Terminal,
    items: [
      { to: '/terminal', label: 'Mock 终端', icon: Terminal },
      { to: '/sitl', label: 'SITL 遥测', icon: Radio },
      { to: '/webusb', label: 'WebUSB 连接', icon: Usb },
      { to: '/pipeline', label: '采集管道', icon: Workflow },
      { to: '/mapping', label: '实时建图', icon: Radar },
    ],
  },
];

const pathMatches = (pathname: string, to: string): boolean =>
  pathname === to || (to !== '/' && pathname.startsWith(`${to}/`));

const desktopQuery = '(min-width: 768px)';

export function Sidebar() {
  const location = useLocation();
  const drawerId = useId();
  const groupPrefix = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const desktopRef = useRef<HTMLElement>(null);
  const focusDesktopRef = useRef(false);
  const [desktop, setDesktop] = useState(() => window.matchMedia(desktopQuery).matches);
  const [mobileOpen, setMobileOpen] = useState(false);
  const activeGroup = moreNavGroups.find((group) =>
    group.items.some((item) => pathMatches(location.pathname, item.to)),
  )?.id;
  // 当前页面所在分类自动展开，其余分类保持用户选择
  const [openGroups, setOpenGroups] = useState<Set<string>>(
    () => new Set(activeGroup ? [activeGroup] : []),
  );
  const playerLevel = useAppStore((s) => s.playerLevel);
  const xp = useAppStore((s) => s.xp);
  const mentorOpen = useAppStore((s) => s.mentorOpen);
  const setMentorOpen = useAppStore((s) => s.setMentorOpen);
  const progress = Math.round(getLevelProgress(xp) * 100);

  const closeDrawer = useCallback(() => {
    if (!dialogRef.current?.open) return;
    dialogRef.current.close();
    setMobileOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    const media = window.matchMedia(desktopQuery);
    const updateLayout = () => {
      focusDesktopRef.current = media.matches && (
        !!dialogRef.current?.open || document.activeElement === triggerRef.current
      );
      closeDrawer();
      setDesktop(media.matches);
    };
    media.addEventListener('change', updateLayout);
    return () => media.removeEventListener('change', updateLayout);
  }, [closeDrawer]);

  useEffect(() => {
    if (desktop && focusDesktopRef.current) {
      const nav = desktopRef.current;
      (nav?.querySelector<HTMLAnchorElement>('[aria-current="page"]') ?? nav?.querySelector('a'))?.focus();
      focusDesktopRef.current = false;
    }
  }, [desktop]);

  useEffect(closeDrawer, [location, closeDrawer]);

  useEffect(() => {
    if (!activeGroup) return;
    setOpenGroups((groups) =>
      groups.has(activeGroup) ? groups : new Set([...groups, activeGroup]),
    );
  }, [activeGroup]);

  const toggleGroup = (id: string) => {
    setOpenGroups((groups) => {
      const next = new Set(groups);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNavItem = ({ to, label, icon: Icon }: NavItem) => (
    <NavLink
      key={to}
      to={to}
      end={to === '/'}
      onMouseEnter={() => prefetchRoute(to)}
      onFocus={() => prefetchRoute(to)}
      onClick={closeDrawer}
      className={({ isActive }) =>
        [
          'group flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
          isActive
            ? 'bg-accent/10 text-accent'
            : 'text-slate-400 hover:bg-white/5 hover:text-slate-200',
        ].join(' ')
      }
    >
      <Icon size={16} />
      <span>{label}</span>
    </NavLink>
  );

  const content = (
    <>
      {/* 品牌区 */}
      <div className="flex shrink-0 items-center gap-3 px-5 py-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/15 text-accent shadow-glow">
          <Plane size={18} />
        </div>
        <div>
          <p className="text-sm font-semibold tracking-wide text-slate-100">DroneLab</p>
          <p className="text-[10px] uppercase tracking-[0.2em] text-slate-500">DFSILS · MVP</p>
        </div>
        {!desktop && (
          <button
            ref={closeRef}
            type="button"
            aria-label="关闭导航菜单"
            onClick={closeDrawer}
            className="ml-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <X size={20} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* 导航：核心入口常驻，其余按主题折叠 */}
      <nav aria-label="主导航" className="mt-2 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pb-2">
        <p className="px-3 pb-1 pt-2 text-[10px] uppercase tracking-[0.18em] text-slate-600">
          核心功能
        </p>
        {coreNavItems.map(renderNavItem)}
        {/* AI 导师不再占独立页面，改为打开右下角悬浮窗 */}
        <button
          type="button"
          onClick={() => {
            closeDrawer();
            setMentorOpen(!mentorOpen);
          }}
          aria-pressed={mentorOpen}
          className={[
            'group flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
            mentorOpen
              ? 'bg-accent/10 text-accent'
              : 'text-slate-400 hover:bg-white/5 hover:text-slate-200',
          ].join(' ')}
        >
          <Bot size={16} />
          <span>AI 导师</span>
        </button>

        <div className="my-1 border-t border-line/70" />
        <p className="px-3 pb-1 pt-2 text-[10px] uppercase tracking-[0.18em] text-slate-600">
          更多功能
        </p>
        {moreNavGroups.map((group) => {
          const expanded = openGroups.has(group.id);
          const GroupIcon = group.icon;
          return (
            <section key={group.id} className="shrink-0">
              <button
                type="button"
                aria-label={group.label}
                aria-expanded={expanded}
                aria-controls={`${groupPrefix}-${group.id}`}
                onClick={() => toggleGroup(group.id)}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                <GroupIcon size={15} />
                <span>{group.label}</span>
                <span
                  aria-hidden="true"
                  className="rounded-full bg-white/5 px-1.5 py-0.5 font-mono text-[9px] text-slate-500"
                >
                  {group.items.length}
                </span>
                <ChevronDown
                  size={14}
                  className={`ml-auto text-slate-500 transition-transform ${expanded ? 'rotate-180' : ''}`}
                />
              </button>
              {expanded && (
                <div
                  id={`${groupPrefix}-${group.id}`}
                  className="ml-3 space-y-0.5 border-l border-line/70 pl-1.5"
                >
                  {group.items.map(renderNavItem)}
                </div>
              )}
            </section>
          );
        })}
      </nav>

      {/* 底部：等级与 XP */}
      <div className="shrink-0 border-t border-line px-5 py-4">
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
    </>
  );

  if (desktop) {
    return (
      <aside ref={desktopRef} className="flex h-full w-64 shrink-0 flex-col border-r border-line bg-panel/80">
        {content}
      </aside>
    );
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="打开导航菜单"
        aria-expanded={mobileOpen}
        aria-controls={drawerId}
        aria-haspopup="dialog"
        onClick={() => {
          dialogRef.current?.showModal();
          setMobileOpen(true);
          closeRef.current?.focus();
        }}
        className="fixed left-2 top-2 z-40 flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-panel text-slate-200 hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent md:hidden"
      >
        <Menu size={20} aria-hidden="true" />
      </button>
      <dialog
        ref={dialogRef}
        id={drawerId}
        aria-label="导航菜单"
        aria-modal="true"
        onCancel={(event) => {
          event.preventDefault();
          closeDrawer();
        }}
        onClose={() => setMobileOpen(false)}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          const controls = event.currentTarget.querySelectorAll<HTMLElement>('a[href], button:not([disabled])');
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeDrawer();
        }}
        className="fixed inset-0 m-0 h-[100dvh] max-h-none w-screen max-w-none border-0 bg-transparent p-0 text-slate-200 backdrop:bg-black/60"
      >
        <div className="flex h-full w-64 max-w-[calc(100vw-3rem)] flex-col border-r border-line bg-panel shadow-xl">
          {content}
        </div>
      </dialog>
    </>
  );
}
