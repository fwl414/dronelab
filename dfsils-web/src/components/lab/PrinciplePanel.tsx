import { ArrowRight, ChevronLeft, ChevronRight, Maximize2, Pause, Play, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MODEL } from '../../data/labSpecs';
import {
  ARM_LENGTH_MM,
  COMMUTATION,
  COMMUTATION_SLOW_MS,
  COMMUTATION_SLOW_STEP,
  COMPASS_INTERFERENCE_DEG,
  COMPASS_TRACK_OFFSET_DEG,
  CRAFT_MASS_KG,
  GIMBAL_FOLLOW_GAIN,
  GIMBAL_LIMIT_DEG,
  LIFT_SAMPLE_RPMS,
  LINK_ANTENNA_DBI,
  LINK_FREQ_MHZ,
  LINK_RX_SENSITIVITY_DBM,
  LINK_TX_DBM,
  MAG_DECLINATION_DEG,
  MIX_LIMIT_PCT,
  PACK_CELLS,
  PACK_NOMINAL_V,
  PID_DISTURBANCE_DEG,
  PID_PRESETS,
  PRINCIPLES,
  PWM_FRAME_HZ,
  SATELLITES,
  armBendingHz,
  attitudeError,
  averagePhaseVoltage,
  bladePassHz,
  cRating,
  commutationIndex,
  compassReading,
  enduranceMinutes,
  fixQuality,
  freeSpaceLossDb,
  gimbalApplied,
  gimbalResidual,
  groundTrack,
  hoverGramsPerRotor,
  hoverRpm,
  liftPerRotorGrams,
  linkMarginDb,
  linkQuality,
  mixerCorrection,
  packAlert,
  packVoltageUnderLoad,
  phaseCurrents,
  pidAngleAt,
  pidSettleTime,
  pidSteadyOffset,
  pidTau,
  pulseWidthUs,
  resonanceRatio,
  rpmFromDuty,
  rxLevelDbm,
  totalLiftKg,
  trueHeading,
  type Phase,
  type PidPreset,
  type Principle,
  type PrincipleSlider,
} from '../../data/labPrinciples';

/**
 * 原理页面板：左侧一张卡片承载「课内子视图 + 步骤讲解 + 参数滑条 + 图表」。
 * 六门课共用同一套骨架：课号切换课程、子视图切换视角、滑条贯穿全部读数。
 */

interface Props {
  principle: Principle;
  onSelect: (id: string) => void;
  onClose: () => void;
  /** 本课进入时的参数值：回到同一门课时沿用上次调到的数 */
  initialValue?: number;
  /** 滑条值变化时通知外层，便于 3D 场景内的标注同步 */
  onValueChange?: (value: number) => void;
  /** 「显示文字说明」开关：控制 3D 场景里的标注文字 */
  onToggleText?: (visible: boolean) => void;
  /** 姿态课直达 PID 实验台的姿态角环，由页面负责跳转 */
  onOpenPidLab?: () => void;
  /** 子视图切换：页面据此把 3D 相机推到该子视图对应的机位 */
  onViewChange?: (viewId: string) => void;
  /** 3D 演示动画开关：面板与场景标注共用同一个值，页面同时把镜头推到动画机位 */
  animate3d?: boolean;
  onToggleAnimate3d?: (value: boolean) => void;
}

/**
 * 结构子视图的图例：和剖面小图里的颜色一一对应。
 * 只有色块、虚线和纯文字三种形态，统一渲染，六门课保持一致。
 */
const SECTION_LEGENDS: Record<string, { text: string; color?: string; dashed?: boolean }[]> = {
  lift: [
    { text: '低压（上表面）', color: '#2563eb' },
    { text: '高压（下表面）', color: '#dc2626' },
    { text: 'A-A 为剖面位置' },
  ],
  commutation: [
    { text: 'A 相', color: '#dc2626' },
    { text: 'B 相', color: '#2563eb' },
    { text: 'C 相', color: '#059669' },
    { text: '转子', color: '#f97316' },
  ],
  power: [
    { text: '电芯', color: '#0f766e' },
    { text: '正极出线', color: '#dc2626' },
    { text: 'XT90 插头', color: '#ca8a04' },
  ],
  attitude: [
    { text: 'X 轴', color: '#dc2626' },
    { text: 'Y 轴', color: '#059669' },
    { text: 'Z 轴', color: '#2563eb' },
    { text: 'IMU', color: '#0f766e' },
  ],
  link: [
    { text: '图传模块', color: '#2563eb' },
    { text: '天线', color: '#475569' },
    { text: '极化方向', color: '#dc2626' },
  ],
  gimbal: [
    { text: '航向轴', color: '#2563eb' },
    { text: '横滚轴', color: '#059669' },
    { text: '俯仰轴', color: '#d97706' },
    { text: '相机', color: '#0f172a' },
  ],
  frame: [
    { text: '碳板', color: '#2a3644' },
    { text: '碳管机臂', color: '#3c4e62' },
    { text: '电机座', color: '#98a4b4' },
  ],
};

function SectionLegend({ id }: { id: string }) {
  const items = SECTION_LEGENDS[id];
  if (!items) return null;

  return (
    <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
      {items.map((item) => (
        <span key={item.text} className="inline-flex items-center gap-1">
          {item.color &&
            (item.dashed ? (
              <span
                className="h-0 w-3 border-t border-dashed"
                style={{ borderColor: item.color }}
              />
            ) : (
              <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: item.color }} />
            ))}
          {item.text}
        </span>
      ))}
    </div>
  );
}

/**
 * 结构子视图的剖面小图：每门课画各自「实体长什么样」，和文字讲解互补。
 * 图示只表达结构与方向，比例和真实构件不同。
 */
function SectionDiagram({ id, large = false }: { id: string; large?: boolean }) {
  const ink = '#475569';
  const grid = '#cbd5e1';
  const label = { fontSize: 8, fill: '#64748b' } as const;
  /** 放大弹卡里按容器宽度铺满，卡片里保持固定高度 */
  const svgClass = large ? 'h-auto w-full' : 'mt-1 h-[112px] w-full';

  if (id === 'lift') {
    return (
      <svg viewBox="0 0 260 120" className={svgClass} role="img" aria-label="桨叶剖面与压差示意">
        <line x1="150" y1="18" x2="150" y2="102" stroke="#94a3b8" strokeDasharray="3 3" />
        <text x="154" y="16" {...label}>
          A-A
        </text>
        {/* 等压线示意 + 上下表面冷/暖渐变，让剖面不只是线稿 */}
        <defs>
          <linearGradient id="lift-section-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#bfdbfe" stopOpacity="0.95" />
            <stop offset="48%" stopColor="#e2e8f0" />
            <stop offset="100%" stopColor="#fecaca" stopOpacity="0.95" />
          </linearGradient>
        </defs>
        <path
          d="M52,72 C92,44 150,42 204,60 C160,72 100,78 52,72 Z"
          fill="none"
          stroke="#93c5fd"
          strokeOpacity="0.6"
          strokeDasharray="2 3"
        />
        <path
          d="M58,88 C100,102 160,96 206,76"
          fill="none"
          stroke="#fca5a5"
          strokeOpacity="0.6"
          strokeDasharray="2 3"
        />
        <path
          d="M40,80 C80,56 140,52 200,66 C150,76 90,82 40,80 Z"
          fill="url(#lift-section-fill)"
          stroke={ink}
          strokeWidth="1.2"
        />
        <line x1="150" y1="32" x2="150" y2="10" stroke="#f97316" strokeWidth="1.5" />
        <path d="M146,14 L150,8 L154,14" fill="none" stroke="#f97316" strokeWidth="1.5" />
        <text x="156" y="24" {...label} fill="#ea580c">
          L
        </text>
        {[110, 172].map((x) => (
          <g key={`low-${x}`}>
            <line x1={x} y1="42" x2={x} y2="56" stroke="#2563eb" strokeWidth="1.1" />
            <path d={`M${x - 3},51 L${x},57 L${x + 3},51`} fill="none" stroke="#2563eb" strokeWidth="1.1" />
          </g>
        ))}
        {[118, 168].map((x) => (
          <g key={`high-${x}`}>
            <line x1={x} y1="96" x2={x} y2="80" stroke="#dc2626" strokeWidth="1.1" />
            <path d={`M${x - 3},85 L${x},79 L${x + 3},85`} fill="none" stroke="#dc2626" strokeWidth="1.1" />
          </g>
        ))}
        <text x="32" y="98" {...label}>
          前缘
        </text>
        <text x="188" y="98" {...label}>
          后缘
        </text>
        {/* 放大弹卡里补两行大字，把「上表面低压 / 下表面高压」直接写图上 */}
        {large && (
          <>
            <text x="70" y="24" textAnchor="middle" fontSize={9} fontWeight={600} fill="#2563eb">
              上表面：低压
            </text>
            <text x="150" y="113" textAnchor="middle" fontSize={9} fontWeight={600} fill="#dc2626">
              下表面：高压
            </text>
          </>
        )}
      </svg>
    );
  }

  if (id === 'commutation') {
    const coils = ['A', 'B', 'C'].map((phase, index) => {
      const angle = ((-90 + index * 120) * Math.PI) / 180;
      return {
        phase,
        color: ['#dc2626', '#2563eb', '#059669'][index],
        x: 130 + Math.cos(angle) * 40,
        y: 60 + Math.sin(angle) * 40,
        lx: 130 + Math.cos(angle) * 56,
        ly: 60 + Math.sin(angle) * 56 + 3,
      };
    });
    return (
      <svg viewBox="0 0 260 120" className={svgClass} role="img" aria-label="定子三相分布示意">
        <circle cx="130" cy="60" r="40" fill="none" stroke={grid} />
        <circle cx="130" cy="60" r="12" fill="#e2e8f0" stroke={ink} />
        {coils.map((coil) => (
          <g key={coil.phase}>
            <line x1="130" y1="60" x2={coil.x} y2={coil.y} stroke={grid} strokeDasharray="2 2" />
            <rect
              x={coil.x - 9}
              y={coil.y - 7}
              width="18"
              height="14"
              rx="3"
              fill="#f1f5f9"
              stroke={coil.color}
              strokeWidth="1.2"
            />
            <text x={coil.lx - 3} y={coil.ly} {...label} fill={coil.color} fontSize={9}>
              {coil.phase}
            </text>
          </g>
        ))}
        <line x1="130" y1="60" x2="162" y2="44" stroke="#f97316" strokeWidth="1.5" />
        <path d="M156,42 L164,43 L159,49" fill="none" stroke="#f97316" strokeWidth="1.5" />
        <text x="166" y="40" {...label} fill="#ea580c">
          转子
        </text>
      </svg>
    );
  }

  if (id === 'power') {
    return (
      <svg viewBox="0 0 260 120" className={svgClass} role="img" aria-label="6S 电芯串联与 XT90 示意">
        {Array.from({ length: 6 }).map((_, index) => {
          const x = 34 + index * 22;
          return (
            <g key={index}>
              <rect x={x} y="40" width="16" height="42" rx="2" fill="#ecfdf5" stroke="#0f766e" strokeWidth="1.1" />
              <text x={x + 5} y="92" {...label}>
                {index + 1}
              </text>
              {index < 5 && (
                <line x1={x + 16} y1={index % 2 === 0 ? 46 : 76} x2={x + 22} y2={index % 2 === 0 ? 76 : 46} stroke={ink} />
              )}
            </g>
          );
        })}
        <text x="34" y="32" {...label}>
          6S 串联 · 电压相加，容量不变
        </text>
        <line x1="166" y1="62" x2="196" y2="62" stroke="#dc2626" strokeWidth="1.2" />
        <line x1="196" y1="62" x2="196" y2="52" stroke="#dc2626" strokeWidth="1.2" />
        <rect x="184" y="40" width="30" height="22" rx="3" fill="#fef9c3" stroke="#ca8a04" strokeWidth="1.2" />
        <text x="188" y="55" {...label} fill="#a16207">
          XT90
        </text>
        <line x1="214" y1="51" x2="236" y2="51" stroke={ink} />
        <text x="188" y="78" {...label}>
          整机电流
        </text>
      </svg>
    );
  }

  if (id === 'attitude') {
    return (
      <svg viewBox="0 0 260 120" className={svgClass} role="img" aria-label="飞控板与三轴示意">
        <rect x="66" y="26" width="128" height="68" rx="6" fill="#f1f5f9" stroke={ink} strokeWidth="1.2" />
        <rect x="108" y="46" width="44" height="28" rx="3" fill="#e2e8f0" stroke="#0f766e" strokeWidth="1.2" />
        <text x="115" y="64" {...label} fill="#0f766e">
          IMU
        </text>
        <line x1="96" y1="80" x2="132" y2="80" stroke="#dc2626" strokeWidth="1.6" />
        <path d="M127,77 L134,80 L127,83" fill="none" stroke="#dc2626" strokeWidth="1.6" />
        <text x="136" y="83" {...label} fill="#dc2626">
          X
        </text>
        <line x1="96" y1="80" x2="96" y2="44" stroke="#059669" strokeWidth="1.6" />
        <path d="M93,49 L96,42 L99,49" fill="none" stroke="#059669" strokeWidth="1.6" />
        <text x="86" y="42" {...label} fill="#059669">
          Y
        </text>
        <line x1="96" y1="80" x2="70" y2="100" stroke="#2563eb" strokeWidth="1.6" />
        <text x="60" y="108" {...label} fill="#2563eb">
          Z
        </text>
        <text x="152" y="40" {...label} fill="#94a3b8">
          陀螺 + 加速度计
        </text>
      </svg>
    );
  }

  if (id === 'link') {
    return (
      <svg viewBox="0 0 260 120" className={svgClass} role="img" aria-label="图传模块与天线极化示意">
        <rect x="34" y="54" width="62" height="26" rx="4" fill="#eff6ff" stroke="#2563eb" strokeWidth="1.2" />
        <text x="44" y="71" {...label} fill="#1d4ed8">
          5.8G 图传
        </text>
        <line x1="96" y1="67" x2="126" y2="67" stroke={ink} strokeWidth="1.2" />
        {/* 机载天线：鞭状向下 */}
        <line x1="126" y1="67" x2="126" y2="26" stroke="#475569" strokeWidth="2" />
        <text x="112" y="20" {...label}>
          机载天线
        </text>
        {/* 极化方向：与地面天线同向 */}
        <line x1="126" y1="34" x2="126" y2="58" stroke="#dc2626" strokeWidth="1.2" strokeDasharray="3 2" />
        <text x="132" y="48" {...label} fill="#dc2626">
          垂直极化
        </text>
        {/* 地面天线 */}
        <line x1="176" y1="96" x2="176" y2="42" stroke="#475569" strokeWidth="2" />
        <path d="M176,42 L188,30 M176,42 L164,30" fill="none" stroke="#475569" strokeWidth="1.4" />
        <text x="186" y="102" {...label}>
          地面天线
        </text>
        <line x1="126" y1="26" x2="176" y2="34" stroke="#94a3b8" strokeDasharray="4 3" strokeWidth="1.1" />
        <text x="130" y="14" {...label} fill="#94a3b8">
          视距链路
        </text>
        <text x="34" y="96" {...label}>
          极化对齐才不丢一半功率
        </text>
      </svg>
    );
  }

  if (id === 'gimbal') {
    return (
      <svg viewBox="0 0 260 120" className={svgClass} role="img" aria-label="三轴云台结构示意">
        <ellipse cx="130" cy="60" rx="52" ry="44" fill="none" stroke="#2563eb" strokeWidth="1.2" />
        <text x="182" y="42" {...label} fill="#2563eb">
          航向
        </text>
        <circle cx="130" cy="60" r="36" fill="none" stroke="#059669" strokeWidth="1.2" />
        <text x="96" y="20" {...label} fill="#059669">
          横滚
        </text>
        <ellipse cx="130" cy="60" rx="20" ry="36" fill="none" stroke="#d97706" strokeWidth="1.2" />
        <text x="146" y="108" {...label} fill="#d97706">
          俯仰
        </text>
        <rect x="114" y="48" width="32" height="24" rx="3" fill="#0f172a" />
        <circle cx="130" cy="60" r="8" fill="#1e293b" stroke="#64748b" strokeWidth="1" />
        <circle cx="130" cy="60" r="3.5" fill="#38bdf8" />
        <text x="60" y="112" {...label}>
          相机吊在最内一圈
        </text>
      </svg>
    );
  }

  if (id === 'frame') {
    return (
      <svg viewBox="0 0 260 120" className={svgClass} role="img" aria-label="机架碳板与碳管机臂示意">
        <rect x="102" y="44" width="56" height="32" rx="4" fill="#2a3644" stroke="#1e293b" strokeWidth="1.2" />
        <text x="112" y="64" {...label} fill="#e2e8f0">
          中心板
        </text>
        {[
          [102, 44, 34, 22],
          [158, 44, 226, 22],
          [102, 76, 34, 98],
          [158, 76, 226, 98],
        ].map(([x1, y1, x2, y2], index) => (
          <g key={index}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#3c4e62" strokeWidth="6" strokeLinecap="round" />
            <circle cx={x2} cy={y2} r="7" fill="#98a4b4" stroke="#64748b" strokeWidth="1" />
          </g>
        ))}
        <text x="204" y="16" {...label}>
          φ25 碳管
        </text>
        <text x="206" y="112" {...label}>
          电机座
        </text>
      </svg>
    );
  }

  return null;
}

const CHART_W = 300;
const CHART_H = 76;

/** 分节自动讲解每节停留时长（毫秒） */
const SECTION_PLAY_MS = 6000;

/** 曲线在放大弹卡里给更高的画布，卡片里保持紧凑 */
const chartClass = (large?: boolean) => (large ? 'h-[150px] w-full' : 'h-[76px] w-full');

/** 升力曲线：横轴转速、纵轴单桨升力，标出悬停需求线与当前点 */
function LiftChart({ rpm, large }: { rpm: number; large?: boolean }) {
  const maxRpm = 9000;
  const maxGrams = liftPerRotorGrams(maxRpm);

  const toX = (value: number) => (value / maxRpm) * CHART_W;
  const toY = (grams: number) => CHART_H - (grams / maxGrams) * CHART_H;

  const path = useMemo(() => {
    const points: string[] = [];
    for (let i = 0; i <= 60; i += 1) {
      const value = (maxRpm * i) / 60;
      points.push(`${toX(value).toFixed(1)},${toY(liftPerRotorGrams(value)).toFixed(1)}`);
    }
    return `M${points.join(' L')}`;
  }, [maxGrams]);

  const hoverGrams = hoverGramsPerRotor();
  const current = liftPerRotorGrams(rpm);

  return (
    <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} className={chartClass(large)} role="img" aria-label="升力随转速变化曲线">
      <line x1={0} y1={CHART_H} x2={CHART_W} y2={CHART_H} stroke="currentColor" strokeOpacity={0.15} />
      <line
        x1={0}
        y1={toY(hoverGrams)}
        x2={CHART_W}
        y2={toY(hoverGrams)}
        stroke="#0f766e"
        strokeDasharray="4 4"
        strokeWidth={1}
        strokeOpacity={0.55}
      />
      <text x={4} y={toY(hoverGrams) - 4} fontSize={8} fill="#0f766e" fillOpacity={0.85}>
        悬停需求 {hoverGrams.toFixed(0)} g / 桨
      </text>
      <path d={path} fill="none" stroke="#0f172a" strokeWidth={1.8} strokeLinecap="round" />
      <line x1={toX(rpm)} y1={0} x2={toX(rpm)} y2={CHART_H} stroke="#f97316" strokeWidth={1} strokeDasharray="3 3" />
      <circle cx={toX(rpm)} cy={toY(current)} r={3.6} fill="#fff" stroke="#f97316" strokeWidth={2} />
    </svg>
  );
}

/** 三相电流阶梯图：任一时刻只有两相有电流，正负各一相 */
function CommutationChart({ angle, large }: { angle: number; large?: boolean }) {
  const toX = (value: number) => (value / 360) * CHART_W;
  const level = (value: number) => (value > 0 ? 12 : value < 0 ? 64 : 38);
  const colors: Record<Phase, string> = { A: '#dc2626', B: '#2563eb', C: '#059669' };

  const paths = useMemo(() => {
    return (['A', 'B', 'C'] as Phase[]).map((phase) => {
      const segments: string[] = [];
      for (let boundary = 0; boundary <= 360; boundary += 60) {
        const y = level(phaseCurrents(boundary + 0.01)[phase]);
        segments.push(`${boundary === 0 ? 'M' : 'L'}${toX(boundary).toFixed(1)},${y}`);
        segments.push(`L${toX(Math.min(360, boundary + 60)).toFixed(1)},${y}`);
      }
      return { phase, d: segments.join(' ') };
    });
  }, []);

  return (
    <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} className={chartClass(large)} role="img" aria-label="三相电流阶梯波形">
      {[16, 48, 80].map((y) => (
        <line key={y} x1={0} y1={y} x2={CHART_W} y2={y} stroke="currentColor" strokeOpacity={0.1} />
      ))}
      {paths.map(({ phase, d }) => (
        <path key={phase} d={d} fill="none" stroke={colors[phase]} strokeWidth={1.6} strokeLinejoin="round" />
      ))}
      <line x1={toX(angle)} y1={0} x2={toX(angle)} y2={CHART_H} stroke="#0f172a" strokeWidth={1} strokeDasharray="3 3" />
      <text x={4} y={10} fontSize={8} fill="#dc2626">
        A
      </text>
      <text x={14} y={10} fontSize={8} fill="#2563eb">
        B
      </text>
      <text x={24} y={10} fontSize={8} fill="#059669">
        C
      </text>
    </svg>
  );
}

/** 定子示意：三相线圈按 120° 分布，通电相高亮，虚线为磁力线 */
function StatorDiagram({ angle }: { angle: number }) {
  const positions: Record<Phase, { x: number; y: number; rotate: number }> = {
    A: { x: 60, y: 16, rotate: 0 },
    B: { x: 98, y: 82, rotate: 120 },
    C: { x: 22, y: 82, rotate: -120 },
  };
  const currents = phaseCurrents(angle);
  const step = COMMUTATION[commutationIndex(angle)];

  const colorOf = (phase: Phase) => {
    const value = currents[phase];
    if (value > 0) return '#dc2626';
    if (value < 0) return '#2563eb';
    return '#cbd5e1';
  };

  return (
    <svg viewBox="0 0 120 120" className="h-[104px] w-[104px]" role="img" aria-label="定子三相与磁力线示意">
      <circle cx={60} cy={60} r={40} fill="none" stroke="#cbd5e1" strokeWidth={1} />
      {(['A', 'B', 'C'] as Phase[]).map((phase) => {
        const pos = positions[phase];
        return (
          <g key={phase} transform={`translate(${pos.x} ${pos.y}) rotate(${pos.rotate})`}>
            <rect x={-11} y={-9} width={22} height={18} rx={5} fill={colorOf(phase)} fillOpacity={0.18} stroke={colorOf(phase)} strokeWidth={1.6} />
            <text x={0} y={4} textAnchor="middle" fontSize={9} fontWeight={600} fill={colorOf(phase)}>
              {phase}
            </text>
          </g>
        );
      })}
      <line
        x1={positions[step.from].x}
        y1={positions[step.from].y}
        x2={positions[step.to].x}
        y2={positions[step.to].y}
        stroke="#0f172a"
        strokeWidth={1}
        strokeDasharray="3 3"
        strokeOpacity={0.5}
      />
      <g transform={`rotate(${angle} 60 60)`}>
        <line x1={60} y1={60} x2={60} y2={30} stroke="#f97316" strokeWidth={2.4} strokeLinecap="round" />
        <circle cx={60} cy={60} r={3} fill="#f97316" />
      </g>
      <circle cx={60} cy={60} r={40} fill="none" stroke="#0f172a" strokeWidth={1.6} strokeOpacity={0.25} />
    </svg>
  );
}

/** PWM 方波：高电平占比即占空比，虚线为等效平均电压 */
function PwmChart({ duty, large }: { duty: number; large?: boolean }) {
  const high = 12;
  const low = 62;
  const period = 150;
  const width = (period * duty) / 100;
  const avgY = low - ((low - high) * duty) / 100;

  const path = [0, 1]
    .map((index) => {
      const start = index * period;
      return `M${start},${low} L${start},${high} L${start + width},${high} L${start + width},${low} L${start + period},${low}`;
    })
    .join(' ');

  return (
    <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} className={chartClass(large)} role="img" aria-label="PWM 占空比波形">
      <line x1={0} y1={low} x2={CHART_W} y2={low} stroke="currentColor" strokeOpacity={0.15} />
      <path d={path} fill="none" stroke="#0f172a" strokeWidth={1.6} strokeLinejoin="round" />
      <line x1={0} y1={avgY} x2={CHART_W} y2={avgY} stroke="#f97316" strokeWidth={1} strokeDasharray="4 3" />
      <text x={4} y={avgY - 4} fontSize={8} fill="#c2410c">
        等效 {averagePhaseVoltage(duty).toFixed(1)} V
      </text>
    </svg>
  );
}

/**
 * 指令脉宽波形：标准 RC PWM 周期 20 ms，高电平 1–2 ms 对应 0–100% 油门。
 * 和功率级占空比不是同一个量，所以单独画一张。
 */
function PulseWidthChart({ duty, large }: { duty: number; large?: boolean }) {
  const periodMs = 1000 / PWM_FRAME_HZ;
  const us = pulseWidthUs(duty);
  const highMs = us / 1000;
  const left = 14;
  const right = CHART_W - 10;
  const toX = (ms: number) => left + (ms / periodMs) * (right - left);
  const base = 62;
  const top = 18;

  return (
    <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} className={chartClass(large)} role="img" aria-label="电调指令脉宽波形">
      <line x1={left} y1={base} x2={right} y2={base} stroke="currentColor" strokeOpacity={0.15} />
      {[1, 2].map((ms) => (
        <g key={ms}>
          <line
            x1={toX(ms)}
            y1={top - 4}
            x2={toX(ms)}
            y2={base}
            stroke="#94a3b8"
            strokeWidth={0.8}
            strokeDasharray="2 2"
          />
          <text x={toX(ms)} y={base + 9} fontSize={7} textAnchor="middle" fill="#94a3b8">
            {ms} ms
          </text>
        </g>
      ))}
      <path
        d={`M${toX(0)},${base} L${toX(0)},${top} L${toX(highMs)},${top} L${toX(highMs)},${base} L${toX(periodMs)},${base}`}
        fill="none"
        stroke="#ea580c"
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
      <text x={toX(highMs) + 4} y={top + 8} fontSize={8} fill="#c2410c">
        {us} µs
      </text>
      <text x={left} y={base + 9} fontSize={7} fill="#94a3b8">
        0
      </text>
      <text x={right} y={base + 9} fontSize={7} textAnchor="end" fill="#94a3b8">
        20 ms
      </text>
    </svg>
  );
}

/** 续航曲线：容量固定，电流越大可持续时间越短 */
function PowerChart({ current, large }: { current: number; large?: boolean }) {
  const maxCurrent = 120;
  const maxMinutes = 40;
  const toX = (value: number) => (Math.min(value, maxCurrent) / maxCurrent) * CHART_W;
  const toY = (minutes: number) => CHART_H - (Math.min(minutes, maxMinutes) / maxMinutes) * CHART_H;

  const path = useMemo(() => {
    const points: string[] = [];
    for (let i = 1; i <= 60; i += 1) {
      const value = (maxCurrent * i) / 60;
      points.push(`${toX(value).toFixed(1)},${toY(enduranceMinutes(value)).toFixed(1)}`);
    }
    return `M${points.join(' L')}`;
  }, []);

  return (
    <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} className={chartClass(large)} role="img" aria-label="续航随放电电流变化曲线">
      <line x1={0} y1={CHART_H} x2={CHART_W} y2={CHART_H} stroke="currentColor" strokeOpacity={0.15} />
      <path d={path} fill="none" stroke="#0f172a" strokeWidth={1.8} strokeLinecap="round" />
      <line x1={toX(current)} y1={0} x2={toX(current)} y2={CHART_H} stroke="#f97316" strokeWidth={1} strokeDasharray="3 3" />
      <circle cx={toX(current)} cy={toY(enduranceMinutes(current))} r={3.6} fill="#fff" stroke="#f97316" strokeWidth={2} />
    </svg>
  );
}

/**
 * 分电示意：主插头 XT90 承担整机电流，分电板再分成四路动力；
 * 平衡头只在充电 / 测电压时用，电源模块单独给航电 5 V。
 */
function PowerDistributionDiagram({ large }: { large?: boolean }) {
  const ink = '#475569';
  const label = { fontSize: 8, fill: '#64748b' } as const;
  const svgClass = large ? 'h-auto w-full' : 'mt-1 h-[140px] w-full';

  return (
    <svg viewBox="0 0 280 150" className={svgClass} role="img" aria-label="电池分电与平衡头示意">
      {/* 电池 */}
      <rect x="10" y="38" width="54" height="44" rx="4" fill="#ecfdf5" stroke="#0f766e" strokeWidth="1.2" />
      <text x="37" y="56" textAnchor="middle" fontSize={8} fill="#0f766e">
        6S 电池
      </text>
      <text x="37" y="68" textAnchor="middle" fontSize={8} fill="#0f766e">
        25.2 V
      </text>
      <text x="37" y="78" textAnchor="middle" fontSize={7} fill="#64748b">
        {MODEL.battery.capacityMah} mAh
      </text>

      {/* 主插头 */}
      <line x1="64" y1="60" x2="76" y2="60" stroke="#dc2626" strokeWidth="1.6" />
      <rect x="76" y="49" width="36" height="22" rx="3" fill="#fef9c3" stroke="#ca8a04" strokeWidth="1.2" />
      <text x="94" y="63" textAnchor="middle" fontSize={8} fill="#a16207">
        XT90
      </text>
      <line x1="112" y1="60" x2="122" y2="60" stroke="#dc2626" strokeWidth="1.6" />
      <text x="94" y="44" textAnchor="middle" fontSize={7} fill="#dc2626">
        主插头 · 整机电流
      </text>

      {/* 分电板 */}
      <rect x="122" y="34" width="50" height="52" rx="4" fill="#e2e8f0" stroke={ink} strokeWidth="1.2" />
      <text x="147" y="58" textAnchor="middle" fontSize={8} fill={ink}>
        分电板
      </text>
      <text x="147" y="70" textAnchor="middle" fontSize={7} fill="#64748b">
        PDB
      </text>

      {/* 四路电调 */}
      {['ESC 1', 'ESC 2', 'ESC 3', 'ESC 4'].map((name, index) => {
        const y = 18 + index * 28;
        return (
          <g key={name}>
            <line x1="172" y1="60" x2="184" y2={y + 10} stroke="#cbd5e1" strokeWidth={1} />
            <rect x="184" y={y} width="66" height="20" rx="3" fill="#f8fafc" stroke="#94a3b8" />
            <text x="190" y={y + 13} fontSize={8} fill={ink}>
              {name}
            </text>
            <text x="244" y={y + 13} textAnchor="end" fontSize={7} fill="#94a3b8">
              电机
            </text>
          </g>
        );
      })}

      {/* 平衡头 */}
      <line x1="37" y1="82" x2="37" y2="112" stroke="#0f766e" strokeWidth="1.2" strokeDasharray="3 2" />
      <rect x="10" y="112" width="70" height="18" rx="3" fill="#f0fdfa" stroke="#0f766e" />
      <text x="45" y="124" textAnchor="middle" fontSize={8} fill="#0f766e">
        平衡头 · 6S
      </text>
      <line x1="80" y1="121" x2="102" y2="121" stroke="#0f766e" strokeWidth={1} strokeDasharray="3 2" />
      <text x="106" y="124" fontSize={8} fill="#64748b">
        充电器 / 测电压
      </text>

      {/* 航电供电 */}
      <line x1="147" y1="86" x2="147" y2="112" stroke="#2563eb" strokeWidth="1.2" />
      <rect x="122" y="112" width="72" height="18" rx="3" fill="#eff6ff" stroke="#2563eb" />
      <text x="158" y="124" textAnchor="middle" fontSize={8} fill="#1d4ed8">
        电源模块 · 5 V 航电
      </text>
      <text x="200" y="124" fontSize={7} fill="#94a3b8">
        {`${MODEL.battery.cRate}C · ${MODEL.battery.capacityMah} mAh`}
      </text>

      <text x="10" y="20" {...label}>
        动力母线：电池 → 分电板 → 四路电调
      </text>
    </svg>
  );
}

/** 姿态响应：从初始滚转角收敛，标出目标线、5% 误差带与稳态偏差 */
/** 链路余量曲线：横轴距离、纵轴余量，标出 10 dB / 3 dB 两条门槛线 */
function LinkBudgetChart({ distance, large }: { distance: number; large?: boolean }) {
  const w = CHART_W;
  const h = CHART_H;
  const pad = 6;
  const maxM = 3000;
  const maxDb = 60;
  const x = (m: number) => pad + (Math.min(m, maxM) / maxM) * (w - pad * 2);
  const y = (db: number) =>
    h - pad - (Math.max(0, Math.min(maxDb, db)) / maxDb) * (h - pad * 2);
  const points: string[] = [];
  for (let m = 10; m <= maxM; m += 20) {
    points.push(`${x(m).toFixed(1)},${y(linkMarginDb(m)).toFixed(1)}`);
  }
  const margin = linkMarginDb(distance);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={chartClass(large)} role="img" aria-label="链路余量随距离变化">
      <rect x={pad} y={pad} width={w - pad * 2} height={h - pad * 2} fill="#f8fafc" stroke="#e2e8f0" />
      <line x1={pad} y1={y(10)} x2={w - pad} y2={y(10)} stroke="#059669" strokeDasharray="3 2" strokeWidth="0.8" />
      <line x1={pad} y1={y(3)} x2={w - pad} y2={y(3)} stroke="#dc2626" strokeDasharray="3 2" strokeWidth="0.8" />
      <text x={w - pad - 2} y={y(10) - 2} textAnchor="end" fontSize="7" fill="#059669">
        10 dB 稳定线
      </text>
      <text x={w - pad - 2} y={y(3) + 8} textAnchor="end" fontSize="7" fill="#dc2626">
        3 dB 临界线
      </text>
      <polyline points={points.join(' ')} fill="none" stroke="#2563eb" strokeWidth="1.4" />
      <circle cx={x(distance)} cy={y(margin)} r="2.6" fill="#1d4ed8" />
      <text
        x={Math.min(x(distance) + 4, w - 62)}
        y={Math.max(y(margin) - 5, 12)}
        fontSize="7"
        fill="#1e293b"
      >
        {`${Math.round(distance)} m · ${margin.toFixed(1)} dB`}
      </text>
    </svg>
  );
}

/** 云台示意：外层机体随姿态倾斜，内层画面保持水平，只留一点残差 */
function GimbalChart({ bodyDeg, large }: { bodyDeg: number; large?: boolean }) {
  const residual = gimbalResidual(bodyDeg);
  return (
    <svg viewBox="0 0 300 96" className={chartClass(large)} role="img" aria-label="机体倾斜与画面残余对比">
      <rect x="6" y="6" width="288" height="84" rx="6" fill="#f8fafc" stroke="#e2e8f0" />
      <g transform={`rotate(${bodyDeg} 150 48)`}>
        <rect
          x="56"
          y="18"
          width="188"
          height="60"
          rx="10"
          fill="none"
          stroke="#d97706"
          strokeWidth="1.4"
          strokeDasharray="5 3"
        />
        <text x="150" y="14" textAnchor="middle" fontSize="8" fill="#b45309">
          {`机体 ${bodyDeg > 0 ? '+' : ''}${bodyDeg.toFixed(0)}°`}
        </text>
      </g>
      <g transform={`rotate(${residual} 150 48)`}>
        <rect x="88" y="30" width="124" height="36" rx="4" fill="#eff6ff" stroke="#2563eb" strokeWidth="1.4" />
        <line x1="94" y1="48" x2="206" y2="48" stroke="#2563eb" strokeWidth="0.8" strokeDasharray="3 2" />
        <text x="150" y="45" textAnchor="middle" fontSize="8" fill="#1d4ed8">
          {`画面 · 残余 ${Math.abs(residual).toFixed(1)}°`}
        </text>
      </g>
    </svg>
  );
}

/** 机臂刚度：横轴臂长、纵轴一阶弯曲频率，叠加桨叶通过频率作对照 */
function FrameStiffnessChart({ armLength, large }: { armLength: number; large?: boolean }) {
  const w = CHART_W;
  const h = CHART_H;
  const pad = 6;
  const minL = 240;
  const maxL = 360;
  const maxHz = 180;
  const x = (mm: number) =>
    pad + ((Math.min(Math.max(mm, minL), maxL) - minL) / (maxL - minL)) * (w - pad * 2);
  const y = (hz: number) =>
    h - pad - (Math.max(0, Math.min(maxHz, hz)) / maxHz) * (h - pad * 2);
  const points: string[] = [];
  for (let mm = minL; mm <= maxL; mm += 4) {
    points.push(`${x(mm).toFixed(1)},${y(armBendingHz(mm)).toFixed(1)}`);
  }
  const blade = bladePassHz(hoverRpm());
  const current = armBendingHz(armLength);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={chartClass(large)} role="img" aria-label="机臂一阶弯曲频率随臂长变化">
      <rect x={pad} y={pad} width={w - pad * 2} height={h - pad * 2} fill="#f8fafc" stroke="#e2e8f0" />
      <line x1={pad} y1={y(blade)} x2={w - pad} y2={y(blade)} stroke="#dc2626" strokeDasharray="3 2" strokeWidth="0.8" />
      <text x={pad + 2} y={y(blade) - 2} fontSize="7" fill="#dc2626">
        {`桨叶通过频率 ${blade.toFixed(0)} Hz`}
      </text>
      <polyline points={points.join(' ')} fill="none" stroke="#2563eb" strokeWidth="1.4" />
      <circle cx={x(armLength)} cy={y(current)} r="2.6" fill="#1d4ed8" />
      <text x={Math.min(x(armLength) + 4, w - 78)} y={Math.max(y(current) - 5, 12)} fontSize="7" fill="#1e293b">
        {`${armLength} mm · ${current.toFixed(0)} Hz`}
      </text>
    </svg>
  );
}

function PidResponseChart({
  preset,
  initialDeg,
  large,
}: {
  preset: PidPreset;
  initialDeg: number;
  large?: boolean;
}) {
  const maxTime = 3;
  const maxAngle = Math.max(initialDeg, 1);
  const toX = (time: number) => (time / maxTime) * CHART_W;
  const toY = (angle: number) => CHART_H - (angle / maxAngle) * CHART_H;
  const gains = PID_PRESETS[preset].gains;
  const offset = pidSteadyOffset(gains);
  const settle = pidSettleTime(preset, initialDeg);

  const path = useMemo(() => {
    const points: string[] = [];
    for (let i = 0; i <= 60; i += 1) {
      const time = (maxTime * i) / 60;
      points.push(`${toX(time).toFixed(1)},${toY(pidAngleAt(time, preset, initialDeg)).toFixed(1)}`);
    }
    return `M${points.join(' L')}`;
  }, [preset, initialDeg]);

  return (
    <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} className={chartClass(large)} role="img" aria-label="姿态角收敛曲线">
      <line x1={0} y1={toY(0)} x2={CHART_W} y2={toY(0)} stroke="currentColor" strokeOpacity={0.15} />
      <line
        x1={0}
        y1={toY(initialDeg * 0.05)}
        x2={CHART_W}
        y2={toY(initialDeg * 0.05)}
        stroke="#0f766e"
        strokeDasharray="4 4"
        strokeWidth={1}
        strokeOpacity={0.5}
      />
      {offset > 0 && (
        <line
          x1={0}
          y1={toY(offset)}
          x2={CHART_W}
          y2={toY(offset)}
          stroke="#dc2626"
          strokeWidth={0.9}
          strokeDasharray="2 3"
          strokeOpacity={0.7}
        />
      )}
      <path d={path} fill="none" stroke="#0f172a" strokeWidth={1.8} strokeLinecap="round" />
      {settle !== null && (
        <line
          x1={toX(settle)}
          y1={0}
          x2={toX(settle)}
          y2={CHART_H}
          stroke="#f97316"
          strokeWidth={1}
          strokeDasharray="3 3"
        />
      )}
      <text x={4} y={12} fontSize={8} fill="#0f766e">
        ±5% 误差带
      </text>
      <text x={CHART_W - 4} y={CHART_H - 4} textAnchor="end" fontSize={8} fill="#64748b">
        初始 {initialDeg}°
      </text>
    </svg>
  );
}

/** 四路修正：X 型布局，右侧两桨加速、左侧两桨减速，正值为加速 */
function MixerDiagram({
  correction,
}: {
  correction: ReturnType<typeof mixerCorrection>;
}) {
  const motors = [
    { key: 'm1' as const, label: 'M1 右前', x: 198, y: 30 },
    { key: 'm2' as const, label: 'M2 左前', x: 66, y: 30 },
    { key: 'm3' as const, label: 'M3 左后', x: 66, y: 98 },
    { key: 'm4' as const, label: 'M4 右后', x: 198, y: 98 },
  ];
  const format = (value: number) =>
    value === 0 ? '0%' : `${value > 0 ? '+' : '−'}${Math.abs(value).toFixed(0)}%`;
  const tone = (value: number) => (value > 0.4 ? '#059669' : value < -0.4 ? '#2563eb' : '#94a3b8');

  return (
    <svg viewBox="0 0 264 128" className="mt-2 h-auto w-full" role="img" aria-label="四路电机修正量">
      <circle cx="132" cy="64" r="12" fill="#e2e8f0" stroke="#475569" />
      <text x="132" y="67" textAnchor="middle" fontSize={8} fill="#475569">
        飞控
      </text>
      {motors.map((motor) => (
        <g key={motor.key}>
          <line x1="132" y1="64" x2={motor.x} y2={motor.y} stroke="#cbd5e1" strokeWidth={1.4} />
          <circle cx={motor.x} cy={motor.y} r="13" fill="#ffffff" stroke={tone(correction[motor.key])} strokeWidth={1.6} />
          <text x={motor.x} y={motor.y + 3} textAnchor="middle" fontSize={8} fontWeight={600} fill={tone(correction[motor.key])}>
            {format(correction[motor.key])}
          </text>
          <text x={motor.x} y={motor.y - 18} textAnchor="middle" fontSize={7} fill="#64748b">
            {motor.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** 姿态示意：水平目标线与当前倾斜姿态之间的夹角就是误差 */
function AttitudeGauge({ actualDeg, errorDeg }: { actualDeg: number; errorDeg: number }) {
  const ox = 130;
  const oy = 94;
  const length = 66;
  const rad = (actualDeg * Math.PI) / 180;
  const actualX = ox + Math.cos(rad) * length;
  const actualY = oy - Math.sin(rad) * length;

  const arc = useMemo(() => {
    const points: string[] = [];
    for (let i = 0; i <= 18; i += 1) {
      const angle = (rad * i) / 18;
      points.push(`${(ox + Math.cos(angle) * 42).toFixed(1)},${(oy - Math.sin(angle) * 42).toFixed(1)}`);
    }
    return `M${points.join(' L')}`;
  }, [rad]);

  return (
    <svg viewBox="0 0 260 112" className="mt-2 h-auto w-full" role="img" aria-label="目标姿态与实际姿态夹角">
      <line x1="20" y1={oy} x2="240" y2={oy} stroke="#cbd5e1" strokeWidth={1} strokeDasharray="3 3" />
      <line x1="50" y1={oy} x2="210" y2={oy} stroke="#0f766e" strokeWidth={1.6} />
      <text x="212" y={oy + 4} fontSize={8} fill="#0f766e">
        目标 0°
      </text>
      <line x1={ox} y1={oy} x2={actualX} y2={actualY} stroke="#f97316" strokeWidth={2.4} strokeLinecap="round" />
      <circle cx={ox} cy={oy} r="3" fill="#f97316" />
      <path d={arc} fill="none" stroke="#dc2626" strokeWidth={1.1} strokeDasharray="3 2" />
      <text x={actualX} y={actualY - 6} textAnchor="middle" fontSize={8} fontWeight={600} fill="#ea580c">
        实际 {actualDeg > 0 ? `+${actualDeg}` : actualDeg}°
      </text>
      <text x={(ox + actualX) / 2 + 12} y={(oy + actualY) / 2 - 6} fontSize={8} fill="#dc2626">
        误差 {errorDeg > 0 ? `+${errorDeg}` : `−${Math.abs(errorDeg)}`}°
      </text>
    </svg>
  );
}

/**
 * 罗盘：真北固定朝上，磁北按磁偏角偏转，机头与地面航迹各自一条箭头。
 * 干扰开关只多画一条「传感器读数」箭头，真北与航迹不动。
 */
function CompassDiagram({
  heading,
  reading,
  track,
  interference,
  large,
}: {
  heading: number;
  reading: number;
  track: number;
  interference: boolean;
  large?: boolean;
}) {
  const cx = 96;
  const cy = 64;
  const r = 46;
  const point = (deg: number, radius = r) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [cx + Math.cos(rad) * radius, cy + Math.sin(rad) * radius] as const;
  };
  const arrow = (deg: number, color: string, width: number, dashed = false) => {
    const [x, y] = point(deg);
    const [hx, hy] = point(deg, r - 9);
    return (
      <g key={`${deg}-${color}`}>
        <line
          x1={cx}
          y1={cy}
          x2={x}
          y2={y}
          stroke={color}
          strokeWidth={width}
          strokeDasharray={dashed ? '4 3' : undefined}
          strokeLinecap="round"
        />
        <circle cx={hx} cy={hy} r={2.2} fill={color} />
      </g>
    );
  };

  return (
    <div className={largeClass(large ?? false)}>
      <svg viewBox="0 0 200 128" className="h-[128px] w-[200px]" role="img" aria-label="罗盘：真北、磁北、机头与地面航迹">
        <circle cx={cx} cy={cy} r={r} fill="#f8fafc" stroke="#cbd5e1" />
        {Array.from({ length: 12 }).map((_, index) => {
          const [x1, y1] = point(index * 30, r);
          const [x2, y2] = point(index * 30, r - (index % 3 === 0 ? 6 : 3));
          return <line key={index} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#cbd5e1" strokeWidth={0.9} />;
        })}
        {[
          ['N', 0],
          ['E', 90],
          ['S', 180],
          ['W', 270],
        ].map(([label, deg]) => {
          const [x, y] = point(Number(deg), r - 14);
          return (
            <text key={label} x={x} y={y + 3} textAnchor="middle" fontSize={8} fill="#94a3b8">
              {label}
            </text>
          );
        })}
        {arrow(0, '#0f172a', 1.6)}
        {arrow(MAG_DECLINATION_DEG, '#0f766e', 1.2, true)}
        {arrow(track, '#2563eb', 1.2, true)}
        {interference && arrow(reading, '#dc2626', 1.4)}
        {arrow(heading, '#f97316', 2.4)}
        <circle cx={cx} cy={cy} r="2.6" fill="#475569" />
      </svg>
      <ul className="text-[10px] leading-[16px] text-slate-500">
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-slate-900" />真北
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block w-4 border-t border-dashed border-teal-700" />磁北
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-orange-500" />机头
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block w-4 border-t border-dashed border-blue-600" />地面航迹
        </li>
        {interference && (
          <li className="flex items-center gap-1.5 text-rose-600">
            <span className="inline-block h-0.5 w-4 bg-rose-600" />读数
          </li>
        )}
      </ul>
    </div>
  );
}

/** 天空图：越靠近外圈仰角越低，颜色表示信噪比 */
function Skyplot({ count }: { count: number }) {
  const radius = 50;
  const visible = SATELLITES.slice(0, Math.max(0, Math.min(count, SATELLITES.length)));

  return (
    <svg viewBox="0 0 120 120" className="h-[88px] w-[88px]" role="img" aria-label="卫星天空图">
      {[1, 2 / 3, 1 / 3].map((ratio) => (
        <circle key={ratio} cx={60} cy={60} r={radius * ratio} fill="none" stroke="#cbd5e1" strokeWidth={0.8} />
      ))}
      <line x1={10} y1={60} x2={110} y2={60} stroke="#e2e8f0" strokeWidth={0.8} />
      <line x1={60} y1={10} x2={60} y2={110} stroke="#e2e8f0" strokeWidth={0.8} />
      <text x={60} y={9} textAnchor="middle" fontSize={7} fill="#94a3b8">
        N
      </text>
      {visible.map((sat, index) => {
        const r = ((90 - sat.elevation) / 90) * radius;
        const rad = (sat.azimuth * Math.PI) / 180;
        const x = 60 + r * Math.sin(rad);
        const y = 60 - r * Math.cos(rad);
        const color = sat.snr >= 35 ? '#059669' : sat.snr >= 20 ? '#d97706' : '#94a3b8';
        return <circle key={index} cx={x} cy={y} r={3} fill={color} />;
      })}
    </svg>
  );
}

/**
 * 三相半桥：六步换相的通断顺序，每次一上一下、第三相悬空。
 * 和「第 n/6 步 · A+ → B−」的文字逐帧对应。
 */
const BRIDGE_STEPS: { up: 'A' | 'B' | 'C'; down: 'A' | 'B' | 'C' }[] = [
  { up: 'A', down: 'B' },
  { up: 'A', down: 'C' },
  { up: 'B', down: 'C' },
  { up: 'B', down: 'A' },
  { up: 'C', down: 'A' },
  { up: 'C', down: 'B' },
];

const PHASE_X: Record<'A' | 'B' | 'C', number> = { A: 84, B: 130, C: 176 };
const PHASE_COLOR: Record<'A' | 'B' | 'C', string> = {
  A: '#dc2626',
  B: '#2563eb',
  C: '#059669',
};

function CommutationBridge({ step }: { step: number }) {
  const pair = BRIDGE_STEPS[step % BRIDGE_STEPS.length];
  const phases: ('A' | 'B' | 'C')[] = ['A', 'B', 'C'];

  return (
    <svg viewBox="0 0 260 132" className="h-auto w-full" role="img" aria-label="三相半桥换相示意">
      {/* 母线：上正下负 */}
      <line x1="30" y1="22" x2="230" y2="22" stroke="#94a3b8" strokeWidth={1.6} />
      <line x1="30" y1="112" x2="230" y2="112" stroke="#94a3b8" strokeWidth={1.6} />
      <text x="30" y="14" fontSize={8} fill="#64748b">
        电池 {PACK_NOMINAL_V} V
      </text>
      <text x="22" y="26" fontSize={9} fill="#64748b">
        +
      </text>
      <text x="22" y="116" fontSize={9} fill="#64748b">
        −
      </text>

      {/* 三相桥臂：上方 A+/B+/C+，下方 A−/B−/C− */}
      {phases.map((phase) => {
        const x = PHASE_X[phase];
        const isUp = pair.up === phase;
        const isDown = pair.down === phase;
        return (
          <g key={phase}>
            <line x1={x} y1="22" x2={x} y2="112" stroke="#cbd5e1" strokeWidth={1} />
            <rect
              x={x - 15}
              y="30"
              width="30"
              height="15"
              rx="3"
              fill={isUp ? '#dbeafe' : '#ffffff'}
              stroke={isUp ? '#2563eb' : '#cbd5e1'}
              strokeWidth={isUp ? 1.4 : 1}
            />
            <text
              x={x}
              y="41"
              textAnchor="middle"
              fontSize={9}
              fontWeight={isUp ? 600 : 400}
              fill={isUp ? '#1d4ed8' : '#64748b'}
            >
              {phase}+
            </text>
            <rect
              x={x - 15}
              y="89"
              width="30"
              height="15"
              rx="3"
              fill={isDown ? '#fee2e2' : '#ffffff'}
              stroke={isDown ? '#dc2626' : '#cbd5e1'}
              strokeWidth={isDown ? 1.4 : 1}
            />
            <text
              x={x}
              y="100"
              textAnchor="middle"
              fontSize={9}
              fontWeight={isDown ? 600 : 400}
              fill={isDown ? '#b91c1c' : '#64748b'}
            >
              {phase}−
            </text>
            <circle cx={x} cy="67" r="2" fill={PHASE_COLOR[phase]} />
          </g>
        );
      })}

      {/* 绕组中心：三相星接 */}
      <circle cx="130" cy="67" r="11" fill="#f1f5f9" stroke="#94a3b8" />
      <text x="130" y="70" textAnchor="middle" fontSize={8} fill="#475569">
        M
      </text>
      {phases.map((phase) => (
        <line
          key={`wire-${phase}`}
          x1={PHASE_X[phase]}
          y1="67"
          x2="130"
          y2="67"
          stroke="#cbd5e1"
          strokeWidth={1}
        />
      ))}

      {/* 电流路径：上桥 → 绕组 → 下桥 */}
      <polyline
        points={`${PHASE_X[pair.up]},22 ${PHASE_X[pair.up]},67 130,67 ${PHASE_X[pair.down]},67 ${PHASE_X[pair.down]},112`}
        fill="none"
        stroke="#2563eb"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <path
        d={`M${PHASE_X[pair.down] - 4},104 L${PHASE_X[pair.down]},112 L${PHASE_X[pair.down] + 4},104`}
        fill="none"
        stroke="#2563eb"
        strokeWidth={2}
      />
    </svg>
  );
}

/** 大图容器：罗盘这类方形图在放大弹卡里居中铺开 */
const largeClass = (large: boolean) =>
  large ? 'mt-2 flex items-center justify-center gap-4' : 'mt-2 flex items-center justify-center gap-3';

/**
 * 参数滑条：主面板与放大弹卡共用同一个 value，
 * 在弹卡里拖动会立刻写回面板与 3D 标注，关闭后读数不回跳。
 */
function ValueSlider({
  slider,
  value,
  onChange,
}: {
  slider: PrincipleSlider;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="mt-3 block">
      <span className="flex items-center justify-between text-[11px] text-slate-500">
        <span>{slider.label}</span>
        <span className="font-mono text-slate-800">
          {value}
          {slider.unit}
        </span>
      </span>
      <input
        type="range"
        min={slider.min}
        max={slider.max}
        step={slider.step}
        value={value}
        aria-label={slider.label}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-1.5 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-slate-200 accent-orange-500"
      />
    </label>
  );
}

/** 小胶囊预设：点一下把参数送到某个对照点，当前值高亮 */
function Chips({
  label,
  options,
  current,
  onPick,
}: {
  label: string;
  options: { key: string; label: string }[];
  current: string;
  onPick: (key: string) => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label={label}>
      {options.map((option) => {
        const active = option.key === current;
        return (
          <button
            key={option.key}
            type="button"
            onClick={() => onPick(option.key)}
            aria-pressed={active}
            className={[
              'rounded-full border px-2 py-0.5 text-[10px] transition-colors',
              active
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-300/80 text-slate-600 hover:border-slate-500',
            ].join(' ')}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** 读数格：2–4 项，数值用等宽字体，标签在下方 */
function Readout({ items }: { items: { label: string; value: string }[] }) {
  return (
    <dl className={['mt-2 grid gap-2 text-center', items.length === 3 ? 'grid-cols-3' : 'grid-cols-2'].join(' ')}>
      {items.map((item) => (
        <div key={item.label} className="rounded-lg bg-slate-50 py-1.5">
          <dd className="font-mono text-sm text-slate-900">{item.value}</dd>
          <dt className="text-[10px] text-slate-500">{item.label}</dt>
        </div>
      ))}
    </dl>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-[10px] leading-4 text-slate-500">{children}</p>;
}

function Points({ points }: { points: string[] }) {
  return (
    <ul className="mt-2 space-y-1.5 border-t border-slate-200 pt-2 text-[11px] leading-[17px] text-slate-600">
      {points.map((point) => (
        <li key={point} className="flex gap-1.5">
          <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-slate-400" />
          <span>{point}</span>
        </li>
      ))}
    </ul>
  );
}

interface ViewProps {
  principle: Principle;
  viewId: string;
  value: number;
  onChange: (value: number) => void;
  large?: boolean;
  preset: PidPreset;
  onPreset: (preset: PidPreset) => void;
  slowPlay: boolean;
  onSlowPlay: (value: boolean) => void;
  heading: number;
  onHeading: (value: number) => void;
  interference: boolean;
  onInterference: (value: boolean) => void;
  /** 姿态课直达 PID 实验台 */
  onOpenPidLab?: () => void;
}

/** 依据「课程 + 子视图」渲染可视化区：结构图、曲线、读数与口径说明都在这 */
function ViewBody({
  principle,
  viewId,
  value,
  onChange,
  large,
  preset,
  onPreset,
  slowPlay,
  onSlowPlay,
  heading,
  onHeading,
  interference,
  onInterference,
  onOpenPidLab,
}: ViewProps) {
  const { id } = principle;

  if (id === 'lift' && viewId === 'airfoil') {
    return (
      <div>
        <figure className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <figcaption className="flex items-baseline justify-between text-[10px] text-slate-500">
            <span className="tracking-[0.14em]">{principle.modelCaption}</span>
            <span className="text-slate-400">教学示意 · 非等比例</span>
          </figcaption>
          <SectionDiagram id="lift" large={large} />
          <SectionLegend id="lift" />
        </figure>
        <Points points={principle.modelPoints} />
        <Note>图上只画剖面与压差方向；桨盘面积、转速与真实翼型压力分布不按比例。</Note>
      </div>
    );
  }

  if (id === 'lift' && viewId === 'lift') {
    const perRotor = liftPerRotorGrams(value);
    return (
      <div>
        <div className="text-slate-700">
          <LiftChart rpm={value} large={large} />
        </div>
        <Chips
          label="对照转速"
          current={String(value)}
          options={[
            ...LIFT_SAMPLE_RPMS.map((rpm) => ({ key: String(rpm), label: `${rpm} rpm` })),
            { key: '5000', label: '悬停 5000' },
          ]}
          onPick={(key) => onChange(Number(key))}
        />
        <Readout
          items={[
            { label: '单桨升力', value: `${perRotor.toFixed(0)} g` },
            { label: '四桨总升力', value: `${totalLiftKg(value).toFixed(2)} kg` },
            { label: '悬停转速 rpm', value: hoverRpm().toFixed(0) },
          ]}
        />
        <Note>
          单桨 {(perRotor / 1000).toFixed(2)} kgf，和 3D 里那支向上箭头读的是同一个数；四桨总升力 = 单桨 × 4。
          曲线纵轴是单桨升力（g），横轴 0–9000 rpm，升力随转速平方增长。
        </Note>
        <Note>
          对照：{LIFT_SAMPLE_RPMS.map((rpm) => `${rpm} rpm → ${liftPerRotorGrams(rpm).toFixed(0)} g`).join(' · ')}
          ；{CRAFT_MASS_KG} kg 整机悬停需每桨约 {hoverGramsPerRotor().toFixed(0)} g。
        </Note>
      </div>
    );
  }

  if (id === 'commutation' && viewId === 'stator') {
    return (
      <div>
        <figure className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <figcaption className="flex items-baseline justify-between text-[10px] text-slate-500">
            <span className="tracking-[0.14em]">{principle.modelCaption}</span>
            <span className="text-slate-400">教学示意 · 非等比例</span>
          </figcaption>
          <SectionDiagram id="commutation" large={large} />
          <SectionLegend id="commutation" />
        </figure>
        <Points points={principle.modelPoints} />
        <Note>图上标的是空间分布；真正换相看的是电角度，多极对电机转一圈机械角对应多个电周期。</Note>
      </div>
    );
  }

  if (id === 'commutation' && viewId === 'phase') {
    const step = commutationIndex(value);
    const pair = COMMUTATION[step];
    return (
      <div>
        <div className="text-slate-700">
          <CommutationChart angle={value} large={large} />
        </div>
        <div className="mt-2 flex items-center gap-3 rounded-xl bg-slate-50 p-2">
          <StatorDiagram angle={value} />
          <div className="text-[11px] leading-5 text-slate-600">
            <p>
              当前第 <span className="font-mono text-slate-900">{step + 1}</span> 步：
              <span className="font-semibold text-rose-600">{pair.from} 进</span>
              {' / '}
              <span className="font-semibold text-blue-600">{pair.to} 出</span>
              ，第三相悬空。
            </p>
            <p className="mt-1 text-slate-500">虚线为磁力线，橙色指针为转子方向；每 60° 电角度换一次相。</p>
          </div>
        </div>
        <Chips
          label="边界角度"
          current={String(value)}
          options={[0, 59, 60, 359, 360].map((deg) => ({ key: String(deg), label: `${deg}°` }))}
          onPick={(key) => onChange(Number(key))}
        />
        <button
          type="button"
          onClick={() => onSlowPlay(!slowPlay)}
          aria-pressed={slowPlay}
          className={[
            'mt-2 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] transition-colors',
            slowPlay
              ? 'border-blue-600 bg-blue-600 text-white'
              : 'border-slate-300 text-slate-600 hover:border-slate-500',
          ].join(' ')}
        >
          {slowPlay ? <Pause size={10} /> : <Play size={10} />}
          {slowPlay ? '暂停慢播' : '慢播'}
        </button>
        <Note>
          0° 与 360° 落在同一步；59° 与 60° 分属第 1 / 2 步，换相总在 60° 的整数倍处发生。
          慢播每 {COMMUTATION_SLOW_MS / 1000} s 推进 {COMMUTATION_SLOW_STEP}°，只影响看的速度，不改变每一步的结论。
        </Note>
      </div>
    );
  }

  if (id === 'pwm' && viewId === 'signal') {
    return (
      <div>
        <div className="text-slate-700">
          <PulseWidthChart duty={value} large={large} />
        </div>
        <Readout
          items={[
            { label: '指令脉宽', value: `${pulseWidthUs(value)} µs` },
            { label: '油门口径', value: `${value}%` },
            { label: '帧率', value: `${PWM_FRAME_HZ} Hz` },
          ]}
        />
        <Note>
          电调认的是「指令脉宽」：1000–2000 µs 对应 0–100% 油门，周期 20 ms。
          它只是飞控发出的指令，不等于功率级真正开关的占空比。
        </Note>
      </div>
    );
  }

  if (id === 'pwm' && viewId === 'commutation') {
    const angle = value * 3.6;
    const step = commutationIndex(angle);
    const pair = COMMUTATION[step];
    return (
      <div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2">
          <CommutationBridge step={step} />
        </div>
        <p className="mt-2 text-[11px] leading-5 text-slate-600">
          实际步位 第 <span className="font-mono text-slate-900">{step + 1}/6</span> 步 ·
          导通相{' '}
          <span className="font-semibold text-blue-700">
            {pair.from}+ → {pair.to}−
          </span>
          ，第三相悬空。
        </p>
        <div className="mt-2 text-slate-700">
          <PwmChart duty={value} large={large} />
        </div>
        <Chips
          label="对比占空比"
          current={String(value)}
          options={[
            { key: '25', label: '25%' },
            { key: '75', label: '75%' },
          ]}
          onPick={(key) => onChange(Number(key))}
        />
        <Note>
          25% → 第 {commutationIndex(25 * 3.6) + 1} 步 · 脉宽 {pulseWidthUs(25)} µs；75% → 第{' '}
          {commutationIndex(75 * 3.6) + 1} 步 · 脉宽 {pulseWidthUs(75)} µs。
          六桥臂按转子位置换相，占空比只决定这一相的等效电压，不改换相顺序。
        </Note>
      </div>
    );
  }

  if (id === 'pwm' && viewId === 'regulation') {
    return (
      <div>
        <div className="text-slate-700">
          <PwmChart duty={value} large={large} />
        </div>
        <Readout
          items={[
            { label: '等效相电压', value: `${averagePhaseVoltage(value).toFixed(1)} V` },
            { label: '近似转速 rpm', value: rpmFromDuty(value).toFixed(0) },
            { label: '功率级占空比', value: `${value}%` },
          ]}
        />
        <Note>
          对比 25% → {averagePhaseVoltage(25).toFixed(1)} V（脉宽 {pulseWidthUs(25)} µs）；75% →{' '}
          {averagePhaseVoltage(75).toFixed(1)} V（脉宽 {pulseWidthUs(75)} µs）。
        </Note>
        <Note>
          等效电压 = 功率级占空比 × 母线 {PACK_NOMINAL_V} V；转速为线性近似，低油门段实际存在启动死区。
        </Note>
      </div>
    );
  }

  if (id === 'power' && viewId === 'series') {
    return (
      <div>
        <figure className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <figcaption className="flex items-baseline justify-between text-[10px] text-slate-500">
            <span className="tracking-[0.14em]">{principle.modelCaption}</span>
            <span className="text-slate-400">教学示意 · 非等比例</span>
          </figcaption>
          <SectionDiagram id="power" large={large} />
          <SectionLegend id="power" />
        </figure>
        <Readout
          items={[
            { label: '串联串数', value: `${PACK_CELLS}S` },
            { label: '满电电压', value: `${(4.2 * PACK_CELLS).toFixed(1)} V` },
            { label: '容量', value: `${MODEL.battery.capacityMah} mAh` },
          ]}
        />
        <Points points={principle.modelPoints} />
        <Note>
          串联升压不升容量：{PACK_CELLS} 颗 4.2 V 电芯相加 {(4.2 * PACK_CELLS).toFixed(1)} V，容量仍是一颗的{' '}
          {MODEL.battery.capacityMah} mAh。
        </Note>
      </div>
    );
  }

  if (id === 'power' && viewId === 'distribution') {
    return (
      <div>
        <PowerDistributionDiagram large={large} />
        <ul className="mt-2 space-y-1.5 text-[11px] leading-[17px] text-slate-600">
          {[
            '主插头 XT90：承担整机电流，接分电板后分成四路动力电调。',
            '平衡头：6S 分压抽头，只在充电与测电压时用，不承担整机电流。',
            '电源模块：从分电板取电，转成 5 V 给飞控、接收机与图传。',
          ].map((item) => (
            <li key={item} className="flex gap-1.5">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-slate-400" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
        <Note>插拔先断负载：大电流下直接带电插拔 XT90 会打火并烧蚀触点。</Note>
      </div>
    );
  }

  if (id === 'power' && viewId === 'sag') {
    const voltage = packVoltageUnderLoad(value);
    const alert = packAlert(voltage);
    const alertTone =
      alert.level === 'alarm'
        ? 'border-rose-300 bg-rose-50 text-rose-700'
        : alert.level === 'notice'
          ? 'border-amber-300 bg-amber-50 text-amber-700'
          : 'border-emerald-300 bg-emerald-50 text-emerald-700';
    return (
      <div>
        <div className="text-slate-700">
          <PowerChart current={value} large={large} />
        </div>
        <Readout
          items={[
            { label: '带载端电压', value: `${voltage.toFixed(1)} V` },
            { label: '理论续航', value: value === 0 ? '—' : `${enduranceMinutes(value).toFixed(1)} min` },
            { label: '放电倍率', value: `${cRating(value).toFixed(0)}C` },
          ]}
        />
        <Chips
          label="对照电流"
          current={String(value)}
          options={[
            { key: '0', label: '0 A' },
            { key: '30', label: '30 A' },
            { key: '90', label: '90 A' },
          ]}
          onPick={(key) => onChange(Number(key))}
        />
        <p className={['mt-2 rounded-lg border px-2 py-1 text-[11px]', alertTone].join(' ')}>
          {alert.label} · {alert.detail}
        </p>
        <Note>
          {value === 0
            ? '0 A 是空载：端电压就是满电 25.2 V，没有电流就没有压降，续航按容量除以电流算不出来，表里记「—」。'
            : `端电压 = 满电 25.2 V − 电流 ${value} A × 整包内阻 ${((PACK_CELLS * 8) / 1000).toFixed(3)} Ω；真实压降随温度与电芯老化变化。`}
        </Note>
      </div>
    );
  }

  if (id === 'attitude' && viewId === 'sense') {
    const error = attitudeError(0, value);
    return (
      <div>
        <figure className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <figcaption className="flex items-baseline justify-between text-[10px] text-slate-500">
            <span className="tracking-[0.14em]">{principle.modelCaption}</span>
            <span className="text-slate-400">教学示意 · 非等比例</span>
          </figcaption>
          <SectionDiagram id="attitude" large={large} />
          <SectionLegend id="attitude" />
        </figure>
        <AttitudeGauge actualDeg={value} errorDeg={error} />
        <Readout
          items={[
            { label: '目标姿态', value: '0°' },
            { label: '实际姿态', value: `${value === 0 ? '0' : `+${value}`}°` },
            { label: '初始误差', value: `${error === 0 ? '0' : `−${Math.abs(error)}`}°` },
          ]}
        />
        <Chips
          label="对照初始角"
          current={String(value)}
          options={[0, 10, 20].map((deg) => ({ key: String(deg), label: `${deg}°` }))}
          onPick={(key) => onChange(Number(key))}
        />
        <Note>
          误差 = 目标 − 实际：目标 0°、实际 +10° 时误差是 −10°，负号表示要往反方向修。
          陀螺测角速度、加速度计算重力方向，两者融合才得到这个「实际姿态」。
        </Note>
      </div>
    );
  }

  if (id === 'attitude' && viewId === 'compare') {
    const error = attitudeError(0, value);
    const mix = mixerCorrection(error, preset);
    const gains = PID_PRESETS[preset].gains;
    const format = (item: number) =>
      item === 0 ? '0%' : `${item > 0 ? '+' : '−'}${Math.abs(item).toFixed(0)}%`;
    return (
      <div>
        <Chips
          label="PID 预设"
          current={preset}
          options={(['P', 'PD', 'PID'] as PidPreset[]).map((key) => ({
            key,
            label: PID_PRESETS[key].label,
          }))}
          onPick={(key) => onPreset(key as PidPreset)}
        />
        <Readout
          items={[
            { label: 'Kp 比例', value: gains.kp.toFixed(1) },
            { label: 'Ki 积分', value: gains.ki.toFixed(1) },
            { label: 'Kd 微分', value: gains.kd.toFixed(1) },
          ]}
        />
        <MixerDiagram correction={mix} />
        <p className="mt-1 text-[11px] leading-5 text-slate-600">
          误差 <span className="font-mono text-slate-900">{error}°</span> → 右侧两桨{' '}
          <span className="font-mono text-emerald-700">{format(mix.m1)}</span>、左侧两桨{' '}
          <span className="font-mono text-blue-700">{format(mix.m2)}</span>（正值为加速）。
        </p>
        <Note>{PID_PRESETS[preset].note}。</Note>
        {mix.saturated && (
          <p className="mt-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] text-amber-700">
            单路修正已到 ±{MIX_LIMIT_PCT}% 限幅：误差再大，差速也不会继续增加。
          </p>
        )}
      </div>
    );
  }

  if (id === 'attitude' && viewId === 'correct') {
    const gains = PID_PRESETS[preset].gains;
    const settle = pidSettleTime(preset, value);
    const error = attitudeError(0, value);
    const mix = mixerCorrection(error, preset);
    return (
      <div>
        <div className="text-slate-700">
          <PidResponseChart preset={preset} initialDeg={value} large={large} />
        </div>
        <Chips
          label="PID 预设"
          current={preset}
          options={(['P', 'PD', 'PID'] as PidPreset[]).map((key) => ({
            key,
            label: PID_PRESETS[key].label,
          }))}
          onPick={(key) => onPreset(key as PidPreset)}
        />
        <Readout
          items={[
            { label: '调节时间', value: settle === null ? '—' : `${settle.toFixed(2)} s` },
            { label: '5% 误差带', value: `${(value * 0.05).toFixed(1)}°` },
            { label: '稳态偏差', value: `${pidSteadyOffset(gains).toFixed(1)}°` },
            { label: '单路修正', value: `${Math.abs(mix.m1).toFixed(0)}%` },
          ]}
        />
        <Note>
          预设 {PID_PRESETS[preset].label}：Kp {gains.kp.toFixed(1)} · Ki {gains.ki.toFixed(1)} · Kd{' '}
          {gains.kd.toFixed(1)}，一阶时间常数 τ = {pidTau(gains).toFixed(2)} s。
          {settle === null ? '稳态偏差超出误差带，所以不给调节时间。' : ''}
        </Note>
        <Note>
          一阶教学模型：无持续扰动时曲线只反映收敛快慢；带 {PID_DISTURBANCE_DEG}° 持续扰动时，没有积分项就回不到 0。
          单路修正超过 ±{MIX_LIMIT_PCT}% 会被限幅，曲线与读数按限幅后的值给。
        </Note>
        {onOpenPidLab && (
          <button
            type="button"
            onClick={onOpenPidLab}
            className="mt-3 flex w-full items-center gap-2 rounded-xl border border-blue-500/40 bg-blue-50 px-3 py-2 text-left transition-colors hover:border-blue-600 hover:bg-blue-100"
          >
            <span className="flex-1 text-[11px] font-medium text-blue-800">
              去 PID 调参 · 姿态角环
            </span>
            <ArrowRight size={13} className="shrink-0 text-blue-500" />
          </button>
        )}
      </div>
    );
  }

  if (id === 'gnss' && viewId === 'satellite') {
    const quality = fixQuality(value);
    return (
      <div>
        <div className="mt-1 flex items-center gap-3 rounded-xl bg-slate-50 p-2">
          <Skyplot count={value} />
          <div className="text-[11px] leading-[18px] text-slate-600">
            <p>
              定位状态：
              <span className="font-semibold text-slate-900">{quality.label}</span>
            </p>
            <p className="mt-1 text-slate-500">绿 ≥35 / 黄 ≥20 / 灰更低 = 信噪比</p>
            <p className="mt-0.5 text-slate-500">航向由磁罗盘提供，切到「罗盘」看磁偏角与干扰。</p>
          </div>
        </div>
        <Readout
          items={[
            { label: '可见卫星', value: String(value) },
            { label: 'HDOP', value: quality.hdop > 90 ? '—' : quality.hdop.toFixed(1) },
            { label: '定位解', value: value >= 6 ? '3D' : value >= 4 ? '2D' : '—' },
          ]}
        />
        {value < 4 && (
          <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] leading-4 text-amber-700">
            少于 4 颗卫星时无法同时解出经度、纬度和高度，飞控会拒绝起飞；先等可见星数上来，再看 HDOP。
          </p>
        )}
        <Note>卫星分布为固定示意，不代表具体接收机实测；颗数越多，几何精度越高。</Note>
      </div>
    );
  }

  if (id === 'gnss' && viewId === 'compass') {
    const reading = compassReading(heading, interference);
    const trueDeg = trueHeading(heading);
    const track = groundTrack(heading);
    return (
      <div>
        <CompassDiagram
          heading={trueDeg}
          reading={reading}
          track={track}
          interference={interference}
          large={large}
        />
        <ValueSlider
          slider={{ label: '磁航向', min: 0, max: 355, step: 5, unit: '°', initial: 270 }}
          value={heading}
          onChange={onHeading}
        />
        <div className="mt-2 flex items-center justify-between rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
          <span className="text-[11px] text-slate-600">干扰 +{COMPASS_INTERFERENCE_DEG}°</span>
          <button
            type="button"
            role="switch"
            aria-checked={interference}
            aria-label="罗盘干扰"
            onClick={() => onInterference(!interference)}
            className={[
              'relative h-4 w-7 shrink-0 rounded-full border transition-colors',
              interference ? 'border-rose-600/40 bg-rose-500' : 'border-slate-300 bg-slate-200',
            ].join(' ')}
          >
            <span
              className={[
                'absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white shadow transition-all',
                interference ? 'left-3.5' : 'left-0.5',
              ].join(' ')}
            />
          </button>
        </div>
        <Readout
          items={[
            { label: '磁航向', value: `${heading}°` },
            { label: '传感器读数', value: `${reading}°` },
            { label: '真航向', value: `${trueDeg.toFixed(1)}°` },
            { label: '地面航迹', value: `${track.toFixed(1)}°` },
          ]}
        />
        <Chips
          label="对照航向"
          current={String(heading)}
          options={[0, 90, 180, 270].map((deg) => ({ key: String(deg), label: `${deg}°` }))}
          onPick={(key) => onHeading(Number(key))}
        />
        <Note>
          磁偏角 {MAG_DECLINATION_DEG}°（磁北偏西）：真航向 = 磁航向 + 磁偏角。
          开干扰只改传感器读数，真北、机头与地面航迹都不动；地面航迹与机头相差{' '}
          {COMPASS_TRACK_OFFSET_DEG}° 是风偏示意。
        </Note>
      </div>
    );
  }

  if (id === 'link' && viewId === 'budget') {
    const margin = linkMarginDb(value);
    const quality = linkQuality(value);
    const tone =
      quality.level === 'lost'
        ? 'border-rose-300 bg-rose-50 text-rose-700'
        : quality.level === 'weak'
          ? 'border-amber-300 bg-amber-50 text-amber-700'
          : 'border-emerald-300 bg-emerald-50 text-emerald-700';
    return (
      <div>
        <div className="text-slate-700">
          <LinkBudgetChart distance={value} large={large} />
        </div>
        <Readout
          items={[
            { label: '路径损耗', value: `${freeSpaceLossDb(value).toFixed(1)} dB` },
            { label: '接收电平', value: `${rxLevelDbm(value).toFixed(1)} dBm` },
            { label: '链路余量', value: `${margin.toFixed(1)} dB` },
          ]}
        />
        <Chips
          label="对照距离"
          current={String(value)}
          options={[
            { key: '200', label: '200 m' },
            { key: '500', label: '500 m' },
            { key: '2000', label: '2000 m' },
          ]}
          onPick={(key) => onChange(Number(key))}
        />
        <p className={['mt-2 rounded-lg border px-2 py-1 text-[11px]', tone].join(' ')}>
          {quality.label} · {quality.detail}
        </p>
        <Note>
          发射 {LINK_TX_DBM} dBm（600 mW）+ 收发天线各 {LINK_ANTENNA_DBI} dBi − 路径损耗 = 接收电平；
          余量 = 接收电平 − 接收灵敏度 {LINK_RX_SENSITIVITY_DBM} dBm。曲线按自由空间计算，不含遮挡。
        </Note>
      </div>
    );
  }

  if (id === 'link' && viewId === 'antenna') {
    return (
      <div>
        <figure className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <figcaption className="flex items-baseline justify-between text-[10px] text-slate-500">
            <span className="tracking-[0.14em]">{principle.modelCaption}</span>
            <span className="text-slate-400">教学示意 · 非等比例</span>
          </figcaption>
          <SectionDiagram id="link" large={large} />
          <SectionLegend id="link" />
        </figure>
        <Readout
          items={[
            { label: '频段', value: `${LINK_FREQ_MHZ / 1000} GHz` },
            { label: '发射功率', value: `${LINK_TX_DBM} dBm` },
            { label: '天线增益', value: `${LINK_ANTENNA_DBI} dBi ×2` },
          ]}
        />
        <Points points={principle.modelPoints} />
        <Note>
          极化错开 45° 约损失 3 dB（一半功率），完全正交时几乎收不到信号；机载天线向下伸，就是为了不被机身挡住。
        </Note>
      </div>
    );
  }

  if (id === 'gimbal' && viewId === 'axis') {
    return (
      <div>
        <figure className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <figcaption className="flex items-baseline justify-between text-[10px] text-slate-500">
            <span className="tracking-[0.14em]">{principle.modelCaption}</span>
            <span className="text-slate-400">教学示意 · 非等比例</span>
          </figcaption>
          <SectionDiagram id="gimbal" large={large} />
          <SectionLegend id="gimbal" />
        </figure>
        <Readout
          items={[
            { label: '控制轴', value: '3 轴' },
            { label: '俯仰行程', value: `±${GIMBAL_LIMIT_DEG}°` },
            { label: '跟随增益', value: GIMBAL_FOLLOW_GAIN.toFixed(2) },
          ]}
        />
        <Points points={principle.modelPoints} />
        <Note>三个轴串在一起：外圈航向、中间横滚、内圈俯仰，越往里转动的惯量越小。</Note>
      </div>
    );
  }

  if (id === 'gimbal' && viewId === 'stabilize') {
    const applied = gimbalApplied(value);
    const residual = gimbalResidual(value);
    return (
      <div>
        <div className="text-slate-700">
          <GimbalChart bodyDeg={value} large={large} />
        </div>
        <Readout
          items={[
            { label: '机体姿态', value: `${value > 0 ? '+' : ''}${value}°` },
            { label: '云台输出', value: `${applied > 0 ? '+' : ''}${applied.toFixed(1)}°` },
            { label: '画面残余', value: `${Math.abs(residual).toFixed(1)}°` },
          ]}
        />
        <Chips
          label="对照姿态"
          current={String(value)}
          options={[
            { key: '-20', label: '−20°' },
            { key: '0', label: '0°' },
            { key: '20', label: '20°' },
          ]}
          onPick={(key) => onChange(Number(key))}
        />
        <Note>
          补偿角 = −机体姿态，实际输出按 {GIMBAL_FOLLOW_GAIN} 的跟随比例打折，两者相加就是画面残余。
          本课姿态在 ±25° 内，还没到 ±{GIMBAL_LIMIT_DEG}° 的俯仰限位。
        </Note>
      </div>
    );
  }

  if (id === 'frame' && viewId === 'structure') {
    return (
      <div>
        <figure className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <figcaption className="flex items-baseline justify-between text-[10px] text-slate-500">
            <span className="tracking-[0.14em]">{principle.modelCaption}</span>
            <span className="text-slate-400">教学示意 · 非等比例</span>
          </figcaption>
          <SectionDiagram id="frame" large={large} />
          <SectionLegend id="frame" />
        </figure>
        <Readout
          items={[
            { label: '轴距', value: `${MODEL.wheelbaseMm} mm` },
            { label: '中心板', value: '2.0 mm × 2' },
            { label: '机臂', value: 'φ25 mm' },
          ]}
        />
        <Points points={principle.modelPoints} />
        <Note>
          轴距 = 单臂长度 × 2：{ARM_LENGTH_MM} mm × 2 = {MODEL.wheelbaseMm} mm。碳板承担弯矩，碳管机臂承担桨的升力。
        </Note>
      </div>
    );
  }

  if (id === 'frame' && viewId === 'stiffness') {
    const bending = armBendingHz(value);
    const blade = bladePassHz(hoverRpm());
    const ratio = resonanceRatio(value, hoverRpm());
    return (
      <div>
        <div className="text-slate-700">
          <FrameStiffnessChart armLength={value} large={large} />
        </div>
        <Readout
          items={[
            { label: '一阶弯曲', value: `${bending.toFixed(0)} Hz` },
            { label: '桨叶通过频率', value: `${blade.toFixed(0)} Hz` },
            { label: '频率比', value: ratio.toFixed(2) },
          ]}
        />
        <Chips
          label="对照臂长"
          current={String(value)}
          options={[
            { key: '240', label: '240 mm' },
            { key: String(ARM_LENGTH_MM), label: `${ARM_LENGTH_MM} mm` },
            { key: '360', label: '360 mm' },
          ]}
          onPick={(key) => onChange(Number(key))}
        />
        <Note>
          一阶弯曲 f = K / L²：本机 {ARM_LENGTH_MM} mm 臂对应 {armBendingHz(ARM_LENGTH_MM).toFixed(0)} Hz，
          当前 {value} mm 对应 {bending.toFixed(0)} Hz；桨叶通过频率按悬停 {hoverRpm().toFixed(0)} rpm 算。
        </Note>
        <Note>
          频率比 {ratio.toFixed(2)}：大于 1 表示桨叶激励频率高于机臂一阶弯曲，不会把机臂"敲"起来；接近 1 就要换更硬的机臂。
        </Note>
      </div>
    );
  }

  return null;
}

export default function PrinciplePanel({
  principle,
  initialValue,
  onSelect,
  onClose,
  onValueChange,
  onToggleText,
  onOpenPidLab,
  onViewChange,
  animate3d = true,
  onToggleAnimate3d,
}: Props) {
  const slider = principle.slider;
  const [value, setValue] = useState(initialValue ?? slider?.initial ?? 0);
  const [step, setStep] = useState(0);
  /** 分节自动讲解：按固定时长逐节往下走，停在最后一节 */
  const [autoStep, setAutoStep] = useState(false);
  /** 课内子视图：切换时沿用当前参数，不回到默认值 */
  const [viewId, setViewId] = useState(
    () => principle.views.find((item) => item.default)?.id ?? principle.views[0]?.id ?? '',
  );
  /** 放大弹卡：把当前子视图放大到页面中央，参数继续可调 */
  const [zoom, setZoom] = useState(false);
  /** 换相课的慢播：只改演示时间，不改变每一步的结论 */
  const [slowPlay, setSlowPlay] = useState(false);
  /** 姿态课的 PID 预设：P / P+D / P+I+D */
  const [preset, setPreset] = useState<PidPreset>('PD');
  /** 罗盘课的磁航向与干扰开关：与卫星颗数一起留在本课内 */
  const [heading, setHeading] = useState(270);
  const [interference, setInterference] = useState(false);
  /** 3D 场景里的文字说明开关，默认打开 */
  const [showText, setShowText] = useState(true);

  const active = principle.steps[step] ?? principle.steps[0];
  const view = principle.views.find((item) => item.id === viewId) ?? principle.views[0];
  const viewLabel = view?.label ?? principle.tab;

  // 页面回调换个引用不能重启慢播定时器，这里用 ref 固定住最新回调
  const changeRef = useRef(onValueChange);
  changeRef.current = onValueChange;
  const valueRef = useRef(value);
  valueRef.current = value;

  /** 面板与弹卡里的滑条共用这一个写入口，同步通知 3D 标注 */
  const handleValue = useCallback((next: number) => {
    setValue(next);
    changeRef.current?.(next);
  }, []);

  // 慢播：按固定步长推进电角度，360° 后回到 0°
  useEffect(() => {
    if (!slowPlay || principle.id !== 'commutation') return;
    const timer = window.setInterval(() => {
      const next = (valueRef.current + COMMUTATION_SLOW_STEP) % 360;
      handleValue(Math.round(next / 5) * 5 % 360);
    }, COMMUTATION_SLOW_MS);
    return () => window.clearInterval(timer);
  }, [slowPlay, principle.id, handleValue]);

  // 分节自动讲解：每 6 s 走一节；走到最后一节后由下面的副作用把播放停掉
  useEffect(() => {
    if (!autoStep) return;
    const timer = window.setInterval(() => {
      setStep((current) => Math.min(principle.steps.length - 1, current + 1));
    }, SECTION_PLAY_MS);
    return () => window.clearInterval(timer);
  }, [autoStep, principle.steps.length]);

  useEffect(() => {
    if (autoStep && step >= principle.steps.length - 1) setAutoStep(false);
  }, [autoStep, step, principle.steps.length]);

  // 子视图变化时报给页面：3D 相机据此换成该子视图对应的机位
  const viewChangeRef = useRef(onViewChange);
  viewChangeRef.current = onViewChange;
  useEffect(() => {
    if (viewId) viewChangeRef.current?.(viewId);
  }, [viewId]);

  /** 放大弹卡：关闭按钮、Esc、点背景三种收起方式共用，收起后焦点还给触发按钮 */
  const zoomTrigger = useRef<HTMLButtonElement>(null);
  const modalRef = useRef<HTMLElement>(null);
  const wasZoom = useRef(false);

  useEffect(() => {
    if (wasZoom.current && !zoom) zoomTrigger.current?.focus();
    wasZoom.current = zoom;
  }, [zoom]);

  useEffect(() => {
    if (!zoom) return;
    modalRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setZoom(false);
        return;
      }
      if (event.key !== 'Tab' || !modalRef.current) return;
      const nodes = modalRef.current.querySelectorAll<HTMLElement>(
        'button, input, [href], [tabindex]:not([tabindex="-1"])',
      );
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoom]);

  const viewProps: ViewProps = {
    principle,
    viewId: view?.id ?? '',
    value,
    onChange: handleValue,
    preset,
    onPreset: setPreset,
    slowPlay,
    onSlowPlay: setSlowPlay,
    heading,
    onHeading: setHeading,
    interference,
    onInterference: setInterference,
    onOpenPidLab,
  };

  return (
    <>
      <section
        role="dialog"
        aria-label={`${principle.title} 原理页`}
        className="lab-light absolute inset-x-3 bottom-3 z-20 flex max-h-[calc(100%_-_24px)] flex-col overflow-y-auto rounded-2xl border border-slate-300/70 bg-white/95 p-4 shadow-[0_18px_45px_-20px_rgba(15,23,42,0.45)] backdrop-blur-md sm:inset-x-auto sm:bottom-auto sm:left-5 sm:top-4 sm:max-h-[calc(100%_-_40px)] sm:w-[348px]"
      >
        <header className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-1.5 text-[10px] tracking-[0.18em] text-slate-500">
              {`原理 · ${PRINCIPLES.findIndex((item) => item.id === principle.id) + 1}/${PRINCIPLES.length}`}
              <span className="rounded border border-slate-300/80 bg-slate-50 px-1 py-px tracking-normal text-slate-500">
                {principle.system}
              </span>
              <span className="rounded border border-slate-300/80 bg-slate-50 px-1 py-px tracking-normal text-slate-500">
                {principle.tab}
              </span>
            </p>
            <h3 className="mt-0.5 text-base font-semibold text-slate-900">{principle.title}</h3>
            <p className="mt-0.5 text-[11px] text-slate-500">{principle.subtitle}</p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              ref={zoomTrigger}
              type="button"
              onClick={() => setZoom(true)}
              aria-label={`放大${viewLabel}示意`}
              title={`放大${viewLabel}`}
              className="rounded-full p-1 text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-slate-800"
            >
              <Maximize2 size={15} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭原理页"
              className="rounded-full p-1 text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-slate-800"
            >
              <X size={15} />
            </button>
          </div>
        </header>

        <nav className="mt-3 flex flex-wrap gap-1" aria-label="原理页切换">
          {PRINCIPLES.map((item, index) => (
            <button
              key={item.id}
              type="button"
              disabled={!item.available}
              aria-current={item.id === principle.id}
              title={item.available ? item.title : `${item.title}（下一阶段）`}
              onClick={() => onSelect(item.id)}
              className={[
                'h-6 min-w-6 rounded-full border px-1.5 text-[10px] transition-colors',
                item.id === principle.id
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : item.available
                    ? 'border-slate-300 text-slate-600 hover:border-slate-500'
                    : 'cursor-not-allowed border-dashed border-slate-300 text-slate-400',
              ].join(' ')}
            >
              {index + 1}
            </button>
          ))}
        </nav>

        <div
          role="tablist"
          aria-label="课内子视图"
          className="mt-3 flex rounded-lg bg-slate-100 p-0.5 text-[11px]"
        >
          {principle.views.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={view?.id === item.id}
              onClick={() => setViewId(item.id)}
              className={[
                'flex-1 rounded-md py-1 transition-colors',
                view?.id === item.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700',
              ].join(' ')}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-white">
              第 {step + 1}/{principle.steps.length} 节
            </span>
            <span className="font-medium text-slate-800">{active.title}</span>
          </div>
          <p className="mt-1.5 text-[12px] leading-[18px] text-slate-600">{active.body}</p>

          {/* 分节进度：一节一段，点哪段跳哪段 */}
          <div className="mt-2.5 flex gap-1" role="group" aria-label="分节讲解">
            {principle.steps.map((item, index) => (
              <button
                key={item.title}
                type="button"
                onClick={() => {
                  setAutoStep(false);
                  setStep(index);
                }}
                aria-label={`第 ${index + 1} 节 · ${item.title}`}
                aria-current={index === step}
                title={`第 ${index + 1} 节 · ${item.title}`}
                className="group flex h-3 flex-1 items-center"
              >
                <span
                  className={[
                    'h-1 w-full rounded-full transition-colors',
                    index === step
                      ? 'bg-slate-900'
                      : index < step
                        ? 'bg-slate-400'
                        : 'bg-slate-200 group-hover:bg-slate-300',
                  ].join(' ')}
                />
              </button>
            ))}
          </div>

          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setAutoStep(false);
                setStep((current) => Math.max(0, current - 1));
              }}
              disabled={step === 0}
              aria-label="上一节"
              className="inline-flex items-center gap-0.5 rounded-full border border-slate-300 px-2 py-0.5 text-[10px] text-slate-600 disabled:opacity-40"
            >
              <ChevronLeft size={11} /> 上一节
            </button>
            <button
              type="button"
              onClick={() => {
                setAutoStep(false);
                setStep((current) => Math.min(principle.steps.length - 1, current + 1));
              }}
              disabled={step >= principle.steps.length - 1}
              aria-label="下一节"
              className="inline-flex items-center gap-0.5 rounded-full border border-slate-300 px-2 py-0.5 text-[10px] text-slate-600 disabled:opacity-40"
            >
              下一节 <ChevronRight size={11} />
            </button>
            <button
              type="button"
              onClick={() => {
                // 停在最后一节时再点播放：从第一节重新讲一遍
                if (!autoStep && step >= principle.steps.length - 1) setStep(0);
                setAutoStep((current) => !current);
              }}
              aria-pressed={autoStep}
              aria-label="自动讲解"
              className={[
                'ml-auto inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[10px] transition-colors',
                autoStep
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-300 text-slate-600 hover:border-slate-500',
              ].join(' ')}
            >
              {autoStep ? <Pause size={10} /> : <Play size={10} />}
              自动讲解
            </button>
          </div>
        </div>

        {slider && <ValueSlider slider={slider} value={value} onChange={handleValue} />}

        <ViewBody {...viewProps} />

        <div className="mt-3 border-t border-slate-200 pt-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-500">3D 演示动画</span>
            <button
              type="button"
              role="switch"
              aria-checked={animate3d}
              aria-label="3D 演示动画"
              onClick={() => onToggleAnimate3d?.(!animate3d)}
              className={[
                'relative h-4 w-7 shrink-0 rounded-full border transition-colors',
                animate3d ? 'border-blue-600/40 bg-blue-500' : 'border-slate-300 bg-slate-200',
              ].join(' ')}
            >
              <span
                className={[
                  'absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white shadow transition-all',
                  animate3d ? 'left-3.5' : 'left-0.5',
                ].join(' ')}
              />
            </button>
          </div>
          <p className="mt-1 text-[10px] leading-4 text-slate-400">
            打开后镜头切到动画机位，切换子视图即回到视图机位
          </p>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-[11px] text-slate-500">显示文字说明</span>
            <button
              type="button"
              role="switch"
              aria-checked={showText}
              aria-label="显示文字说明"
              onClick={() => {
                const next = !showText;
                setShowText(next);
                onToggleText?.(next);
              }}
              className={[
                'relative h-4 w-7 shrink-0 rounded-full border transition-colors',
                showText ? 'border-emerald-600/40 bg-emerald-500' : 'border-slate-300 bg-slate-200',
              ].join(' ')}
            >
              <span
                className={[
                  'absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white shadow transition-all',
                  showText ? 'left-3.5' : 'left-0.5',
                ].join(' ')}
              />
            </button>
          </div>
        </div>
      </section>

      {/* 放大弹卡：当前子视图铺到页面中央，参数继续可调并写回原课与 3D */}
      {zoom &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
            onClick={() => setZoom(false)}
          >
            <section
              ref={modalRef}
              role="dialog"
              aria-modal="true"
              tabIndex={-1}
              aria-label={`${principle.title} · ${viewLabel}放大示意`}
              onClick={(event) => event.stopPropagation()}
              className="lab-light max-h-[calc(100%-2rem)] w-full max-w-[560px] overflow-y-auto rounded-2xl border border-slate-300/70 bg-white p-5 shadow-[0_40px_90px_-40px_rgba(15,23,42,0.75)] outline-none"
            >
              <header className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] tracking-[0.2em] text-slate-500">
                    放大 · {principle.tab} / {viewLabel}
                  </p>
                  <h3 className="mt-1 text-lg font-semibold text-slate-900">{principle.title}</h3>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {principle.modelCaption} · 教学示意，非等比例
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setZoom(false)}
                  aria-label="关闭放大示意"
                  className="rounded-full p-1 text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-slate-800"
                >
                  <X size={16} />
                </button>
              </header>

              {slider && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-white px-3 pb-2.5">
                  <ValueSlider slider={slider} value={value} onChange={handleValue} />
                </div>
              )}

              <ViewBody {...viewProps} large />

              <footer className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3 text-[10px] text-slate-400">
                <span>Esc 或点空白处收起</span>
                <button
                  type="button"
                  onClick={() => setZoom(false)}
                  className="rounded-full bg-slate-900 px-3 py-1 text-[11px] text-white transition-colors hover:bg-slate-700"
                >
                  知道了
                </button>
              </footer>
            </section>
          </div>,
          document.body,
        )}
    </>
  );
}
