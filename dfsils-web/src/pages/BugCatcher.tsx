import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  Flame,
  Loader2,
  Search,
  Wrench,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  fetchBugScenarios,
  runBugCheck,
  submitBugDiagnosis,
  type BugDiagnoseResult,
  type BugcatcherOverview,
  type BugCheckResult,
} from '../api/game';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';

/**
 * 疑难解析（Bug Catcher，设计文档 0.4 / Sprint 7）
 * 三台“坏掉的无人机”分别对应线序、参数、代码故障：先点检查项看脚本化回显，
 * 再提交根因判断。判定与解析全部由后端给出，判错时不下发答案，保留再次排查的空间。
 */
export default function BugCatcher() {
  const userId = useAppStore((s) => s.userId);
  const setUser = useAppStore((s) => s.setUser);

  const [overview, setOverview] = useState<BugcatcherOverview | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<Record<string, BugCheckResult>>({});
  const [selectedCause, setSelectedCause] = useState<string | null>(null);
  const [result, setResult] = useState<BugDiagnoseResult | null>(null);
  const [busyCheckId, setBusyCheckId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchBugScenarios(userId)
      .then((data) => {
        if (!alive) return;
        setOverview(data);
        setActiveId((current) => current ?? data.scenarios[0]?.id ?? null);
      })
      .catch((reason: unknown) => {
        console.warn('故障场景加载失败', reason);
        if (alive) setError('故障场景加载失败，请确认后端已启动。');
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  const active = useMemo(
    () => overview?.scenarios.find((scenario) => scenario.id === activeId) ?? null,
    [overview, activeId],
  );

  const switchScenario = (scenarioId: string) => {
    setActiveId(scenarioId);
    setOutputs({});
    setSelectedCause(null);
    setResult(null);
    setError(null);
  };

  const executeCheck = async (checkId: string) => {
    if (!active || busyCheckId) return;
    setError(null);
    setBusyCheckId(checkId);
    try {
      const checked = await runBugCheck(active.id, checkId, userId);
      setOutputs((prev) => ({ ...prev, [checkId]: checked }));
    } catch (reason) {
      console.warn('检查项执行失败', reason);
      setError('检查执行失败，请确认后端已启动。');
    } finally {
      setBusyCheckId(null);
    }
  };

  const submit = async () => {
    if (!active || !selectedCause || !userId || submitting || active.solved) return;
    setError(null);
    setSubmitting(true);
    try {
      const diagnosed = await submitBugDiagnosis(active.id, selectedCause, userId);
      setResult(diagnosed);
      if (diagnosed.solved) {
        setOverview((prev) => {
          if (!prev) return prev;
          const scenarios = prev.scenarios.map((scenario) =>
            scenario.id === active.id ? { ...scenario, solved: true } : scenario,
          );
          return {
            ...prev,
            scenarios,
            solvedCount: scenarios.filter((scenario) => scenario.solved).length,
          };
        });
      }
      if (diagnosed.xpAwarded > 0) {
        const user = await fetchUser(userId);
        if (user) setUser(user);
      }
    } catch (reason) {
      console.warn('根因提交失败', reason);
      setError('诊断提交失败，请确认后端已启动。');
    } finally {
      setSubmitting(false);
    }
  };

  const solvedCount = overview?.solvedCount ?? 0;

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
          <Bug size={17} />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">疑难解析</h2>
          <p className="text-xs text-slate-500">
            给一台“坏掉的无人机”做故障排查 · 线序 / 参数 / 代码三类根因
          </p>
        </div>
      </div>

      {!userId && (
        <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">后端用户尚未就绪，暂时无法记录排查过程</p>
          <p className="mt-1 text-[11px] text-slate-500">
            确认 FastAPI 已启动后刷新页面，系统会自动注册学习者账号。
          </p>
        </div>
      )}

      {userId && error && (
        <p className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-300">
          {error}
        </p>
      )}

      {userId && (
        <div className="grid gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
          {/* 场景列表 */}
          <section className="h-fit rounded-xl border border-line bg-panel/70 p-5">
            <div className="flex items-baseline justify-between">
              <h3 className="text-sm font-medium text-slate-100">故障机队列</h3>
              <span className="font-mono text-[11px] text-slate-500">
                {solvedCount}/{overview?.total ?? 0}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              每修好一台 +{overview?.xpPerScenario ?? 25} XP，判错不扣分
            </p>

            <ol className="mt-4 space-y-2">
              {(overview?.scenarios ?? []).map((scenario) => (
                <li key={scenario.id}>
                  <button
                    type="button"
                    onClick={() => switchScenario(scenario.id)}
                    className={[
                      'w-full rounded-lg border px-3 py-2.5 text-left transition-colors',
                      scenario.id === activeId
                        ? 'border-accent/50 bg-accent/10'
                        : 'border-line bg-slate-900/30 hover:border-slate-600',
                    ].join(' ')}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-slate-200">{scenario.title}</span>
                      {scenario.solved ? (
                        <CheckCircle2 size={13} className="shrink-0 text-emerald-400" />
                      ) : (
                        <AlertTriangle size={13} className="shrink-0 text-amber-400" />
                      )}
                    </span>
                    <span className="mt-1 flex items-center gap-2 text-[10px] text-slate-500">
                      <span className="rounded border border-line px-1 py-0.5">
                        {scenario.categoryLabel}
                      </span>
                      <span>难度 {scenario.difficulty}</span>
                      <span>{scenario.checks.length} 项检查</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </section>

          {/* 场景详情 */}
          <section className="rounded-xl border border-line bg-panel/70 p-5">
            {!active ? (
              <p className="rounded-lg border border-dashed border-line px-4 py-12 text-center text-xs text-slate-500">
                暂无可排查的故障机
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium text-slate-100">{active.title}</h3>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {active.categoryLabel} · 难度 {active.difficulty} · {active.id}
                    </p>
                  </div>
                  {active.solved ? (
                    <span className="flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-400">
                      <CheckCircle2 size={11} />
                      已修复
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
                      <Flame size={11} />
                      待排查
                    </span>
                  )}
                </div>

                <div className="mt-4 rounded-lg border border-amber-500/20 bg-amber-500/5 px-4 py-3">
                  <p className="text-[10px] uppercase tracking-wider text-amber-400/80">故障现象</p>
                  <p className="mt-1 text-[13px] leading-6 text-slate-200">{active.symptom}</p>
                </div>

                <p className="mt-3 text-[11px] leading-5 text-slate-500">提示：{active.hint}</p>

                {/* 排查步骤 */}
                <div className="mt-5">
                  <h4 className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                    <Search size={13} className="text-accent" />
                    排查步骤
                  </h4>
                  <ul className="mt-2 space-y-2">
                    {active.checks.map((check) => {
                      const output = outputs[check.id];
                      return (
                        <li key={check.id} className="rounded-lg border border-line bg-slate-900/30">
                          <div className="flex items-center justify-between gap-3 px-3 py-2">
                            <span className="text-xs text-slate-300">{check.label}</span>
                            {output ? (
                              <span className="shrink-0 text-[10px] text-slate-500">已执行</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => executeCheck(check.id)}
                                disabled={busyCheckId !== null}
                                className="flex shrink-0 items-center gap-1 rounded border border-line px-2 py-1 text-[10px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                {busyCheckId === check.id && (
                                  <Loader2 size={10} className="animate-spin" />
                                )}
                                执行检查
                              </button>
                            )}
                          </div>
                          {output && (
                            <div className="border-t border-line px-3 py-2">
                              <pre className="whitespace-pre-wrap break-all font-mono text-[11px] leading-5 text-slate-400">
                                {output.output}
                              </pre>
                              {output.clue && (
                                <p className="mt-1 flex items-center gap-1 text-[10px] text-amber-400">
                                  <AlertTriangle size={10} />
                                  关键线索
                                </p>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {/* 根因判断 */}
                <div className="mt-5">
                  <h4 className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                    <Wrench size={13} className="text-accent" />
                    判断根因
                  </h4>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {active.causes.map((cause) => (
                      <button
                        key={cause.id}
                        type="button"
                        disabled={active.solved}
                        onClick={() => setSelectedCause(cause.id)}
                        className={[
                          'rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                          selectedCause === cause.id
                            ? 'border-accent/60 bg-accent/10 text-accent'
                            : 'border-line bg-slate-900/30 text-slate-300 hover:border-slate-600',
                          active.solved ? 'cursor-not-allowed opacity-50' : '',
                        ].join(' ')}
                      >
                        {cause.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={submit}
                    disabled={!selectedCause || active.solved || submitting}
                    className="mt-3 flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-xs text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {submitting && <Loader2 size={12} className="animate-spin" />}
                    {active.solved ? '该故障已修复' : '提交诊断'}
                  </button>
                </div>

                {result && (
                  <div
                    className={[
                      'mt-4 rounded-lg border px-4 py-3',
                      result.correct
                        ? 'border-emerald-500/30 bg-emerald-500/10'
                        : 'border-rose-500/30 bg-rose-500/10',
                    ].join(' ')}
                  >
                    <p
                      className={[
                        'flex items-center gap-1.5 text-xs',
                        result.correct ? 'text-emerald-300' : 'text-rose-300',
                      ].join(' ')}
                    >
                      {result.correct ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                      {result.correct
                        ? `根因判断正确：${result.answerLabel}`
                        : `根因判断不对（第 ${result.attempts} 次尝试），结合线索再排查一次`}
                    </p>
                    {result.correct && (
                      <>
                        <p className="mt-2 text-[12px] leading-6 text-slate-300">
                          {result.explanation}
                        </p>
                        <p className="mt-1 text-[12px] leading-6 text-slate-400">
                          修复方案：{result.fix}
                        </p>
                        {result.xpAwarded > 0 && (
                          <p className="mt-1 font-mono text-[11px] text-accent">
                            +{result.xpAwarded} XP（已写入黑匣子）
                          </p>
                        )}
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
