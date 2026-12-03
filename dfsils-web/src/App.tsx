import { Suspense, lazy, useCallback, useEffect, useRef } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { RefreshCw, WifiOff } from 'lucide-react';
import { API_BASE } from './api/base';
import { RUNTIME_FALLBACK_EVENT, isRuntimeFallback } from './api/demo';
import { fetchKnowledgeNodes } from './api/knowledge';
import { ensureUser, fetchDiscoveredPartIds } from './api/user';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { InfoDrawer } from './components/ui/InfoDrawer';
import { RouteErrorBoundary } from './components/ui/ErrorBoundary';
import { DemoModeNotice, DemoRouteGate } from './components/ui/DemoModeNotice';
import { FloatingMentor } from './components/layout/FloatingMentor';
import RouteSkeleton from './components/ui/RouteSkeleton';
import { useAppStore } from './store/useAppStore';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Boss = lazy(() => import('./pages/Boss'));
const BugCatcher = lazy(() => import('./pages/BugCatcher'));
const Community = lazy(() => import('./pages/Community'));
const CrashLibrary = lazy(() => import('./pages/CrashLibrary'));
const DataFlow = lazy(() => import('./pages/DataFlow'));
const Interview = lazy(() => import('./pages/Interview'));
const Mission = lazy(() => import('./pages/Mission'));
const PidLab = lazy(() => import('./pages/PidLab'));
const InterviewStats = lazy(() => import('./pages/InterviewStats'));
const Knowledge = lazy(() => import('./pages/Knowledge'));
const Pipeline = lazy(() => import('./pages/Pipeline'));
const Report = lazy(() => import('./pages/Report'));
const Resources = lazy(() => import('./pages/Resources'));
const Review = lazy(() => import('./pages/Review'));
const Room = lazy(() => import('./pages/Room'));
const RouteDetail = lazy(() => import('./pages/RouteDetail'));
const Sandbox = lazy(() => import('./pages/Sandbox'));
const Showcase = lazy(() => import('./pages/Showcase'));
const Sitl = lazy(() => import('./pages/Sitl'));
const StudyPlan = lazy(() => import('./pages/StudyPlan'));
const Terminal = lazy(() => import('./pages/Terminal'));
const Tutorials = lazy(() => import('./pages/Tutorials'));
const TutorialDetail = lazy(() => import('./pages/Tutorials').then((module) => ({ default: module.TutorialDetail })));
const WebUsb = lazy(() => import('./pages/WebUsb'));
const Workshop = lazy(() => import('./pages/Workshop'));
const Lab = lazy(() => import('./pages/Lab'));
const PartsLibrary = lazy(() => import('./pages/PartsLibrary'));
const Mapping = lazy(() => import('./pages/Mapping'));

/** 切换页面时收起知识点抽屉，避免它跟着新页面一直挂在右侧 */
function CloseDrawerOnNavigate() {
  const { pathname } = useLocation();
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const mountedRef = useRef(false);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    setActivePartId(null);
  }, [pathname, setActivePartId]);

  return null;
}

/**
 * 知识抽屉按路由分流：实验室已有自己的部件详情卡与常驻清单，
 * 再弹全局抽屉会把右侧清单整块盖住，所以 /lab 下不渲染。
 */
function RouteInfoDrawer() {
  const { pathname } = useLocation();
  if (pathname.startsWith('/lab')) return null;
  return <InfoDrawer />;
}

/**
 * 应用外壳：Sidebar 固定左侧，右侧为 TopBar + 路由内容
 * InfoDrawer 提到外层，使知识库等页面共用同一个详情抽屉；实验室页面不弹
 */
export default function App() {
  const setKnowledgeNodes = useAppStore((s) => s.setKnowledgeNodes);
  const setUser = useAppStore((s) => s.setUser);
  const setDiscoveredPartIds = useAppStore((s) => s.setDiscoveredPartIds);
  const refreshProgress = useAppStore((s) => s.refreshProgress);
  const backendOnline = useAppStore((s) => s.backendOnline);
  const setBackendOnline = useAppStore((s) => s.setBackendOnline);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const setSyncStatus = useAppStore((s) => s.setSyncStatus);

  // 知识点列表单独抽成可重试方法：重连后要同时刷新知识库，而不是只恢复用户
  const loadKnowledge = useCallback(() => {
    fetchKnowledgeNodes()
      .then(setKnowledgeNodes)
      .catch((error: unknown) => {
        console.warn('知识点接口不可用，继续使用本地 Mock', error);
      });
  }, [setKnowledgeNodes]);

  // 启动时拉一次知识点列表；后端不可用时保持本地 Mock
  useEffect(() => {
    loadKnowledge();
  }, [loadKnowledge]);

  // 注册/恢复用户并从黑匣子还原发现记录与进度；部分失败只降级对应数据
  const bootstrap = useCallback(async () => {
    setSyncStatus('loading');
    let user;
    try {
      user = await ensureUser();
      setUser(user);
      // 请求已被运行时兜底时，拿到的是本地演示用户，不能据此宣称后端在线
      if (isRuntimeFallback()) {
        setBackendOnline(false);
        setSyncStatus('offline');
        return;
      }
      setBackendOnline(true);
    } catch (error) {
      setBackendOnline(false);
      setSyncStatus('offline');
      console.warn('用户接口不可用，使用本地进度', error);
      return;
    }

    let discoveredOk = true;
    try {
      const discovered = await fetchDiscoveredPartIds(user.id);
      setDiscoveredPartIds(discovered);
    } catch (error) {
      discoveredOk = false;
      console.warn('发现记录接口不可用，保留本地发现进度', error);
    }

    // 关卡解锁 / 通关状态同样从黑匣子推导
    const progressOk = await refreshProgress(user.id);
    if (isRuntimeFallback()) {
      setBackendOnline(false);
      setSyncStatus('offline');
      return;
    }
    setSyncStatus(discoveredOk && progressOk ? 'ready' : 'partial');
  }, [setUser, setDiscoveredPartIds, refreshProgress, setBackendOnline, setSyncStatus]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  /**
   * 运行时降级：后端中途掉线时 apiFetch 会改用本地演示数据，
   * 这里同步把顶栏从“已同步”切到“离线”，避免页面还在声称数据来自服务端。
   * 已经掉线过（isRuntimeFallback）就不必等事件，直接对齐一次状态。
   */
  useEffect(() => {
    const applyOffline = () => {
      setBackendOnline(false);
      setSyncStatus('offline');
    };
    if (isRuntimeFallback()) applyOffline();
    window.addEventListener(RUNTIME_FALLBACK_EVENT, applyOffline);
    return () => window.removeEventListener(RUNTIME_FALLBACK_EVENT, applyOffline);
  }, [setBackendOnline, setSyncStatus]);

  return (
    <BrowserRouter>
      <div className="flex h-screen w-screen overflow-hidden bg-base text-slate-200">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <main className="flex min-h-0 flex-1 flex-col">
            <DemoModeNotice />
            {/* 离线或部分接口失败时给出准确提示，而不是笼统显示已同步 */}
            {(backendOnline === false || syncStatus === 'partial') && (
              <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-amber-500/20 bg-amber-500/10 px-4 py-1.5 text-[11px] text-amber-300">
                <WifiOff size={12} />
                {backendOnline === false ? (
                  <>
                    后端服务未连接（<span className="font-mono">{API_BASE}</span>），当前使用本地演示数据；实时对战、面试与实机连接已停用
                  </>
                ) : (
                  '部分数据未同步（发现记录或学习进度），当前显示本地缓存'
                )}
                <button
                  type="button"
                  onClick={() => {
                    // 降级标记与用户缓存都是进程内的，原地重试无法真正恢复
                    if (isRuntimeFallback()) {
                      window.location.reload();
                      return;
                    }
                    loadKnowledge();
                    void bootstrap();
                  }}
                  className="ml-1 inline-flex items-center gap-1 rounded border border-amber-500/30 px-1.5 py-0.5 text-amber-200 transition-colors hover:bg-amber-500/15"
                >
                  <RefreshCw size={11} /> 重试连接
                </button>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-hidden">
              <RouteErrorBoundary>
                <DemoRouteGate>
                  <Suspense fallback={<RouteSkeleton />}>
                    <Routes>
                      <Route path="/" element={<Dashboard />} />
                      <Route path="/lab" element={<Lab />} />
                      <Route path="/parts" element={<PartsLibrary />} />
                      <Route path="/sandbox" element={<Sandbox />} />
                      <Route path="/terminal" element={<Terminal />} />
                      <Route path="/sitl" element={<Sitl />} />
                      <Route path="/dataflow" element={<DataFlow />} />
                      <Route path="/mapping" element={<Mapping />} />
                      <Route path="/tutorials" element={<Tutorials />} />
                      <Route path="/tutorials/:tutorialId" element={<TutorialDetail />} />
                      <Route path="/boss" element={<Boss />} />
                      <Route path="/bugcatcher" element={<BugCatcher />} />
                      <Route path="/pidlab" element={<PidLab />} />
                      <Route path="/mission" element={<Mission />} />
                      <Route path="/webusb" element={<WebUsb />} />
                      <Route path="/workshop" element={<Workshop />} />
                      <Route path="/route/:routeId" element={<RouteDetail />} />
                      <Route path="/review" element={<Review />} />
                      <Route path="/report" element={<Report />} />
                      <Route path="/knowledge" element={<Knowledge />} />
                      <Route path="/plan" element={<StudyPlan />} />
                      <Route path="/pipeline" element={<Pipeline />} />
                      <Route path="/interview/history" element={<InterviewStats />} />
                      <Route path="/interview" element={<Interview />} />
                      <Route path="/community" element={<Community />} />
                      <Route path="/showcase" element={<Showcase />} />
                      <Route path="/crash" element={<CrashLibrary />} />
                      <Route path="/resources" element={<Resources />} />
                      <Route path="/rooms/:roomId" element={<Room />} />
                      <Route path="*" element={<Dashboard />} />
                    </Routes>
                  </Suspense>
                </DemoRouteGate>
              </RouteErrorBoundary>
            </div>
          </main>
        </div>
        <CloseDrawerOnNavigate />
        <RouteInfoDrawer />
        <FloatingMentor />
      </div>
    </BrowserRouter>
  );
}
