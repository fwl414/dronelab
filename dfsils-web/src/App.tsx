import { Suspense, lazy, useCallback, useEffect } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { RefreshCw, WifiOff } from 'lucide-react';
import { API_BASE } from './api/base';
import { fetchKnowledgeNodes } from './api/knowledge';
import { ensureUser, fetchDiscoveredPartIds } from './api/user';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { InfoDrawer } from './components/ui/InfoDrawer';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { FloatingMentor } from './components/layout/FloatingMentor';
import Dashboard from './pages/Dashboard';
import Boss from './pages/Boss';
import BugCatcher from './pages/BugCatcher';
import Community from './pages/Community';
import Interview from './pages/Interview';
import Mission from './pages/Mission';
import PidLab from './pages/PidLab';
import InterviewStats from './pages/InterviewStats';
import Knowledge from './pages/Knowledge';
import Pipeline from './pages/Pipeline';
import Review from './pages/Review';
import Room from './pages/Room';
import RouteDetail from './pages/RouteDetail';
import Sandbox from './pages/Sandbox';
import Sitl from './pages/Sitl';
import Terminal from './pages/Terminal';
import WebUsb from './pages/WebUsb';
import Workshop from './pages/Workshop';
import { useAppStore } from './store/useAppStore';

/** 3D 实验室带着 three.js，按需加载，避免拖慢首屏 */
const Lab = lazy(() => import('./pages/Lab'));
/** 配件库同样内嵌 3D 装配台，一并按需加载 */
const PartsLibrary = lazy(() => import('./pages/PartsLibrary'));

/** 路由懒加载期间的占位，保持暗色底不闪白 */
function RouteFallback() {
  return (
    <div className="flex h-full items-center justify-center text-xs text-slate-500">
      正在加载模块…
    </div>
  );
}

/**
 * 应用外壳：Sidebar 固定左侧，右侧为 TopBar + 路由内容
 * InfoDrawer 提到外层，使实验室与知识库共用同一个详情抽屉
 */
export default function App() {
  const setKnowledgeNodes = useAppStore((s) => s.setKnowledgeNodes);
  const setUser = useAppStore((s) => s.setUser);
  const setDiscoveredPartIds = useAppStore((s) => s.setDiscoveredPartIds);
  const refreshProgress = useAppStore((s) => s.refreshProgress);
  const backendOnline = useAppStore((s) => s.backendOnline);
  const setBackendOnline = useAppStore((s) => s.setBackendOnline);

  // 启动时拉一次知识点列表；后端不可用时保持本地 Mock
  useEffect(() => {
    fetchKnowledgeNodes()
      .then(setKnowledgeNodes)
      .catch((error: unknown) => {
        console.warn('知识点接口不可用，继续使用本地 Mock', error);
      });
  }, [setKnowledgeNodes]);

  // 注册/恢复用户并从黑匣子还原已发现部件；失败则退回本地进度
  const bootstrap = useCallback(async () => {
    try {
      const user = await ensureUser();
      setUser(user);
      setBackendOnline(true);

      const discovered = await fetchDiscoveredPartIds(user.id);
      setDiscoveredPartIds(discovered);

      // 关卡解锁 / 通关状态同样从黑匣子推导
      await refreshProgress(user.id);
    } catch (error) {
      setBackendOnline(false);
      console.warn('用户/发现记录接口不可用，使用本地进度', error);
    }
  }, [setUser, setDiscoveredPartIds, refreshProgress, setBackendOnline]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  return (
    <BrowserRouter>
      <div className="flex h-screen w-screen overflow-hidden bg-base text-slate-200">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <main className="flex min-h-0 flex-1 flex-col">
            {/* 后端不可用时给出明确提示，而不是让各页面各自报错 */}
            {backendOnline === false && (
              <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-amber-500/20 bg-amber-500/10 px-4 py-1.5 text-[11px] text-amber-300">
                <WifiOff size={12} />
                后端服务未连接（<span className="font-mono">{API_BASE}</span>），当前使用本地缓存数据
                <button
                  type="button"
                  onClick={() => void bootstrap()}
                  className="ml-1 inline-flex items-center gap-1 rounded border border-amber-500/30 px-1.5 py-0.5 text-amber-200 transition-colors hover:bg-amber-500/15"
                >
                  <RefreshCw size={11} /> 重试连接
                </button>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-hidden">
              <ErrorBoundary>
                <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route
                path="/lab"
                element={
                  <Suspense fallback={<RouteFallback />}>
                    <Lab />
                  </Suspense>
                }
              />
              <Route
                path="/parts"
                element={
                  <Suspense fallback={<RouteFallback />}>
                    <PartsLibrary />
                  </Suspense>
                }
              />
              <Route path="/sandbox" element={<Sandbox />} />
              <Route path="/terminal" element={<Terminal />} />
              <Route path="/sitl" element={<Sitl />} />
              <Route path="/boss" element={<Boss />} />
              <Route path="/bugcatcher" element={<BugCatcher />} />
              <Route path="/pidlab" element={<PidLab />} />
              <Route path="/mission" element={<Mission />} />
              <Route path="/webusb" element={<WebUsb />} />
              <Route path="/workshop" element={<Workshop />} />
              <Route path="/route/:routeId" element={<RouteDetail />} />
              <Route path="/review" element={<Review />} />
              <Route path="/knowledge" element={<Knowledge />} />
              <Route path="/pipeline" element={<Pipeline />} />
              <Route path="/interview/history" element={<InterviewStats />} />
              <Route path="/interview" element={<Interview />} />
              <Route path="/community" element={<Community />} />
              <Route path="/rooms/:roomId" element={<Room />} />
              {/* 未匹配路由回到星图 */}
              <Route path="*" element={<Dashboard />} />
                </Routes>
              </ErrorBoundary>
            </div>
          </main>
        </div>
        <InfoDrawer />
        <FloatingMentor />
      </div>
    </BrowserRouter>
  );
}
