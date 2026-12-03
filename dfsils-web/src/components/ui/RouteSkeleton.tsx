/**
 * 路由懒加载的首屏骨架：按常见页面的版式铺一层占位块，
 * 切页时不会只剩一行「正在加载」，也不会白屏闪烁。
 * 配色全部走主题变量，深浅色下都能对上。
 */
export default function RouteSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="h-full overflow-hidden px-5 py-5 sm:px-8"
    >
      <span className="sr-only">正在加载模块</span>

      <div className="mx-auto w-full max-w-6xl">
        {/* 抬头：小标签 + 标题 + 一句说明 */}
        <div className="h-2.5 w-16 animate-pulse rounded-full bg-slate-800/80" />
        <div className="mt-3 h-6 w-64 max-w-full animate-pulse rounded-md bg-slate-800/70" />
        <div className="mt-2.5 h-3 w-96 max-w-full animate-pulse rounded-full bg-slate-800/45" />

        {/* 四张指标卡 */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="rounded-xl border border-line bg-panel/60 p-3">
              <div className="h-2.5 w-12 animate-pulse rounded-full bg-slate-800/70" />
              <div className="mt-3 h-6 w-20 animate-pulse rounded bg-slate-800/60" />
              <div className="mt-3 h-2 w-full animate-pulse rounded-full bg-slate-800/35" />
            </div>
          ))}
        </div>

        {/* 主区：左侧大图 + 右侧列表 */}
        <div className="mt-4 grid gap-3 lg:grid-cols-3">
          <div className="rounded-2xl border border-line bg-panel/50 p-4 lg:col-span-2">
            <div className="h-3 w-24 animate-pulse rounded-full bg-slate-800/70" />
            <div className="mt-4 h-40 animate-pulse rounded-xl bg-slate-800/30" />
          </div>
          <div className="rounded-2xl border border-line bg-panel/50 p-4">
            <div className="h-3 w-20 animate-pulse rounded-full bg-slate-800/70" />
            <div className="mt-4 space-y-2.5">
              {[90, 70, 80, 55, 65].map((width, index) => (
                <div
                  key={index}
                  className="h-3 animate-pulse rounded-full bg-slate-800/40"
                  style={{ width: `${width}%` }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
