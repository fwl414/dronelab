/**
 * 路由预取：侧栏悬停或键盘聚焦时提前把该页的 chunk 拉下来，
 * 点进去时就不用再等懒加载。和 App 里的 lazy() 是同一个模块，重复调用只会命中缓存。
 */
const loaders: Record<string, () => Promise<unknown>> = {
  '/': () => import('../pages/Dashboard'),
  '/lab': () => import('../pages/Lab'),
  '/sandbox': () => import('../pages/Sandbox'),
  '/dataflow': () => import('../pages/DataFlow'),
  '/pidlab': () => import('../pages/PidLab'),
  '/knowledge': () => import('../pages/Knowledge'),
  '/review': () => import('../pages/Review'),
  '/plan': () => import('../pages/StudyPlan'),
  '/tutorials': () => import('../pages/Tutorials'),
  '/parts': () => import('../pages/PartsLibrary'),
  '/resources': () => import('../pages/Resources'),
  '/boss': () => import('../pages/Boss'),
  '/bugcatcher': () => import('../pages/BugCatcher'),
  '/mission': () => import('../pages/Mission'),
  '/crash': () => import('../pages/CrashLibrary'),
  '/report': () => import('../pages/Report'),
  '/workshop': () => import('../pages/Workshop'),
  '/community': () => import('../pages/Community'),
  '/showcase': () => import('../pages/Showcase'),
  '/interview': () => import('../pages/Interview'),
  '/pipeline': () => import('../pages/Pipeline'),
  '/terminal': () => import('../pages/Terminal'),
  '/sitl': () => import('../pages/Sitl'),
  '/mapping': () => import('../pages/Mapping'),
  '/webusb': () => import('../pages/WebUsb'),
};

const prefetched = new Set<string>();

export function prefetchRoute(path: string): void {
  if (prefetched.has(path)) return;
  const loader = loaders[path];
  if (!loader) return;
  prefetched.add(path);
  // 预取失败不提示，正常导航时还会再加载一次
  void loader().catch(() => prefetched.delete(path));
}
