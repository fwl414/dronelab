import {
  BarChart3,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Loader2,
  Play,
  Send,
  SkipForward,
  Square,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  JOB_ROLES,
  abortInterviewSession,
  fetchInterviewReport,
  fetchInterviewSessions,
  finishInterviewSession,
  skipInterviewQuestion,
  startInterviewSession,
  streamInterviewAnswer,
  type InterviewReport,
  type InterviewSession,
  type InterviewSessionStatus,
} from '../api/interview';
import { useAppStore } from '../store/useAppStore';

const STATUS_LABELS: Record<InterviewSessionStatus, string> = {
  IN_PROGRESS: '进行中',
  FINISHED: '已结束',
  ABORTED: '已中止',
};

const STATUS_CLASSES: Record<InterviewSessionStatus, string> = {
  IN_PROGRESS: 'text-amber-400',
  FINISHED: 'text-emerald-400',
  ABORTED: 'text-rose-400',
};

/** 报告里跳过原因的展示文案，未知原因原样输出 */
const SKIP_REASON_LABELS: Record<string, string> = {
  MANUAL: '手动跳过',
  TIMEOUT: '超时自动跳过',
};

const DIMENSION_LABELS: Record<string, string> = {
  knowledge: '知识准确',
  logic: '逻辑结构',
  expression: '表达清晰',
  depth: '原理深度',
};

const SCORING_LABELS: Record<string, string> = {
  llm: 'LLM 评分',
  hybrid: '混合评分',
  rule: '规则评分',
};

const scoringBadgeClass = (mode: string): string => {
  if (mode === 'llm') return 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300';
  if (mode === 'hybrid') return 'border-sky-400/30 bg-sky-400/10 text-sky-300';
  return 'border-amber-400/30 bg-amber-400/10 text-amber-300';
};

// 报告里的弱项知识点按分类链回对应路线
const ROUTE_BY_CATEGORY: Record<string, string> = {
  HARDWARE: 'hardware',
  PROTOCOL: 'link',
  CODE: 'software',
};

/**
 * 求职中心：AI 模拟面试
 * 评分链路未接入 LLM，后端用规则评分兜底（关键词命中率 × 100，上限 70），页面如实标注。
 */
export default function Interview() {
  const userId = useAppStore((s) => s.userId);
  const setActivePartId = useAppStore((s) => s.setActivePartId);

  const [jobRole, setJobRole] = useState<string>(JOB_ROLES[0].value);
  const [questionCount, setQuestionCount] = useState(3);
  const [sessions, setSessions] = useState<InterviewSession[]>([]);
  const [active, setActive] = useState<InterviewSession | null>(null);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [streamStage, setStreamStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<InterviewReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const loadSessions = useCallback(async (id: string) => {
    try {
      setSessions(await fetchInterviewSessions(id));
    } catch (loadError) {
      console.warn('面试会话列表加载失败', loadError);
    }
  }, []);

  // 用户就绪后拉取历史会话
  useEffect(() => {
    if (!userId) return;
    void loadSessions(userId);
  }, [userId, loadSessions]);

  const activeId = active?.id;
  const activeStatus = active?.status;

  // 会话结束或中止后拉取评分报告（中止时已答题目仍计入）
  useEffect(() => {
    if (!activeId || (activeStatus !== 'FINISHED' && activeStatus !== 'ABORTED')) {
      setReport(null);
      setReportError(null);
      return;
    }
    let alive = true;
    setReportLoading(true);
    setReportError(null);
    fetchInterviewReport(activeId)
      .then((data) => {
        if (alive) setReport(data);
      })
      .catch((loadError: unknown) => {
        console.warn('面试报告加载失败', loadError);
        if (alive) setReportError('评分报告加载失败，已保留原始问答。');
      })
      .finally(() => {
        if (alive) setReportLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [activeId, activeStatus]);

  const selectSession = (session: InterviewSession | null) => {
    setActive(session);
    setAnswer('');
    setError(null);
    setReport(null);
    setReportError(null);
  };

  const handleStart = async () => {
    if (!userId) {
      setError('后端用户尚未就绪，请确认 FastAPI 服务已启动');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const session = await startInterviewSession(userId, jobRole, questionCount);
      selectSession(session);
      await loadSessions(userId);
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : '创建面试会话失败');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (!active) return;
    const text = answer.trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    setStreamStage('正在提交回答…');
    try {
      const result = await streamInterviewAnswer(active.id, text, {
        onStart: () => setStreamStage('评分中…'),
        onEvaluation: (payload) =>
          setStreamStage(payload.status === 'IN_PROGRESS' ? '已出本题评分…' : '正在生成报告…'),
        onSession: setActive,
        onReport: setReport,
      });
      if (result.session) setActive(result.session);
      if (result.report) setReport(result.report);
      setAnswer('');
      if (userId) await loadSessions(userId);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : '提交回答失败');
    } finally {
      setBusy(false);
      setStreamStage(null);
    }
  };

  const handleSkip = async () => {
    if (!active) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await skipInterviewQuestion(active.id);
      setActive(updated);
      setAnswer('');
      if (userId) await loadSessions(userId);
    } catch (skipError) {
      setError(skipError instanceof Error ? skipError.message : '跳过本题失败');
    } finally {
      setBusy(false);
    }
  };

  const handleAbort = async () => {
    if (!active) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await abortInterviewSession(active.id);
      setActive(updated);
      if (userId) await loadSessions(userId);
    } catch (abortError) {
      setError(abortError instanceof Error ? abortError.message : '中止面试失败');
    } finally {
      setBusy(false);
    }
  };

  const handleFinish = async () => {
    if (!active) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await finishInterviewSession(active.id);
      setActive(updated);
      if (userId) await loadSessions(userId);
    } catch (finishError) {
      setError(finishError instanceof Error ? finishError.message : '结束面试失败');
    } finally {
      setBusy(false);
    }
  };

  const total = active?.question_ids.length ?? 0;
  const answered = active?.turn_index ?? 0;
  const settled = active?.status === 'FINISHED' || active?.status === 'ABORTED';
  const aborted = active?.status === 'ABORTED';
  const pendingFollowUp = active?.pending_follow_up ?? null;
  const lastTurn = active && active.turns.length > 0 ? active.turns[active.turns.length - 1] : null;
  const lastTurnSkipped = lastTurn?.status === 'SKIPPED';
  const scoringMode = report?.scoringMode ?? 'rule';
  const scoringLabel = SCORING_LABELS[scoringMode] ?? scoringMode;
  const lastTurnIsLlm = lastTurn?.mode === 'llm';

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
            <Briefcase size={17} />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">求职中心</h2>
            <p className="text-xs text-slate-500">
              AI 模拟面试 · LLM 可用时自动评分，未配置或调用失败时降级规则评分 · 每次作答都会保存，可随时回看
            </p>
          </div>
        </div>
        <Link
          to="/interview/history"
          className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs text-slate-400 transition-colors hover:border-accent/40 hover:text-accent"
        >
          <BarChart3 size={13} />
          历史与统计
        </Link>
      </div>

      <div className="grid gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
        {/* 左列：开考配置 + 历史会话 */}
        <div className="space-y-5">
          <section className="rounded-xl border border-line bg-panel/70 p-5">
            <h3 className="text-sm font-medium text-slate-100">开始一场面试</h3>
            <label className="mt-4 block text-[11px] uppercase tracking-wider text-slate-500">
              目标岗位
            </label>
            <select
              value={jobRole}
              onChange={(event) => setJobRole(event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/50"
            >
              {JOB_ROLES.map((role) => (
                <option key={role.value} value={role.value}>
                  {role.label}
                </option>
              ))}
            </select>

            <label className="mt-4 block text-[11px] uppercase tracking-wider text-slate-500">
              题目数量
            </label>
            <select
              value={questionCount}
              onChange={(event) => setQuestionCount(Number(event.target.value))}
              className="mt-1.5 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/50"
            >
              {[1, 2, 3, 5].map((count) => (
                <option key={count} value={count}>
                  {count} 题
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleStart}
              disabled={busy}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg border border-accent/40 bg-accent/10 py-2 text-sm text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
              开始面试
            </button>

            {!userId && (
              <p className="mt-3 text-[11px] leading-5 text-amber-400/80">
                后端用户尚未就绪，当前无法创建会话。
              </p>
            )}
          </section>

          <section className="rounded-xl border border-line bg-panel/70 p-5">
            <h3 className="text-sm font-medium text-slate-100">历史会话</h3>
            {sessions.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">还没有面试记录。</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {sessions.map((session) => (
                  <li key={session.id}>
                    <button
                      type="button"
                      onClick={() => selectSession(session)}
                      className={[
                        'w-full rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                        active?.id === session.id
                          ? 'border-accent/50 bg-accent/10 text-slate-100'
                          : 'border-line bg-slate-900/40 text-slate-300 hover:border-slate-600',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10px] text-slate-500">{session.id}</span>
                        <span className={STATUS_CLASSES[session.status]}>
                          {STATUS_LABELS[session.status]}
                        </span>
                      </div>
                      <p className="mt-1">
                        {session.turn_index}/{session.question_ids.length} 题 ·{' '}
                        {new Date(session.created_at).toLocaleString('zh-CN', {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* 右列：当前题目 / 评分报告 */}
        <section className="flex min-h-[420px] flex-col rounded-xl border border-line bg-panel/70 p-6">
          {!active ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <Briefcase size={28} className="text-slate-600" />
              <p className="mt-3 text-sm text-slate-400">选择岗位与题数，开始一场模拟面试</p>
              <p className="mt-1 text-[11px] text-slate-500">
                题目按难度从题库抽取，并优先避开最近三次出过的题。
              </p>
            </div>
          ) : settled ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between">
                <div
                  className={`flex items-center gap-2 ${
                    aborted ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {aborted ? <XCircle size={18} /> : <CheckCircle2 size={18} />}
                  <span className="text-sm font-medium">
                    {aborted ? '本场面试已中止' : '本场面试已结束'}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500">
                  已作答 {active.turns.filter((item) => item.score != null).length} 题
                  {report && report.skippedCount > 0 ? ` · 跳过 ${report.skippedCount} 题` : ''}
                </span>
              </div>

              {aborted && (
                <p className="mt-2 text-[11px] leading-5 text-slate-500">
                  中止后不再出题；已作答题目仍计入报告，未作答题目按跳过处理。
                </p>
              )}

              {report && (
                <div className="mt-4 rounded-xl border border-line bg-slate-900/40 p-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="flex items-end gap-3">
                      <span className="text-4xl font-semibold text-slate-100">
                        {report.totalScore}
                      </span>
                      <span className="pb-1 text-xs text-slate-500">/ 100 · 加权总分</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-xs text-accent">
                        {report.grade}
                      </span>
                      <span
                        className={`rounded-full border px-3 py-1 text-[11px] ${scoringBadgeClass(scoringMode)}`}
                      >
                        {scoringLabel}
                      </span>
                      <span className="rounded-full border border-line px-3 py-1 text-[11px] text-slate-400">
                        {report.ragMode === 'hybrid'
                          ? '混合检索依据（词法 + 向量）'
                          : report.ragMode === 'hybrid+embedding'
                            ? '混合检索依据（词法 + 外部向量）'
                            : report.ragMode === 'lexical'
                              ? '词法检索依据'
                              : report.ragMode}
                        {report.lowEvidenceCount > 0
                          ? ` · ${report.lowEvidenceCount} 题依据不足`
                          : ''}
                      </span>
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] leading-5 text-slate-500">{report.scoringNote}</p>

                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {Object.entries(DIMENSION_LABELS).map(([key, label]) => {
                      const value = report.dimensions[key] ?? 0;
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
                </div>
              )}

              {report && report.skippedQuestions.length > 0 && (
                <div className="mt-4 rounded-xl border border-slate-600/40 bg-slate-900/40 p-4">
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <SkipForward size={14} />
                    <span>已跳过 {report.skippedCount} 题（不计分）</span>
                  </div>
                  <ul className="mt-2 space-y-1.5">
                    {report.skippedQuestions.map((item) => (
                      <li key={item.questionId} className="text-[11px] leading-5 text-slate-400">
                        <span className="mr-2 rounded border border-slate-600/50 px-1.5 py-0.5 text-[10px] text-slate-400">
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

              {report && report.weakNodes.length > 0 && (
                <div className="mt-4">
                  <div className="flex items-center gap-2 text-xs text-amber-300">
                    <BookOpen size={14} />
                    <span>待巩固知识点</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {report.weakNodes.map((node) => (
                      <Link
                        key={node.nodeId}
                        to={`/route/${ROUTE_BY_CATEGORY[node.category] ?? 'hardware'}`}
                        className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[11px] text-amber-200 transition-colors hover:bg-amber-400/20"
                      >
                        {node.title} · {node.score} 分
                      </Link>
                    ))}
                  </div>
                  {report.recommendations.length > 0 && (
                    <ul className="mt-2 space-y-1 text-[11px] text-slate-500">
                      {report.recommendations.map((item) => (
                        <li key={item}>· {item}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {reportLoading && (
                <p className="mt-4 flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 size={13} className="animate-spin" /> 正在生成评分报告…
                </p>
              )}
              {reportError && (
                <p className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {reportError}
                </p>
              )}

              <ol className="mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
                {(report?.perQuestion ?? []).map((item) => (
                  <li
                    key={item.questionId}
                    className="rounded-lg border border-line bg-slate-900/40 p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-xs text-slate-400">{item.question}</p>
                      <div className="flex shrink-0 items-center gap-2">
                        {item.lowEvidence && (
                          <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                            依据不足
                          </span>
                        )}
                        <span className="text-sm font-medium text-slate-200">{item.score}</span>
                      </div>
                    </div>
                    <p className="mt-2 whitespace-pre-line text-sm text-slate-200">{item.answer}</p>

                    {(item.hits.length > 0 || item.misses.length > 0) && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {item.hits.map((word) => (
                          <span
                            key={`hit-${word}`}
                            className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300"
                          >
                            {word}
                          </span>
                        ))}
                        {item.misses.map((word) => (
                          <span
                            key={`miss-${word}`}
                            className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300"
                          >
                            缺 {word}
                          </span>
                        ))}
                      </div>
                    )}

                    {item.feedback && (
                      <p className="mt-2 text-[11px] leading-5 text-slate-500">{item.feedback}</p>
                    )}

                    {item.troubleshooting &&
                      (() => {
                        const nodes = [
                          ...(item.troubleshooting?.symptoms ?? []),
                          ...(item.troubleshooting?.causes ?? []),
                          ...(item.troubleshooting?.actions ?? []),
                        ];
                        if (nodes.length === 0) return null;
                        return (
                          <div className="mt-2 border-t border-line pt-2">
                            <p className="text-[10px] uppercase tracking-wider text-slate-600">
                              排查线索
                            </p>
                            <div className="mt-1 flex flex-wrap gap-1.5">
                              {nodes.map((node) => (
                                <Link
                                  key={node.id}
                                  to="/knowledge"
                                  onClick={() => setActivePartId(node.id)}
                                  className="rounded border border-line bg-slate-900/40 px-1.5 py-0.5 text-[10px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
                                >
                                  {node.title}
                                </Link>
                              ))}
                            </div>
                          </div>
                        );
                      })()}
                    {item.followUpAnswers.length > 0 && (
                      <div className="mt-2 border-l border-line pl-3">
                        <p className="text-[10px] uppercase tracking-wider text-slate-600">
                          追问补充
                        </p>
                        {item.followUpAnswers.map((text) => (
                          <p key={text} className="mt-1 text-xs text-slate-300">
                            {text}
                          </p>
                        ))}
                      </div>
                    )}
                    {item.evidence.length > 0 && (
                      <div className="mt-2 border-l border-line pl-3">
                        <p className="text-[10px] uppercase tracking-wider text-slate-600">
                          知识库依据
                        </p>
                        {item.evidence.map((evidence) => (
                          <div key={evidence.node_id} className="mt-1.5">
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span className="text-slate-300">{evidence.title}</span>
                              {evidence.section && (
                                <span className="rounded border border-line px-1.5 py-0.5 text-[10px] text-slate-500">
                                  § {evidence.section}
                                </span>
                              )}
                              {typeof evidence.offset_start === 'number' &&
                                typeof evidence.offset_end === 'number' && (
                                  <span className="font-mono text-[10px] text-slate-600">
                                    字符 {evidence.offset_start}–{evidence.offset_end}
                                  </span>
                                )}
                              <span className="font-mono text-slate-600">
                                {Math.round(evidence.score * 100)}%
                              </span>
                            </div>
                            <p className="mt-0.5 line-clamp-2 text-[11px] leading-5 text-slate-500">
                              {evidence.snippet}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                    {item.sources.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {item.sources.map((url) => (
                          <a
                            key={url}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[10px] text-accent/80 underline decoration-dotted hover:text-accent"
                          >
                            {url}
                          </a>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ol>

              {!reportLoading && !report && !reportError && (
                <p className="mt-4 text-xs text-slate-500">暂无可展示的评分报告。</p>
              )}
            </div>
          ) : (
            <div className="flex flex-1 flex-col">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-mono">{active.id}</span>
                <span>
                  第 {Math.min(answered + 1, total)} / {total} 题
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-400 transition-all duration-500"
                  style={{ width: `${total === 0 ? 0 : (answered / total) * 100}%` }}
                />
              </div>

              <p className="mt-6 text-[11px] uppercase tracking-wider text-slate-500">
                {active.next_question
                  ? `难度 ${active.next_question.difficulty} · ${active.next_question.id}`
                  : '题目加载中'}
              </p>
              <h3 className="mt-2 text-base leading-7 text-slate-100">
                {active.next_question?.question ?? '暂无下一题'}
              </h3>

              {pendingFollowUp && (
                <div className="mt-4 rounded-lg border border-amber-400/30 bg-amber-400/10 p-4">
                  <p className="text-[11px] uppercase tracking-wider text-amber-300">
                    追问 · 回答后本题才计分
                  </p>
                  <p className="mt-1 text-sm leading-6 text-amber-100">{pendingFollowUp}</p>
                </div>
              )}

              {lastTurn?.score != null && (
                <div className="mt-4 rounded-lg border border-line bg-slate-900/40 p-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {lastTurn.pending ? '当前评分（待追问）' : '本题评估'} ·{' '}
                      {lastTurnIsLlm ? 'LLM 评分' : '规则评分'}
                    </span>
                    <span className="text-sm text-slate-200">
                      {lastTurn.score} / {lastTurnIsLlm ? 100 : 70}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {lastTurn.hits.map((word) => (
                      <span
                        key={`last-hit-${word}`}
                        className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300"
                      >
                        {word}
                      </span>
                    ))}
                    {lastTurn.misses.map((word) => (
                      <span
                        key={`last-miss-${word}`}
                        className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300"
                      >
                        缺 {word}
                      </span>
                    ))}
                  </div>
                  {lastTurn.feedback && (
                    <p className="mt-2 text-[11px] leading-5 text-slate-500">{lastTurn.feedback}</p>
                  )}
                </div>
              )}

              {lastTurnSkipped && (
                <p className="mt-4 rounded-lg border border-slate-600/40 bg-slate-900/40 px-3 py-2 text-[11px] text-slate-400">
                  上一题已跳过（
                  {SKIP_REASON_LABELS[lastTurn?.skip_reason ?? ''] ?? '未作答'}），不计分。
                </p>
              )}

              <textarea
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                rows={7}
                placeholder={
                  pendingFollowUp
                    ? '针对追问补充说明，可直接补齐缺失的关键点……'
                    : '按「原理 → 排查步骤 → 结论」的顺序作答……'
                }
                className="mt-4 w-full resize-none rounded-lg border border-line bg-slate-900/60 p-3 text-sm leading-6 text-slate-200 outline-none placeholder:text-slate-600 focus:border-accent/50"
              />

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  {streamStage ?? `${answer.length} / 4000`}
                </span>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={handleSkip}
                    disabled={busy}
                    className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-xs text-slate-400 transition-colors hover:border-slate-600 hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <SkipForward size={12} />
                    跳过本题
                  </button>
                  <button
                    type="button"
                    onClick={handleFinish}
                    disabled={busy}
                    className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-xs text-slate-400 transition-colors hover:border-slate-600 hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Square size={12} />
                    结束面试
                  </button>
                  <button
                    type="button"
                    onClick={handleAbort}
                    disabled={busy}
                    className="flex items-center gap-1.5 rounded-lg border border-rose-500/30 px-3 py-2 text-xs text-rose-300 transition-colors hover:border-rose-500/60 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <XCircle size={12} />
                    中止面试
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={busy || answer.trim().length === 0}
                    className="flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-sm text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                    {pendingFollowUp ? '提交追问' : '提交回答'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {error && (
            <p className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </p>
          )}

          {settled && report && (
            <p className="mt-3 flex items-center gap-1.5 text-[10px] text-slate-600">
              <BarChart3 size={11} />
              总分按难度加权：易题 ×0.8、难题 ×1.2；等级线 85 / 70 / 60。
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
