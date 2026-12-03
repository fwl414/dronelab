import { ArrowLeftRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { fetchTwinLog, fetchTwinLogs, type TwinLogInfo } from '../../api/twin';
import {
  analyzeTwinFlight,
  type TwinFrame,
  type TwinFlightSummary,
  type TwinReplay,
} from '../../lib/twinReplay';

const COLOR_A = '#38bdf8';
const COLOR_B = '#f59e0b';

/** 两份日志时长不同，按归一化时间重采样到同一宽度再叠加 */
function resample(values: number[], count = 120): number[] {
  if (values.length <= 2) return values;
  return Array.from({ length: count }, (_, index) => {
    const position = (index / (count - 1)) * (values.length - 1);
    const low = Math.floor(position);
    const high = Math.min(values.length - 1, low + 1);
    const mix = position - low;
    return values[low] * (1 - mix) + values[high] * mix;
  });
}

/** 与 twinReplay.speedAt 一致的中心差分，这里直接对帧数组求 */
function horizontalSpeed(frames: TwinFrame[], index: number): number {
  if (frames.length < 2) return 0;
  const before = frames[Math.max(0, index - 1)];
  const after = frames[Math.min(frames.length - 1, index + 1)];
  const dt = after.t - before.t;
  if (dt <= 0) return 0;
  return Math.hypot(after.p[0] - before.p[0], after.p[1] - before.p[1]) / dt;
}

function altitudeSeries(replay: TwinReplay): number[] {
  return resample(replay.frames.map((frame) => -frame.p[2]));
}

function speedSeries(replay: TwinReplay): number[] {
  return resample(replay.frames.map((_, index) => horizontalSpeed(replay.frames, index)));
}

function throttleSeries(replay: TwinReplay): number[] {
  return resample(
    replay.frames.map(
      (frame) => (frame.m.reduce((sum, command) => sum + command, 0) / 4) * 100,
    ),
  );
}

function logLabel(log: TwinLogInfo): string {
  const model = /^twin_log_(\d+)/.exec(log.name)?.[1] ?? log.name;
  return `#${model} · ${log.frames} 帧 / ${log.durationS.toFixed(0)}s`;
}

/** 机体编号（#10 / #13）：双机对比默认尽量选不同机体的日志 */
function modelOf(log?: TwinLogInfo | null): string {
  return /^twin_log_(\d+)/.exec(log?.name ?? '')?.[1] ?? '';
}

function CompareChart({
  title,
  unit,
  seriesA,
  seriesB,
}: {
  title: string;
  unit: string;
  seriesA: number[];
  seriesB: number[];
}) {
  const width = 280;
  const height = 46;
  const top = 4;
  const bottom = height - 4;
  const values = [...seriesA, ...seriesB];
  // 高度可能是负值（NED 原点在起飞点上方），纵轴按实际区间取，避免曲线画到框外
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = Math.max(max - min, 0.5);
  const xAt = (index: number, length: number) =>
    (index / Math.max(1, length - 1)) * width;
  const yAt = (value: number) => top + (1 - (value - min) / span) * (bottom - top);
  const pathOf = (values: number[]) =>
    values
      .map(
        (value, index) =>
          `${index === 0 ? 'M' : 'L'}${xAt(index, values.length).toFixed(1)},${yAt(value).toFixed(1)}`,
      )
      .join(' ');

  return (
    <div className="rounded-lg border border-line/70 bg-slate-950/40 px-2.5 py-2">
      <div className="flex items-baseline justify-between text-[10px]">
        <span className="text-slate-300">{title}</span>
        <span className="text-slate-500">
          峰值 {max.toFixed(1)} {unit}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-1 block w-full"
        role="img"
        aria-label={`${title}对比曲线`}
      >
        {[0.33, 0.66].map((ratio) => (
          <line
            key={ratio}
            x1={0}
            y1={top + (bottom - top) * ratio}
            x2={width}
            y2={top + (bottom - top) * ratio}
            stroke="rgba(148, 163, 184, 0.12)"
            strokeWidth={0.8}
          />
        ))}
        <path d={pathOf(seriesB)} fill="none" stroke={COLOR_B} strokeWidth={1.2} />
        <path d={pathOf(seriesA)} fill="none" stroke={COLOR_A} strokeWidth={1.2} />
      </svg>
    </div>
  );
}

function CompareRow({
  label,
  a,
  b,
}: {
  label: string;
  a: string;
  b: string;
}) {
  return (
    <tr className="border-b border-line/40 last:border-b-0">
      <td className="py-1 text-[10px] text-slate-500">{label}</td>
      <td className="py-1 text-right font-mono text-[11px] text-sky-300">{a}</td>
      <td className="py-1 text-right font-mono text-[11px] text-amber-300">{b}</td>
    </tr>
  );
}

function summaryRows(a: TwinFlightSummary, b: TwinFlightSummary) {
  const fps = (summary: TwinFlightSummary) =>
    `${(summary.frames / Math.max(0.001, summary.durationS)).toFixed(1)} Hz`;
  return [
    { label: '飞行时长', a: `${a.durationS.toFixed(1)} s`, b: `${b.durationS.toFixed(1)} s` },
    { label: '采样帧率', a: fps(a), b: fps(b) },
    { label: '最大高度', a: `${a.maxAltitudeM.toFixed(1)} m`, b: `${b.maxAltitudeM.toFixed(1)} m` },
    { label: '最大速度', a: `${a.maxSpeedMs.toFixed(1)} m/s`, b: `${b.maxSpeedMs.toFixed(1)} m/s` },
    {
      label: '平均油门',
      a: `${(a.avgThrottle * 100).toFixed(0)}%`,
      b: `${(b.avgThrottle * 100).toFixed(0)}%`,
    },
    { label: '电机饱和', a: `${a.saturationS.toFixed(1)} s`, b: `${b.saturationS.toFixed(1)} s` },
    {
      label: '姿态超限',
      a: `${a.attitudeBreachS.toFixed(1)} s`,
      b: `${b.attitudeBreachS.toFixed(1)} s`,
    },
    { label: '告警数', a: `${a.alerts.length}`, b: `${b.alerts.length}` },
  ];
}

/**
 * 双机飞行对比：从 F:\jianmo 任选两份日志，叠加高度 / 速度 / 油门曲线并对比关键指标。
 * 两份日志时长不同，横轴按各自飞行进度归一化。
 */
export default function FlightCompare() {
  const [files, setFiles] = useState<TwinLogInfo[]>([]);
  const [nameA, setNameA] = useState('');
  const [nameB, setNameB] = useState('');
  const [replayA, setReplayA] = useState<TwinReplay | null>(null);
  const [replayB, setReplayB] = useState<TwinReplay | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 页面打开时拉一次目录：A 取帧数最多的日志，B 优先取另一台机体的日志
  useEffect(() => {
    let cancelled = false;
    fetchTwinLogs()
      .then((data) => {
        if (cancelled) return;
        const first = data.files[0];
        const other =
          data.files.find((item) => modelOf(item) !== modelOf(first)) ?? data.files[1] ?? first;
        setFiles(data.files);
        setNameA(first?.name ?? '');
        setNameB(other?.name ?? '');
      })
      .catch(() => {
        if (!cancelled) setError('启动后端后可对比 F:\\jianmo 下的真机日志');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!nameA || !nameB) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([fetchTwinLog(nameA), fetchTwinLog(nameB)])
      .then(([a, b]) => {
        if (cancelled) return;
        setReplayA(a);
        setReplayB(b);
      })
      .catch((cause: Error) => {
        if (!cancelled) setError(cause.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [nameA, nameB]);

  const summaryA = useMemo(
    () => (replayA ? analyzeTwinFlight(replayA) : null),
    [replayA],
  );
  const summaryB = useMemo(
    () => (replayB ? analyzeTwinFlight(replayB) : null),
    [replayB],
  );

  const chartA = useMemo(
    () =>
      replayA
        ? {
            altitude: altitudeSeries(replayA),
            speed: speedSeries(replayA),
            throttle: throttleSeries(replayA),
          }
        : null,
    [replayA],
  );
  const chartB = useMemo(
    () =>
      replayB
        ? {
            altitude: altitudeSeries(replayB),
            speed: speedSeries(replayB),
            throttle: throttleSeries(replayB),
          }
        : null,
    [replayB],
  );

  const rows =
    replayA && replayB && summaryA && summaryB ? summaryRows(summaryA, summaryB) : [];
  const labelA = modelOf(files.find((item) => item.name === nameA));
  const labelB = modelOf(files.find((item) => item.name === nameB));

  const selectClass =
    'max-w-[210px] rounded border border-line/70 bg-slate-950/80 px-1.5 py-0.5 text-[10px] text-slate-200';

  return (
    <section className="mt-5 rounded-xl border border-line bg-panel/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs text-slate-300">
          <ArrowLeftRight size={13} className="text-accent" />
          双机飞行对比
          <span className="hidden text-[10px] text-slate-600 sm:inline">
            选两份日志，按飞行进度叠加曲线
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: COLOR_A }} />
          <select
            value={nameA}
            onChange={(event) => setNameA(event.target.value)}
            aria-label="选择对比日志 A"
            className={selectClass}
          >
            {files.map((item) => (
              <option key={item.name} value={item.name}>
                {logLabel(item)}
              </option>
            ))}
          </select>
          <span className="text-[10px] text-slate-500">vs</span>
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: COLOR_B }} />
          <select
            value={nameB}
            onChange={(event) => setNameB(event.target.value)}
            aria-label="选择对比日志 B"
            className={selectClass}
          >
            {files.map((item) => (
              <option key={item.name} value={item.name}>
                {logLabel(item)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error ? (
        <p className="mt-3 rounded border border-dashed border-line px-3 py-2 text-[11px] text-slate-500">
          {error}
        </p>
      ) : loading || !chartA || !chartB || !summaryA || !summaryB ? (
        <p className="mt-3 text-[11px] text-slate-500">正在载入两份真机日志…</p>
      ) : (
        <>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <CompareChart
              title="高度"
              unit="m"
              seriesA={chartA.altitude}
              seriesB={chartB.altitude}
            />
            <CompareChart
              title="水平速度"
              unit="m/s"
              seriesA={chartA.speed}
              seriesB={chartB.speed}
            />
            <CompareChart
              title="平均油门"
              unit="%"
              seriesA={chartA.throttle}
              seriesB={chartB.throttle}
            />
          </div>

          <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-line/60 text-[9px] uppercase tracking-wider text-slate-500">
                  <th className="pb-1 font-normal">指标</th>
                  <th className="pb-1 text-right font-normal" style={{ color: COLOR_A }}>
                    {labelA ? `A · #${labelA}` : 'A'}
                  </th>
                  <th className="pb-1 text-right font-normal" style={{ color: COLOR_B }}>
                    {labelB ? `B · #${labelB}` : 'B'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <CompareRow key={row.label} label={row.label} a={row.a} b={row.b} />
                ))}
              </tbody>
            </table>

            <p className="self-end text-[10px] leading-relaxed text-slate-500">
              指标由日志位姿与四路油门直接计算；横轴按各自飞行进度归一化，
              因此时长不同的两份日志也能对比形状。
            </p>
          </div>
        </>
      )}
    </section>
  );
}
