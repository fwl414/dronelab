import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  History,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  fetchMistakes,
  fetchTimeline,
  type ActionLogEntry,
  type Mistake,
} from '../api/review';
import { useAppStore } from '../store/useAppStore';

/**
 * 复盘中心（Sprint 7）
 * 左侧错题本来自黑匣子里的答错记录，右侧把探索与练习两个会话合并成一条时间轴，
 * 支持逐步回放并标红错误步骤。所有数据都由后端按真实记录推导，不在前端编造。
 */

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const describeAction = (entry: ActionLogEntry): { label: string; detail: string } => {
  if (entry.actionType === 'PART_DISCOVER') {
    return { label: '探索部件', detail: entry.payload.nodeId ?? '未知部件' };
  }
  if (entry.actionType === 'QUIZ_ANSWER') {
    return {
      label: entry.payload.correct ? '答对题目' : '答错题目',
      detail: entry.payload.quizId ?? '未知题目',
    };
  }
  if (entry.actionType === 'WIRE_CONNECT') {
    const { startPort, endPort } = entry.payload;
    return {
      label: entry.payload.correct ? '接线正确' : '接线接错',
      detail: startPort && endPort ? `${startPort} → ${endPort}` : (entry.payload.taskId ?? '接线沙盘'),
    };
  }
  return { label: entry.actionType, detail: '' };
};

const formatTime = (timestamp: string): string =>
  new Date(timestamp).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

export default function Review() {
  const userId = useAppStore((s) => s.userId);
  const progressNodes = useAppStore((s) => s.progressNodes);
  const setActivePartId = useAppStore((s) => s.setActivePartId);

  const [mistakes, setMistakes] = useState<Mistake[]>([]);
  const [timeline, setTimeline] = useState<ActionLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  // 区分“接口失败”和“确实没有错题”，避免失败时误报空态
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    setLoading(true);
    setError(false);
    Promise.all([fetchMistakes(userId), fetchTimeline(userId)])
      .then(([mistakeList, logs]) => {
        if (!alive) return;
        setMistakes(mistakeList);
        setTimeline(logs);
        setStep(0);
      })
      .catch((reason: unknown) => {
        console.warn('复盘数据加载失败', reason);
        if (alive) setError(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [userId, reloadKey]);

  // 通关统计只算带随堂练习的关卡，阅读章节不计入分母
  const quizNodes = progressNodes.filter((node) => node.quizTotal > 0);
  const completedCount = quizNodes.filter((node) => node.completed).length;
  const weakCount = progressNodes.filter((node) => node.weak).length;
  const openMistakes = mistakes.filter((mistake) => !mistake.mastered).length;
  const current = timeline[step];

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
          <History size={17} />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">复盘中心</h2>
          <p className="text-xs text-slate-500">
            错题本与黑匣子时间轴 · 数据来自 GET /api/review/mistakes 与 /api/action-logs
          </p>
        </div>
      </div>

      {!userId && (
        <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">后端用户尚未就绪，暂时无法读取复盘数据</p>
          <p className="mt-1 text-[11px] text-slate-500">
            确认 FastAPI 已启动后刷新页面，系统会自动注册学习者账号。
          </p>
        </div>
      )}

      {userId && (
        <>
          <section className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-line bg-panel/70 px-5 py-4">
              <p className="text-[11px] uppercase tracking-wider text-slate-500">已完成关卡</p>
              <p className="mt-1 font-mono text-2xl text-slate-100">
                {completedCount}
                <span className="text-sm text-slate-500"> / {quizNodes.length}</span>
              </p>
              <p className="mt-1 text-[11px] text-slate-500">练习关卡全部答对即通关</p>
            </div>
            <div className="rounded-xl border border-line bg-panel/70 px-5 py-4">
              <p className="text-[11px] uppercase tracking-wider text-slate-500">待巩固知识点</p>
              <p className="mt-1 font-mono text-2xl text-amber-400">{weakCount}</p>
              <p className="mt-1 text-[11px] text-slate-500">仍有答错未订正的题目</p>
            </div>
            <div className="rounded-xl border border-line bg-panel/70 px-5 py-4">
              <p className="text-[11px] uppercase tracking-wider text-slate-500">未订正错题</p>
              <p className="mt-1 font-mono text-2xl text-rose-400">{openMistakes}</p>
              <p className="mt-1 text-[11px] text-slate-500">共记录 {mistakes.length} 道错题</p>
            </div>
            <div className="rounded-xl border border-line bg-panel/70 px-5 py-4">
              <p className="text-[11px] uppercase tracking-wider text-slate-500">黑匣子记录</p>
              <p className="mt-1 font-mono text-2xl text-slate-100">{timeline.length}</p>
              <p className="mt-1 text-[11px] text-slate-500">探索 + 练习 + 接线三个会话</p>
            </div>
          </section>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
            {/* 错题本 */}
            <section className="rounded-xl border border-line bg-panel/70 p-5">
              <div className="flex items-baseline justify-between">
                <h3 className="text-sm font-medium text-slate-100">错题本</h3>
                <span className="text-[11px] text-slate-500">
                  {loading ? '加载中…' : `${mistakes.length} 条记录`}
                </span>
              </div>

              {error && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
                  <span>复盘数据加载失败，请确认后端已连接。</span>
                  <button
                    type="button"
                    onClick={() => setReloadKey((value) => value + 1)}
                    className="flex items-center gap-1 rounded border border-rose-500/30 px-2 py-0.5 text-[11px] text-rose-200 transition-colors hover:bg-rose-500/15"
                  >
                    <RotateCcw size={11} />
                    重试
                  </button>
                </div>
              )}

              {!loading && !error && mistakes.length === 0 ? (
                <p className="mt-4 rounded-lg border border-dashed border-line px-4 py-8 text-center text-xs text-slate-500">
                  还没有错题。进入关卡点击「随堂练习」作答后，答错的题目会回到这里。
                </p>
              ) : error ? null : (
                <ol className="mt-4 space-y-3">
                  {mistakes.map((mistake) => (
                    <li
                      key={mistake.quizId}
                      className="rounded-lg border border-line bg-slate-900/40 p-4"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-xs text-slate-400">{mistake.nodeTitle}</p>
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] ${
                            mistake.mastered
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                          }`}
                        >
                          {mistake.mastered ? '已订正' : `答错 ${mistake.wrongCount} 次`}
                        </span>
                      </div>

                      <p className="mt-2 text-[13px] leading-6 text-slate-200">
                        {mistake.question}
                      </p>

                      <div className="mt-2 space-y-1">
                        {mistake.options.map((option, index) => (
                          <p
                            key={option}
                            className={`flex items-center gap-2 rounded px-2 py-1 text-xs ${
                              index === mistake.answerIndex
                                ? 'bg-emerald-500/10 text-emerald-300'
                                : 'text-slate-500'
                            }`}
                          >
                            <span className="font-mono text-[10px]">
                              {OPTION_LETTERS[index] ?? index + 1}
                            </span>
                            <span>{option}</span>
                            {index === mistake.answerIndex && (
                              <CheckCircle2 size={12} className="ml-auto shrink-0" />
                            )}
                          </p>
                        ))}
                      </div>

                      {mistake.explanation && (
                        <p className="mt-2 text-[11px] leading-5 text-slate-400">
                          {mistake.explanation}
                        </p>
                      )}

                      <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
                        <span>最近答错：{formatTime(mistake.lastWrongAt)}</span>
                        <button
                          type="button"
                          onClick={() => setActivePartId(mistake.nodeId)}
                          className="text-accent transition-colors hover:text-accent/80"
                        >
                          回到知识点
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {/* 黑匣子时间轴 */}
            <section className="flex flex-col rounded-xl border border-line bg-panel/70 p-5">
              <div className="flex items-baseline justify-between">
                <h3 className="text-sm font-medium text-slate-100">黑匣子回放</h3>
                <span className="font-mono text-[11px] text-slate-500">
                  {timeline.length === 0 ? '0 步' : `${step + 1} / ${timeline.length} 步`}
                </span>
              </div>

              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep((value) => Math.max(0, value - 1))}
                  disabled={timeline.length === 0 || step === 0}
                  className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft size={12} />
                  上一步
                </button>
                <button
                  type="button"
                  onClick={() => setStep((value) => Math.min(timeline.length - 1, value + 1))}
                  disabled={timeline.length === 0 || step >= timeline.length - 1}
                  className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
                >
                  下一步
                  <ChevronRight size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => setStep(0)}
                  disabled={timeline.length === 0}
                  aria-label="重新开始回放"
                  className="ml-auto flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-slate-400 transition-colors hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RotateCcw size={12} />
                  重播
                </button>
              </div>

              {current && (
                <p className="mt-3 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-[11px] leading-5 text-slate-300">
                  当前步骤：{describeAction(current).label} ·{' '}
                  <span className="font-mono text-accent">{describeAction(current).detail}</span>
                </p>
              )}

              {timeline.length === 0 ? (
                <p className="mt-4 rounded-lg border border-dashed border-line px-4 py-8 text-center text-xs text-slate-500">
                  黑匣子还没有记录。去实验室探索部件或在关卡里作答后即可回放。
                </p>
              ) : (
                <ol className="mt-3 max-h-[460px] flex-1 space-y-1.5 overflow-y-auto pr-1">
                  {timeline.map((entry, index) => {
                    const { label, detail } = describeAction(entry);
                    const isError =
                      (entry.actionType === 'QUIZ_ANSWER' || entry.actionType === 'WIRE_CONNECT') &&
                      entry.payload.correct === false;
                    const isCorrect =
                      (entry.actionType === 'QUIZ_ANSWER' || entry.actionType === 'WIRE_CONNECT') &&
                      entry.payload.correct === true;
                    return (
                      <li key={entry.id}>
                        <button
                          type="button"
                          onClick={() => setStep(index)}
                          className={[
                            'flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-[11px] transition-colors',
                            index === step
                              ? 'border-accent/50 bg-accent/10 text-slate-100'
                              : 'border-line bg-slate-900/30 text-slate-400 hover:border-slate-600',
                          ].join(' ')}
                        >
                          <span className="font-mono text-[10px] text-slate-500">
                            {formatTime(entry.timestamp)}
                          </span>
                          <span className="flex-1 truncate">{label}</span>
                          <span className="max-w-[96px] truncate font-mono text-[10px] text-slate-500">
                            {detail}
                          </span>
                          {isError && <XCircle size={12} className="shrink-0 text-rose-400" />}
                          {isCorrect && (
                            <CheckCircle2 size={12} className="shrink-0 text-emerald-400" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}

              <p className="mt-3 border-t border-line pt-3 text-[10px] leading-5 text-slate-500">
                红线提示为答错步骤：在错题本里订正后，时间轴仍保留历史，但关卡会从「待巩固」恢复。
              </p>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
