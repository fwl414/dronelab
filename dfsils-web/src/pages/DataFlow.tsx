import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BatteryCharging,
  BookOpen,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Waves,
  Wifi,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { openSitlStream, type SitlSnapshot, type SitlStreamState } from '../api/sitl';
import { DEMO_MODE } from '../api/demo';
import AircraftFlowView from '../components/dataflow/AircraftFlowView';
import FleetBatteryHealth from '../components/dataflow/FleetBatteryHealth';
import FlightCompare from '../components/dataflow/FlightCompare';
import FlightQuiz from '../components/dataflow/FlightQuiz';
import FlightTerrain from '../components/dataflow/FlightTerrain';
import { REAL_VEHICLES, type RealVehicleKey, type RealVehicleSpec } from '../data/realVehicle';
import {
  DEFAULT_SEED,
  LINK_WARN,
  SAMPLE_INTERVAL_S,
  SERIES_LENGTH,
  VOLTAGE_WARN,
  buildSeries,
  deriveAlerts,
  recentMessages,
  type TelemetryAlert,
} from '../lib/telemetrySim';
import { useAppStore } from '../store/useAppStore';

/* ------------------------------ 信号拓扑 ------------------------------ */

/** 节点与下方曲线的对应关系，选中节点时高亮相关曲线 */
type MetricKey = 'attitude' | 'voltage' | 'link';

interface TopologyNode {
  id: string;
  label: string;
  sub: string;
  x: number;
  y: number;
  w: number;
  h: number;
  description: string;
  messages: string[];
  /** 对应知识库节点；点击可跳到讲解与练习 */
  knowledgeId?: string;
  /** 该节点直接影响的遥测曲线 */
  metrics?: MetricKey[];
}

interface TopologyEdge {
  from: string;
  to: string;
  label: string;
}

// 坐标按 viewBox 820 × 330 布局，从小屏到宽屏等比缩放
const TOPOLOGY_NODES: TopologyNode[] = [
  {
    id: 'gcs',
    label: '地面站 QGC',
    sub: '任务 / 参数 / 校准',
    x: 20,
    y: 20,
    w: 130,
    h: 54,
    description: '编辑航点、修改参数、查看实时状态。所有指令以 MAVLink 消息下发。',
    messages: ['COMMAND_LONG', 'MISSION_ITEM_INT', 'PARAM_SET'],
  },
  {
    id: 'telemetry',
    label: '数传 / 4G',
    sub: '空中链路',
    x: 200,
    y: 20,
    w: 120,
    h: 54,
    description: '串口电台或蜂窝链路，波特率与频段必须两端一致；带宽不足先降消息频率。',
    messages: ['MAVLink v2', '57600 8N1'],
    knowledgeId: 'radio_01',
    metrics: ['link'],
  },
  {
    id: 'gps',
    label: 'GPS / 罗盘',
    sub: '定位与航向',
    x: 380,
    y: 20,
    w: 120,
    h: 54,
    description: '提供经纬度、星数与航向；安装朝向错误会导致航向 180° 偏差。',
    messages: ['GPS_RAW_INT', 'ATTITUDE'],
    knowledgeId: 'gps_01',
  },
  {
    id: 'power',
    label: '电源模块',
    sub: '电压 / 电流',
    x: 540,
    y: 20,
    w: 120,
    h: 54,
    description: '分压后接入飞控 ADC，BATTERY_STATUS 是低电量保护的判断依据。',
    messages: ['BATTERY_STATUS', 'SYS_STATUS'],
    knowledgeId: 'battery_01',
    metrics: ['voltage'],
  },
  {
    id: 'rc',
    label: '遥控器',
    sub: '摇杆与模式开关',
    x: 20,
    y: 250,
    w: 120,
    h: 54,
    description: '通过接收机把摇杆与开关通道送入飞控，是失控保护的最后一道接管手段。',
    messages: ['RC_CHANNELS'],
    knowledgeId: 'rc_01',
  },
  {
    id: 'rx',
    label: '接收机',
    sub: 'SBUS / CRSF',
    x: 200,
    y: 250,
    w: 120,
    h: 54,
    description: '把 2.4G 遥控信号转成串口协议；对频失败或接线反接都会导致无通道。',
    messages: ['SBUS', 'CRSF'],
    knowledgeId: 'rc_01',
  },
  {
    id: 'fc',
    label: '飞控 PX4',
    sub: '估计 + 控制 + 混控',
    x: 360,
    y: 130,
    w: 150,
    h: 64,
    description: '运行 EKF2 状态估计与姿态/位置控制器，把控制量混控后输出给电调。',
    messages: ['ATTITUDE', 'HIGHRES_IMU', 'LOCAL_POSITION_NED'],
    knowledgeId: 'fc_01',
    metrics: ['attitude'],
  },
  {
    id: 'esc',
    label: '电调 ESC',
    sub: 'PWM / DShot',
    x: 560,
    y: 250,
    w: 110,
    h: 54,
    description: '按飞控输出的油门信号驱动三相绕组；协议与电机转向要在装配时确认。',
    messages: ['DShot', 'PWM 400Hz'],
    knowledgeId: 'esc_01',
  },
  {
    id: 'motor',
    label: '电机',
    sub: '推力输出',
    x: 700,
    y: 250,
    w: 100,
    h: 54,
    description: '最终执行机构；桨叶不平衡会直接体现在振动与姿态抖动上。',
    messages: ['转速反馈', '振动'],
    knowledgeId: 'motor_01',
  },
  {
    id: 'log',
    label: '日志 ULog',
    sub: 'Blackbox',
    x: 700,
    y: 130,
    w: 100,
    h: 54,
    description: '记录飞行全过程，排查顺序：振动 → EKF 创新 → 姿态跟踪 → 电池电压。',
    messages: ['ULog', 'Flight Review'],
    knowledgeId: 'ulog_01',
  },
];

const TOPOLOGY_EDGES: TopologyEdge[] = [
  { from: 'gcs', to: 'telemetry', label: 'MAVLink' },
  { from: 'telemetry', to: 'fc', label: 'MAVLink' },
  { from: 'gps', to: 'fc', label: 'GPS / 罗盘' },
  { from: 'power', to: 'fc', label: 'BATTERY_STATUS' },
  { from: 'rc', to: 'rx', label: '2.4G' },
  { from: 'rx', to: 'fc', label: 'SBUS' },
  { from: 'fc', to: 'esc', label: 'DShot' },
  { from: 'esc', to: 'motor', label: '三相驱动' },
  { from: 'fc', to: 'log', label: 'ULog' },
];

const NODE_BY_ID = new Map(TOPOLOGY_NODES.map((node) => [node.id, node]));

/** 取两个节点的中心点，边从中心连到中心，节点框覆盖在线之上 */
function edgePoints(edge: TopologyEdge): { x1: number; y1: number; x2: number; y2: number } {
  const from = NODE_BY_ID.get(edge.from);
  const to = NODE_BY_ID.get(edge.to);
  if (!from || !to) return { x1: 0, y1: 0, x2: 0, y2: 0 };
  return {
    x1: from.x + from.w / 2,
    y1: from.y + from.h / 2,
    x2: to.x + to.w / 2,
    y2: to.y + to.h / 2,
  };
}

function SignalTopology({
  selectedId,
  onSelect,
}: {
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  // 选中节点及其上下游保持高亮，其余节点降透明度，避免整张图信息量过大
  const relatedIds = new Set<string>([selectedId]);
  TOPOLOGY_EDGES.forEach((edge) => {
    if (edge.from === selectedId) relatedIds.add(edge.to);
    if (edge.to === selectedId) relatedIds.add(edge.from);
  });

  return (
    <div className="relative overflow-hidden rounded-xl border border-line/80 bg-[#070d1a]">
      {/* 背景网格与扫掠光带，给拓扑一点监控大屏的纵深感 */}
      <div className="grid-bg pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
      <div
        className="scan-sweep pointer-events-none absolute inset-x-0 top-0 h-1/4 bg-gradient-to-b from-transparent via-accent/10 to-transparent"
        aria-hidden="true"
      />

      {/* 四角 HUD 括号 */}
      {[
        'left-2 top-2 border-l border-t',
        'right-2 top-2 border-r border-t',
        'left-2 bottom-2 border-l border-b',
        'right-2 bottom-2 border-r border-b',
      ].map((position) => (
        <span
          key={position}
          aria-hidden="true"
          className={`pointer-events-none absolute h-3 w-3 border-accent/40 ${position}`}
        />
      ))}

      <svg
        viewBox="0 0 820 330"
        className="relative block w-full"
        role="img"
        aria-label="无人机信号流向与 MAVLink 消息拓扑"
      >
        <defs>
          <filter id="signal-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="2.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {TOPOLOGY_EDGES.map((edge) => {
          const { x1, y1, x2, y2 } = edgePoints(edge);
          // 与选中节点相连的链路加亮，并叠加流动光点标出传输方向
          const active = edge.from === selectedId || edge.to === selectedId;
          return (
            <g key={`${edge.from}-${edge.to}`}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={active ? 'rgba(56, 189, 248, 0.45)' : 'rgba(56, 189, 248, 0.13)'}
                strokeWidth={active ? 1.8 : 1.1}
              />
              {active && (
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="#67e8f9"
                  strokeWidth={2.6}
                  strokeDasharray="4 30"
                  filter="url(#signal-glow)"
                  className="packet-edge"
                />
              )}
              <text
                x={(x1 + x2) / 2}
                y={(y1 + y2) / 2 - 5}
                textAnchor="middle"
                fontSize={10}
                fill={active ? '#7dd3fc' : '#64748b'}
              >
                {edge.label}
              </text>
            </g>
          );
        })}

        {TOPOLOGY_NODES.map((node) => {
          const selected = node.id === selectedId;
          const related = relatedIds.has(node.id);
          return (
            <g
              key={node.id}
              role="button"
              tabIndex={0}
              aria-label={`查看${node.label}的消息`}
              aria-pressed={selected}
              onClick={() => onSelect(node.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onSelect(node.id);
                }
              }}
              className={[
                'transition-opacity duration-300',
                related ? 'opacity-100' : 'opacity-40 hover:opacity-80',
              ].join(' ')}
              style={{ cursor: 'pointer' }}
            >
              {/* 选中节点外圈的呼吸光环 */}
              {selected && (
                <rect
                  x={node.x - 3}
                  y={node.y - 3}
                  width={node.w + 6}
                  height={node.h + 6}
                  rx={13}
                  fill="none"
                  stroke="rgba(34, 211, 238, 0.55)"
                  strokeWidth={1.4}
                  className="node-halo"
                />
              )}
              <rect
                x={node.x}
                y={node.y}
                width={node.w}
                height={node.h}
                rx={10}
                fill={selected ? 'rgba(56, 189, 248, 0.18)' : 'rgba(15, 23, 42, 0.94)'}
                stroke={selected ? 'rgba(103, 232, 249, 0.85)' : 'rgba(51, 65, 85, 0.9)'}
                strokeWidth={selected ? 1.8 : 1.2}
                filter={selected ? 'url(#signal-glow)' : undefined}
              />
              {/* 顶部高光与状态灯，让节点看起来是“通电”的 */}
              <rect
                x={node.x + 8}
                y={node.y + 1}
                width={node.w - 16}
                height={1}
                fill={selected ? 'rgba(103, 232, 249, 0.65)' : 'rgba(148, 163, 184, 0.16)'}
              />
              <circle
                cx={node.x + 10}
                cy={node.y + 10}
                r={2.2}
                fill={selected ? '#22d3ee' : related ? '#64748b' : '#334155'}
              />
              <text
                x={node.x + node.w / 2}
                y={node.y + 23}
                textAnchor="middle"
                fontSize={12}
                fill={selected ? '#7dd3fc' : '#e2e8f0'}
              >
                {node.label}
              </text>
              <text
                x={node.x + node.w / 2}
                y={node.y + 40}
                textAnchor="middle"
                fontSize={10}
                fill="#64748b"
              >
                {node.sub}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* ------------------------------ 模拟曲线 ------------------------------ */

interface SparklineProps {
  /** null 表示该帧没有数据，曲线在此处断开 */
  lines: { values: (number | null)[]; color: string }[];
  min: number;
  max: number;
  /** 参考线（例如低电量阈值） */
  threshold?: number;
}

function Sparkline({ lines, min, max, threshold }: SparklineProps) {
  const width = 320;
  const height = 92;
  const plotHeight = height - 16;
  const span = max - min || 1;
  // 每张卡片都要有自己的渐变 id，避免同页多张曲线串色
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  // 横轴时间窗：点数 × 采样间隔，实时模式下随样本数自动收窄
  const sampleCount = Math.max(...lines.map((line) => line.values.length), 1);
  const windowSeconds = Math.round((sampleCount - 1) * SAMPLE_INTERVAL_S);

  const toPath = (values: (number | null)[]): string => {
    let path = '';
    let drawing = false;
    values.forEach((value, index) => {
      if (value == null || !Number.isFinite(value)) {
        drawing = false;
        return;
      }
      const x = values.length === 1 ? 0 : (index / (values.length - 1)) * width;
      const y = ((max - value) / span) * plotHeight;
      path += `${drawing ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)} `;
      drawing = true;
    });
    return path.trim();
  };

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="block w-full" aria-hidden="true">
      <defs>
        {lines.map((line, index) => (
          <linearGradient
            key={`${uid}-gradient-${index}`}
            id={`${uid}-area-${index}`}
            x1="0"
            y1="0"
            x2="0"
            y2="1"
          >
            <stop offset="0%" stopColor={line.color} stopOpacity={0.3} />
            <stop offset="100%" stopColor={line.color} stopOpacity={0} />
          </linearGradient>
        ))}
      </defs>

      {[0.25, 0.5, 0.75].map((ratio) => (
        <line
          key={ratio}
          x1={0}
          y1={plotHeight * ratio}
          x2={width}
          y2={plotHeight * ratio}
          stroke="rgba(148, 163, 184, 0.12)"
          strokeWidth={1}
        />
      ))}
      {threshold !== undefined && (
        <line
          x1={0}
          y1={((max - threshold) / span) * plotHeight}
          x2={width}
          y2={((max - threshold) / span) * plotHeight}
          stroke="rgba(245, 158, 11, 0.5)"
          strokeDasharray="4 3"
          strokeWidth={1}
        />
      )}
      {lines.map((line, index) => {
        // 最后一个有效点画一个小圆点，明确“当前值”落在曲线的哪个位置
        let lastIndex = -1;
        line.values.forEach((value, i) => {
          if (value != null && Number.isFinite(value)) lastIndex = i;
        });
        const last = lastIndex >= 0 ? line.values[lastIndex] : null;
        const lastX =
          line.values.length <= 1 ? 0 : (lastIndex / (line.values.length - 1)) * width;
        const lastY = last == null ? 0 : ((max - last) / span) * plotHeight;
        const path = toPath(line.values);
        // 只有连续数据才铺面积，断开时保持线条干净
        const continuous = line.values.every(
          (value) => value != null && Number.isFinite(value),
        );
        return (
          <g key={index}>
            {continuous && path && (
              <path
                d={`${path} L${width},${plotHeight} L0,${plotHeight} Z`}
                fill={`url(#${uid}-area-${index})`}
                stroke="none"
              />
            )}
            {path && (
              <>
                {/* 先画一层低透明度粗线，形成廉价但稳定的发光效果 */}
                <path
                  d={path}
                  fill="none"
                  stroke={line.color}
                  strokeWidth={4}
                  opacity={0.18}
                  strokeLinejoin="round"
                />
                <path
                  d={path}
                  fill="none"
                  stroke={line.color}
                  strokeWidth={1.6}
                  strokeLinejoin="round"
                />
              </>
            )}
            {last != null && (
              <>
                <circle
                  cx={lastX}
                  cy={lastY}
                  r={4.5}
                  fill={line.color}
                  className="dot-halo"
                />
                <circle cx={lastX} cy={lastY} r={2.2} fill={line.color} />
              </>
            )}
          </g>
        );
      })}

      <text x={0} y={height - 1} fontSize={9} fill="#475569">
        -{windowSeconds}s
      </text>
      <text x={width / 2} y={height - 1} textAnchor="middle" fontSize={9} fill="#475569">
        -{Math.round(windowSeconds / 2)}s
      </text>
      <text x={width} y={height - 1} textAnchor="end" fontSize={9} fill="#475569">
        现在
      </text>
    </svg>
  );
}

interface CurveCardProps {
  title: string;
  unit: string;
  icon: LucideIcon;
  latest: { label: string; value: string; color?: string }[];
  lines: { values: (number | null)[]; color: string }[];
  min: number;
  max: number;
  threshold?: number;
  /** 当前选中的拓扑节点是否影响这张曲线 */
  active?: boolean;
}

function CurveCard({
  title,
  unit,
  icon: Icon,
  latest,
  lines,
  min,
  max,
  threshold,
  active = false,
}: CurveCardProps) {
  return (
    <div
      className={[
        'group relative overflow-hidden rounded-xl border bg-panel/60 p-4 transition-all',
        active ? 'border-accent/50 bg-accent/5 shadow-glow' : 'border-line hover:border-accent/30',
      ].join(' ')}
    >
      {/* 顶部渐变高光，选中节点关联的曲线会亮起来 */}
      <div
        aria-hidden="true"
        className={[
          'pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent to-transparent',
          active ? 'via-accent/70' : 'via-slate-500/20',
        ].join(' ')}
      />
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs text-slate-300">
          <Icon size={13} className="text-accent" /> {title}
        </p>
        <div className="flex items-center gap-2">
          {active && (
            <span className="rounded border border-accent/40 bg-accent/10 px-1.5 py-0.5 text-[9px] text-accent">
              关联当前节点
            </span>
          )}
          <span className="font-mono text-[10px] text-slate-600">{unit}</span>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-3 text-[11px]">
        {latest.map((item) => (
          <span key={item.label} className="flex items-baseline gap-1 text-slate-500">
            {item.label}
            <b className="font-mono text-sm" style={{ color: item.color ?? '#e2e8f0' }}>
              {item.value}
            </b>
          </span>
        ))}
      </div>

      <div className="mt-2">
        <Sparkline lines={lines} min={min} max={max} threshold={threshold} />
        <div className="flex justify-between font-mono text-[10px] text-slate-600">
          <span>{min}</span>
          <span>{max}</span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------- 页面 ------------------------------- */

type DataSource = 'sim' | 'live';

interface LiveSample {
  roll: number | null;
  pitch: number | null;
  voltage: number | null;
  link: number | null;
}

const format = (value: number | null | undefined, digits: number, unit: string): string =>
  value == null || !Number.isFinite(value) ? '--' : `${value.toFixed(digits)}${unit}`;

const STREAM_TEXT: Record<SitlStreamState, string> = {
  connecting: '连接中…',
  open: '已连接',
  closed: '已断开，重连中…',
};

/** 告警与拓扑节点的对应关系：点告警直接定位到对应机体链路 */
const ALERT_NODE: Record<string, string> = {
  voltage: 'power',
  link: 'telemetry',
  attitude: 'fc',
  armed: 'fc',
  stale: 'telemetry',
};

/** 真机实测参数卡：与 3D 视图的机型切换共用同一份数据 */
function RealVehicleSpecs({ spec }: { spec: RealVehicleSpec }) {
  const items = [
    {
      label: '起飞重量',
      value: `${spec.massKg.toFixed(1)} kg`,
      sub: `称重 ${spec.massRangeKg[0].toFixed(1)}–${spec.massRangeKg[1].toFixed(1)} kg`,
    },
    {
      label: '悬停油门',
      value: spec.hover.throttle.toFixed(3),
      sub: `电机命令 ${spec.hover.motorCommand.toFixed(3)}`,
    },
    {
      label: '悬停功率',
      value: `${spec.hover.powerW.toFixed(0)} W`,
      sub: `${spec.hover.voltageV.toFixed(1)} V · ${spec.hover.currentA.toFixed(1)} A`,
    },
    {
      label: '实用续航',
      value: `${spec.hover.endurance80Min.toFixed(1)} min`,
      sub: `80% DOD，满放 ${spec.hover.endurance100Min.toFixed(1)} min`,
    },
    {
      label: '推重比',
      value: spec.thrust.toWeight.toFixed(2),
      sub: `最大总推力 ${spec.thrust.maxTotalN.toFixed(1)} N`,
    },
    {
      label: '电池',
      value: `${spec.battery.cellsSeries}S ${spec.battery.capacityMah / 1000} Ah`,
      sub: `${spec.battery.packEmptyV.toFixed(1)}–${spec.battery.packFullV.toFixed(1)} V · ${spec.battery.energyWh} Wh`,
    },
  ];

  return (
    <div className="mt-2 rounded-lg border border-line bg-panel/60 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <p className="text-[10px] uppercase tracking-[0.22em] text-slate-500">
          真机实测参数 · {spec.label}
        </p>
        <p className="text-[10px] text-slate-600">
          {spec.airframe.motorModel} {spec.airframe.motorKv}KV / {spec.airframe.motorPoles} 极 ·{' '}
          {spec.avionics.flightController} + {spec.avionics.powerModule}{' '}
          {spec.avionics.powerModuleContinuousA} A
        </p>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {items.map((item) => (
          <div key={item.label} className="min-w-0">
            <p className="text-[9px] text-slate-500">{item.label}</p>
            <p className="font-mono text-[13px] text-slate-100">{item.value}</p>
            <p className="truncate text-[9px] text-slate-500" title={item.sub}>
              {item.sub}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-2 border-t border-line/60 pt-1.5 text-[9px] text-slate-600">
        机架对角 {(spec.diagonalM * 100).toFixed(0)} cm · 桨径{' '}
        {(spec.propDiameterM * 100).toFixed(0)} cm · 数据来自 F:\jianmo\models（{spec.logs.used}{' '}
        段悬停日志，累计 {Math.round(spec.logs.flightSeconds / 60)} min，最高{' '}
        {spec.logs.maxAltitudeM} m / 最快 {spec.logs.maxSpeedMs} m/s）
      </p>
    </div>
  );
}

export default function DataFlow() {
  const navigate = useNavigate();
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const backendOnline = useAppStore((s) => s.backendOnline);
  const liveDisabled = DEMO_MODE || backendOnline === false;
  const liveDisabledReason = DEMO_MODE
    ? '静态演示不连接实时遥测，需要后端服务。'
    : backendOnline === false
      ? '后端未连接，当前仅支持本地回放；请先恢复连接。'
      : undefined;

  const [source, setSource] = useState<DataSource>('sim');
  const [tick, setTick] = useState(SERIES_LENGTH - 1);
  const [running, setRunning] = useState(true);
  const [selectedId, setSelectedId] = useState('fc');
  // 机型状态提到页面层，3D 视图与下方的实测参数卡共用同一个选择
  const [airframe, setAirframe] = useState<RealVehicleKey>('high');

  const [liveSamples, setLiveSamples] = useState<LiveSample[]>([]);
  const [snapshot, setSnapshot] = useState<SitlSnapshot | null>(null);
  const [streamState, setStreamState] = useState<SitlStreamState>('connecting');
  const lastPushRef = useRef(0);

  // 模拟模式：定时推进采样点
  useEffect(() => {
    if (source !== 'sim' || !running) return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 500);
    return () => window.clearInterval(timer);
  }, [source, running]);

  // 实时模式：直接复用 SITL 的 WebSocket 遥测流，不伪造数据
  useEffect(() => {
    if (source !== 'live') return;
    const close = openSitlStream({
      onState: setStreamState,
      onSnapshot: (snap) => {
        setSnapshot(snap);
        const now = Date.now();
        // 后台推送可能远高于 2Hz，按 450ms 节流，曲线才可读
        if (now - lastPushRef.current < 450) return;
        lastPushRef.current = now;
        const { packets, dropped } = snap.link;
        const quality =
          packets > 0 ? Math.max(0, Math.min(100, (1 - dropped / packets) * 100)) : null;
        setLiveSamples((prev) =>
          [
            ...prev,
            {
              roll: snap.attitude ? snap.attitude.roll : null,
              pitch: snap.attitude ? snap.attitude.pitch : null,
              voltage: snap.battery ? snap.battery.voltage : null,
              link: quality,
            },
          ].slice(-SERIES_LENGTH),
        );
      },
    });
    return close;
  }, [source]);

  const series = useMemo(() => buildSeries(tick), [tick]);
  const latest = series[series.length - 1];
  const selected = NODE_BY_ID.get(selectedId) ?? TOPOLOGY_NODES[0];
  const selectedMetrics = selected.metrics ?? [];
  const isLive = source === 'live';

  const rollValues = isLive ? liveSamples.map((sample) => sample.roll) : series.map((s) => s.roll);
  const pitchValues = isLive
    ? liveSamples.map((sample) => sample.pitch)
    : series.map((s) => s.pitch);
  const voltageValues = isLive
    ? liveSamples.map((sample) => sample.voltage)
    : series.map((s) => s.voltage);
  const linkValues = isLive ? liveSamples.map((sample) => sample.link) : series.map((s) => s.link);

  const latestRoll = isLive
    ? (liveSamples[liveSamples.length - 1]?.roll ?? null)
    : latest.roll;
  const latestPitch = isLive
    ? (liveSamples[liveSamples.length - 1]?.pitch ?? null)
    : latest.pitch;
  const latestVoltage = isLive
    ? (liveSamples[liveSamples.length - 1]?.voltage ?? null)
    : latest.voltage;
  const latestLink = isLive ? (liveSamples[liveSamples.length - 1]?.link ?? null) : latest.link;

  const alerts: TelemetryAlert[] = useMemo(() => {
    if (!isLive) return deriveAlerts(latest);
    const list: TelemetryAlert[] = [];
    if (latestVoltage != null && latestVoltage < VOLTAGE_WARN) {
      list.push({
        key: 'voltage',
        level: 'danger',
        title: '电池电压低于告警线',
        detail: `${latestVoltage.toFixed(1)} V < ${VOLTAGE_WARN.toFixed(1)} V`,
      });
    }
    if (latestLink != null && latestLink < LINK_WARN) {
      list.push({
        key: 'link',
        level: 'warn',
        title: '链路质量下降',
        detail: `当前 ${latestLink.toFixed(0)}%，低于 ${LINK_WARN}%`,
      });
    }
    if (snapshot?.flight && !snapshot.flight.armed) {
      list.push({
        key: 'armed',
        level: 'warn',
        title: '飞控未解锁',
        detail: `当前模式 ${snapshot.flight.mode}`,
      });
    }
    if (snapshot?.link.lastPacketAgeMs != null && snapshot.link.lastPacketAgeMs > 2000) {
      list.push({
        key: 'stale',
        level: 'danger',
        title: '遥测超时',
        detail: `最近一帧距今 ${Math.round(snapshot.link.lastPacketAgeMs)} ms`,
      });
    }
    return list;
  }, [isLive, latest, latestVoltage, latestLink, snapshot]);

  // 实时模式把飞控事件合并进告警区，便于直接看到飞控自己报的异常
  const liveEvents = isLive ? (snapshot?.events ?? []).slice(-3) : [];

  // 实时模式下的关键状态，放在拓扑与曲线之间，避免用户来回翻曲线猜当前状态
  const liveStatus = isLive
    ? [
        { label: '飞行模式', value: snapshot?.flight?.mode ?? '--' },
        {
          label: '解锁状态',
          value: snapshot?.flight ? (snapshot.flight.armed ? '已解锁' : '未解锁') : '--',
        },
        {
          label: '定位',
          value: snapshot?.gps
            ? `${snapshot.gps.fixLabel} · ${snapshot.gps.satellites} 星`
            : '--',
        },
        {
          label: '电流',
          value: snapshot?.battery ? `${snapshot.battery.current.toFixed(1)} A` : '--',
        },
      ]
    : [];

  const messages = useMemo(() => {
    if (!isLive) return recentMessages(tick);
    const active = [
      { name: 'HEARTBEAT', node: 'fc', detail: '1 Hz · 系统状态与飞行模式', age: 0 },
      snapshot?.attitude
        ? { name: 'ATTITUDE', node: 'fc', detail: '姿态角与角速率', age: 0 }
        : null,
      snapshot?.gps
        ? {
            name: 'GPS_RAW_INT',
            node: 'gps',
            detail: `${snapshot.gps.fixLabel} · ${snapshot.gps.satellites} 星`,
            age: 0,
          }
        : null,
      snapshot?.battery
        ? {
            name: 'BATTERY_STATUS',
            node: 'power',
            detail: `${snapshot.battery.voltage.toFixed(1)} V · ${snapshot.battery.current.toFixed(1)} A`,
            age: 0,
          }
        : null,
      snapshot?.link
        ? {
            name: 'LINK_STATS',
            node: 'telemetry',
            detail: `${snapshot.link.rate.toFixed(0)} 帧/秒 · 丢包 ${snapshot.link.dropped}`,
            age: 0,
          }
        : null,
    ].filter((item): item is NonNullable<typeof item> => item !== null);
    return active;
  }, [isLive, tick, snapshot]);

  const openKnowledge = () => {
    if (!selected.knowledgeId) return;
    setActivePartId(selected.knowledgeId);
    navigate('/knowledge');
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-accent">Data Flow</p>
          <h2 className="mt-2 flex items-center gap-2 text-2xl font-semibold text-slate-100">
            <Activity size={22} /> 数据流可视化
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            先在机体模型上查看每一路信号的实际走线，再用逻辑拓扑补齐地面站与日志链路，
            下半部分是姿态、电压与链路质量曲线。点击部件、节点或链路都会联动；
            链路颜色随遥测变化，琥珀色预警、红色告警时对应报文会减速闪烁。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-line bg-slate-900/40 p-1">
            <button
              type="button"
              onClick={() => setSource('sim')}
              className={`rounded px-2.5 py-1 text-xs transition-colors ${
                isLive ? 'text-slate-400 hover:text-accent' : 'bg-accent/15 text-accent'
              }`}
            >
              模拟数据
            </button>
            <button
              type="button"
              onClick={() => setSource('live')}
              disabled={liveDisabled}
              title={liveDisabledReason}
              className={`rounded px-2.5 py-1 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                isLive ? 'bg-accent/15 text-accent' : 'text-slate-400 hover:text-accent'
              }`}
            >
              实时遥测
            </button>
          </div>

          {isLive ? (
            <span
              className={[
                'flex items-center gap-1 rounded border px-2 py-1 text-[10px]',
                streamState === 'open'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300',
              ].join(' ')}
            >
              {streamState === 'open' ? <Wifi size={11} /> : <WifiOff size={11} />}
              {STREAM_TEXT[streamState]}
              {snapshot?.source ? ` · ${snapshot.source}` : ''}
            </span>
          ) : (
            <>
              <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-300">
                模拟数据 · 未连接真实遥测
              </span>
              <button
                type="button"
                onClick={() => setRunning((value) => !value)}
                className="inline-flex items-center gap-1 rounded border border-line px-2.5 py-1 text-xs text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
              >
                {running ? <Pause size={12} /> : <Play size={12} />}
                {running ? '暂停' : '继续'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTick(SERIES_LENGTH - 1);
                  setRunning(true);
                }}
                className="inline-flex items-center gap-1 rounded border border-line px-2.5 py-1 text-xs text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
              >
                <RotateCcw size={12} /> 重置
              </button>
            </>
          )}
        </div>
      </div>

      <section className="mb-5">
        <AircraftFlowView
          selectedId={selectedId}
          onSelect={setSelectedId}
          telemetry={{ voltage: latestVoltage, link: latestLink }}
          variant={airframe}
          onVariantChange={setAirframe}
        />
        <RealVehicleSpecs spec={REAL_VEHICLES[airframe]} />
      </section>

      <FlightTerrain />

      <section className="mb-5">
        <p className="mb-2 text-[10px] uppercase tracking-[0.22em] text-slate-500">
          逻辑拓扑 · 消息走向
        </p>
        <SignalTopology selectedId={selectedId} onSelect={setSelectedId} />

        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[10px] text-slate-500">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-px w-6 bg-accent/70" />
            流动光点表示信号 / 指令方向
          </span>
          <span className="flex items-center gap-1">
            <ArrowRight size={10} />
            选中节点后只高亮它的上下游
          </span>
        </div>

        <div className="mt-2 rounded-lg border border-line bg-panel/60 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-slate-200">
                {selected.label}
                <span className="ml-2 text-[11px] text-slate-500">{selected.sub}</span>
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{selected.description}</p>
            </div>
            {selected.knowledgeId && (
              <button
                type="button"
                onClick={openKnowledge}
                className="inline-flex shrink-0 items-center gap-1 rounded border border-accent/40 bg-accent/10 px-2 py-1 text-[11px] text-accent transition-colors hover:bg-accent/20"
              >
                <BookOpen size={11} /> 查看知识点
              </button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {selected.messages.map((message) => (
              <span
                key={message}
                className="rounded border border-accent/25 bg-accent/5 px-1.5 py-0.5 font-mono text-[10px] text-accent/90"
              >
                {message}
              </span>
            ))}
          </div>
        </div>
      </section>

      {isLive && (
        <section className="mb-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {liveStatus.map((item) => (
            <div
              key={item.label}
              className="rounded-lg border border-line bg-panel/60 px-4 py-2"
            >
              <p className="text-[10px] uppercase tracking-wider text-slate-500">{item.label}</p>
              <p className="mt-0.5 font-mono text-sm text-slate-200">{item.value}</p>
            </div>
          ))}
        </section>
      )}

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <CurveCard
          active={selectedMetrics.includes('attitude')}
          title="姿态角 Roll / Pitch"
          unit={isLive ? 'deg · 实时' : 'deg · 2Hz'}
          icon={Waves}
          latest={[
            { label: 'Roll', value: format(latestRoll, 1, '°'), color: '#38bdf8' },
            { label: 'Pitch', value: format(latestPitch, 1, '°'), color: '#a78bfa' },
          ]}
          lines={[
            { values: rollValues, color: '#38bdf8' },
            { values: pitchValues, color: '#a78bfa' },
          ]}
          min={-12}
          max={12}
        />

        <CurveCard
          active={selectedMetrics.includes('voltage')}
          title="电池电压"
          unit={`V · 6S 低电量阈值 ${VOLTAGE_WARN.toFixed(1)}`}
          icon={BatteryCharging}
          latest={[{ label: '当前', value: format(latestVoltage, 1, ' V'), color: '#f59e0b' }]}
          lines={[{ values: voltageValues, color: '#f59e0b' }]}
          min={21}
          max={25.4}
          threshold={VOLTAGE_WARN}
        />

        <CurveCard
          active={selectedMetrics.includes('link')}
          title="链路质量"
          unit={isLive ? '% · 按丢包率估算' : '% · 数传 / 4G'}
          icon={Radio}
          latest={[{ label: '当前', value: format(latestLink, 0, '%'), color: '#34d399' }]}
          lines={[{ values: linkValues, color: '#34d399' }]}
          min={50}
          max={100}
        />
      </section>

      <FlightCompare />

      <FlightQuiz />

      <FleetBatteryHealth />

      <section className="mt-5 grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-line bg-panel/60 p-4">
          <p className="flex items-center gap-1.5 text-xs text-slate-300">
            <span
              aria-hidden="true"
              className={[
                'h-1.5 w-1.5 rounded-full',
                isLive || running
                  ? 'bg-emerald-400 motion-safe:animate-pulse'
                  : 'bg-slate-500',
              ].join(' ')}
            />
            <Radio size={12} className="text-accent" /> 消息流
            <span className="text-[10px] text-slate-600">
              {isLive ? '实时活跃消息' : '按当前采样推进'}
            </span>
          </p>
          <ul className="mt-2 space-y-1.5">
            {messages.length === 0 ? (
              <li className="rounded border border-dashed border-line px-3 py-2 text-[11px] text-slate-500">
                还没有收到遥测，等待地面站或 SITL 建立连接。
              </li>
            ) : (
              messages.map((message) => {
                const owner = NODE_BY_ID.get(message.node);
                const active = selectedId === message.node;
                return (
                  <li key={message.name}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(message.node)}
                      aria-pressed={active}
                      aria-label={`点击${message.name}消息：${owner?.label ?? message.node}`}
                      className={[
                        'flex w-full items-center gap-2 rounded border px-3 py-1.5 text-left font-mono text-[11px] transition-colors',
                        active
                          ? 'border-accent/50 bg-accent/10'
                          : 'border-line bg-slate-900/30 hover:border-accent/30 hover:bg-accent/5',
                      ].join(' ')}
                    >
                      <span
                        className={[
                          'shrink-0 rounded px-1 py-0.5 text-[9px]',
                          active ? 'bg-accent/20 text-accent' : 'bg-slate-800 text-slate-400',
                        ].join(' ')}
                      >
                        {owner?.label ?? message.node}
                      </span>
                      <span className="flex-1 truncate text-slate-200">{message.name}</span>
                      <span className="hidden truncate text-[10px] text-slate-500 sm:inline">
                        {message.detail}
                      </span>
                      <span className="shrink-0 text-[10px] text-slate-600">
                        {isLive ? '实时' : message.age === 0 ? '本帧' : `+${message.age}`}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>

        <div className="rounded-xl border border-line bg-panel/60 p-4">
          <p className="flex items-center gap-1.5 text-xs text-slate-300">
            <AlertTriangle size={12} className="text-amber-400" /> 告警与事件
            <span className="text-[10px] text-slate-600">
              电压 &lt; {VOLTAGE_WARN.toFixed(1)} V · 链路 &lt; {LINK_WARN}% · 点击定位到机体链路
            </span>
          </p>
          {alerts.length === 0 && liveEvents.length === 0 ? (
            <p className="mt-2 rounded border border-dashed border-line px-3 py-2 text-[11px] text-slate-500">
              当前没有触发告警。
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {alerts.map((alert) => (
                <li key={alert.key}>
                  <button
                    type="button"
                    onClick={() => {
                      const node = ALERT_NODE[alert.key];
                      if (node) setSelectedId(node);
                    }}
                    aria-label={`定位${alert.title}对应的机体链路`}
                    className={[
                      'flex w-full items-start justify-between gap-2 rounded border px-3 py-1.5 text-left text-[11px] transition-colors',
                      alert.level === 'danger'
                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-200 hover:border-rose-400/60'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-200 hover:border-amber-400/60',
                    ].join(' ')}
                  >
                    <span>
                      <span className="block font-medium">{alert.title}</span>
                      <span className="mt-0.5 block text-[10px] opacity-80">{alert.detail}</span>
                    </span>
                    <ArrowRight size={11} className="mt-0.5 shrink-0 opacity-60" />
                  </button>
                </li>
              ))}
              {liveEvents.map((event, index) => (
                <li
                  key={`${event.ts}-${index}`}
                  className="rounded border border-line bg-slate-900/30 px-3 py-1.5 text-[11px] text-slate-300"
                >
                  <span className="mr-1 text-[10px] text-slate-500">{event.severity}</span>
                  {event.text}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <p className="mt-4 text-[11px] text-slate-500">
        {isLive
          ? '实时模式直接读取 SITL 的 MAVLink 遥测流（WebSocket），没有数据时曲线会断开而不是补零；链路质量按丢包率估算。'
          : `采样间隔 ${SAMPLE_INTERVAL_S}s，保留最近 ${SERIES_LENGTH} 个点；曲线由固定种子 ${DEFAULT_SEED} 生成，暂停与继续不会改变已画出的数据。`}
      </p>
    </div>
  );
}
