import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Briefcase,
  GraduationCap,
  Loader2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fetchInterviewStats, type InterviewStats } from '../api/interview';
import { ROUTES, isCourseNode } from '../data/routes';
import { useAppStore } from '../store/useAppStore';

/**
 * 学习成果报告：把路线通关、面试评分与错题分布放在同一张视图里。
 * 数据分别来自 store 中的关卡进度与面试统计接口，不额外落库。
 */
export default function Report() {
  const nodes = useAppStore((s) => s.knowledgeNodes);
  const progressNodes = useAppStore((s) => s.progressNodes);
  const userId = useAppStore((s) => s.userId);
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const navigate = useNavigate();

  const [stats, setStats] = useState<InterviewStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) {
      setStats(null);
      return;
    }
    let alive = true;
    setStatsLoading(true);
    setStatsError(null);
    fetchInterviewStats(userId)
      .then((data) => {
        if (alive) setStats(data);
      })
      .catch((error: unknown) => {
        console.warn('面试统计加载失败', error);
        if (alive) setStatsError('面试统计暂不可用，其余数据仍按本地进度展示。');
      })
      .finally(() => {
        if (alive) setStatsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  const progressMap = useMemo(
    () => new Map(progressNodes.map((item) => [item.nodeId, item])),
    [progressNodes],
  );

  const routeRows = useMemo(
    () =>
      ROUTES.map((route) => {
        const courseNodes = nodes.filter(
          (node) => node.category === route.category && isCourseNode(node),
        );
        const completed = courseNodes.filter(
          (node) => progressMap.get(node.id)?.completed,
        ).length;
        const weak = courseNodes.filter((node) => progressMap.get(node.id)?.weak).length;
        return {
          route,
          total: courseNodes.length,
          completed,
          weak,
          percent: courseNodes.length ? Math.round((completed / courseNodes.length) * 100) : 0,
        };
      }),
    [nodes, progressMap],
  );

  const totalCourse = routeRows.reduce((sum, row) => sum + row.total, 0);
  const completedAll = routeRows.reduce((sum, row) => sum + row.completed, 0);
  const weakAll = progressNodes.filter((item) => item.weak).length;

  const quizTotal = progressNodes.reduce((sum, item) => sum + item.quizTotal, 0);
  const quizCorrect = progressNodes.reduce((sum, item) => sum + item.quizCorrect, 0);
  const accuracy = quizTotal ? Math.round((quizCorrect / quizTotal) * 100) : null;

  const weakNodes = progressNodes.filter((item) => item.weak).slice(0, 8);
  const interviewWeak = stats?.weak_nodes.slice(0, 5) ?? [];

  const openNode = (nodeId: string, category: string) => {
    const route = ROUTES.find((item) => item.category === category);
    if (!route) return;
    setActivePartId(nodeId);
    navigate(`/route/${route.id}`);
  };

  return (
    <div className="grid-bg h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-accent">Report</p>
          <h2 className="mt-2 text-2xl font-semibold text-slate-100">学习成果报告</h2>
          <p className="mt-1 text-sm text-slate-400">
            路线通关、面试评分与错题分布汇总，用来判断下一步该补哪一块。
          </p>
        </div>
        <Link
          to="/review"
          className="flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-sm text-accent transition-colors hover:bg-accent/20"
        >
          查看复盘记录
          <ArrowRight size={15} />
        </Link>
      </div>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-panel/70 px-5 py-4">
          <p className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-slate-500">
            <GraduationCap size={12} /> 路线通关
          </p>
          <p className="mt-1 font-mono text-2xl text-slate-100">
            {completedAll}
            <span className="text-sm text-slate-500"> / {totalCourse}</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {totalCourse ? Math.round((completedAll / totalCourse) * 100) : 0}% 课程关卡已通关
          </p>
        </div>

        <div className="rounded-xl border border-line bg-panel/70 px-5 py-4">
          <p className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-slate-500">
            <Briefcase size={12} /> 面试评分
          </p>
          <p className="mt-1 font-mono text-2xl text-slate-100">
            {stats?.average_score != null ? stats.average_score.toFixed(1) : '—'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {statsLoading
              ? '正在加载面试统计…'
              : statsError
                ? statsError
                : stats
                  ? `${stats.scored_sessions} 次已评分 · 最高 ${stats.best_score ?? '—'}`
                  : '完成一次模拟面试后显示评分'}
          </p>
        </div>

        <div className="rounded-xl border border-line bg-panel/70 px-5 py-4">
          <p className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-slate-500">
            <BarChart3 size={12} /> 练习正确率
          </p>
          <p className="mt-1 font-mono text-2xl text-slate-100">
            {accuracy != null ? `${accuracy}%` : '—'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {quizTotal ? `${quizCorrect} / ${quizTotal} 次作答正确 · ${weakAll} 个待巩固` : '尚无作答记录'}
          </p>
        </div>
      </section>

      <section className="mt-6 rounded-xl border border-line bg-panel/70 p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium text-slate-100">路线通关进度</h3>
          <span className="text-[11px] text-slate-500">关卡按随堂练习全部答对计为通关</span>
        </div>
        <div className="mt-4 space-y-4">
          {routeRows.map(({ route, total, completed, weak, percent }) => (
            <div key={route.id}>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-300">{route.title}</span>
                <span className="text-slate-500">
                  {completed} / {total}
                  {weak > 0 && ` · ${weak} 个待巩固`}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-400"
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-line bg-panel/70 p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-medium text-slate-100">
              <AlertTriangle size={14} className="text-amber-400" />
              关卡错题分布
            </h3>
            <Link to="/review" className="text-[11px] text-accent hover:text-accent/80">
              去复盘
            </Link>
          </div>
          {weakNodes.length === 0 ? (
            <p className="mt-3 text-[11px] text-slate-500">
              暂无待巩固关卡，继续推进路线即可。
            </p>
          ) : (
            <ul className="mt-3 space-y-1.5">
              {weakNodes.map((item) => (
                <li key={item.nodeId}>
                  <button
                    type="button"
                    onClick={() => openNode(item.nodeId, item.category)}
                    className="flex w-full items-center gap-2 rounded-lg border border-line bg-slate-900/30 px-3 py-2 text-left text-[11px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
                  >
                    <span className="flex-1 truncate">{item.title}</span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {item.quizCorrect}/{item.quizTotal}
                    </span>
                    <ArrowRight size={11} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-line bg-panel/70 p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-medium text-slate-100">
              <Briefcase size={14} className="text-sky-400" />
              面试薄弱点
            </h3>
            <Link to="/interview/history" className="text-[11px] text-accent hover:text-accent/80">
              面试历史
            </Link>
          </div>
          {statsLoading ? (
            <p className="mt-3 flex items-center gap-2 text-[11px] text-slate-500">
              <Loader2 size={12} className="animate-spin" /> 正在加载…
            </p>
          ) : interviewWeak.length === 0 ? (
            <p className="mt-3 text-[11px] text-slate-500">
              暂无面试薄弱点；完成模拟面试后会按得分聚合。
            </p>
          ) : (
            <ul className="mt-3 space-y-1.5">
              {interviewWeak.map((item) => (
                <li key={item.node_id}>
                  <button
                    type="button"
                    onClick={() => openNode(item.node_id, item.category)}
                    className="flex w-full items-center gap-2 rounded-lg border border-line bg-slate-900/30 px-3 py-2 text-left text-[11px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
                  >
                    <span className="flex-1 truncate">{item.title}</span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {item.score.toFixed(1)} · {item.count} 次
                    </span>
                    <ArrowRight size={11} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <p className="mt-5 text-[11px] text-slate-500">
        数据口径：路线进度来自关卡作答记录，面试评分来自已完成的模拟面试；两者为独立统计，不互相折算。
      </p>
    </div>
  );
}
