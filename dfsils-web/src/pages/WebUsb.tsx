import {
  Activity,
  AlertTriangle,
  Cable,
  CheckCircle2,
  Loader2,
  Plug,
  Radio,
  RotateCcw,
  ShieldCheck,
  Undo2,
  Usb,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { connectSerialDevice, isWebSerialSupported } from '../api/serial';
import { fetchUser } from '../api/user';
import {
  connectRealDevice,
  fetchWebusb,
  isWebusbSupported,
  validateWebusb,
  type WebusbLab,
  type WebusbMode,
  type WebusbValidateResult,
} from '../api/webusb';
import { useAppStore } from '../store/useAppStore';

/**
 * WebUSB 连接台：演练飞控 USB 的连接顺序、安全预检与心跳读取。
 * 默认使用明确标注的模拟设备；真实设备走浏览器 navigator.usb，
 * 只做通用握手与读一帧，不下发任何飞控指令。
 */
export default function WebUsb() {
  const userId = useAppStore((s) => s.userId);
  const setUser = useAppStore((s) => s.setUser);

  const [lab, setLab] = useState<WebusbLab | null>(null);
  const [mode, setMode] = useState<WebusbMode>('simulated');
  const [executed, setExecuted] = useState<string[]>([]);
  const [preflight, setPreflight] = useState<string[]>([]);
  const [heartbeat, setHeartbeat] = useState(false);
  const [deviceLabel, setDeviceLabel] = useState<string | null>(null);
  const [result, setResult] = useState<WebusbValidateResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [realBusy, setRealBusy] = useState(false);
  const [realNotice, setRealNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchWebusb(userId)
      .then((data) => {
        if (alive) setLab(data);
      })
      .catch((reason: unknown) => {
        console.warn('WebUSB 连接配置加载失败', reason);
        if (alive) setError('WebUSB 连接配置加载失败，请确认后端已启动。');
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  const supported = useMemo(() => isWebusbSupported(), []);
  const serialSupported = useMemo(() => isWebSerialSupported(), []);
  const stepTitle = (id: string) =>
    lab?.steps.find((step) => step.id === id)?.title ?? id;
  const preflightLabel = (id: string) =>
    lab?.preflight.find((item) => item.id === id)?.label ?? id;

  const runStep = (id: string) => {
    setExecuted((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setResult(null);
  };

  const undoStep = () => {
    setExecuted((prev) => prev.slice(0, -1));
    setResult(null);
  };

  const resetFlow = () => {
    setExecuted([]);
    setHeartbeat(false);
    setResult(null);
    setError(null);
  };

  const togglePreflight = (id: string, checked: boolean) => {
    setPreflight((prev) =>
      checked ? [...prev, id] : prev.filter((item) => item !== id),
    );
    setResult(null);
  };

  const switchMode = (next: WebusbMode) => {
    setMode(next);
    setResult(null);
    setRealNotice(null);
    setError(null);
    // 切换通道后旧的握手结果不再作数，避免把 WebUSB 心跳当成串口心跳
    setHeartbeat(false);
    setDeviceLabel(null);
  };

  const connectReal = async () => {
    setRealNotice(null);
    setError(null);
    setRealBusy(true);
    try {
      const info =
        mode === 'webserial'
          ? await connectSerialDevice({ baudRate: 115200, listenMs: 2500 })
          : await connectRealDevice();
      setDeviceLabel(info.label);
      setRealNotice(info.message);
      setHeartbeat(info.heartbeat);
      if (info.heartbeat && lab) {
        setExecuted(lab.steps.map((step) => step.id));
      }
      setResult(null);
    } catch (reason) {
      const name = reason instanceof DOMException ? reason.name : '';
      setRealNotice(
        name === 'NotFoundError'
          ? '没有选择设备，已取消连接。'
          : reason instanceof Error
            ? reason.message
            : '真实设备连接失败，请检查数据线与驱动。',
      );
    } finally {
      setRealBusy(false);
    }
  };

  const submit = async () => {
    if (!userId || !lab || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const validation = await validateWebusb({
        mode,
        steps: executed,
        preflight,
        heartbeat,
        deviceLabel,
        userId,
      });
      setResult(validation);
      setLab((prev) =>
        prev
          ? {
              ...prev,
              solved: prev.solved || validation.passed,
              bestScore: Math.max(prev.bestScore, validation.bestScore),
              attempts: validation.attempts || prev.attempts,
            }
          : prev,
      );
      if (validation.xpAwarded > 0) {
        const user = await fetchUser(userId);
        if (user) setUser(user);
      }
    } catch (reason) {
      console.warn('WebUSB 连接演练提交失败', reason);
      setError('连接演练提交失败，请确认后端已启动。');
    } finally {
      setSubmitting(false);
    }
  };

  const corrections = result
    ? [
        ...(result.missingSteps.length
          ? [{ label: '缺少步骤', items: result.missingSteps.map(stepTitle) }]
          : []),
        ...(result.outOfOrder.length
          ? [{ label: '顺序回退', items: result.outOfOrder.map(stepTitle) }]
          : []),
        ...(result.missingPreflight.length
          ? [{ label: '未完成预检', items: result.missingPreflight.map(preflightLabel) }]
          : []),
        ...(result.invalidSteps.length + result.invalidPreflight.length
          ? [
              {
                label: '无法识别',
                items: [...result.invalidSteps, ...result.invalidPreflight],
              },
            ]
          : []),
      ]
    : [];

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
            <Usb size={17} />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">WebUSB 连接台</h2>
            <p className="text-xs text-slate-500">
              在浏览器里演练飞控 USB / 串口连接的顺序、安全预检与心跳读取
            </p>
          </div>
        </div>
        {lab && (
          <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
            {lab.solved ? (
              <span className="flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-400">
                <CheckCircle2 size={11} />
                已达标
              </span>
            ) : (
              <span className="flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-amber-400">
                <AlertTriangle size={11} />
                未达标
              </span>
            )}
            <span className="rounded border border-line px-2 py-0.5 font-mono">
              最佳 {lab.bestScore} 分
            </span>
            <span className="rounded border border-line px-2 py-0.5 font-mono">
              {lab.attempts} 次演练
            </span>
            <span className="rounded border border-line px-2 py-0.5 font-mono">
              达标线 {lab.passLine}
            </span>
          </div>
        )}
      </div>

      {!userId && (
        <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">后端用户尚未就绪，暂时无法提交连接演练</p>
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
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          {/* 连接流程 + 安全预检 */}
          <section className="space-y-5">
            <div className="rounded-xl border border-line bg-panel/70 p-5">
              <div className="flex items-baseline justify-between">
                <h3 className="text-sm font-medium text-slate-100">连接流程</h3>
                <span className="font-mono text-[11px] text-slate-500">
                  已执行 {executed.length}/{lab?.steps.length ?? 0}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                按从上到下的顺序点击步骤；顺序错误会被判卷扣分。
              </p>

              <ol className="mt-4 space-y-2">
                {(lab?.steps ?? []).map((step, index) => {
                  const done = executed.includes(step.id);
                  return (
                    <li key={step.id}>
                      <button
                        type="button"
                        onClick={() => runStep(step.id)}
                        aria-label={`执行步骤：${step.title}`}
                        aria-pressed={done}
                        className={[
                          'w-full rounded-lg border px-3 py-2.5 text-left transition-colors',
                          done
                            ? 'border-emerald-500/40 bg-emerald-500/10'
                            : 'border-line bg-slate-900/30 hover:border-slate-600',
                        ].join(' ')}
                      >
                        <span className="flex items-start gap-2.5">
                          <span
                            className={[
                              'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border font-mono text-[10px]',
                              done
                                ? 'border-emerald-400/50 text-emerald-300'
                                : 'border-line text-slate-500',
                            ].join(' ')}
                          >
                            {done ? <CheckCircle2 size={12} /> : index + 1}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2 text-xs text-slate-200">
                              {step.title}
                              {done && (
                                <span className="rounded border border-emerald-500/30 px-1 py-0.5 text-[9px] text-emerald-400">
                                  已执行
                                </span>
                              )}
                            </span>
                            <span className="mt-1 block text-[10px] leading-4 text-slate-500">
                              {step.detail}
                            </span>
                            <code className="mt-1 block break-all rounded bg-slate-950/60 px-2 py-1 font-mono text-[10px] text-sky-300/80">
                              {step.snippet}
                            </code>
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={undoStep}
                  disabled={executed.length === 0}
                  className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Undo2 size={11} />
                  撤销上一步
                </button>
                <button
                  type="button"
                  onClick={resetFlow}
                  className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-slate-600"
                >
                  <RotateCcw size={11} />
                  重置流程
                </button>
                <span className="text-[10px] text-slate-500">
                  模拟设备不会向飞控发送指令
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-line bg-panel/70 p-5">
              <div className="flex items-baseline justify-between">
                <h3 className="flex items-center gap-1.5 text-sm font-medium text-slate-100">
                  <ShieldCheck size={14} className="text-emerald-400" />
                  安全预检
                </h3>
                <span className="font-mono text-[11px] text-slate-500">
                  已确认 {preflight.length}/{lab?.preflight.length ?? 0}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                每次上电连接前都要逐项确认，全部勾选才算完成演练。
              </p>
              <ul className="mt-3 space-y-2">
                {(lab?.preflight ?? []).map((item) => (
                  <li key={item.id}>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-slate-900/30 px-3 py-2.5 transition-colors hover:border-slate-600">
                      <input
                        type="checkbox"
                        checked={preflight.includes(item.id)}
                        onChange={(event) => togglePreflight(item.id, event.target.checked)}
                        className="mt-0.5 h-3.5 w-3.5 accent-emerald-400"
                      />
                      <span>
                        <span className="block text-xs text-slate-200">{item.label}</span>
                        <span className="mt-0.5 block text-[10px] leading-4 text-slate-500">
                          {item.detail}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* 模式、心跳、遥测与判卷 */}
          <section className="space-y-5">
            <div className="rounded-xl border border-line bg-panel/70 p-5">
              <h3 className="flex items-center gap-1.5 text-sm font-medium text-slate-100">
                <Plug size={14} className="text-accent" />
                连接模式
              </h3>
              <div className="mt-3 inline-flex rounded-lg border border-line bg-slate-900/40 p-1">
                {(
                  [
                    { value: 'simulated', label: '模拟设备' },
                    { value: 'webusb', label: '真实 WebUSB' },
                    { value: 'webserial', label: 'Web Serial 兜底' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => switchMode(option.value)}
                    className={[
                      'rounded-md px-3 py-1.5 text-[11px] transition-colors',
                      mode === option.value
                        ? 'bg-accent/15 text-accent'
                        : 'text-slate-400 hover:text-slate-200',
                    ].join(' ')}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              {mode === 'simulated' ? (
                <div className="mt-3 rounded-lg border border-dashed border-line bg-slate-900/30 px-3 py-2.5">
                  <p className="text-[11px] text-slate-300">模拟设备（练习模式）</p>
                  <p className="mt-1 text-[10px] leading-4 text-slate-500">
                    下面的遥测是静态示例读数，用于讲解字段含义；不会连接任何真实硬件。
                  </p>
                </div>
              ) : (
                <div className="mt-3 rounded-lg border border-line bg-slate-900/30 px-3 py-3">
                  <p className="text-[11px] text-slate-300">
                    {mode === 'webserial'
                      ? 'Web Serial 兜底连接（可选）'
                      : '真实设备握手（可选）'}
                  </p>
                  <p className="mt-1 text-[10px] leading-4 text-slate-500">
                    {mode === 'webserial'
                      ? '调用 navigator.serial.requestPort 选择串口，按 115200 波特率读取数据并查找 MAVLink 心跳，只读不写。'
                      : '调用 navigator.usb 完成请求 / 打开 / 选配置 / 声明接口 / 读一帧，只读取数据，不下发任何飞控指令。'}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={connectReal}
                      disabled={realBusy || !(mode === 'webserial' ? serialSupported : supported)}
                      className="flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-[11px] text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {realBusy ? (
                        <Loader2 size={11} className="animate-spin" />
                      ) : mode === 'webserial' ? (
                        <Cable size={11} />
                      ) : (
                        <Usb size={11} />
                      )}
                      {realBusy
                        ? '连接中…'
                        : mode === 'webserial'
                          ? '选择串口并读心跳'
                          : '选择设备并握手'}
                    </button>
                    {mode === 'webserial' && !serialSupported && (
                      <span className="text-[10px] text-amber-400">
                        当前浏览器未提供 navigator.serial，请改用 Chrome / Edge 并通过 HTTPS 或 localhost 访问。
                      </span>
                    )}
                    {mode === 'webusb' && !supported && (
                      <span className="text-[10px] text-amber-400">
                        当前浏览器未提供 navigator.usb，可改用 Web Serial 兜底或模拟设备演练。
                      </span>
                    )}
                  </div>
                  {realNotice && (
                    <p className="mt-2 text-[10px] leading-4 text-slate-400">{realNotice}</p>
                  )}
                  {deviceLabel && (
                    <p className="mt-1 font-mono text-[10px] text-sky-300/80">
                      设备：{deviceLabel}
                    </p>
                  )}
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-slate-900/30 px-3 py-2.5">
                <div>
                  <p className="flex items-center gap-1.5 text-[11px] text-slate-300">
                    <Radio size={11} className={heartbeat ? 'text-emerald-400' : 'text-slate-500'} />
                    链路心跳
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    {heartbeat
                      ? '已收到非空心跳帧'
                      : mode === 'simulated'
                        ? '尚未读取心跳帧（模拟）'
                        : mode === 'webserial'
                          ? '尚未读取心跳帧，请先连接串口并读取'
                          : '尚未读取心跳帧，请先完成设备握手'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setHeartbeat(true);
                    setResult(null);
                  }}
                  disabled={mode !== 'simulated' || heartbeat}
                  className="rounded-lg border border-line px-3 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  模拟读取心跳帧
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-line bg-panel/70 p-5">
              <div className="flex items-baseline justify-between">
                <h3 className="flex items-center gap-1.5 text-sm font-medium text-slate-100">
                  <Activity size={14} className="text-accent" />
                  遥测字段
                </h3>
                <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[9px] text-amber-400">
                  模拟读数
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {(lab?.telemetry ?? []).map((field) => (
                  <div
                    key={field.label}
                    className="rounded-lg border border-line bg-slate-900/30 px-3 py-2"
                  >
                    <p className="text-[10px] text-slate-500">{field.label}</p>
                    <p className="mt-0.5 font-mono text-sm text-slate-200">
                      {field.value}
                      {field.unit && (
                        <span className="ml-1 text-[10px] text-slate-500">{field.unit}</span>
                      )}
                    </p>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[10px] leading-4 text-slate-500">
                以上为教学用模拟遥测，不是真实飞控数据；真实链路需按固件协议解析。
              </p>

              <ul className="mt-3 space-y-1.5">
                {(lab?.notes ?? []).map((note) => (
                  <li key={note} className="flex gap-2 text-[10px] leading-4 text-slate-500">
                    <span className="text-accent">·</span>
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-line bg-panel/70 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-medium text-slate-100">提交判卷</h3>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    达标线 {lab?.passLine ?? 85} 分 · 首次达标 +{lab?.xpPerDrill ?? 35} XP
                  </p>
                </div>
                <button
                  type="button"
                  onClick={submit}
                  disabled={submitting || !lab}
                  className="flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-xs text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {submitting ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={12} />
                  )}
                  {submitting ? '判卷中…' : '提交连接演练'}
                </button>
              </div>

              {result && (
                <div className="mt-4">
                  <div
                    className={[
                      'rounded-lg border px-4 py-3',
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
                        {result.passed ? '连接演练通过' : '连接演练未通过'} ·{' '}
                        {result.score} / 100 分
                      </p>
                      <span className="flex items-center gap-2 text-[10px] text-slate-500">
                        <span className="rounded border border-line px-1.5 py-0.5">
                          {result.mode === 'simulated'
                            ? '模拟设备'
                            : result.mode === 'webserial'
                              ? 'Web Serial'
                              : '真实设备'}
                        </span>
                        <span>第 {result.attempts || 1} 次提交</span>
                        <span>最佳 {result.bestScore} 分</span>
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
                    <p className="mt-2 text-[11px] leading-5 text-slate-300">
                      {result.feedback}
                    </p>
                    {result.xpAwarded > 0 && (
                      <p className="mt-1 font-mono text-[11px] text-accent">
                        +{result.xpAwarded} XP（首次达标，已写入黑匣子）
                      </p>
                    )}
                  </div>

                  {corrections.length > 0 && (
                    <div className="mt-3 rounded-lg border border-line bg-slate-900/30 px-4 py-3">
                      <p className="text-[11px] font-medium text-amber-300">待修正项</p>
                      <ul className="mt-2 space-y-1">
                        {corrections.map((group) => (
                          <li
                            key={group.label}
                            className="flex gap-2 text-[11px] leading-5 text-slate-400"
                          >
                            <span className="shrink-0 text-slate-500">{group.label}：</span>
                            <span>{group.items.join('、')}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="mt-3 rounded-lg border border-line bg-slate-900/30 px-4 py-3">
                    <p className="text-[11px] font-medium text-slate-300">判卷建议</p>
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
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
