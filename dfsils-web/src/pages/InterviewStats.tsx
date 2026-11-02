import { BarChart3, BookOpen, Briefcase, Loader2, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  fetchInterviewHistory,
  fetchInterviewReport,
  fetchInterviewStats,
  type InterviewHistoryItem,
  type InterviewReport,
  type InterviewSessionStatus,
  type InterviewStats,
} from '../api/interview';
import { useAppStore } from '../store/useAppStore';

const DIMENSION_LABELS: Record<string, string> = {
  knowledge: '知识准确',
  logic: '逻辑结构',
  expression: '表达清晰',
  depth: '原理深度',
};

const STATUS_BADGES: Record<
  InterviewSessionStatus,
  { label: string; className: string }
> = {
  FINISHED: {
    label: '已结束',
    className: 'border border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  },
  ABORTED: {
    label: '已中止',
    className: 'border border-rose-400/30 bg-rose-400/10 text-rose-300',
  },
  IN_PROGRESS: {
    label: '进行中',
    className: 'border border-amber-400/30 bg-amber-400/10 text-amber-300',
  },
};

const SKIP_REASON_LABELS: Record<string, string> = {
  MANUAL: '手动跳过',
  TIMEOUT: '超时自动跳过',
};

const SCORING_LABELS: Record<string, string> = {
  llm: 'LLM 评分',
  hybrid: '混合评分',
  rule: '规则评分',
};

const ROUTE_BY_CATEGORY: Record<string, string> = {
  HARDWARE: 'hardware',
  PROTOCOL: 'link',
  CODE: 'software',
};

const formatTime = (value: string | null): string =>
  value
    ? new Date(value).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

const TrendChart = ({ points }: { points: InterviewStats['trend'] }) => {
  if (points.length === 0) {
    return (
      <p className="mt-3 rounded-lg border border-dashed border-line bg-slate-900/30 px-3 py-6 text-center text-[11px] text-slate-500">
        还没有已评分的面试，完成后这里会显示分数走势。
      </p>
    );
  }

  const width = 100;
  const height = 40;
  const step = points.length > 1 ? width / (points.length - 1) : 0;
  const coords = points.map((point, index) => ({
    x: points.length > 1 ? index * step : width / 2,
    y: height - 4 - (point.score / 100) * (height - 8),
    point,
  }));

  return (
    <div className="mt-3">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="h-28 w-full"
        role="img"
        aria-label="面试总分走势"
      >
        <line x1="0" y1={height - 4} x2={width} y2={height - 4} stroke="#334155" strokeWidth="0.4" />
        <line x1="0" y1={height / 2} x2={width} y2={height / 2} stroke="#1e293b" strokeWidth="0.3" />
        {coords.length > 1 && (
          <polyline
            fill="none"
            stroke="#38bdf8"
            strokeWidth="1.2"
            points={coords.map(({ x, y }) => `${x},${y}`).join(' ')}
          />
        )}
        {coords.map(({ x, y, point }) => (
          <circle key={point.session_id} cx={x} cy={y} r="1.4" fill="#38bdf8">
            <title>{`${formatTime(point.finished_at)} · ${point.score} 分`}</title>
          </circle>
        ))}
      </svg>
      <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
        <span>{formatTime(points[0].finished_at)}</span>
        <span>{formatTime(points[points.length - 1].finished_at)}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {points.map((point) => (
          <span
            key={point.session_id}
            className="rounded border border-line bg-slate-900/40 px-2 py-0.5 font-mono text-[10px] text-slate-400"
          >
            {point.score} 分
          </span>
        ))}
      </div>
    </div>
  );
};

/**
 * 面试历史与统计：全部数字来自 /api/interview/history 与 /api/interview/stats，
 * 没有数据的指标显示“—”，不做补零或估算。
 */
export default function InterviewStatsPage() {
  const userId = useAppStore((s) => s.userId);

  const [stats, setStats] = useState<InterviewStats | null>(null);
  const [history, setHistory] = useState<InterviewHistoryItem[]>([]);
  const [report, setReport] = useState<InterviewReport | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reportLoading, setReportLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    Promise.all([fetchInterviewHistory(userId), fetchInterviewStats(userId)])
      .then(([items, summary]) => {
        if (!alive) return;
        setHistory(items);
        setStats(summary);
        setError(null);
      })
      .catch((loadError: unknown) => {
        console.warn('面试历史/统计加载失败', loadError);
        if (alive) setError('面试历史加载失败，请确认后端已启动');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  const selectSession = (item: InterviewHistoryItem) => {
    setSelectedId(item.id);
    setReport(null);
    setReportError(null);
    // 中止的会话也有评分，只是不再继续出题
    if (item.status === 'IN_PROGRESS') return;

    setReportLoading(true);
    fetchInterviewReport(item.id)
      .then(setReport)
      .catch((loadError: unknown) => {
        console.warn('面试报告加载失败', loadError);
        setReportError('评分报告加载失败，可稍后重试。');
      })
      .finally(() => setReportLoading(false));
  };

  const hasHistory = history.length > 0;
  const selected = history.find((item) => item.id === selectedId) ?? null;

  const kpi = [
    { label: '总场次', value: stats ? String(stats.total_sessions) : '—' },
    { label: '已结束', value: stats ? String(stats.finished_sessions) : '—' },
    { label: '已中止', value: stats ? String(stats.aborted_sessions) : '—' },
    {
      label: '平均分',
      value: stats?.average_score != null ? String(stats.average_score) : '—',
    },
    { label: '最高分', value: stats?.best_score != null ? String(stats.best_score) : '—' },
  ];

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
            <BarChart3 size={17} />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">面试历史与统计</h2>
            <p className="text-xs text-slate-500">
              分数、维度与薄弱点全部来自真实会话记录 · 统计已结束与已中止且产生评分的场次
            </p>
          </div>
        </div>
        <Link
          to="/interview"
          className="rounded-lg border border-line px-3 py-1.5 text-xs text-slate-400 transition-colors hover:border-accent/40 hover:text-accent"
        >
          返回模拟面试
        </Link>
      </div>

      {!userId && (
        <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">后端用户尚未就绪，无法读取面试历史。</p>
        </div>
      )}

      {userId && loading && (
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <Loader2 size={14} className="animate-spin" /> 正在汇总面试记录…
        </p>
      )}

      {userId && error && (
        <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </p>
      )}

      {userId && !loading && !error && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {kpi.map((item) => (
              <div key={item.label} className="rounded-xl border border-line bg-panel/70 px-4 py-3">
                <p className="text-[11px] uppercase tracking-wider text-slate-500">{item.label}</p>
                <p className="mt-1 text-2xl font-semibold text-slate-100">{item.value}</p>
              </div>
            ))}
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-2">
            {/* 左：趋势 / 维度 / 薄弱点 */}
            <div className="space-y-5">
              <section className="rounded-xl border border-line bg-panel/70 p-5">
                <div className="flex items-center gap-2">
                  <TrendingUp size={15} className="text-sky-400" />
                  <h3 className="text-sm font-medium text-slate-100">总分走势</h3>
                </div>
                <TrendChart points={stats?.trend ?? []} />
                {stats?.latest && (
                  <p className="mt-2 text-[11px] text-slate-500">
                    最近一次：{stats.latest.score} 分 · {stats.latest.grade}
                  </p>
                )}
              </section>

              <section className="rounded-xl border border-line bg-panel/70 p-5">
                <h3 className="text-sm font-medium text-slate-100">维度平均</h3>
                {stats?.dimension_averages ? (
                  <div className="mt-3 space-y-3">
                    {Object.entries(DIMENSION_LABELS).map(([key, label]) => {
                      const value = stats.dimension_averages?.[key] ?? 0;
                      return (
                        <div key={key}>
                          <div className="flex items-center justify-between text-[11px] text-slate-400">
                            <span>{label}</span>
                            <span>{Math.round(value * 100)}%</span>
                          </div>
                          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-800">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-400"
                              style={{ width: `${Math.round(value * 100)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-3 text-[11px] text-slate-500">暂无评分数据。</p>
                )}

                {stats && Object.values(stats.grade_counts).some((count) => count > 0) && (
                  <div className="mt-4 flex flex-wrap gap-1.5 border-t border-line pt-3">
                    {Object.entries(stats.grade_counts).map(([grade, count]) => (
                      <span
                        key={grade}
                        className="rounded border border-line bg-slate-900/40 px-2 py-0.5 text-[10px] text-slate-400"
                      >
                        {grade} {count}
                      </span>
                    ))}
                    {Object.entries(stats.scoring_mode_counts).map(([mode, count]) => (
                      <span
                        key={mode}
                        className="rounded border border-line bg-slate-900/40 px-2 py-0.5 text-[10px] text-slate-500"
                      >
                        {SCORING_LABELS[mode] ?? mode} {count}
                      </span>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-line bg-panel/70 p-5">
                <div className="flex items-center gap-2">
                  <BookOpen size={14} className="text-amber-300" />
                  <h3 className="text-sm font-medium text-slate-100">反复出现的薄弱点</h3>
                </div>
                {stats && stats.weak_nodes.length > 0 ? (
                  <>
                    <ul className="mt-3 space-y-2">
                      {stats.weak_nodes.map((node) => (
                        <li key={node.node_id}>
                          <Link
                            to={`/route/${ROUTE_BY_CATEGORY[node.category] ?? 'hardware'}`}
                            className="flex items-center justify-between gap-2 rounded-lg border border-amber-400/25 bg-amber-400/5 px-3 py-2 text-[11px] text-amber-200 transition-colors hover:bg-amber-400/10"
                          >
                            <span>{node.title}</span>
                            <span className="shrink-0 font-mono text-amber-300/80">
                              {node.score} 分 · {node.count} 次
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                    {stats.low_evidence_total > 0 && (
                      <p className="mt-2 text-[10px] text-slate-500">
                        其中 {stats.low_evidence_total} 道题检索依据不足，评分置信度较低。
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mt-3 text-[11px] text-slate-500">
                    {stats && stats.scored_sessions > 0
                      ? '暂无低于 60 分的题目，继续保持。'
                      : '完成一场面试后，低分题会在这里汇总。'}
                  </p>
                )}
              </section>
            </div>

            {/* 右：历史列表 + 报告 */}
            <div className="space-y-5">
              <section className="rounded-xl border border-line bg-panel/70 p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium text-slate-100">历史记录</h3>
                  <span className="text-[11px] text-slate-500">{history.length} 条</span>
                </div>

                {!hasHistory ? (
                  <div className="mt-3 rounded-lg border border-dashed border-line px-4 py-8 text-center">
                    <p className="text-xs text-slate-500">还没有面试记录。</p>
                    <Link
                      to="/interview"
                      className="mt-2 inline-block text-[11px] text-accent underline decoration-dotted"
                    >
                      去开始第一场模拟面试
                    </Link>
                  </div>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {history.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => selectSession(item)}
                          className={[
                            'w-full rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                            selectedId === item.id
                              ? 'border-accent/50 bg-accent/10'
                              : 'border-line bg-slate-900/40 hover:border-slate-600',
                          ].join(' ')}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] text-slate-500">{item.id}</span>
                            <span
                              className={[
                                'rounded px-1.5 py-0.5 text-[10px]',
                                STATUS_BADGES[item.status].className,
                              ].join(' ')}
                            >
                              {STATUS_BADGES[item.status].label}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                            <span>
                              {item.answered}/{item.question_total} 题
                              {item.skipped_count > 0 ? ` · 跳过 ${item.skipped_count} 题` : ''} ·{' '}
                              {formatTime(item.finished_at ?? item.created_at)}
                            </span>
                            <span className="font-mono text-slate-300">
                              {item.total_score != null
                                ? `${item.total_score} 分 · ${item.grade}`
                                : '未评分'}
                            </span>
                          </div>
                          {item.weak_count > 0 && (
                            <p className="mt-1 text-[10px] text-amber-300/80">
                              {item.weak_count} 个待巩固知识点
                            </p>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="rounded-xl border border-line bg-panel/70 p-5">
                <div className="flex items-center gap-2">
                  <Briefcase size={14} className="text-slate-400" />
                  <h3 className="text-sm font-medium text-slate-100">场次详情</h3>
                </div>

                {!selected ? (
                  <p className="mt-3 text-[11px] text-slate-500">
                    选择左侧一条已结束或已中止的记录查看评分报告。
                  </p>
                ) : selected.status === 'IN_PROGRESS' ? (
                  <p className="mt-3 rounded-lg border border-amber-400/25 bg-amber-400/5 px-3 py-2 text-[11px] text-amber-200/80">
                    该场面试仍在进行中（第 {selected.answered + 1} 题），结束后才能生成报告。
                  </p>
                ) : reportLoading ? (
                  <p className="mt-3 flex items-center gap-2 text-[11px] text-slate-500">
                    <Loader2 size={12} className="animate-spin" /> 正在加载评分报告…
                  </p>
                ) : reportError ? (
                  <p className="mt-3 text-[11px] text-rose-300">{reportError}</p>
                ) : report ? (
                  <div className="mt-3">
                    <div className="flex items-end justify-between">
                      <div className="flex items-end gap-2">
                        <span className="text-3xl font-semibold text-slate-100">
                          {report.totalScore}
                        </span>
                        <span className="pb-1 text-[10px] text-slate-500">/ 100</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full border border-accent/40 bg-accent/10 px-2.5 py-0.5 text-[10px] text-accent">
                          {report.grade}
                        </span>
                        <span className="rounded-full border border-line px-2.5 py-0.5 text-[10px] text-slate-400">
                          {SCORING_LABELS[report.scoringMode] ?? report.scoringMode}
                        </span>
                      </div>
                    </div>
                    <p className="mt-2 text-[10px] leading-5 text-slate-500">{report.scoringNote}</p>

                    {selected.status === 'ABORTED' && (
                      <p className="mt-2 rounded-lg border border-rose-400/25 bg-rose-400/5 px-3 py-2 text-[10px] leading-5 text-rose-200/80">
                        本场面试已中止：已作答题目计入评分，未作答题目按跳过处理。
                      </p>
                    )}

                    <ul className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
                      {report.perQuestion.map((item) => (
                        <li
                          key={item.questionId}
                          className="rounded-lg border border-line bg-slate-900/40 px-3 py-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-[11px] leading-5 text-slate-400">{item.question}</p>
                            <span className="shrink-0 font-mono text-xs text-slate-200">
                              {item.score}
                            </span>
                          </div>
                          {item.misses.length > 0 && (
                            <p className="mt-1 text-[10px] text-amber-300/80">
                              缺：{item.misses.join('、')}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>

                    {report.weakNodes.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-3">
                        {report.weakNodes.map((node) => (
                          <Link
                            key={node.nodeId}
                            to={`/route/${ROUTE_BY_CATEGORY[node.category] ?? 'hardware'}`}
                            className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-0.5 text-[10px] text-amber-200"
                          >
                            {node.title} · {node.score} 分
                          </Link>
                        ))}
                      </div>
                    )}

                    {report.skippedQuestions.length > 0 && (
                      <div className="mt-3 border-t border-line pt-3">
                        <p className="text-[10px] text-slate-400">
                          已跳过 {report.skippedCount} 题（不计分）
                        </p>
                        <ul className="mt-1.5 space-y-1">
                          {report.skippedQuestions.map((item) => (
                            <li key={item.questionId} className="text-[10px] leading-5 text-slate-500">
                              <span className="mr-1.5 rounded border border-slate-600/50 px-1 py-0.5 text-[9px] text-slate-400">
                                {SKIP_REASON_LABELS[item.skipReason ?? ''] ??
                                  item.skipReason ??
                                  '已跳过'}
                              </span>
                              {item.question}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ) : null}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
