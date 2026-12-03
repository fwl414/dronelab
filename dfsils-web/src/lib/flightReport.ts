/**
 * 飞行复盘报告：把回放指标、告警与能耗曲线整理成一页可打印的 HTML。
 *
 * 借鉴 NexusHive 的「飞行记录导出」：不引入 PDF 依赖，直接生成自包含页面，
 * 浏览器里就能打印或另存为 PDF，离线也能打开归档。
 */

import type { ChecklistItem } from './flightChecklist';
import type {
  TwinFlightSummary,
  TwinPowerEstimate,
  TwinReplay,
} from './twinReplay';
import type { VibrationAnalysis } from './vibration';

export interface FlightReportInput {
  replay: TwinReplay;
  summary: TwinFlightSummary;
  power: TwinPowerEstimate;
  variantLabel: string;
  /** 体检清单：不传则报告里不出现该节 */
  checklist?: ChecklistItem[];
  /** 振动频谱：帧数不足时传 null */
  vibration?: VibrationAnalysis | null;
}

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function formatTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** 电流 / 电压各画一张折线图，纵轴按自身量程缩放，避免两条线互相压扁 */
function chartSvg(
  values: number[],
  color: string,
  unit: string,
  label: string,
): string {
  const width = 320;
  const height = 96;
  const padding = 6;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = Math.max(max - min, 0.5);
  const xAt = (index: number) =>
    padding + (index / Math.max(1, values.length - 1)) * (width - padding * 2);
  const yAt = (value: number) =>
    padding + (1 - (value - min) / span) * (height - padding * 2);
  const path = values
    .map(
      (value, index) =>
        `${index === 0 ? 'M' : 'L'}${xAt(index).toFixed(1)},${yAt(value).toFixed(1)}`,
    )
    .join(' ');

  return `
    <figure class="chart">
      <figcaption>
        <span>${label}</span>
        <span class="chart-range">${min.toFixed(1)} – ${max.toFixed(1)} ${unit}</span>
      </figcaption>
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}">
        <line x1="${padding}" y1="${yAt(min)}" x2="${width - padding}" y2="${yAt(min)}"
          stroke="#dbe3ef" stroke-width="1" />
        <path d="${path}" fill="none" stroke="${color}" stroke-width="1.6"
          stroke-linejoin="round" />
      </svg>
    </figure>`;
}

/** 频谱柱状图：与页面上的诊断面板同一种读法，主频那根加粗 */
function spectrumSvg(analysis: VibrationAnalysis): string {
  const width = 320;
  const height = 96;
  const top = 8;
  const bottom = height - 14;
  const barWidth = width / Math.max(1, analysis.magnitudes.length);
  const dominantIndex = Math.max(0, analysis.freqs.indexOf(analysis.dominantHz));
  const bars = analysis.magnitudes
    .map((magnitude, index) => {
      const barHeight = Math.max(1, magnitude * (bottom - top));
      return `<rect x="${(index * barWidth + 1).toFixed(1)}" y="${(bottom - barHeight).toFixed(
        1,
      )}" width="${Math.max(1, barWidth - 2).toFixed(1)}" height="${barHeight.toFixed(
        1,
      )}" fill="${index === dominantIndex ? '#0e7490' : '#bae6fd'}" />`;
    })
    .join('');
  const maxFreq = analysis.freqs[analysis.freqs.length - 1] ?? 0;

  return `
    <figure class="chart">
      <figcaption>
        <span>角速率频谱</span>
        <span class="chart-range">主频 ${analysis.dominantHz.toFixed(1)} Hz · 峰值 ${analysis.peakDps.toFixed(0)} °/s</span>
      </figcaption>
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="振动频谱">
        ${bars}
        <line x1="0" y1="${bottom}" x2="${width}" y2="${bottom}" stroke="#dbe3ef" stroke-width="1" />
        <text x="0" y="${height - 3}" font-size="9" fill="#64748b">0 Hz</text>
        <text x="${width}" y="${height - 3}" font-size="9" fill="#64748b" text-anchor="end">${maxFreq.toFixed(
          1,
        )} Hz</text>
      </svg>
    </figure>`;
}

/** 生成完整报告页面（自包含，不依赖外部资源） */
export function buildFlightReport(
  { replay, summary, power, variantLabel, checklist, vibration }: FlightReportInput,
  generatedAt: Date = new Date(),
): string {
  const fps = summary.frames / Math.max(0.001, summary.durationS);
  const metrics: { label: string; value: string }[] = [
    { label: '最大高度', value: `${summary.maxAltitudeM.toFixed(1)} m` },
    { label: '最大水平速度', value: `${summary.maxSpeedMs.toFixed(1)} m/s` },
    { label: '平均油门', value: `${(summary.avgThrottle * 100).toFixed(0)}%` },
    { label: '悬停占比', value: `${(summary.hoverRatio * 100).toFixed(0)}%` },
    { label: '电机饱和', value: `${summary.saturationS.toFixed(1)} s` },
    { label: '姿态超限', value: `${summary.attitudeBreachS.toFixed(1)} s` },
    { label: '峰值电流', value: `${summary.peakCurrentA.toFixed(1)} A` },
    { label: '最低电压', value: `${summary.minVoltageV.toFixed(2)} V` },
    { label: '放电量', value: `${summary.usedAh.toFixed(2)} Ah` },
  ];

  const alertRows = summary.alerts
    .map(
      (alert) => `
        <tr>
          <td>${alert.t.toFixed(1)} s</td>
          <td class="${alert.level}">${alert.level === 'danger' ? '危险' : '预警'}</td>
          <td>${escapeHtml(alert.title)}</td>
          <td>${escapeHtml(alert.detail)}</td>
        </tr>`,
    )
    .join('');

  const checklistRows = (checklist ?? [])
    .map(
      (item) => `
        <tr>
          <td>${escapeHtml(item.label)}</td>
          <td class="${item.status}">${
            item.status === 'pass' ? '通过' : item.status === 'warn' ? '注意' : '不合格'
          }</td>
          <td>${escapeHtml(item.value)}</td>
          <td>${escapeHtml(item.hint)}</td>
        </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>飞行复盘报告 · ${escapeHtml(replay.source)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 24px 28px; background: #fff; color: #111827;
    font: 12px/1.6 -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  }
  h1 { margin: 0 0 2px; font-size: 20px; letter-spacing: 0.5px; }
  h2 { margin: 22px 0 8px; font-size: 13px; color: #0f172a; }
  .sub { margin: 0 0 14px; color: #64748b; font-size: 11px; }
  .meta {
    display: flex; flex-wrap: wrap; gap: 6px 18px; padding: 10px 12px;
    border: 1px solid #e2e8f0; border-radius: 8px; background: #f8fafc;
  }
  .meta b { font-weight: 600; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .metric { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; }
  .metric span { display: block; color: #64748b; font-size: 10px; }
  .metric b { font-size: 16px; font-variant-numeric: tabular-nums; }
  .charts { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .chart { margin: 0; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; }
  .chart figcaption { display: flex; justify-content: space-between; font-size: 10px; color: #64748b; }
  .chart svg { display: block; width: 100%; height: auto; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th, td { padding: 5px 6px; border-bottom: 1px solid #e2e8f0; text-align: left; }
  th { font-size: 10px; color: #64748b; font-weight: 500; }
  td.danger { color: #b91c1c; font-weight: 600; }
  td.warn { color: #b45309; }
  td.pass { color: #047857; }
  td.fail { color: #b91c1c; font-weight: 600; }
  .empty { color: #64748b; padding: 8px 0; }
  .note { margin-top: 18px; color: #64748b; font-size: 10px; line-height: 1.7; }
  .toolbar { margin-top: 18px; }
  .toolbar button {
    padding: 6px 14px; border: 1px solid #0ea5e9; border-radius: 6px;
    background: #0ea5e9; color: #fff; font-size: 12px; cursor: pointer;
  }
  @media print { .toolbar { display: none; } body { padding: 0; } }
</style>
</head>
<body>
  <h1>飞行复盘报告</h1>
  <p class="sub">数据来源：${escapeHtml(replay.source)} · 生成于 ${formatTime(generatedAt)}</p>

  <div class="meta">
    <span>机型：<b>${escapeHtml(variantLabel)}</b></span>
    <span>飞行时长：<b>${summary.durationS.toFixed(1)} s</b></span>
    <span>采样：<b>${summary.frames} 帧 / ${fps.toFixed(1)} Hz</b></span>
    <span>告警：<b>${summary.alerts.length} 处</b></span>
  </div>

  <h2>关键指标</h2>
  <div class="grid">
    ${metrics
      .map(
        (metric) =>
          `<div class="metric"><span>${metric.label}</span><b>${metric.value}</b></div>`,
      )
      .join('')}
  </div>

  ${
    checklistRows
      ? `<h2>体检清单</h2>
        <table>
          <thead><tr><th>检查项</th><th>结论</th><th>读数</th><th>判定依据</th></tr></thead>
          <tbody>${checklistRows}</tbody>
        </table>`
      : ''
  }

  <h2>能耗曲线（按四路油门反推）</h2>
  <div class="charts">
    ${chartSvg(
      power.points.map((point) => point.currentA),
      '#0e7490',
      'A',
      '整包电流',
    )}
    ${chartSvg(
      power.points.map((point) => point.voltageV),
      '#b45309',
      'V',
      '端电压',
    )}
  </div>

  ${vibration ? `<h2>振动频谱（由姿态差分估计）</h2>${spectrumSvg(vibration)}` : ''}

  <h2>告警时间轴</h2>
  ${
    alertRows
      ? `<table>
          <thead><tr><th>时间</th><th>级别</th><th>类型</th><th>详情</th></tr></thead>
          <tbody>${alertRows}</tbody>
        </table>`
      : '<p class="empty">本次飞行没有触发告警。</p>'
  }

  <p class="note">
    电流与电压由日志中的四路油门结合 PX4 线性推力模型反推，属于估算值，不等同于实测电流计读数。
    姿态、位置与速度直接来自日志位姿；轨迹高度为日志 NED 坐标的绝对高度。
    振动频谱由相邻帧姿态差分估计，用于同机型架次之间横向比较，不代表 IMU 实测振动量级。
  </p>

  <div class="toolbar">
    <button type="button" onclick="window.print()">打印 / 另存为 PDF</button>
  </div>
</body>
</html>`;
}

/** 触发浏览器下载，文件名带上日志名便于归档 */
export function downloadFlightReport(html: string, source: string): void {
  const name = source.replace(/\.jsonl$/i, '');
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `飞行复盘-${name}.html`;
  link.click();
  URL.revokeObjectURL(url);
}
