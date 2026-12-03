import { BookOpen, Info, ServerOff, SlidersHorizontal, Wrench } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { DEMO_MODE } from '../../api/demo';
import { useAppStore } from '../../store/useAppStore';

const BACKEND_ROUTES = new Set([
  '/plan',
  '/terminal',
  '/sitl',
  '/boss',
  '/bugcatcher',
  '/mission',
  '/webusb',
  '/pipeline',
  '/interview',
]);

const DEMO_LINKS = [
  { to: '/sandbox', label: '接线练习', icon: Wrench },
  { to: '/pidlab', label: 'PID 实验台', icon: SlidersHorizontal },
  { to: '/knowledge', label: '知识浏览', icon: BookOpen },
];

export function DemoModeNotice() {
  if (!DEMO_MODE) return null;

  return (
    <div role="note" aria-label="静态演示模式" className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs leading-5 text-amber-200">
      <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      <p>
        <span className="font-medium">静态演示模式：</span>
        接线练习、PID 调参与知识浏览仅为本机演示，无云端同步；发布、多人协作、实机连接等功能需后端支持。展示账号及广场内容为本地示例。
      </p>
    </div>
  );
}

export function DemoRouteGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const backendOnline = useAppStore((s) => s.backendOnline);
  const routePath = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  const requiresBackend = BACKEND_ROUTES.has(routePath) || pathname.toLowerCase().startsWith('/rooms/');
  const offline = !DEMO_MODE && backendOnline === false;

  if (!(DEMO_MODE || offline) || !requiresBackend) return <>{children}</>;

  return (
    <section aria-labelledby="demo-route-title" className="mx-auto flex w-full max-w-3xl flex-col gap-5 p-6">
      <div className="rounded-xl border border-line bg-panel p-6">
        <div className="flex items-center gap-3">
          <ServerOff size={24} aria-hidden="true" className="shrink-0 text-amber-300" />
          <div>
            <p className="text-xs text-amber-300">
              {DEMO_MODE ? '静态演示 · 能力限制' : '后端未连接 · 能力限制'}
            </p>
            <h1 id="demo-route-title" className="mt-1 text-lg font-semibold text-slate-100">
              此功能需要后端支持
            </h1>
          </div>
        </div>
        <p className="mt-4 text-sm leading-6 text-slate-300">
          {DEMO_MODE
            ? '这些页面依赖后端 API、数据存储，以及对应的协作、仿真或设备服务。当前站点仅提供静态前端，未接入这些服务，不能执行发布、多人协作、实机连接或在线训练等操作。'
            : '当前无法连接后端服务。为避免误发起实时对战、面试、仿真或设备操作，本页已停用；接线练习、PID 调参和知识浏览仍可使用。'}
        </p>
        <p className="mt-3 text-sm leading-6 text-slate-400">
          {DEMO_MODE
            ? '本页仅说明能力限制，不会启动相关任务或保存云端结果。你可以继续体验本机接线练习、PID 调参和知识浏览；这些演示无云端同步。'
            : '本页不会启动后台任务或保存云端结果。请点击顶部“重试连接”恢复后端后再进入。'}
        </p>
        <nav aria-label="可用的本机演示" className="mt-5 flex flex-wrap gap-3">
          {DEMO_LINKS.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="inline-flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-sm text-accent transition-colors hover:bg-accent/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Icon size={16} aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </section>
  );
}
