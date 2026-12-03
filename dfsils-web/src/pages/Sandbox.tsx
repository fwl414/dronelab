import { Cable, CheckCircle2, Info, Lightbulb, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import WiringSimulator from '../components/wiring/WiringSimulator';
import { DEMO_MODE } from '../api/demo';
import {
  fetchWiringTasks,
  validateWiring,
  type WiringPort,
  type WiringResult,
  type WiringTask,
} from '../api/game';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';

/**
 * 接线沙盘（对应设计文档 5.2 与「接线与链路」主线）
 * 答案在服务端判卷：前端只拿引脚定义，接对一对给 10 XP，全部接对额外 +20 XP。
 * 已接对的对子由后端按黑匣子还原，刷新页面不会丢进度。
 */

type Side = 'left' | 'right';

interface Selection {
  side: Side;
  portId: string;
}

export default function Sandbox() {
  const userId = useAppStore((s) => s.userId);
  const setUser = useAppStore((s) => s.setUser);

  const [tasks, setTasks] = useState<WiringTask[]>([]);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [result, setResult] = useState<WiringResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 自由接线是默认模式，闯关任务保留原有服务端判卷与 XP
  const [mode, setMode] = useState<'free' | 'practice'>('free');

  useEffect(() => {
    let alive = true;
    fetchWiringTasks(userId)
      .then((list) => {
        if (!alive) return;
        setTasks(list);
        setTaskId((current) => current ?? list[0]?.id ?? null);
      })
      .catch((reason: unknown) => {
        console.warn('接线任务接口不可用', reason);
        if (alive) setError('接线任务加载失败，请确认后端已启动');
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  const task = tasks.find((item) => item.id === taskId) ?? tasks[0] ?? null;

  const portLabel = (portId: string): string => {
    if (!task) return portId;
    return [...task.leftPorts, ...task.rightPorts].find((port) => port.id === portId)?.label ?? portId;
  };

  const connectedPortIds = new Set((task?.connectedPairs ?? []).flat());

  // 按后端下发的 0–100 百分比坐标把引脚和已接好的线画在同一张画布上
  const portMap = new Map(
    (task ? [...task.leftPorts, ...task.rightPorts] : []).map((port) => [port.id, port]),
  );
  const wires = (task?.connectedPairs ?? [])
    .map(([first, second]) => {
      const from = portMap.get(first);
      const to = portMap.get(second);
      return from && to ? { key: `${first}-${second}`, from, to } : null;
    })
    .filter((wire): wire is { key: string; from: WiringPort; to: WiringPort } => wire !== null);

  const selectTask = (id: string) => {
    setTaskId(id);
    setSelection(null);
    setResult(null);
    setError(null);
  };

  const handlePortClick = async (side: Side, portId: string) => {
    if (!task || busy || connectedPortIds.has(portId)) return;

    // 同一侧点击视为改选起点；跨侧点击才提交判卷
    if (!selection || selection.side === side) {
      setSelection({ side, portId });
      return;
    }

    const startPort = side === 'left' ? portId : selection.portId;
    const endPort = side === 'left' ? selection.portId : portId;

    setBusy(true);
    setError(null);
    try {
      const next = await validateWiring({
        taskId: task.id,
        startPort,
        endPort,
        userId,
      });
      setResult(next);
      setSelection(null);
      setTasks((prev) =>
        prev.map((item) =>
          item.id === task.id
            ? { ...item, connectedPairs: next.connectedPairs, completed: next.taskCompleted }
            : item,
        ),
      );
      if (next.xpAwarded > 0 && userId) {
        fetchUser(userId)
          .then((user) => {
            if (user) setUser(user);
          })
          .catch((reason: unknown) => console.warn('XP 刷新失败，后端已记账', reason));
      }
    } catch (reason: unknown) {
      console.warn('接线判卷失败', reason);
      setError('判卷请求失败，请确认后端已启动');
    } finally {
      setBusy(false);
    }
  };

  const portButton = (side: Side, port: WiringPort) => {
    const connected = connectedPortIds.has(port.id);
    const active = selection?.portId === port.id;
    return (
      <button
        key={port.id}
        type="button"
        disabled={busy || connected}
        onClick={() => handlePortClick(side, port.id)}
        style={{ left: `${port.x}%`, top: `${port.y}%` }}
        className={[
          'absolute inline-flex -translate-x-1/2 -translate-y-1/2 items-center justify-between gap-2 whitespace-nowrap rounded-lg border px-3 py-2 text-left text-xs transition-colors',
          connected
            ? 'cursor-default border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
            : active
              ? 'border-accent bg-accent/15 text-accent'
              : 'border-line bg-slate-900/70 text-slate-300 hover:border-accent/40 hover:bg-slate-900',
          busy && !connected ? 'opacity-60' : '',
        ].join(' ')}
      >
        <span className="truncate">{port.label}</span>
        {connected ? (
          <CheckCircle2 size={13} className="shrink-0" />
        ) : (
          <span className="font-mono text-[10px] text-slate-500">{port.id}</span>
        )}
      </button>
    );
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex items-start gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
          <Cable size={17} />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">接线模拟器</h2>
          <p className="text-xs text-slate-500">
            {DEMO_MODE
              ? '自由摆放配件并连线，或进入闯关任务按本地规则判卷；静态演示不发放云端 XP'
              : '自由摆放配件并连线，或进入闯关任务按引脚判卷拿 XP'}
          </p>
        </div>
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        {(
          [
            { key: 'free' as const, label: '自由接线' },
            { key: 'practice' as const, label: '闯关任务' },
          ]
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setMode(item.key)}
            aria-pressed={mode === item.key}
            className={[
              'rounded-lg border px-4 py-1.5 text-xs transition-colors',
              mode === item.key
                ? 'border-accent/50 bg-accent/10 text-accent'
                : 'border-line text-slate-400 hover:border-slate-600 hover:text-slate-200',
            ].join(' ')}
          >
            {item.label}
          </button>
        ))}
      </div>

      {mode === 'free' && <WiringSimulator />}

      {mode === 'practice' && (!task ? (
        <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">{error ?? '正在加载接线任务…'}</p>
        </div>
      ) : (
        <>
          {/* 任务切换 */}
          <div className="mb-5 flex flex-wrap gap-2">
            {tasks.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTask(item.id)}
                className={[
                  'flex items-center gap-2 rounded-lg border px-4 py-2 text-xs transition-colors',
                  item.id === task.id
                    ? 'border-accent/50 bg-accent/10 text-accent'
                    : 'border-line bg-panel/60 text-slate-400 hover:border-slate-600 hover:text-slate-200',
                ].join(' ')}
              >
                {item.completed && <CheckCircle2 size={12} className="text-emerald-400" />}
                {item.title}
              </button>
            ))}
          </div>

          <section className="rounded-xl border border-line bg-panel/70 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p className="max-w-2xl text-[13px] leading-6 text-slate-300">{task.scenario}</p>
              <span className="rounded border border-line bg-slate-900/50 px-2 py-1 font-mono text-[11px] text-slate-400">
                已接对 {task.connectedPairs.length} / {task.totalPairs}
              </span>
            </div>

            <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px] leading-5 text-amber-200/90">
              <Lightbulb size={13} className="mt-0.5 shrink-0" />
              {task.hint}
            </p>

            {task.floatingPorts.length > 0 && (
              <p className="mt-2 flex items-start gap-2 rounded-lg border border-slate-600/40 bg-slate-900/40 px-3 py-2 text-[11px] leading-5 text-slate-400">
                <Info size={13} className="mt-0.5 shrink-0" />
                需保持悬空：{task.floatingPorts.map((port) => port.label).join('、')}
                。这些引脚不参与必需连通，接上会引入电源冲突。
              </p>
            )}

            {/* 接线画布：引脚位置与连线都来自后端的百分比坐标 */}
            <div className="mt-5 overflow-x-auto pb-1">
              <div className="relative h-[380px] min-w-[560px] rounded-xl border border-line bg-slate-950/50">
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                >
                  <rect
                    x={4}
                    y={4}
                    width={32}
                    height={92}
                    rx={2}
                    className="fill-slate-900/60 stroke-slate-700/70"
                    strokeWidth={0.5}
                    vectorEffect="non-scaling-stroke"
                  />
                  <rect
                    x={64}
                    y={4}
                    width={32}
                    height={92}
                    rx={2}
                    className="fill-slate-900/60 stroke-slate-700/70"
                    strokeWidth={0.5}
                    vectorEffect="non-scaling-stroke"
                  />
                  {wires.map(({ key, from, to }) => (
                    <line
                      key={key}
                      data-testid="wire-line"
                      x1={from.x}
                      y1={from.y}
                      x2={to.x}
                      y2={to.y}
                      className="stroke-emerald-400/80"
                      strokeWidth={2}
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </svg>

                <span className="pointer-events-none absolute left-[20%] top-[12%] -translate-x-1/2 -translate-y-1/2 text-[11px] uppercase tracking-wider text-slate-500">
                  {task.leftLabel}
                </span>
                <span className="pointer-events-none absolute left-[80%] top-[12%] -translate-x-1/2 -translate-y-1/2 text-[11px] uppercase tracking-wider text-slate-500">
                  {task.rightLabel}
                </span>

                {task.leftPorts.map((port) => portButton('left', port))}
                {task.rightPorts.map((port) => portButton('right', port))}
              </div>
            </div>

            {/* 当前选择提示 */}
            <p className="mt-4 flex items-center gap-2 text-[11px] text-slate-500">
              <Info size={12} />
              {selection
                ? `已选中 ${portLabel(selection.portId)}，再点另一侧的引脚提交判卷`
                : '先点一个引脚作为起点；已接对的引脚会变绿并锁定'}
            </p>

            {/* 判卷结果 */}
            {error && (
              <p className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                <XCircle size={13} />
                {error}
              </p>
            )}

            {result && (
              <div
                className={[
                  'mt-3 rounded-lg border px-3 py-2 text-xs leading-5',
                  result.correct
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-300',
                ].join(' ')}
              >
                <p className="flex items-center gap-2">
                  {result.correct ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                  {result.feedback}
                </p>
                {result.xpAwarded > 0 && (
                  <p className="mt-1 font-mono text-[11px] text-emerald-200/80">
                    +{result.xpAwarded} XP
                  </p>
                )}
                {!result.taskCompleted && (
                  <p className="mt-1 text-[11px] text-slate-400">
                    还差 {task.totalPairs - task.connectedPairs.length} 条线才完成本关。
                  </p>
                )}
                {result.taskCompleted && (
                  <p className="mt-1 text-[11px] text-emerald-200/80">
                    {DEMO_MODE
                      ? '本关已完成。接线记录保留在本次浏览会话中，可去复盘中心查看，刷新后清空。'
                      : '本关已完成，可以去复盘中心回放。'}
                  </p>
                )}
              </div>
            )}

            {/* 已连接清单 */}
            {task.connectedPairs.length > 0 && (
              <div className="mt-4 border-t border-line pt-4">
                <p className="text-[11px] uppercase tracking-wider text-slate-500">已连接</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {task.connectedPairs.map(([first, second]) => (
                    <li
                      key={`${first}-${second}`}
                      className="flex items-center gap-1.5 rounded-md border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-1 text-[11px] text-emerald-300"
                    >
                      <span>{portLabel(first)}</span>
                      <span className="text-slate-500">→</span>
                      <span>{portLabel(second)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <p className="mt-4 text-[11px] leading-5 text-slate-500">
            判卷规则：串口数据线必须 TX↔RX 交叉，GND 共地，电源按电平匹配。
            {DEMO_MODE
              ? '静态演示不发放云端 XP；接线记录仅保留在本次浏览会话，可在复盘中心查看，刷新后清空。'
              : '接错不扣分，但只有首次接对才计 XP；所有操作写入黑匣子，可在复盘中心按时间轴回放。'}
          </p>
        </>
      ))}
    </div>
  );
}
