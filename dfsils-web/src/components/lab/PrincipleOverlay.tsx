import { Html, Line } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { createContext, useContext, useMemo, useRef } from 'react';
import {
  DoubleSide,
  Quaternion,
  Vector3,
  type Group,
  type Mesh,
  type MeshBasicMaterial,
} from 'three';
import {
  ARM_LENGTH_MM,
  COMMUTATION,
  SATELLITES,
  armBendingHz,
  attitudeError,
  averagePhaseVoltage,
  commutationIndex,
  enduranceMinutes,
  fixQuality,
  gimbalApplied,
  gimbalResidual,
  liftPerRotorGrams,
  linkMarginDb,
  linkQuality,
  mixerCorrection,
  packVoltageUnderLoad,
  phaseCurrents,
  type Phase,
} from '../../data/labPrinciples';

/**
 * 原理模式下的场景内教学标注：直接挂在机体坐标系里，随模型一起旋转缩放。
 * 每个原理页只画该页最关键的一两个量，避免把机身盖满文字。
 * 所有标注与流动光点都是教学示意，不追求气动或电磁场的真实解。
 */

interface Props {
  principleId: string | null;
  /** 与原理面板滑条同步的参数值，标注随滑条实时变化 */
  value: number;
  /** 底部的「显示文字说明」开关：关掉只留箭头与线条，保留画的几何 */
  showText?: boolean;
  /** 3D 演示动画：光点流动、脉冲环与波形游标都走这一个开关 */
  animate?: boolean;
}

/** 文字开关走上下文，省得给十几个标注逐个传一遍 */
const TextVisibleContext = createContext(true);

/** 动画开关同样走上下文：关掉后所有光点停在起点，不再逐帧推进 */
const AnimateContext = createContext(true);

/** 前右桨的桨毂位置：升力与换相的标注都锚在这支桨上 */
const ROTOR: [number, number, number] = [1.32, 0.3, 1.32];

/** 四个桨的桨毂位置：半透明桨盘按这四个点铺开 */
const ROTOR_POINTS: [number, number, number][] = [
  [1.32, 0.34, 1.32],
  [-1.32, 0.34, 1.32],
  [1.32, 0.34, -1.32],
  [-1.32, 0.34, -1.32],
];

/** 半透明桨盘：表示桨叶扫掠范围，让「桨盘面积」这个概念在场景里看得见 */
function RotorDiscs() {
  return (
    <group>
      {ROTOR_POINTS.map(([x, y, z]) => (
        <group key={`${x}-${z}`} position={[x, y, z]} rotation={[-Math.PI / 2, 0, 0]}>
          <mesh>
            <circleGeometry args={[0.72, 48]} />
            <meshBasicMaterial
              color="#60a5fa"
              transparent
              opacity={0.16}
              side={DoubleSide}
              depthWrite={false}
            />
          </mesh>
          <mesh>
            <ringGeometry args={[0.7, 0.73, 64]} />
            <meshBasicMaterial
              color="#3b82f6"
              transparent
              opacity={0.6}
              side={DoubleSide}
              depthWrite={false}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * 全机气流：几条竖直流线在桨盘高度向内收束，线上带小圆点表示流向。
 * 只是教学示意，不代表真实流场；线宽与圆点都做得很细，避免盖住机体。
 */
const FLOW_LANES: [number, number][] = [
  [-1.95, 1.7],
  [-0.85, 1.95],
  [0.4, 1.75],
  [1.55, 1.9],
  [-1.6, -1.8],
  [-0.35, -1.95],
  [0.9, -1.85],
];

function AirflowField() {
  const lanes = useMemo(
    () =>
      FLOW_LANES.map(([x, z], lane) => {
        const points: [number, number, number][] = [];
        for (let i = 0; i <= 16; i += 1) {
          const t = i / 16;
          const y = 1.62 - t * 2.24;
          // 桨盘平面附近向内收，模拟气流被吸入桨盘
          const squeeze = 1 - 0.18 * Math.exp(-Math.pow((y - 0.32) / 0.5, 2));
          points.push([x * squeeze, y, z]);
        }
        return {
          lane,
          points,
          dots: [3, 7, 11, 14].map((index) => points[index]),
        };
      }),
    [],
  );

  return (
    <group>
      {lanes.map(({ lane, points, dots }) => (
        <group key={`lane-${lane}`}>
          <Line points={points} color="#38bdf8" lineWidth={1} transparent opacity={0.4} />
          {dots.map((dot, index) => (
            <mesh key={`dot-${lane}-${index}`} position={dot}>
              <sphereGeometry args={[0.016, 8, 8]} />
              <meshBasicMaterial color="#0ea5e9" transparent opacity={0.75} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}


const COLORS = {
  lift: '#f97316',
  flow: '#0f766e',
  low: '#2563eb',
  high: '#dc2626',
  phaseA: '#dc2626',
  phaseB: '#2563eb',
  phaseC: '#059669',
  idle: '#94a3b8',
  ink: '#0f172a',
};

/** 3D 里的小箭头：圆柱当杆、圆锥当头，避免额外引入几何组件 */
function Arrow({
  from,
  to,
  color,
  width = 0.011,
}: {
  from: [number, number, number];
  to: [number, number, number];
  color: string;
  width?: number;
}) {
  const { position, quaternion, length } = useMemo(() => {
    const start = new Vector3(...from);
    const end = new Vector3(...to);
    const dir = end.clone().sub(start);
    return {
      position: start.clone().add(dir.clone().multiplyScalar(0.5)),
      quaternion: new Quaternion().setFromUnitVectors(
        new Vector3(0, 1, 0),
        dir.clone().normalize(),
      ),
      length: dir.length(),
    };
  }, [from, to]);

  return (
    <group>
      <mesh position={position} quaternion={quaternion}>
        <cylinderGeometry args={[width, width, Math.max(0.02, length - 0.07), 8]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <mesh position={to} quaternion={quaternion}>
        <coneGeometry args={[width * 3.2, 0.07, 12]} />
        <meshBasicMaterial color={color} />
      </mesh>
    </group>
  );
}

/** 场景内文字：白底小卡，固定像素大小，不随模型缩放变大 */
function Tag({
  position,
  children,
  tone = 'light',
}: {
  position: [number, number, number];
  children: React.ReactNode;
  tone?: 'light' | 'dark' | 'lift';
}) {
  const textVisible = useContext(TextVisibleContext);
  if (!textVisible) return null;

  return (
    <Html center position={position} zIndexRange={[12, 0]} style={{ pointerEvents: 'none' }}>
      <div
        className={[
          'whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] leading-4 shadow-sm',
          tone === 'dark'
            ? 'border-slate-900/70 bg-slate-900/85 text-white'
            : tone === 'lift'
              ? 'border-orange-400/70 bg-orange-50/95 text-orange-700'
              : 'border-slate-300/80 bg-white/90 text-slate-700',
        ].join(' ')}
      >
        {children}
      </div>
    </Html>
  );
}

/**
 * 沿折线循环流动的小光点：升力气流、换相电流、电池电流与卫星测距共用。
 * 按弧长参数取点，折线各段长短不一时速度仍然均匀。
 */
function MovingDots({
  path,
  color,
  count = 3,
  speed = 0.4,
  size = 0.02,
}: {
  path: [number, number, number][];
  color: string;
  count?: number;
  speed?: number;
  size?: number;
}) {
  const group = useRef<Group>(null);
  const animate = useContext(AnimateContext);
  const points = useMemo(() => path.map((point) => new Vector3(...point)), [path]);
  const lengths = useMemo(() => {
    const total = [0];
    for (let index = 1; index < points.length; index += 1) {
      total.push(total[index - 1] + points[index].distanceTo(points[index - 1]));
    }
    return total;
  }, [points]);

  useFrame((state) => {
    const node = group.current;
    if (!node) return;
    const span = lengths[lengths.length - 1] || 1;
    node.children.forEach((dot, index) => {
      // 关掉动画时把光点按等距摆好，静止但仍在正确位置
      const phase = animate
        ? (state.clock.elapsedTime * speed + index / count) % 1
        : index / count;
      const distance = phase * span;
      let segment = 0;
      while (segment < points.length - 2 && lengths[segment + 1] < distance) segment += 1;
      const segmentLength = Math.max(1e-4, lengths[segment + 1] - lengths[segment]);
      const local = Math.min(1, Math.max(0, (distance - lengths[segment]) / segmentLength));
      dot.position.lerpVectors(
        points[segment],
        points[Math.min(segment + 1, points.length - 1)],
        local,
      );
    });
  });

  return (
    <group ref={group}>
      {Array.from({ length: count }).map((_, index) => (
        <mesh key={index}>
          <sphereGeometry args={[size, 8, 8]} />
          <meshBasicMaterial color={color} transparent opacity={0.85} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

/** 四桨改速脉冲：加速一侧的环往上浮、减速一侧往下沉，幅度跟着修正量走 */
function MotorPulse({ initialDeg }: { initialDeg: number }) {
  const mix = mixerCorrection(attitudeError(0, initialDeg), 'PD');
  const animate = useContext(AnimateContext);
  const group = useRef<Group>(null);
  const motors = useMemo(
    () => [
      { key: 'm1', x: 1.32, z: 1.32, value: mix.m1, phase: 0 },
      { key: 'm2', x: -1.32, z: 1.32, value: mix.m2, phase: 1.6 },
      { key: 'm3', x: -1.32, z: -1.32, value: mix.m3, phase: 3.1 },
      { key: 'm4', x: 1.32, z: -1.32, value: mix.m4, phase: 4.7 },
    ],
    [mix.m1, mix.m2, mix.m3, mix.m4],
  );

  useFrame((state) => {
    const node = group.current;
    if (!node) return;
    node.children.forEach((ring, index) => {
      const motor = motors[index];
      const amplitude = 0.03 + Math.abs(motor.value) * 0.004;
      const clock = animate ? state.clock.elapsedTime * 2.4 + motor.phase : motor.phase;
      ring.position.y = 0.56 + Math.sin(clock) * amplitude;
      const material = (ring as Mesh).material as MeshBasicMaterial;
      material.opacity = 0.45 + Math.sin(clock) * 0.18;
    });
  });

  return (
    <group ref={group}>
      {motors.map((motor) => (
        <mesh key={motor.key} position={[motor.x, 0.56, motor.z]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.17, 0.21, 28]} />
          <meshBasicMaterial
            color={motor.value >= 0 ? '#059669' : '#2563eb'}
            transparent
            opacity={0.55}
            side={DoubleSide}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

/** 升力页：向上的升力箭头、穿过桨盘的流线、迎角与前缘/后缘 */
function LiftOverlay({ rpm }: { rpm: number }) {
  const [x, , z] = ROTOR;

  // 两条流线：只在桨盘附近上下收束，避免拉成穿过机身的斜线
  const flowOuter = useMemo(() => {
    const points: [number, number, number][] = [];
    for (let i = 0; i <= 12; i += 1) {
      const t = i / 12;
      points.push([x - 0.46 + t * 0.16, 1.18 - t * 0.9, z + 0.06]);
    }
    return points;
  }, [x, z]);

  const flowInner = useMemo(() => {
    const points: [number, number, number][] = [];
    for (let i = 0; i <= 12; i += 1) {
      const t = i / 12;
      points.push([x + 0.34 - t * 0.1, 1.12 - t * 0.84, z - 0.2]);
    }
    return points;
  }, [x, z]);

  /** 剖切面的四条边：虚线围出 A-A 切面的位置 */
  const sectionEdges: [number, number, number][][] = [
    [
      [x - 0.51, 1.24, z + 0.02],
      [x + 0.63, 1.24, z + 0.02],
    ],
    [
      [x + 0.63, 1.24, z + 0.02],
      [x + 0.63, 0.44, z + 0.02],
    ],
    [
      [x + 0.63, 0.44, z + 0.02],
      [x - 0.51, 0.44, z + 0.02],
    ],
    [
      [x - 0.51, 0.44, z + 0.02],
      [x - 0.51, 1.24, z + 0.02],
    ],
  ];

  return (
    <group>
      {/* 先铺浆盘与全机气流，再叠剖面与箭头，保证标注压在最上层 */}
      <RotorDiscs />
      <AirflowField />
      {/* 气流光点：沿两条流线向下走，把"空气被往下推"看成一个可跟踪的过程 */}
      <MovingDots path={flowOuter} color="#38bdf8" count={3} speed={0.35} size={0.018} />
      <MovingDots path={flowInner} color="#38bdf8" count={3} speed={0.3} size={0.018} />

      {/* A-A 剖切面：半透明切面 + 虚线边框，和卡片里的剖面小图对应 */}
      <mesh position={[x + 0.06, 0.84, z + 0.02]}>
        <planeGeometry args={[1.14, 0.8]} />
        <meshBasicMaterial
          color={COLORS.flow}
          transparent
          opacity={0.12}
          side={DoubleSide}
          depthWrite={false}
        />
      </mesh>
      {sectionEdges.map((points, index) => (
        <Line
          key={`section-${index}`}
          points={points}
          color={COLORS.flow}
          lineWidth={1}
          dashed
          dashSize={0.06}
          gapSize={0.04}
          transparent
          opacity={0.7}
        />
      ))}
      <Tag position={[x + 0.58, 1.34, z + 0.02]} tone="dark">
        A-A 剖面
      </Tag>

      {/* 升力箭头从桨盘中心向上 */}
      <Arrow from={[x, 0.66, z]} to={[x, 1.4, z]} color={COLORS.lift} width={0.014} />
      <Tag position={[x, 1.52, z]} tone="lift">
        升力 L · {(liftPerRotorGrams(rpm) / 1000).toFixed(2)} kgf
      </Tag>

      <Line points={flowOuter} color={COLORS.flow} lineWidth={1.4} transparent opacity={0.75} />
      <Line points={flowInner} color={COLORS.flow} lineWidth={1.4} transparent opacity={0.55} />
      <Tag position={[x - 0.66, 1.2, z + 0.06]}>上洗</Tag>
      <Tag position={[x - 0.6, 0.14, z + 0.06]}>下洗</Tag>

      {/* 迎角：桨叶弦线与旋转平面的夹角 */}
      <Line
        points={[
          [x + 0.36, 0.58, z + 0.34],
          [x + 0.8, 0.7, z + 0.34],
        ]}
        color={COLORS.ink}
        lineWidth={1.2}
      />
      <Tag position={[x + 0.62, 0.8, z + 0.36]}>迎角 α = 13°</Tag>

      {/* 压力示意：上表面低压、下表面高压 */}
      <Arrow from={[x + 0.2, 0.92, z - 0.36]} to={[x + 0.2, 0.68, z - 0.36]} color={COLORS.low} />
      <Tag position={[x + 0.2, 1.02, z - 0.36]}>低压</Tag>
      <Arrow from={[x + 0.2, 0.34, z - 0.36]} to={[x + 0.2, 0.58, z - 0.36]} color={COLORS.high} />
      <Tag position={[x + 0.2, 0.26, z - 0.36]}>高压</Tag>

      {/* 前缘 / 后缘直接标在桨叶两端 */}
      <Tag position={[x - 0.66, 0.56, z - 0.34]}>前缘</Tag>
      <Tag position={[x + 0.66, 0.56, z - 0.34]}>后缘</Tag>
    </group>
  );
}

/** 换相页：三相线圈按 120° 分布，通电相高亮，箭头指示当前磁场方向 */
function CommutationOverlay({ angle }: { angle: number }) {
  const currents = phaseCurrents(angle);
  const step = COMMUTATION[commutationIndex(angle)];
  const center: [number, number, number] = [ROTOR[0], 0.66, ROTOR[2]];

  const colorOf = (phase: Phase) => {
    const value = currents[phase];
    if (value > 0) return COLORS.phaseA;
    if (value < 0) return COLORS.phaseB;
    return COLORS.idle;
  };

  // 三相空间位置：A 在正前，B / C 各转 120°
  const spokes: { phase: Phase; position: [number, number, number] }[] = (['A', 'B', 'C'] as Phase[]).map(
    (phase, index) => {
      const rad = (index * 120 * Math.PI) / 180;
      return {
        phase,
        position: [
          center[0] + Math.sin(rad) * 0.34,
          center[1],
          center[2] + Math.cos(rad) * 0.34,
        ],
      };
    },
  );

  return (
    <group>
      {spokes.map(({ phase, position }) => (
        <group key={phase}>
          <Line points={[center, position]} color={colorOf(phase)} lineWidth={2.4} />
          <Tag position={[position[0], position[1] + 0.1, position[2]]}>
            <span style={{ color: colorOf(phase) }}>{phase} 相</span>
          </Tag>
        </group>
      ))}
      <Tag position={[center[0], center[1] + 0.34, center[2]]} tone="dark">
        第 {commutationIndex(angle) + 1} 步 · {step.from} 进 {step.to} 出
      </Tag>
      {/* 电流光点：从中心流向通电相（进），从另一相通电相流回中心（出） */}
      <MovingDots
        path={[center, spokes.find((item) => item.phase === step.from)!.position]}
        color={colorOf(step.from)}
        count={2}
        speed={0.9}
        size={0.026}
      />
      <MovingDots
        path={[spokes.find((item) => item.phase === step.to)!.position, center]}
        color={colorOf(step.to)}
        count={2}
        speed={0.9}
        size={0.026}
      />
      <Line
        points={[center, [center[0], center[1] + 0.22, center[2]]]}
        color={COLORS.ink}
        lineWidth={1}
      />
    </group>
  );
}

/** PWM 页：贴着电调显示占空比波形与平均相电压 */
function PwmOverlay({ duty }: { duty: number }) {
  const cycle = 28;
  const high = Math.max(2, (duty / 100) * cycle);
  const animate = useContext(AnimateContext);

  return (
    <Tag position={[-0.02, 0.62, 0.42]}>
      <span className="flex items-center gap-1.5">
        <svg width={64} height={22} viewBox="0 0 64 22" aria-hidden="true">
          <line x1={0} y1={20} x2={64} y2={20} stroke="#cbd5e1" strokeWidth={0.8} />
          {[2, 34].map((x) => (
            <path
              key={x}
              d={`M${x},20 L${x},4 L${x + high},4 L${x + high},20`}
              fill="none"
              stroke="#ea580c"
              strokeWidth={1.2}
            />
          ))}
          {/* 扫描游标：把"开关周期"演示成一个可跟踪的过程 */}
          <line x1={2} y1={2} x2={2} y2={20} stroke="#0f172a" strokeWidth={1} opacity={0.45}>
            {animate && (
              <animate attributeName="x1" values="2;62;2" dur="1.8s" repeatCount="indefinite" />
            )}
            {animate && (
              <animate attributeName="x2" values="2;62;2" dur="1.8s" repeatCount="indefinite" />
            )}
          </line>
        </svg>
        <span>
          <span className="font-mono text-slate-900">{duty}%</span> · 平均{' '}
          <span className="font-mono text-slate-900">{averagePhaseVoltage(duty).toFixed(1)} V</span>
        </span>
      </span>
    </Tag>
  );
}

/** 电池页：机腹电池包上方给出带载端电压与剩余续航 */
function PowerOverlay({ current }: { current: number }) {
  return (
    <group>
      <Tag position={[0, 0.3, 0.62]} tone="dark">
        端电压 {packVoltageUnderLoad(current).toFixed(1)} V · {current} A ·≈{' '}
        {enduranceMinutes(current).toFixed(1)} min
      </Tag>
      <Line
        points={[
          [0, 0.24, 0.5],
          [0, 0.14, 0.32],
        ]}
        color={COLORS.high}
        lineWidth={1.2}
      />
      {/* 电流光点：电流越大走得越快，0 A 时停在原地 */}
      <MovingDots
        path={[
          [0, 0.3, 0.62],
          [0, 0.24, 0.5],
          [0, 0.14, 0.32],
        ]}
        color={COLORS.high}
        count={3}
        speed={current === 0 ? 0 : Math.min(1.2, 0.25 + current / 80)}
        size={0.022}
      />
    </group>
  );
}

/**
 * 姿态页：目标水平、当前姿态与两者夹角。
 * 标注悬在机体正上方：拆解后中间是空的，不会和机臂、桨叶挤在一起。
 */
function AttitudeOverlay({ initialDeg }: { initialDeg: number }) {
  const rad = (initialDeg * Math.PI) / 180;
  const origin: [number, number, number] = [0.85, 0.62, 0.35];
  const length = 1.15;
  const error = attitudeError(0, initialDeg);

  /** 误差弧：从竖直的目标姿态扫到当前姿态，弧长直接对应角度 */
  const arc = useMemo(() => {
    const points: [number, number, number][] = [];
    for (let i = 0; i <= 20; i += 1) {
      const angle = (rad * i) / 20;
      points.push([0.85 + Math.sin(angle) * 0.5, 0.62 + Math.cos(angle) * 0.5, 0.35]);
    }
    return points;
  }, [rad]);

  return (
    <group>
      {/* 目标姿态：竖直参考线 */}
      <Line
        points={[origin, [0.85, 0.62 + length, 0.35]]}
        color={COLORS.flow}
        lineWidth={1.2}
      />
      {/* 当前姿态：按初始滚转角倾斜 */}
      <Line
        points={[
          origin,
          [0.85 + Math.sin(rad) * length, 0.62 + Math.cos(rad) * length, 0.35],
        ]}
        color={COLORS.lift}
        lineWidth={1.8}
      />
      <Line points={arc} color={COLORS.high} lineWidth={1.1} dashed dashSize={0.04} gapSize={0.03} />
      <Tag position={[0.35, 1.85, 0.35]}>目标姿态 · 水平</Tag>
      <Tag
        position={[0.85 + Math.sin(rad / 2) * 0.68, 0.62 + Math.cos(rad / 2) * 0.68, 0.35]}
        tone="lift"
      >
        误差 {error === 0 ? '0' : `−${Math.abs(error)}`}°
      </Tag>
      <Tag position={[1.55, 0.85, 0.35]}>
        实际 {initialDeg === 0 ? '0' : `+${initialDeg}`}° · 目标 0°
      </Tag>
      {/* 四桨改速：脉冲环的浮动幅度直接跟修正量走，加速的一侧抬头 */}
      <MotorPulse initialDeg={initialDeg} />
    </group>
  );
}

/** GPS 页：从天线连到可见卫星，颗数随滑条增减 */
function GnssOverlay({ count }: { count: number }) {
  const antenna: [number, number, number] = [0.3, 0.94, -0.22];
  const visible = SATELLITES.slice(0, Math.round(count));
  const quality = fixQuality(visible.length);

  return (
    <group>
      {visible.slice(0, 8).map((sat, index) => {
        const rad = (sat.azimuth * Math.PI) / 180;
        const radius = 1.5 - (sat.elevation / 90) * 0.4;
        const end: [number, number, number] = [
          antenna[0] + Math.sin(rad) * radius,
          antenna[1] + 1.5 - (sat.elevation / 90) * 0.7,
          antenna[2] + Math.cos(rad) * radius,
        ];
        return (
          <group key={index}>
            <Line
              points={[antenna, end]}
              color={sat.snr >= 35 ? COLORS.phaseC : COLORS.idle}
              lineWidth={1}
              transparent
              opacity={0.6}
            />
            {/* 测距光点：从卫星落向天线，颗数越多画面里的"信号雨"越密 */}
            <MovingDots
              path={[end, antenna]}
              color={sat.snr >= 35 ? COLORS.phaseC : COLORS.idle}
              count={2}
              speed={0.45}
              size={0.018}
            />
          </group>
        );
      })}
      <Tag position={[0.3, 2.2, -0.22]}>{visible.length} 颗 · {quality.label}</Tag>
    </group>
  );
}

/** 图传：从机腹图传模块连到地面天线的回传链路，颜色随链路余量变化 */
function LinkOverlay({ distance }: { distance: number }) {
  const margin = linkMarginDb(distance);
  const quality = linkQuality(distance);
  const color =
    quality.level === 'lost' ? '#dc2626' : quality.level === 'weak' ? '#d97706' : '#16a34a';
  const vtx: [number, number, number] = [0.24, -0.3, -0.27];
  const ground: [number, number, number] = [2.6, -1.6, -2.3];
  return (
    <group>
      <Arrow from={vtx} to={ground} color={color} />
      <MovingDots path={[vtx, ground]} color={color} count={3} speed={0.35} size={0.022} />
      <Tag position={[1.3, -0.9, -1.2]}>
        {`${Math.round(distance)} m · 余量 ${margin.toFixed(1)} dB · ${quality.label}`}
      </Tag>
    </group>
  );
}

/** 云台：机腹下方的三个轴圈，标出补偿角与画面残余 */
function GimbalOverlay({ bodyDeg }: { bodyDeg: number }) {
  const applied = gimbalApplied(bodyDeg);
  const residual = gimbalResidual(bodyDeg);
  return (
    <group>
      <group position={[0, -0.32, 0.55]} rotation={[Math.PI / 2, 0, 0]}>
        <mesh>
          <torusGeometry args={[0.22, 0.008, 8, 40]} />
          <meshBasicMaterial color="#2563eb" transparent opacity={0.75} />
        </mesh>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <torusGeometry args={[0.17, 0.008, 8, 40]} />
          <meshBasicMaterial color="#059669" transparent opacity={0.75} />
        </mesh>
        <mesh rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.12, 0.008, 8, 40]} />
          <meshBasicMaterial color="#d97706" transparent opacity={0.75} />
        </mesh>
      </group>
      <Arrow from={[0, -0.02, 0.55]} to={[0, -0.7, 0.55]} color="#d97706" />
      <Tag position={[0.62, -0.78, 0.55]}>
        {`机体 ${bodyDeg > 0 ? '+' : ''}${bodyDeg}° · 云台 ${applied.toFixed(1)}° · 残余 ${Math.abs(
          residual,
        ).toFixed(1)}°`}
      </Tag>
    </group>
  );
}

/** 机架：四条机臂随滑条伸缩，同时标出轴距与一阶弯曲频率 */
function FrameOverlay({ armLength }: { armLength: number }) {
  const scale = armLength / ARM_LENGTH_MM;
  const bending = armBendingHz(armLength);
  const tips: [number, number, number][] = [
    [1.32, 0.1, 1.32],
    [-1.32, 0.1, 1.32],
    [1.32, 0.1, -1.32],
    [-1.32, 0.1, -1.32],
  ];
  return (
    <group>
      {tips.map(([x, y, z], index) => {
        const end: [number, number, number] = [x * scale, y, z * scale];
        return (
          <group key={index}>
            <Arrow from={[0, y, 0]} to={end} color="#64748b" width={0.014} />
            <mesh position={end}>
              <sphereGeometry args={[0.05, 12, 10]} />
              <meshBasicMaterial color="#94a3b8" transparent opacity={0.85} />
            </mesh>
          </group>
        );
      })}
      <Tag position={[0, 0.78, 0]}>
        {`臂长 ${armLength} mm · 轴距 ${armLength * 2} mm · 一阶 ${bending.toFixed(0)} Hz`}
      </Tag>
    </group>
  );
}

export default function PrincipleOverlay({
  principleId,
  value,
  showText = true,
  animate = true,
}: Props) {
  if (!principleId) return null;

  const content = (() => {
    switch (principleId) {
      case 'lift':
        return <LiftOverlay rpm={value} />;
      case 'commutation':
        return <CommutationOverlay angle={value} />;
      case 'pwm':
        return <PwmOverlay duty={value} />;
      case 'power':
        return <PowerOverlay current={value} />;
      case 'attitude':
        return <AttitudeOverlay initialDeg={value} />;
      case 'gnss':
        return <GnssOverlay count={value} />;
      case 'link':
        return <LinkOverlay distance={value} />;
      case 'gimbal':
        return <GimbalOverlay bodyDeg={value} />;
      case 'frame':
        return <FrameOverlay armLength={value} />;
      default:
        return null;
    }
  })();

  return (
    <AnimateContext.Provider value={animate}>
      <TextVisibleContext.Provider value={showText}>{content}</TextVisibleContext.Provider>
    </AnimateContext.Provider>
  );
}
