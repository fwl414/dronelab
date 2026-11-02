import { ArrowRight } from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { fetchUser } from '../api/user';
import { ROUTES } from '../data/routes';
import { XP_PER_LEVEL, getLevelProgress, useAppStore } from '../store/useAppStore';

// 星图首页：三条岗位路线的总览入口
// XP / 等级 / 已发现部件来自后端；路线关卡一律取已发布知识点，不再写死数量
export default function Dashboard() {
  const playerLevel = useAppStore((s) => s.playerLevel);
  const xp = useAppStore((s) => s.xp);
  const userId = useAppStore((s) => s.userId);
  const setUser = useAppStore((s) => s.setUser);
  const discoveredPartIds = useAppStore((s) => s.discoveredPartIds);
  const nodes = useAppStore((s) => s.knowledgeNodes);

  // 进入星图时向服务端校准一次，避免只用到启动时的快照
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetchUser(userId)
      .then((user) => {
        if (alive && user) setUser(user);
      })
      .catch((error: unknown) => console.warn('XP 刷新失败，沿用本地快照', error));
    return () => {
      alive = false;
    };
  }, [userId, setUser]);

  const progress = Math.round(getLevelProgress(xp) * 100);
  const xpToNext = XP_PER_LEVEL - (xp % XP_PER_LEVEL);
  const xpSource = userId ? '来自 GET /api/users/{id}' : '本地进度（后端未连接）';

  return (
    <div className="grid-bg h-full overflow-y-auto px-8 py-8">
      {/* 顶部欢迎区 */}
      <div className="mb-6 flex items-end justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-accent">Star Map</p>
          <h2 className="mt-2 text-2xl font-semibold text-slate-100">
            Lv.{playerLevel} · 选择你的航线
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            三条路线并行推进，每完成一个关卡点亮一颗星。
          </p>
        </div>
        <Link
          to="/lab"
          className="flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-sm text-accent transition-colors hover:bg-accent/20"
        >
          进入 3D 实验室
          <ArrowRight size={15} />
        </Link>
      </div>

      {/* 真实进度：XP / 等级 / 本级进度 / 已发现部件 */}
      <section className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-line bg-panel/70 px-5 py-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-500">累计 XP</p>
          <p className="mt-1 font-mono text-2xl text-slate-100">{xp}</p>
          <p className="mt-1 text-[11px] text-slate-500">{xpSource}</p>
        </div>

        <div className="rounded-xl border border-line bg-panel/70 px-5 py-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-500">当前等级</p>
          <p className="mt-1 font-mono text-2xl text-slate-100">Lv.{playerLevel}</p>
          <p className="mt-1 text-[11px] text-slate-500">每 {XP_PER_LEVEL} XP 升一级</p>
        </div>

        <div className="rounded-xl border border-line bg-panel/70 px-5 py-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-500">本级进度</p>
          <p className="mt-1 font-mono text-2xl text-slate-100">{progress}%</p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-400 transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-1 text-[11px] text-slate-500">还差 {xpToNext} XP 升级</p>
        </div>

        <div className="rounded-xl border border-line bg-panel/70 px-5 py-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-500">已发现部件</p>
          <p className="mt-1 font-mono text-2xl text-slate-100">
            {discoveredPartIds.length}
            <span className="text-sm text-slate-500"> / 3</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">来自 PART_DISCOVER 记录</p>
        </div>
      </section>

      {/* 路线卡片：关卡名与数量都来自后端知识点 */}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {ROUTES.map(({ id, title, desc, icon: Icon, category }) => {
          const levels = nodes.filter((node) => node.category === category);
          return (
            <Link
              key={id}
              to={`/route/${id}`}
              className="group rounded-xl border border-line bg-panel/70 p-5 transition-colors hover:border-accent/40 hover:bg-panel"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <Icon size={17} />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-slate-100 group-hover:text-accent">
                    {title}
                  </h3>
                  <p className="text-[11px] text-slate-500">{desc}</p>
                </div>
              </div>

              <ol className="mt-5 space-y-2">
                {levels.length === 0 ? (
                  <li className="rounded-lg border border-dashed border-line px-3 py-2 text-xs text-slate-500">
                    该路线暂无已发布知识点
                  </li>
                ) : (
                  levels.slice(0, 4).map((node, index) => (
                    <li
                      key={node.id}
                      className="flex items-center gap-3 rounded-lg border border-accent/25 bg-accent/5 px-3 py-2 text-xs text-slate-200"
                    >
                      <span className="font-mono text-[10px] text-slate-500">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="flex-1 truncate">{node.title}</span>
                    </li>
                  ))
                )}
              </ol>

              <div className="mt-4 flex items-center justify-between text-[11px] text-slate-500">
                <span>{levels.length} 个关卡</span>
                <span className="flex items-center gap-1 text-accent/80 group-hover:text-accent">
                  查看关卡
                  <ArrowRight size={12} />
                </span>
              </div>
            </Link>
          );
        })}
      </div>

      <p className="mt-5 text-[11px] text-slate-500">
        关卡按难度顺序解锁：该知识点的随堂练习全部答对即通关并开放下一关；答错过的知识点会标为待巩固。
      </p>
    </div>
  );
}
