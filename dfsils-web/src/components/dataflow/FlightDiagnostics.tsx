import { Activity, X } from 'lucide-react';
import { useMemo } from 'react';
import {
  buildChecklist,
  checklistVerdict,
  type CheckStatus,
} from '../../lib/flightChecklist';
import { diffFlightParams } from '../../lib/flightDiff';
import type { FlightEvent } from '../../lib/flightEvents';
import type { TwinFlightSummary, TwinReplay } from '../../lib/twinReplay';
import type { VibrationAnalysis } from '../../lib/vibration';

const STATUS_LABEL: Record<CheckStatus, string> = {
  pass: '通过',
  warn: '注意',
  fail: '不合格',
};

const STATUS_COLOR: Record<CheckStatus, string> = {
  pass: '#34d399',
  warn: '#fbbf24',
  fail: '#f87171',
};

/** 频谱柱状图：主频那根高亮，横轴只标 0 与上限，避免小面板塞满刻度 */
function SpectrumChart({ analysis }: { analysis: VibrationAnalysis }) {
  const width = 272;
  const height = 54;
  const top = 6;
  const bottom = height - 10;
  const barWidth = width / Math.max(1, analysis.magnitudes.length);
  const dominantIndex = Math.max(0, analysis.freqs.indexOf(analysis.dominantHz));
  const maxFreq = analysis.freqs[analysis.freqs.length - 1] ?? 0;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="mt-1 block w-full"
      role="img"
      aria-label={`振动频谱：主频 ${analysis.dominantHz.toFixed(1)} Hz`}
    >
      {analysis.magnitudes.map((magnitude, index) => {
        const barHeight = Math.max(1, magnitude * (bottom - top));
        return (
          <rect
            key={index}
            x={index * barWidth + 0.5}
            y={bottom - barHeight}
            width={Math.max(1, barWidth - 1)}
            height={barHeight}
            fill={index === dominantIndex ? '#22d3ee' : 'rgba(34, 211, 238, 0.32)'}
          />
        );
      })}
      <line
        x1={0}
        y1={bottom}
        x2={width}
        y2={bottom}
        stroke="rgba(148, 163, 184, 0.3)"
        strokeWidth={0.8}
      />
      <text x={0} y={height - 1} fill="#64748b" fontSize={7}>
        0 Hz
      </text>
      <text x={width} y={height - 1} textAnchor="end" fill="#64748b" fontSize={7}>
        {maxFreq.toFixed(1)} Hz
      </text>
    </svg>
  );
}

export interface FlightDiagnosticsProps {
  replay: TwinReplay;
  review: TwinFlightSummary;
  vibration: VibrationAnalysis | null;
  events: FlightEvent[];
  compare: { replay: TwinReplay; review: TwinFlightSummary } | null;
  onJump: (timeS: number) => void;
  onClose: () => void;
}

/**
 * 深度诊断面板：体检清单 / 振动频谱 / 事件流 / 参数 diff。
 *
 * 默认收在回放面板的「诊断」按钮后面，避免一打开回放就铺满画面；
 * 所有行都可点击跳到对应时刻，和曲线 seek 共用一条时间轴。
 */
export default function FlightDiagnostics({
  replay,
  review,
  vibration,
  events,
  compare,
  onJump,
  onClose,
}: FlightDiagnosticsProps) {
  const checklist = useMemo(() => buildChecklist(review), [review]);
  const verdict = checklistVerdict(checklist);
  const diff = useMemo(
    () => (compare ? diffFlightParams(review, compare.review) : []),
    [review, compare],
  );

  return (
    <section
      aria-label="飞行深度诊断"
      className="absolute bottom-3 left-4 right-4 z-20 max-h-[calc(100%-1.5rem)] overflow-y-auto rounded-md border border-line/80 bg-slate-950/92 p-2 text-[10px] text-slate-300 backdrop-blur-sm md:left-[288px] md:right-auto md:w-[300px]"
    >
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1 font-medium text-slate-200">
          <Activity size={10} className="text-cyan-300" aria-hidden="true" />
          深度诊断
          <span className="text-[9px]" style={{ color: STATUS_COLOR[verdict] }}>
            {STATUS_LABEL[verdict]}
          </span>
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="收起深度诊断面板"
          className="rounded border border-line/70 px-1 py-0.5 text-slate-400 transition-colors hover:border-accent/40 hover:text-accent"
        >
          <X size={10} aria-hidden="true" />
        </button>
      </div>

      <h4 className="mt-2 text-[9px] uppercase tracking-[0.18em] text-slate-500">体检清单</h4>
      <ul className="mt-1 space-y-0.5">
        {checklist.map((item) => (
          <li
            key={item.id}
            title={item.hint}
            className="flex items-center justify-between gap-2 rounded bg-white/[0.03] px-1.5 py-0.5"
          >
            <span className="flex min-w-0 items-center gap-1">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 flex-none rounded-full"
                style={{ backgroundColor: STATUS_COLOR[item.status] }}
              />
              <span className="truncate text-slate-400">{item.label}</span>
            </span>
            <span className="flex-none tabular-nums" style={{ color: STATUS_COLOR[item.status] }}>
              {item.value}
            </span>
          </li>
        ))}
      </ul>

      <h4 className="mt-2 text-[9px] uppercase tracking-[0.18em] text-slate-500">振动频谱</h4>
      {vibration ? (
        <>
          <p className="mt-0.5 text-[9px] tabular-nums text-slate-400">
            主频 <b className="text-cyan-300">{vibration.dominantHz.toFixed(1)} Hz</b> · 峰值{' '}
            {vibration.peakDps.toFixed(0)} °/s · RMS {vibration.rmsDps.toFixed(0)} °/s · 采样{' '}
            {vibration.sampleHz.toFixed(0)} Hz
          </p>
          <SpectrumChart analysis={vibration} />
          <p className="text-[8px] leading-snug text-slate-600">
            由相邻帧姿态差分估计，不是 IMU 实测振动；采样率低的日志只适合看趋势。
          </p>
        </>
      ) : (
        <p className="mt-0.5 text-[9px] text-slate-500">日志帧数不足，暂不能做频谱。</p>
      )}

      <h4 className="mt-2 text-[9px] uppercase tracking-[0.18em] text-slate-500">事件流</h4>
      {events.length > 0 ? (
        <ol className="mt-1 max-h-28 space-y-0.5 overflow-y-auto">
          {events.map((event, index) => (
            <li key={`${event.kind}-${event.t}-${index}`}>
              <button
                type="button"
                onClick={() => onJump(event.t)}
                aria-label={`跳到 ${event.t.toFixed(1)} 秒：${event.title}`}
                className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left transition-colors hover:bg-white/5"
              >
                <span className="w-9 flex-none text-right tabular-nums text-slate-500">
                  {event.t.toFixed(1)}s
                </span>
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 flex-none rounded-full"
                  style={{
                    backgroundColor:
                      event.level === 'danger'
                        ? '#f87171'
                        : event.level === 'warn'
                          ? '#fbbf24'
                          : '#38bdf8',
                  }}
                />
                <span className="min-w-0 flex-1 truncate text-slate-300">
                  {event.title}
                  <span className="ml-1 text-slate-500">{event.detail}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-0.5 text-[9px] text-slate-500">未提取到事件。</p>
      )}

      <h4 className="mt-2 text-[9px] uppercase tracking-[0.18em] text-slate-500">
        参数 diff
      </h4>
      {compare ? (
        <>
          <p className="mt-0.5 truncate text-[8px] text-slate-500">
            主 {replay.source.replace(/\.jsonl$/, '')} → 对比{' '}
            {compare.replay.source.replace(/\.jsonl$/, '')}
          </p>
          <table className="mt-1 w-full table-fixed text-[9px] tabular-nums">
            <thead>
              <tr className="text-slate-500">
                <th className="w-[34%] text-left font-normal">指标</th>
                <th className="w-[22%] text-right font-normal">主</th>
                <th className="w-[22%] text-right font-normal">对比</th>
                <th className="w-[22%] text-right font-normal">Δ</th>
              </tr>
            </thead>
            <tbody>
              {diff.map((row) => (
                <tr key={row.key} className="border-t border-white/5">
                  <td className="py-0.5 text-slate-400">
                    {row.label}
                    <span className="ml-0.5 text-slate-600">{row.unit}</span>
                  </td>
                  <td className="text-right text-slate-300">{row.a.toFixed(row.digits)}</td>
                  <td className="text-right text-slate-300">{row.b.toFixed(row.digits)}</td>
                  <td
                    className={`text-right ${
                      Math.abs(row.delta) < 10 ** -row.digits ? 'text-slate-600' : 'text-amber-300'
                    }`}
                  >
                    {row.delta > 0 ? '+' : ''}
                    {row.delta.toFixed(row.digits)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p className="mt-0.5 text-[9px] text-slate-500">
          在回放面板选择一份对比日志，即可逐项比较两段飞行参数。
        </p>
      )}
    </section>
  );
}
