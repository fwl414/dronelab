import { BookOpen, CheckCircle2, ChevronRight, Flame, Layers, Lock } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { findRouteById, isCourseNode, isTroubleshootingNode } from '../data/routes';
import { useAppStore } from '../store/useAppStore';

// 关卡导航（第 1 层）：单条路线内的关卡树
// 关卡 = 后端已发布知识点；解锁与通关状态由 GET /api/progress 推导
export default function RouteDetail() {
  const { routeId } = useParams();
  const route = findRouteById(routeId);
  const nodes = useAppStore((s) => s.knowledgeNodes);
  const source = useAppStore((s) => s.knowledgeSource);
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const progressNodes = useAppStore((s) => s.progressNodes);
  const progressById = useMemo(
    () => new Map(progressNodes.map((node) => [node.nodeId, node])),
    [progressNodes],
  );

  if (!route) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-center">
        <Layers size={26} className="text-slate-600" />
        <p className="mt-3 text-sm text-slate-400">没有找到这条路线</p>
        <Link to="/" className="mt-4 text-sm text-accent hover:underline">
          返回星图
        </Link>
      </div>
    );
  }

  const Icon = route.icon;
  const routeNodes = nodes.filter(
    (node) => node.category === route.category && isCourseNode(node),
  );
  // 排查链节点不进入学习路线，单独计数后引导到知识库
  const troubleshootingCount = nodes.filter(
    (node) => node.category === route.category && isTroubleshootingNode(node.id),
  ).length;
  const levels = routeNodes.sort((a, b) => (a.difficulty ?? 0) - (b.difficulty ?? 0));
  const hasProgress = progressNodes.length > 0;
  // 无题节点是纯阅读章节，不参与通关统计，也不作为解锁门槛
  const gatedLevels = levels.filter((node) => (progressById.get(node.id)?.quizTotal ?? 0) > 0);
  const readingCount = levels.filter((node) => progressById.get(node.id)?.quizTotal === 0).length;
  const completedCount = gatedLevels.filter((node) => progressById.get(node.id)?.completed).length;

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      {/* 面包屑：任意层级都能回到星图 */}
      <nav className="mb-5 flex items-center gap-2 text-xs text-slate-500">
        <Link to="/" className="hover:text-accent">
          星图
        </Link>
        <ChevronRight size={12} />
        <span className="text-slate-300">{route.title}</span>
      </nav>

      <div className="mb-6 flex items-start gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
          <Icon size={17} />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">{route.title}</h2>
          <p className="text-xs text-slate-500">
            {route.desc} · {levels.length} 个关卡
            {hasProgress
              ? ` · 已通关 ${completedCount}/${gatedLevels.length} 个练习关卡${
                  readingCount > 0 ? ` · ${readingCount} 个阅读章节` : ''
                }`
              : ''}{' '}
            · {source === 'api' ? '内容已同步' : '离线示例内容'}
          </p>
        </div>
      </div>

      {levels.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">该路线暂无已发布知识点</p>
          <p className="mt-1 text-[11px] text-slate-500">
            知识点由爬虫管道与审核后台写入，发布后会自动出现在这里。
          </p>
          <Link to="/" className="mt-4 inline-block text-xs text-accent hover:underline">
            返回星图选择其他路线
          </Link>
        </div>
      ) : (
        <ol className="space-y-3">
          {levels.map((node, index) => {
            // 进度未加载时（后端不可用）按全部可进入降级，不伪造锁定状态
            const progress = progressById.get(node.id);
            const locked = progress ? !progress.unlocked : false;
            const completed = progress?.completed ?? false;
            const weak = progress?.weak ?? false;

            return (
              <li key={node.id}>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => setActivePartId(node.id)}
                  className={[
                    'group flex w-full items-center gap-4 rounded-xl border px-5 py-4 text-left transition-colors',
                    locked
                      ? 'cursor-not-allowed border-line/60 bg-slate-900/20 opacity-60'
                      : completed
                        ? 'border-emerald-500/30 bg-panel/70 hover:border-emerald-400/50 hover:bg-panel'
                        : 'border-line bg-panel/70 hover:border-accent/40 hover:bg-panel',
                  ].join(' ')}
                >
                  <span
                    className={[
                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-mono text-xs',
                      locked
                        ? 'bg-slate-800/60 text-slate-500'
                        : completed
                          ? 'bg-emerald-500/10 text-emerald-400'
                          : 'bg-accent/10 text-accent',
                    ].join(' ')}
                  >
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={[
                        'block truncate text-sm',
                        locked
                          ? 'text-slate-400'
                          : 'text-slate-100 group-hover:text-accent',
                      ].join(' ')}
                    >
                      {node.title}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                      {node.category}
                      {node.difficulty ? ` · 难度 ${node.difficulty}` : ''} · {node.id}
                      {progress && progress.quizTotal > 0
                        ? ` · 练习 ${progress.quizCorrect}/${progress.quizTotal}`
                        : ''}
                    </span>
                  </span>

                  {locked ? (
                    <span className="flex shrink-0 items-center gap-1 text-[11px] text-slate-500">
                      <Lock size={12} />
                      未解锁
                    </span>
                  ) : progress && progress.quizTotal === 0 ? (
                    <span className="flex shrink-0 items-center gap-1 text-[11px] text-sky-400">
                      <BookOpen size={12} />
                      阅读章节
                    </span>
                  ) : completed ? (
                    <span className="flex shrink-0 items-center gap-1 text-[11px] text-emerald-400">
                      <CheckCircle2 size={12} />
                      已通关
                    </span>
                  ) : weak ? (
                    <span className="flex shrink-0 items-center gap-1 text-[11px] text-amber-400">
                      <Flame size={12} />
                      待巩固
                    </span>
                  ) : (
                    <span className="shrink-0 text-[11px] text-slate-500 group-hover:text-accent">
                      查看讲解
                    </span>
                  )}
                  {!locked && <ChevronRight size={15} className="shrink-0 text-slate-600" />}
                </button>
              </li>
            );
          })}
        </ol>
      )}

      <p className="mt-5 text-[11px] text-slate-500">
        解锁规则：每条路线的首关默认开放；该知识点的随堂练习全部答对即通关，并解锁下一关。
      </p>

      {troubleshootingCount > 0 && (
        <p className="mt-2 text-[11px] text-slate-500">
          这条路线另有 {troubleshootingCount} 个排查节点（现象 / 原因 / 处置），不在关卡链中，
          可在
          <Link to="/knowledge" className="mx-1 text-accent/80 hover:text-accent">
            知识库
          </Link>
          按故障现象查阅。
        </p>
      )}
    </div>
  );
}
