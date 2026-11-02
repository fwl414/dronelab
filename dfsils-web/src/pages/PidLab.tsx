import {
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Loader2,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Target,
  Timer,
  TrendingUp,
  Waves,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  fetchPidLab,
  simulatePid,
  type PidGains,
  type PidLabOverview,
  type PidScenario,
  type PidSimulateResult,
} from '../api/pidLab';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';

const CHART_WIDTH = 720;
const CHART_HEIGHT = 260;
const PADDING = { left: 48, right: 16, top: 16, bottom: 30 };

/** 阶跃响应折线图：只画输出与目标线，控制量放到指标区文字说明 */
function ResponseChart({
  scenario,
  result,
}: {
  scenario: PidScenario;
  result: PidSimulateResult | null;
}) {
  if (!result || result.samples.length === 0) {
    return (
      <div className="flex h-[260px] items-center justify-center rounded-lg border border-dashed border-line bg-slate-900/30 text-xs text-slate-500">
        调整滑杆后点击「运行仿真」，这里会画出阶跃响应曲线
      </div>
    );
  }

  const samples = result.samples;
  const outputs = samples.map((sample) => sample.output);
  const rawMax = Math.max(scenario.target, ...outputs);
  const rawMin = Math.min(0, ...outputs);
  const span = Math.max(rawMax - rawMin, scenario.target * 0.2, 1e-6);
  const yMax = rawMax + span * 0.08;
  const yMin = rawMin - span * 0.08;

  const plotWidth = CHART_WIDTH - PADDING.left - PADDING.right;
  const plotHeight = CHART_HEIGHT - PADDING.top - PADDING.bottom;
  const x = (t: number) => PADDING.left + (t / scenario.duration) * plotWidth;
  const y = (value: number) =>
    PADDING.top + ((yMax - value) / (yMax - yMin)) * plotHeight;

  const outputPoints = samples
    .map((sample) => `${x(sample.t).toFixed(1)},${y(sample.output).toFixed(1)}`)
    .join(' ');

  const yTicks = Array.from({ length: 5 }, (_, index) => {
    const value = yMin + ((yMax - yMin) * index) / 4;
    return { value, y: y(value) };
  });
  const xTicks = Array.from({ length: 5 }, (_, index) => {
    const time = (scenario.duration * index) / 4;
    return { time, x: x(time) };
  });

  return (
    <svg
      role="img"
      aria-label="阶跃响应曲线"
      viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
      className="w-full rounded-lg border border-line bg-slate-950/60"
    >
      {/* 网格与刻度 */}
      {yTicks.map((tick) => (
        <g key={`y-${tick.value}`}>
          <line
            x1={PADDING.left}
            x2={CHART_WIDTH - PADDING.right}
            y1={tick.y}
            y2={tick.y}
            stroke="#1e293b"
            strokeWidth={1}
          />
          <text x={PADDING.left - 8} y={tick.y + 3} fill="#64748b" fontSize={9} textAnchor="end">
            {tick.value.toFixed(2)}
          </text>
        </g>
      ))}
      {xTicks.map((tick) => (
        <g key={`x-${tick.time}`}>
          <line
            x1={tick.x}
            x2={tick.x}
            y1={PADDING.top}
            y2={CHART_HEIGHT - PADDING.bottom}
            stroke="#1e293b"
            strokeWidth={1}
          />
          <text
            x={tick.x}
            y={CHART_HEIGHT - PADDING.bottom + 14}
            fill="#64748b"
            fontSize={9}
            textAnchor="middle"
          >
            {tick.time.toFixed(1)}s
          </text>
        </g>
      ))}

      {/* 目标值 */}
      <line
        x1={PADDING.left}
        x2={CHART_WIDTH - PADDING.right}
        y1={y(scenario.target)}
        y2={y(scenario.target)}
        stroke="#22d3ee"
        strokeWidth={1.2}
        strokeDasharray="6 4"
      />
      <text
        x={CHART_WIDTH - PADDING.right}
        y={y(scenario.target) - 4}
        fill="#22d3ee"
        fontSize={9}
        textAnchor="end"
      >
        target {scenario.target.toFixed(2)} {scenario.unit}
      </text>

      {/* 输出曲线 */}
      <polyline
        points={outputPoints}
        fill="none"
        stroke="#38bdf8"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <text x={PADDING.left + 4} y={PADDING.top + 10} fill="#7dd3fc" fontSize={10}>
        输出
      </text>
    </svg>
  );
}

function formatMetric(value: number | null, digits = 2, suffix = ''): string {
  return value === null ? '—' : `${value.toFixed(digits)}${suffix}`;
}

function MetricCard({
  label,
  value,
  hint,
  ok,
}: {
  label: string;
  value: string;
  hint: string;
  ok: boolean | null;
}) {
  return (
    <div className="rounded-lg border border-line bg-slate-900/30 px-4 py-3">
      <p className="text-[10px] uppercase tracking-wider text-slate-500">{label}</p>
      <p
        className={[
          'mt-1 font-mono text-lg',
          ok === null
            ? 'text-slate-300'
            : ok
              ? 'text-emerald-300'
              : 'text-amber-300',
        ].join(' ')}
      >
        {value}
      </p>
      <p className="mt-0.5 text-[10px] text-slate-500">{hint}</p>
    </div>
  );
}

/**
 * PID 调参台：两个静态被控对象（姿态角环 / 高度保持环），
 * 拖动 Kp/Ki/Kd 后由后端跑固定步长仿真，返回阶跃曲线、指标和调参建议。
 */
export default function PidLab() {
  const userId = useAppStore((s) => s.userId);
  const setUser = useAppStore((s) => s.setUser);

  const [overview, setOverview] = useState<PidLabOverview | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [gains, setGains] = useState<PidGains | null>(null);
  const [result, setResult] = useState<PidSimulateResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchPidLab(userId)
      .then((data) => {
        if (!alive) return;
        setOverview(data);
        setActiveId((current) => current ?? data.scenarios[0]?.id ?? null);
      })
      .catch((reason: unknown) => {
        console.warn('PID 场景加载失败', reason);
        if (alive) setError('调参场景加载失败，请确认后端已启动。');
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  const active = useMemo(
    () => overview?.scenarios.find((scenario) => scenario.id === activeId) ?? null,
    [overview, activeId],
  );

  useEffect(() => {
    if (!active) return;
    setGains({ kp: active.kp.default, ki: active.ki.default, kd: active.kd.default });
    setResult(null);
    // 只跟随场景切换重置；仿真后 overview 更新不应清掉结果
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id]);

  const switchScenario = (scenario: PidScenario) => {
    setActiveId(scenario.id);
    setGains({ kp: scenario.kp.default, ki: scenario.ki.default, kd: scenario.kd.default });
    setResult(null);
    setError(null);
  };

  const resetGains = () => {
    if (!active) return;
    setGains({ kp: active.kp.default, ki: active.ki.default, kd: active.kd.default });
    setResult(null);
  };

  const updateGain = (key: keyof PidGains, value: number) => {
    setGains((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const run = async () => {
    if (!active || !gains || !userId || running) return;
    setError(null);
    setRunning(true);
    try {
      const simulated = await simulatePid(active.id, gains, userId);
      setResult(simulated);
      setOverview((prev) => {
        if (!prev) return prev;
        const scenarios = prev.scenarios.map((scenario) =>
          scenario.id === active.id
            ? {
                ...scenario,
                solved: scenario.solved || simulated.passed,
                bestScore: Math.max(scenario.bestScore, simulated.bestScore),
                attempts: simulated.attempts,
              }
            : scenario,
        );
        return {
          ...prev,
          scenarios,
          solvedCount: scenarios.filter((scenario) => scenario.solved).length,
        };
      });
      if (simulated.xpAwarded > 0) {
        const user = await fetchUser(userId);
        if (user) setUser(user);
      }
    } catch (reason) {
      console.warn('PID 仿真失败', reason);
      setError('仿真运行失败，请确认后端已启动。');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
          <SlidersHorizontal size={17} />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">PID 调参台</h2>
          <p className="text-xs text-slate-500">
            拖动 Kp / Ki / Kd，观察阶跃响应的超调、上升时间与稳态误差
          </p>
        </div>
      </div>

      {!userId && (
        <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">后端用户尚未就绪，暂时无法记录调参过程</p>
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
              <h3 className="text-sm font-medium text-slate-100">调参对象</h3>
              <span className="font-mono text-[11px] text-slate-500">
                {overview?.solvedCount ?? 0}/{overview?.total ?? 0}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              每个对象首次达标 +{overview?.xpPerScenario ?? 30} XP，反复试参不扣分
            </p>

            <ol className="mt-4 space-y-2">
              {(overview?.scenarios ?? []).map((scenario) => (
                <li key={scenario.id}>
                  <button
                    type="button"
                    onClick={() => switchScenario(scenario)}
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
                        难度 {scenario.difficulty}
                      </span>
                      <span>最佳 {scenario.bestScore} 分</span>
                      <span>{scenario.attempts} 次仿真</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </section>

          {/* 调参工作区 */}
          <section className="rounded-xl border border-line bg-panel/70 p-5">
            {!active || !gains ? (
              <p className="rounded-lg border border-dashed border-line px-4 py-12 text-center text-xs text-slate-500">
                暂无可调参的被控对象
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium text-slate-100">{active.title}</h3>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {active.subtitle} · {active.targetLabel} · 仿真 {active.duration}s
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {active.solved && (
                      <span className="flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-400">
                        <CheckCircle2 size={11} />
                        已达标
                      </span>
                    )}
                    <span className="rounded border border-line px-2 py-0.5 font-mono text-[10px] text-slate-400">
                      最佳 {Math.max(active.bestScore, result?.bestScore ?? 0)} 分
                    </span>
                  </div>
                </div>

                <p className="mt-3 text-[11px] leading-5 text-slate-500">{active.description}</p>

                {/* 曲线 */}
                <div className="mt-4">
                  <ResponseChart scenario={active} result={result} />
                </div>

                {/* 参数滑杆 */}
                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                  {(
                    [
                      { key: 'kp', label: 'Kp', hint: '比例：越大响应越快，过大易超调', range: active.kp },
                      { key: 'ki', label: 'Ki', hint: '积分：消除静差，过大易振荡', range: active.ki },
                      { key: 'kd', label: 'Kd', hint: '微分：增加阻尼，抑制超调', range: active.kd },
                    ] as const
                  ).map(({ key, label, hint, range }) => (
                    <div key={key}>
                      <div className="flex items-baseline justify-between">
                        <label
                          htmlFor={`${active.id}-${key}`}
                          className="text-xs font-medium text-slate-200"
                        >
                          {label}
                        </label>
                        <span className="font-mono text-xs text-accent">
                          {gains[key].toFixed(2)}
                        </span>
                      </div>
                      <input
                        id={`${active.id}-${key}`}
                        type="range"
                        min={range.minimum}
                        max={range.maximum}
                        step={range.step}
                        value={gains[key]}
                        onChange={(event) => updateGain(key, Number(event.target.value))}
                        className="mt-2 w-full accent-sky-400"
                      />
                      <p className="mt-1 text-[10px] leading-4 text-slate-500">{hint}</p>
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={run}
                    disabled={running}
                    className="flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-xs text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {running ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
                    {running ? '仿真中…' : '运行仿真'}
                  </button>
                  <button
                    type="button"
                    onClick={resetGains}
                    disabled={running}
                    className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs text-slate-300 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <RotateCcw size={12} />
                    恢复初始值
                  </button>
                  <span className="text-[10px] text-slate-500">
                    目标线：{active.target.toFixed(2)} {active.unit} · 执行器上限 ±
                    {active.actuatorLimit} {active.unit === 'rad' ? 'N·m' : 'N'}
                  </span>
                </div>

                {/* 指标 */}
                {result && (
                  <>
                    <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      <MetricCard
                        label="超调"
                        value={formatMetric(result.metrics.overshoot, 1, '%')}
                        hint={`目标 ≤ ${active.thresholds.maxOvershoot}%`}
                        ok={
                          result.metrics.overshoot === null
                            ? null
                            : result.metrics.overshoot <= active.thresholds.maxOvershoot
                        }
                      />
                      <MetricCard
                        label="上升时间"
                        value={formatMetric(result.metrics.riseTime, 2, ' s')}
                        hint={`目标 ≤ ${active.thresholds.targetRise} s（10%→90%）`}
                        ok={
                          result.metrics.riseTime === null
                            ? null
                            : result.metrics.riseTime <= active.thresholds.targetRise
                        }
                      />
                      <MetricCard
                        label="收敛时间"
                        value={formatMetric(result.metrics.settlingTime, 2, ' s')}
                        hint={`目标 ≤ ${active.thresholds.targetSettle} s（±2%）`}
                        ok={
                          result.metrics.settlingTime === null
                            ? null
                            : result.metrics.settlingTime <= active.thresholds.targetSettle
                        }
                      />
                      <MetricCard
                        label="稳态误差"
                        value={formatMetric(result.metrics.steadyStateError, 2, '%')}
                        hint={`目标 ≤ ${active.thresholds.maxSteadyError}%`}
                        ok={
                          result.metrics.steadyStateError === null
                            ? null
                            : result.metrics.steadyStateError <=
                              active.thresholds.maxSteadyError
                        }
                      />
                    </div>

                    <div
                      className={[
                        'mt-4 rounded-lg border px-4 py-3',
                        result.passed
                          ? 'border-emerald-500/30 bg-emerald-500/10'
                          : 'border-amber-500/30 bg-amber-500/10',
                      ].join(' ')}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p
                          className={[
                            'flex items-center gap-1.5 text-xs',
                            result.passed ? 'text-emerald-300' : 'text-amber-300',
                          ].join(' ')}
                        >
                          {result.passed ? (
                            <CheckCircle2 size={13} />
                          ) : (
                            <AlertTriangle size={13} />
                          )}
                          {result.passed ? '调参达标' : '尚未达标'} · {result.score} / 100 分
                        </p>
                        <span className="flex items-center gap-3 text-[10px] text-slate-500">
                          <span className="flex items-center gap-1">
                            <Gauge size={10} />
                            饱和 {formatMetric(result.metrics.saturation, 0, '%')}
                          </span>
                          <span className="flex items-center gap-1">
                            <Target size={10} />
                            终值 {formatMetric(result.metrics.finalValue, 2)} {result.unit}
                          </span>
                          <span className="flex items-center gap-1">
                            <TrendingUp size={10} />
                            峰值 {formatMetric(result.metrics.peak, 2)} {result.unit}
                          </span>
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={[
                            'h-full rounded-full transition-all duration-500',
                            result.passed
                              ? 'bg-gradient-to-r from-emerald-500 to-cyan-400'
                              : 'bg-gradient-to-r from-amber-500 to-rose-400',
                          ].join(' ')}
                          style={{ width: `${Math.min(100, result.score)}%` }}
                        />
                      </div>
                      <p className="mt-2 text-[11px] leading-5 text-slate-400">{result.feedback}</p>
                      {result.xpAwarded > 0 && (
                        <p className="mt-1 font-mono text-[11px] text-accent">
                          +{result.xpAwarded} XP（首次达标，已写入黑匣子）
                        </p>
                      )}
                    </div>

                    <div className="mt-3 rounded-lg border border-line bg-slate-900/30 px-4 py-3">
                      <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                        <Waves size={12} className="text-accent" />
                        调参建议
                      </p>
                      <ul className="mt-2 space-y-1.5">
                        {result.suggestions.map((suggestion) => (
                          <li
                            key={suggestion}
                            className="flex gap-2 text-[11px] leading-5 text-slate-400"
                          >
                            <span className="text-accent">·</span>
                            <span>{suggestion}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-2 flex items-center gap-1 text-[10px] text-slate-600">
                        <Timer size={10} />
                        仿真步长 0.01s · 本次为第 {result.attempts} 次提交
                      </p>
                    </div>
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
