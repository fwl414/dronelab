import { ContactShadows, Html, Line, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Activity, Pause, Play, Download, RotateCw, Wifi, WifiOff, ChevronLeft, ChevronRight, Crosshair, Tag } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  QuadraticBezierCurve3,
  Quaternion,
  TubeGeometry,
  Vector3,
  type Mesh,
  type MeshBasicMaterial,
} from 'three';
import {
  fetchTwinLog,
  fetchTwinLogs,
  openTwinStream,
  type TwinLogInfo,
  type TwinPoseFrame,
  type TwinStreamState,
} from '../../api/twin';
import { REAL_VEHICLES } from '../../data/realVehicle';
import { DEMO_MODE } from '../../api/demo';
import { useAppStore } from '../../store/useAppStore';
import { buildChecklist } from '../../lib/flightChecklist';
import {
  channelSamples,
  normalizeSamples,
  ratioOfTime,
  summarizeWindow,
  timeAtRatio,
  TRAIL_CHANNELS,
  type TrailChannel,
} from '../../lib/flightChannels';
import { buildFlightEvents } from '../../lib/flightEvents';
import { buildFlightReport, downloadFlightReport } from '../../lib/flightReport';
import { analyzeVibration } from '../../lib/vibration';
import { LINK_WARN, VOLTAGE_WARN } from '../../lib/telemetrySim';
import {
  analyzeTwinFlight,
  attitudeDeg,
  estimatePowerFromFrames,
  estimateTwinPower,
  frameIndexAt,
  loadTwinReplay,
  quaternionForScene,
  speedAt,
  type TwinFlightSummary,
  type TwinFrame,
  type TwinPowerEstimate,
  type TwinReplay,
} from '../../lib/twinReplay';
import { compareReplays } from '../../lib/twinCompare';
import type { PartId } from '../lab/DroneModel';
import FlightDiagnostics from './FlightDiagnostics';
import FlightHud from './FlightHud';
import {
  AIRFRAME_SCALE,
  AIRFRAME_VARIANTS,
  RealAirframe,
  airframePoint,
  airframePosePoint,
  airframePoseWorldPoint,
  airframeWorldPoint,
  explodeOffsetOf,
  type AirframePose,
  type AirframeVariant,
} from './RealAirframe';

/** 机体上可见的数据链路对应的拓扑节点 */
type FlowNode = 'gcs' | 'telemetry' | 'gps' | 'power' | 'rc' | 'esc' | 'motor' | 'fc';

interface FlowSpec {
  node: FlowNode;
  color: string;
  from: [number, number, number];
  to: [number, number, number];
  /** 弧线抬升高度，避免贴着机体表面走线看不清 */
  lift: number;
  /** 光点每秒走完的比例，用来区分不同消息频率 */
  speed: number;
  /** 常驻链路名；同一条链路的重复走线只标一次 */
  label?: string;
  /** 标签在曲线上的位置，默认取中点 */
  labelT?: number;
}

/** 地面站落在机头左前方的地面上，压得比机体低，链路才能一眼看出「上天 / 落地」 */
const GCS: [number, number, number] = [-1.1, -0.22, 0.95];
const GCS_TIP: [number, number, number] = [GCS[0], GCS[1] + 0.62, GCS[2]];

/**
 * 真机模型里的关键点位（原始米制坐标，来自 Blender 对 quad_high.fbx 的实测），
 * 统一换算到数据流场景坐标：电机 ±0.2263 m、GNSS 在左后桅杆顶、电池在机身夹层。
 */
const MOTOR_TIPS: [number, number, number][] = (
  [
    [0.2263, 0.0442, -0.2263],
    [-0.2263, 0.0442, -0.2263],
    [0.2263, 0.0442, 0.2263],
    [-0.2263, 0.0442, 0.2263],
  ] as [number, number, number][]
).map(airframePoint);

const BATTERY_TOP = airframePoint([0, -0.0696, 0]);
const FC_TOP = airframePoint([0, 0.0668, 0]);
const GNSS = airframePoint([-0.058, 0.12, -0.058]);
const RC_ANT = airframePoint([-0.0953, -0.02, 0]);
const VTX = airframePoint([0.12, -0.03, 0.02]);
const ESC_HUB = airframePoint([0, 0.03, 0.05]);
const PAYLOAD = airframePoint([0, -0.048, 0.02]);

const FLOWS: FlowSpec[] = [
  // 供电：电池 → 飞控 ADC
  {
    node: 'power',
    color: '#f59e0b',
    from: BATTERY_TOP,
    to: [FC_TOP[0], FC_TOP[1] - 0.02, FC_TOP[2] + 0.04],
    lift: 0.12,
    speed: 0.22,
    label: '供电',
    labelT: 0.85,
  },
  // 定位与遥控：都是飞控的输入
  {
    node: 'gps',
    color: '#a78bfa',
    from: GNSS,
    to: FC_TOP,
    lift: 0.2,
    speed: 0.4,
    label: '定位',
    labelT: 0.35,
  },
  {
    node: 'rc',
    color: '#e879f9',
    from: RC_ANT,
    to: airframePoint([-0.01, 0.06, 0.01]),
    lift: 0.14,
    speed: 0.34,
    label: '遥控',
    labelT: 0.08,
  },
  // 控制：飞控 → 电调
  {
    node: 'esc',
    color: '#22d3ee',
    from: FC_TOP,
    to: ESC_HUB,
    lift: 0.1,
    speed: 0.5,
  },
  // 数传：机体 → 地面站
  {
    node: 'telemetry',
    color: '#4ade80',
    from: airframePoint([-0.05, 0.03, -0.1]),
    to: GCS_TIP,
    lift: 0.62,
    speed: 0.5,
    label: '数传',
    labelT: 0.22,
  },
  // 图传：机腹图传 → 地面站
  {
    node: 'gcs',
    color: '#38bdf8',
    from: VTX,
    to: GCS_TIP,
    lift: 0.46,
    speed: 0.55,
    label: '图传',
    labelT: 0.8,
  },
  // 电调 → 四路电机：贴着机臂走，看上去就是动力线沿臂分到四个桨
  ...MOTOR_TIPS.map<FlowSpec>((tip, index) => ({
    node: 'motor',
    color: '#22d3ee',
    from: ESC_HUB,
    to: tip,
    lift: 0.12,
    speed: 0.5,
    // 「动力」标在一条机臂上，机体中心就不会挤满标签
    ...(index === 0 ? { label: '动力', labelT: 0.6 } : {}),
  })),
];

const FLOW_MESHES = FLOWS.map((spec) => {
  const start = new Vector3(...spec.from);
  const end = new Vector3(...spec.to);
  const mid = start.clone().lerp(end, 0.5);
  mid.y += spec.lift;
  const curve = new QuadraticBezierCurve3(start, mid, end);
  return {
    spec,
    curve,
    tooltip: curve.getPoint(0.5),
    geometry: new TubeGeometry(curve, 28, 0.014, 6, false),
    // 聚焦时叠在主线外圈的加粗光晕，让短链路也足够醒目
    glowGeometry: new TubeGeometry(curve, 28, 0.034, 6, false),
    // 加粗的透明管只用来接住指针：细管太难点中，悬停提示基本抓不到
    hitGeometry: new TubeGeometry(curve, 24, 0.055, 6, false),
  };
});

/** 选中拓扑节点后，与之相关的链路一起亮起 */
const HOT_GROUPS: Record<string, FlowNode[]> = {
  fc: ['power', 'gps', 'rc', 'esc', 'motor', 'telemetry', 'gcs'],
  esc: ['esc', 'motor'],
  motor: ['esc', 'motor'],
  telemetry: ['telemetry', 'gcs'],
  gcs: ['telemetry', 'gcs'],
};

const LEGEND: { node: FlowNode; color: string; label: string }[] = [
  { node: 'power', color: '#f59e0b', label: '电池 → 电源模块 → 飞控' },
  { node: 'gps', color: '#a78bfa', label: 'GPS → 飞控' },
  { node: 'rc', color: '#e879f9', label: '接收机 → 飞控' },
  { node: 'esc', color: '#22d3ee', label: '飞控 → 电调 → 电机' },
  { node: 'telemetry', color: '#4ade80', label: '数传 ↔ 地面站' },
  { node: 'gcs', color: '#38bdf8', label: '图传 → 地面站' },
];

const LEGEND_LABEL = new Map(LEGEND.map((item) => [item.node, item.label]));

/** 右侧链路清单：一行一条链路，点击直接聚焦对应拓扑节点 */
const CHAIN_STATUS: {
  node: FlowNode;
  label: string;
  detail: string;
  color: string;
  gauge?: 'voltage' | 'link' | 'throttle';
}[] = [
  { node: 'power', label: '供电', detail: '电池 → 电源模块 → 飞控', color: '#f59e0b', gauge: 'voltage' },
  { node: 'gps', label: '定位', detail: 'GPS → 飞控', color: '#a78bfa' },
  { node: 'rc', label: '遥控', detail: '接收机 → 飞控', color: '#e879f9' },
  { node: 'esc', label: '动力', detail: '飞控 → 电调 → 电机', color: '#22d3ee', gauge: 'throttle' },
  { node: 'telemetry', label: '数传', detail: '飞控 ↔ 地面站', color: '#4ade80', gauge: 'link' },
  { node: 'gcs', label: '图传', detail: '图传 → 地面站', color: '#38bdf8' },
];

/** 点击机体上对应部件时，联动到拓扑节点 */
const PART_TO_NODE: Partial<Record<PartId, FlowNode>> = {
  fc_01: 'fc',
  computer_01: 'fc',
  gps_01: 'gps',
  battery_01: 'power',
  pm_01: 'power',
  bay_01: 'power',
  rx_01: 'rc',
  radio_01: 'telemetry',
  vtx_01: 'telemetry',
  esc_01: 'esc',
  motor_01: 'motor',
};

/** 反过来，选中节点时在机体上高亮对应部件 */
const NODE_TO_PART: Record<string, string> = {
  fc: 'fc_01',
  gps: 'gps_01',
  power: 'battery_01',
  rc: 'rx_01',
  telemetry: 'radio_01',
  esc: 'esc_01',
  motor: 'motor_01',
};

/** 链路健康状态：正常 / 预警 / 告警，颜色与光点速度随遥测变化 */
type FlowSeverity = 'ok' | 'warn' | 'danger';

const ALERT_COLOR: Record<FlowSeverity, string> = {
  ok: '',
  warn: '#fbbf24',
  danger: '#f87171',
};

/** 告警时在机体对应位置打一圈扩散光环，让问题点一眼可见 */
const BEACONS: Partial<Record<FlowNode, [number, number, number]>> = {
  power: airframePoint([0, -0.09, 0]),
  telemetry: airframePoint([-0.05, 0.03, -0.1]),
  gcs: GCS_TIP,
};

/** 由当前遥测推导各链路状态：电压低 → 电源链告警，链路差 → 数传/图传告警 */
function deriveSeverity(telemetry?: AircraftTelemetry | null): Record<FlowNode, FlowSeverity> {
  const severity: Record<FlowNode, FlowSeverity> = {
    fc: 'ok',
    gcs: 'ok',
    telemetry: 'ok',
    gps: 'ok',
    power: 'ok',
    rc: 'ok',
    esc: 'ok',
    motor: 'ok',
  };
  const voltage = telemetry?.voltage ?? null;
  if (voltage != null) {
    severity.power = voltage < VOLTAGE_WARN ? 'danger' : voltage < VOLTAGE_WARN + 0.6 ? 'warn' : 'ok';
  }
  const link = telemetry?.link ?? null;
  if (link != null) {
    const level: FlowSeverity = link < LINK_WARN - 10 ? 'danger' : link < LINK_WARN ? 'warn' : 'ok';
    severity.telemetry = level;
    severity.gcs = level;
  }
  return severity;
}

/** 每条链路两个光点，等距错开，看起来像连续报文 */
const DOTS_PER_FLOW = 2;

/** 每个光点只留一层彗尾：层数越多叠加越白，链路颜色反而分不清 */
const TRAIL_LENGTH = 1;

function Flow({
  spec,
  curve,
  geometry,
  glowGeometry,
  hitGeometry,
  hot,
  severity,
  hovered,
  onHover,
  onSelect,
  showLabels,
}: {
  spec: FlowSpec;
  curve: QuadraticBezierCurve3;
  geometry: TubeGeometry;
  glowGeometry: TubeGeometry;
  hitGeometry: TubeGeometry;
  hot: boolean;
  severity: FlowSeverity;
  hovered: boolean;
  onHover: (hovered: boolean) => void;
  onSelect: (id: string) => void;
  /** 链路标签开关：关掉后走线上不留常驻文字，悬停提示仍保留 */
  showLabels: boolean;
}) {
  const meshes = useRef<(Mesh | null)[]>([]);
  const materialRef = useRef<MeshBasicMaterial>(null);
  const flashRef = useRef<Mesh>(null);
  const point = useMemo(() => new Vector3(), []);
  const tint = ALERT_COLOR[severity] || spec.color;
  // 箭头比走线本身亮一档：混入少量白色，压过机身的深色底
  const arrowTint = useMemo(() => new Color(tint).lerp(new Color('#ffffff'), 0.3), [tint]);

  // 方向箭头：每条链路只放一枚小锥体，总览态也能看出流向又不喧宾夺主
  const arrows = useMemo(() => {
    const up = new Vector3(0, 1, 0);
    return [0.52].map((t) => ({
      position: curve.getPoint(t),
      quaternion: new Quaternion().setFromUnitVectors(up, curve.getTangent(t).normalize()),
    }));
  }, [curve]);

  // 链路常驻标签：直接钉在走线上，比只看颜色更容易对上名字
  const labelPoint = useMemo(
    () => (spec.label ? curve.getPoint(spec.labelT ?? 0.5) : null),
    [curve, spec.label, spec.labelT],
  );
  // 告警链路放慢报文，视觉上像拥塞 / 重传
  const speed = spec.speed * (severity === 'danger' ? 0.55 : severity === 'warn' ? 0.75 : 1);
  const layers = TRAIL_LENGTH + 1;
  // 光点只在悬停 / 聚焦时放大，总览态保持细小，避免整机被白点淹没
  const headRadius = hovered ? 0.048 : severity !== 'ok' ? 0.038 : hot ? 0.038 : 0.022;
  const dotOpacity = hovered ? 1 : hot ? 1 : 0.28;
  const flashBase = hovered ? 0.3 : hot ? 0.16 : 0.05;
  const flashPulse = hovered ? 0.7 : hot ? 0.5 : 0.16;
  const glowRef = useRef<MeshBasicMaterial>(null);

  useFrame(({ clock }) => {
    const base = clock.elapsedTime * speed;

    // 光点 + 彗尾：同一位置序列向后偏移一点点，形成拖尾
    meshes.current.forEach((mesh, index) => {
      if (!mesh) return;
      const dot = Math.floor(index / layers);
      const trail = index % layers;
      const progress = (base + dot / DOTS_PER_FLOW - trail * 0.02 + 1) % 1;
      curve.getPoint(progress, point);
      mesh.position.copy(point);
    });

    const material = materialRef.current;
    if (material) {
      // 聚焦时关掉深度测试，走线穿过机身也能看见；总览态仍按遮挡关系绘制
      material.depthTest = !(hot || hovered);
      if (hovered) {
        material.opacity = 0.95;
      } else if (severity === 'ok') {
        // 总览态整机线路压到很淡，聚焦时才提亮，避免十三根管子糊成一片
        material.opacity = hot ? 0.9 : 0.16;
      } else {
        // 呼吸式闪烁：告警比预警更快更亮
        const rate = severity === 'danger' ? 5 : 3.2;
        material.opacity = 0.3 + (0.5 + 0.5 * Math.sin(clock.elapsedTime * rate)) * 0.45;
      }
    }

    // 聚焦链路再套一层加粗光晕，短链路（供电、遥控）也能一眼看到
    if (glowRef.current) {
      glowRef.current.opacity = hovered ? 0.5 : hot ? 0.34 : 0;
      glowRef.current.depthTest = !(hot || hovered);
    }

    // 终点随每次报文到达闪一下，标出数据的落点
    const flash = flashRef.current;
    if (flash) {
      const pulse = Math.pow(Math.max(0, Math.cos(base * Math.PI * 2 * DOTS_PER_FLOW)), 8);
      flash.scale.setScalar(0.02 + pulse * 0.05);
      (flash.material as MeshBasicMaterial).opacity = flashBase + pulse * flashPulse;
    }
  });

  return (
    <group>
      <mesh geometry={glowGeometry} raycast={() => null}>
        <meshBasicMaterial
          ref={glowRef}
          color={tint}
          transparent
          opacity={0}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh
        geometry={geometry}
        onClick={(event) => {
          event.stopPropagation();
          onSelect(spec.node);
        }}
      >
        <meshBasicMaterial
          ref={materialRef}
          color={tint}
          transparent
          opacity={hovered ? 0.95 : hot ? 0.9 : 0.12}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh
        geometry={hitGeometry}
        onPointerOver={(event) => {
          event.stopPropagation();
          onHover(true);
        }}
        onPointerOut={() => onHover(false)}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {arrows.map((arrow, index) => (
        <mesh
          key={`arrow-${index}`}
          position={arrow.position}
          quaternion={arrow.quaternion}
          raycast={() => null}
        >
          <coneGeometry args={[0.019, 0.062, 8]} />
          <meshBasicMaterial
            color={arrowTint}
            transparent
            opacity={hovered ? 1 : hot ? 0.9 : severity === 'ok' ? 0.5 : 0.85}
            depthTest={!(hot || hovered)}
            depthWrite={false}
            blending={AdditiveBlending}
            toneMapped={false}
          />
        </mesh>
      ))}
      {showLabels && labelPoint && !hovered && (
        <Html position={labelPoint} center zIndexRange={[8, 0]} style={{ pointerEvents: 'none' }}>
          <div
            className={`flex items-center gap-1 whitespace-nowrap rounded border px-1 py-0.5 text-[9px] leading-none backdrop-blur-sm ${
              hot
                ? 'border-white/25 bg-slate-950/90 text-slate-100'
                : 'border-white/10 bg-slate-950/60 text-slate-400'
            }`}
          >
            <span
              aria-hidden="true"
              className="h-1 w-1 rounded-full"
              style={{ backgroundColor: tint }}
            />
            {spec.label}
          </div>
        </Html>
      )}
      {Array.from({ length: DOTS_PER_FLOW * layers }, (_, index) => {
        const trail = index % layers;
        return (
          <mesh
            key={index}
            ref={(mesh) => {
              meshes.current[index] = mesh;
            }}
          >
            <sphereGeometry args={[trail === 0 ? headRadius : headRadius * 0.78, 10, 10]} />
            <meshBasicMaterial
              color={hovered && trail === 0 ? '#ffffff' : tint}
              transparent
              opacity={trail === 0 ? dotOpacity : dotOpacity * 0.35}
              blending={AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        );
      })}
      <mesh ref={flashRef} position={spec.to}>
        <sphereGeometry args={[1, 12, 12]} />
        <meshBasicMaterial
          color={hovered ? '#ffffff' : tint}
          transparent
          opacity={0.2}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/** 告警点位的扩散光环：周期 1.4s，从内向外扩散并淡出 */
function AlertBeacon({
  position,
  severity,
}: {
  position: [number, number, number];
  severity: FlowSeverity;
}) {
  const ring = useRef<Mesh>(null);

  useFrame(({ clock }) => {
    const mesh = ring.current;
    if (!mesh) return;
    const t = (clock.elapsedTime % 1.4) / 1.4;
    mesh.scale.setScalar(0.12 + t * 0.42);
    (mesh.material as MeshBasicMaterial).opacity = (1 - t) * 0.75;
  });

  return (
    <group position={position}>
      <mesh ref={ring}>
        <sphereGeometry args={[1, 16, 16]} />
        <meshBasicMaterial
          color={ALERT_COLOR[severity]}
          transparent
          opacity={0.6}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh>
        <sphereGeometry args={[0.05, 12, 12]} />
        <meshBasicMaterial
          color={ALERT_COLOR[severity]}
          transparent
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/** 视线中心略微右移，给右侧链路清单让出空间，机体也不会被面板压住 */
const VIEW_TARGET: [number, number, number] = [0.18, -0.25, 0];

/** 跟随相机：保持相机与机体的相对偏移，目标点平滑追上当前机体 */
function FollowCam({
  target,
  enabled,
}: {
  target: [number, number, number] | null;
  enabled: boolean;
}) {
  const { camera, controls } = useThree();
  const current = useRef(new Vector3(...VIEW_TARGET));
  const ready = useRef(false);

  useFrame((_, delta) => {
    const orbit = controls as unknown as { target: Vector3; update: () => void } | null;
    if (!enabled || !target || !orbit) {
      ready.current = false;
      return;
    }
    const next = new Vector3(...target);
    if (!ready.current) {
      current.current.copy(next);
      ready.current = true;
    } else {
      const alpha = 1 - Math.exp(-6 * Math.min(0.1, delta));
      current.current.lerp(next, alpha);
    }
    // 目标移动多少，相机同步平移多少，保留用户的旋转与缩放
    const shift = current.current.clone().sub(orbit.target);
    camera.position.add(shift);
    orbit.target.copy(current.current);
    orbit.update();
  });

  return null;
}

/** 按画布宽高比自适应机位：窄屏拉远保住地面站与四轴，宽屏推近让机体占满画面 */
function CameraRig({
  zoomOut = false,
  focus = null,
}: {
  zoomOut?: boolean;
  /** 装配步骤的聚焦点；传入后机位推近并对准该点 */
  focus?: [number, number, number] | null;
}) {
  const { camera, size } = useThree();
  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    // 垂直视野要装下对角的四个桨盘（投影直径约 3.6），再留一圈呼吸空间
    const base = aspect < 1.2 ? 7.4 : aspect < 1.6 ? 6.7 : aspect < 2 ? 6.3 : 6.0;
    // 回放 / 孪生时整条航迹要进画面，机位后撤，机体相对变小才有「飞行」感
    // 装配聚焦时反过来推近，只看当前这一步的部件
    const distance = focus ? 3.1 : zoomOut ? base * 1.75 : base;
    const direction = new Vector3(0.58, 0.27, 0.77).normalize();
    const target = new Vector3(...(focus ?? VIEW_TARGET));
    camera.position.copy(direction.multiplyScalar(distance).add(target));
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height, zoomOut, focus]);
  return null;
}

function GroundStation({
  hot,
  severity,
  onSelect,
  showLabel = true,
}: {
  hot: boolean;
  severity: FlowSeverity;
  onSelect: (id: string) => void;
  showLabel?: boolean;
}) {
  const tint = ALERT_COLOR[severity] || '#4ade80';
  return (
    <group
      position={GCS}
      onClick={(event) => {
        event.stopPropagation();
        onSelect('gcs');
      }}
    >
      <mesh position={[0, 0.03, 0]}>
        <cylinderGeometry args={[0.17, 0.21, 0.07, 20]} />
        <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.4, 0]}>
        <cylinderGeometry args={[0.012, 0.012, 0.72, 8]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.3} />
      </mesh>
      <mesh position={[0, GCS_TIP[1] - GCS[1], 0]}>
        <sphereGeometry args={[0.045, 12, 12]} />
        <meshBasicMaterial color={hot ? '#ffffff' : tint} toneMapped={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.07, 0]}>
        <ringGeometry args={[0.25, 0.29, 32]} />
        <meshBasicMaterial
          color={tint}
          transparent
          opacity={hot ? 0.55 : 0.25}
          side={DoubleSide}
          depthWrite={false}
        />
      </mesh>
      {showLabel && (
        <Html center position={[-0.45, 0.78, 0]} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded border border-emerald-500/30 bg-slate-950/80 px-1.5 py-0.5 text-[10px] text-emerald-300">
            地面站 QGC
          </div>
        </Html>
      )}
    </group>
  );
}

/** 机体常驻部件标签：anchor 是真机模型里的真实位置，标签沿引线向外挪开 */
const PART_LABELS: {
  text: string;
  color: string;
  anchor: [number, number, number];
  position: [number, number, number];
}[] = [
  {
    text: '电池',
    color: '#f59e0b',
    anchor: airframePoint([0, -0.0936, 0]),
    position: [-0.9, 0.08, 0.62],
  },
  { text: '飞控 PX4', color: '#38bdf8', anchor: FC_TOP, position: [0.28, 1.5, 0.34] },
  {
    text: 'GPS',
    color: '#a78bfa',
    anchor: airframePoint([-0.058, 0.188, -0.058]),
    position: [-0.78, 1.78, -0.62],
  },
  { text: '电机', color: '#22d3ee', anchor: MOTOR_TIPS[0], position: [1.32, 1.18, -1.18] },
  { text: '载荷 Jetson', color: '#94a3b8', anchor: PAYLOAD, position: [0.95, 0.28, 1.0] },
];

function PartLabels({ show = true }: { show?: boolean }) {
  if (!show) return null;

  return (
    <>
      {PART_LABELS.map((item) => (
        <group key={item.text}>
          {/* 引线把标签和真实部件钉在一起，避免标签飘在空里认不出指向 */}
          <Line
            points={[item.anchor, item.position]}
            color={item.color}
            lineWidth={1}
            transparent
            opacity={0.28}
          />
          <mesh position={item.anchor}>
            <sphereGeometry args={[0.016, 8, 8]} />
            <meshBasicMaterial color={item.color} toneMapped={false} transparent opacity={0.85} />
          </mesh>
          <Html
            position={item.position}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="flex items-center gap-1 whitespace-nowrap rounded border border-white/10 bg-slate-950/70 px-1.5 py-0.5 text-[10px] leading-none text-slate-300 backdrop-blur-sm">
              <span
                aria-hidden="true"
                className="h-1 w-1 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              {item.text}
            </div>
          </Html>
        </group>
      ))}
    </>
  );
}

/** 当前一帧的遥测读数，用于把链路状态映射到机体走线上 */
export interface AircraftTelemetry {
  voltage: number | null;
  link: number | null;
}

/* --------------------------- 拆解与装配序列 --------------------------- */

interface AssemblyStep {
  title: string;
  detail: string;
  /** 本步涉及的部件，下一步开始时这些部件会回到安装位 */
  parts: PartId[];
  /** 面板里展示的部件名 */
  labels: string[];
  /** 相机聚焦点：换算到拆开后的位置，才不会被别的部件挡住 */
  focus: [number, number, number];
}

/** 部件在拆解状态下的相机聚焦点（画布世界坐标） */
function assemblyFocus(part: PartId, base: [number, number, number]): [number, number, number] {
  const [x, y, z] = airframePoint(base);
  const offset = explodeOffsetOf(part, base);
  return airframeWorldPoint([
    x + offset[0] * AIRFRAME_SCALE,
    y + offset[1] * AIRFRAME_SCALE,
    z + offset[2] * AIRFRAME_SCALE,
  ]);
}

/**
 * 装配顺序按真机组装流程排列：机架 → 动力 → 电调电源 → 电池 → 飞控 → 定位通信 → 载荷。
 * 每一步高亮当前部件并把相机推近，下一步开始时上一批部件自动回到安装位。
 */
const ASSEMBLY_STEPS: AssemblyStep[] = [
  {
    title: '机架与起落架',
    detail: '碳纤维机架是整机受力骨架。先检查机臂裂纹与起落架卡扣，再往上装动力和电子件。',
    parts: ['frame_01', 'landing_01'],
    labels: ['机架', '起落架'],
    focus: airframeWorldPoint([
      airframePoint([0, 0, 0])[0],
      airframePoint([0, 0, 0])[1] + 0.12,
      airframePoint([0, 0, 0])[2],
    ]),
  },
  {
    title: '动力组（电机 + 桨）',
    detail: '四颗电机按对角同向、相邻反向安装。先确认转向，再装桨；桨叶缺口朝向决定正反桨。',
    parts: ['motor_01'],
    labels: ['无刷电机', '螺旋桨'],
    focus: assemblyFocus('motor_01', [0.2263, 0.0442, -0.2263]),
  },
  {
    title: '电调与电源模块',
    detail: '四合一电调贴在机腹中心，电源模块压在顶板左侧。先接电调信号线，再焊 XT60 与电流采样。',
    parts: ['esc_01', 'pm_01'],
    labels: ['四合一电调', '电源模块'],
    focus: assemblyFocus('esc_01', [0, 0.006, 0.04]),
  },
  {
    title: '电池与供电',
    detail: '6S 10Ah 电池装入机身夹层并用魔术贴锁紧，重心落在机架几何中心，飞控电压校准在这一步完成。',
    parts: ['battery_01'],
    labels: ['动力电池', '电池仓'],
    focus: assemblyFocus('battery_01', [0, -0.0696, 0]),
  },
  {
    title: '飞控与接收机',
    detail: '飞控按箭头朝向安装并做减震，接收机贴尾部顶板。装好后先校准加速度计与遥控通道。',
    parts: ['fc_01', 'rx_01'],
    labels: ['飞控 PX4', '遥控接收机'],
    focus: assemblyFocus('fc_01', [0, 0.0668, 0]),
  },
  {
    title: '定位与通信链路',
    detail: 'GNSS 装在左后桅杆顶，远离电源线；数传与图传分列左右后方，天线朝下避开桨盘。',
    parts: ['gps_01', 'radio_01', 'vtx_01'],
    labels: ['GPS / 罗盘', '数传电台', '图传'],
    focus: assemblyFocus('gps_01', [-0.058, 0.12, -0.058]),
  },
  {
    title: '任务载荷',
    detail: 'Jetson 与深度相机固定在机腹载荷板，注意配重对称；装完后复核整机重心与起飞重量。',
    parts: ['computer_01'],
    labels: ['Jetson 机载计算机', '深度相机'],
    focus: assemblyFocus('computer_01', [0, -0.048, 0.02]),
  },
];

interface AircraftFlowViewProps {
  selectedId: string;
  onSelect: (nodeId: string) => void;
  telemetry?: AircraftTelemetry | null;
  /** 机型号；不传时由组件自己维护，传入即可与页面上的参数卡联动 */
  variant?: AirframeVariant;
  onVariantChange?: (variant: AirframeVariant) => void;
}

/** 顶部右侧的实时读数：数值颜色随告警等级变化 */
function MetricPill({
  label,
  value,
  digits,
  unit,
  severity,
}: {
  label: string;
  value: number | null | undefined;
  digits: number;
  unit: string;
  severity: FlowSeverity;
}) {
  const tone =
    severity === 'danger'
      ? 'border-rose-500/40 text-rose-300'
      : severity === 'warn'
        ? 'border-amber-500/40 text-amber-300'
        : 'border-line text-slate-300';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border bg-slate-950/70 px-1.5 py-0.5 tabular-nums ${tone}`}
    >
      <span className="text-slate-500">{label}</span>
      {value == null || !Number.isFinite(value) ? '--' : `${value.toFixed(digits)}${unit}`}
    </span>
  );
}

/** 回放面板里的一个小读数 */
function ReplayStat({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex flex-col">
      <span className="text-[9px] text-slate-500">{label}</span>
      <span className="font-mono text-[11px] text-slate-200">{value}</span>
    </span>
  );
}

/** 日志名太长，下拉里只留机型编号、帧数与时长 */
function twinLogLabel(log: TwinLogInfo): string {
  const model = /^twin_log_(\d+)/.exec(log.name)?.[1] ?? log.name;
  return `#${model} · ${log.frames} 帧 / ${log.durationS.toFixed(0)} s`;
}

/** 轨迹在画面里铺开的范围：横向约三个机长，纵向略低于机身高 */
const PATH_SPAN_XZ = 5.6;
const PATH_SPAN_Y = 1.1;

interface FlightBounds {
  centerN: number;
  centerE: number;
  minAltitude: number;
  /** 米 → 场景横向单位 */
  scaleXZ: number;
  scaleY: number;
}

/** 一段日志的飞行包络，用来把整条轨迹按同一比例铺到画面里 */
function boundsOf(frames: TwinFrame[]): FlightBounds {
  let minN = Infinity;
  let maxN = -Infinity;
  let minE = Infinity;
  let maxE = -Infinity;
  let minAlt = Infinity;
  let maxAlt = -Infinity;
  frames.forEach((frame) => {
    const altitude = -frame.p[2];
    minN = Math.min(minN, frame.p[0]);
    maxN = Math.max(maxN, frame.p[0]);
    minE = Math.min(minE, frame.p[1]);
    maxE = Math.max(maxE, frame.p[1]);
    minAlt = Math.min(minAlt, altitude);
    maxAlt = Math.max(maxAlt, altitude);
  });
  // 悬停日志的包络可能接近 0，留一点最小跨度避免放大到抖动
  const spanXZ = Math.max(6, maxN - minN, maxE - minE);
  const spanAlt = Math.max(2, maxAlt - minAlt);
  return {
    centerN: (minN + maxN) / 2,
    centerE: (minE + maxE) / 2,
    minAltitude: minAlt,
    scaleXZ: PATH_SPAN_XZ / spanXZ,
    scaleY: PATH_SPAN_Y / spanAlt,
  };
}

/** 日志位姿 → 场景位姿：整条轨迹按包络铺开，起飞点离地一点点 */
function scenePose(frame: TwinFrame, bounds: FlightBounds): AirframePose {
  const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, value));
  return {
    position: [
      clamp((frame.p[0] - bounds.centerN) * bounds.scaleXZ, -2.7, 2.7),
      clamp((-frame.p[2] - bounds.minAltitude) * bounds.scaleY - 0.12, -0.16, 0.95),
      clamp((frame.p[1] - bounds.centerE) * bounds.scaleXZ, -2.7, 2.7),
    ],
    quaternion: quaternionForScene(frame.q) as [number, number, number, number],
  };
}

/**
 * 对比日志的位姿：先减掉自身起飞点，再用主日志的比例尺铺开，
 * 最后平移到主日志起飞画面位置，两段航迹才能从同一个点开始比较。
 */
function ghostScenePose(
  frame: TwinFrame,
  start: [number, number, number],
  bounds: FlightBounds,
  anchor: [number, number, number],
): AirframePose {
  const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, value));
  return {
    position: [
      clamp(anchor[0] + (frame.p[0] - start[0]) * bounds.scaleXZ, -2.7, 2.7),
      clamp(anchor[1] + (start[2] - frame.p[2]) * bounds.scaleY, -0.16, 0.95),
      clamp(anchor[2] + (frame.p[1] - start[1]) * bounds.scaleXZ, -2.7, 2.7),
    ],
    quaternion: quaternionForScene(frame.q) as [number, number, number, number],
  };
}

/* --------------------------- 回放飞行轨迹 --------------------------- */

const TRAIL_COLD = new Color('#06b6d4');
const TRAIL_WARM = new Color('#f59e0b');
const TRAIL_HOT = new Color('#ef4444');

/** 轨迹按相对速度着色：慢段青、快段黄、接近峰值转红 */
function trailColor(ratio: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, ratio));
  const color =
    t < 0.6
      ? TRAIL_COLD.clone().lerp(TRAIL_WARM, t / 0.6)
      : TRAIL_WARM.clone().lerp(TRAIL_HOT, (t - 0.6) / 0.4);
  return [color.r, color.g, color.b];
}

/** 3D 飞行轨迹：与机体共用同一套位姿偏移，起点用青色小球标注 */
function FlightTrail({
  points,
  colors,
}: {
  points: [number, number, number][];
  colors: [number, number, number][];
}) {
  return (
    <group>
      {/* 外圈低透明度辉光：夜航画面里比单根细线更容易看见 */}
      <Line
        points={points}
        color="#38bdf8"
        lineWidth={5}
        transparent
        opacity={0.12}
        raycast={() => undefined}
      />
      <Line
        points={points}
        vertexColors={colors}
        lineWidth={2.4}
        transparent
        opacity={0.95}
        raycast={() => undefined}
      />
      <mesh position={points[0]} raycast={() => undefined}>
        <sphereGeometry args={[0.022, 10, 10]} />
        <meshBasicMaterial color="#22d3ee" toneMapped={false} transparent opacity={0.9} />
      </mesh>
    </group>
  );
}

/** 对比日志的参考机体：低模半透明幽灵，避免和真机模型抢视觉焦点 */
function GhostAirframe({ pose }: { pose: AirframePose }) {
  const position = airframePosePoint(pose.position);
  const motors: [number, number][] = [
    [0.95, 0.95],
    [-0.95, 0.95],
    [0.95, -0.95],
    [-0.95, -0.95],
  ];
  return (
    <group position={position} quaternion={pose.quaternion}>
      {/* 机身与四根机臂 */}
      <mesh raycast={() => undefined}>
        <boxGeometry args={[0.38, 0.12, 0.52]} />
        <meshBasicMaterial color="#f59e0b" transparent opacity={0.32} depthWrite={false} />
      </mesh>
      {motors.map(([x, z], index) => (
        <group key={index} rotation={[0, Math.atan2(x, z), 0]}>
          <mesh position={[0, 0, 0.48]} raycast={() => undefined}>
            <boxGeometry args={[0.05, 0.04, 0.96]} />
            <meshBasicMaterial color="#fbbf24" transparent opacity={0.34} depthWrite={false} />
          </mesh>
          <mesh
            position={[0, 0.07, 0.95]}
            rotation={[-Math.PI / 2, 0, 0]}
            raycast={() => undefined}
          >
            <torusGeometry args={[0.22, 0.014, 6, 24]} />
            <meshBasicMaterial color="#fbbf24" transparent opacity={0.42} depthWrite={false} />
          </mesh>
        </group>
      ))}
      {/* 机头指示 */}
      <mesh position={[0, 0.02, -0.34]} raycast={() => undefined}>
        <coneGeometry args={[0.07, 0.2, 4]} />
        <meshBasicMaterial color="#fbbf24" transparent opacity={0.55} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * 回放能耗曲线：由四路油门反推电流与电压。
 * 两条线共用一条时间轴，但各自量程不同，左侧青色是电流、右侧琥珀是电压。
 */
function ReplayPowerChart({
  estimate,
  index,
  onSeek,
  brush,
  brushMode = false,
  onBrush,
}: {
  estimate: TwinPowerEstimate;
  index: number;
  /** 点击或拖动曲线定位到对应时刻；实时流没有时间轴，传空则不响应 */
  onSeek?: (timeS: number) => void;
  /** 当前刷选区间（秒），在曲线上画一条半透明选区 */
  brush?: { from: number; to: number } | null;
  /** 刷选模式：拖动选择时间区间而不是跳转 */
  brushMode?: boolean;
  onBrush?: (fromS: number, toS: number) => void;
}) {
  const width = 240;
  const height = 46;
  const top = 4;
  const bottom = height - 4;
  const points = estimate.points;
  const maxCurrent = Math.max(20, estimate.peakCurrentA * 1.08);
  const vMin = 21.4;
  const vMax = 25.4;
  const xAt = (i: number) => (i / Math.max(1, points.length - 1)) * width;
  const yCurrent = (value: number) => top + (1 - value / maxCurrent) * (bottom - top);
  const yVoltage = (value: number) =>
    top + (1 - (value - vMin) / (vMax - vMin)) * (bottom - top);
  const pathOf = (values: number[], yAt: (value: number) => number) =>
    values
      .map((value, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(value).toFixed(1)}`)
      .join(' ');

  const cursorIndex = Math.max(0, Math.min(points.length - 1, index));
  const point = points[cursorIndex];
  const cursorX = xAt(cursorIndex);

  // 指针事件直接换算成帧时间：拖动时连续 seek 或连续刷选，画面跟手
  const dragging = useRef(false);
  const dragStart = useRef<number | null>(null);
  const ratioAt = (event: ReactPointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
    return Number.isFinite(ratio) ? ratio : 0;
  };
  const brushX = brush
    ? {
        from: ratioOfTime(points, brush.from),
        to: ratioOfTime(points, brush.to),
      }
    : null;

  return (
    <div className="mt-1.5">
      <div className="flex items-center justify-between text-[9px]">
        <span className="flex items-center gap-1 text-slate-400">
          <span aria-hidden="true" className="h-px w-3 bg-cyan-400" />
          电流
          <b className="font-mono text-cyan-300">{point.currentA.toFixed(1)} A</b>
        </span>
        <span className="flex items-center gap-1 text-slate-400">
          <span aria-hidden="true" className="h-px w-3 bg-amber-400" />
          电压
          <b className="font-mono text-amber-300">{point.voltageV.toFixed(1)} V</b>
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={`mt-0.5 block w-full select-none ${
          brushMode ? 'cursor-ew-resize touch-none' : onSeek ? 'cursor-crosshair touch-none' : ''
        }`}
        role="img"
        aria-label={
          brushMode
            ? '电流与电压曲线，拖动选择时间区间'
            : onSeek
              ? '按四路油门反推的电流与电压曲线，点击或拖动可定位回放时间'
              : '按四路油门反推的电流与电压曲线'
        }
        onPointerDown={(event) => {
          if (!onSeek && !onBrush) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          dragging.current = true;
          dragStart.current = timeAtRatio(points, ratioAt(event));
          if (brushMode && onBrush) onBrush(dragStart.current, dragStart.current);
          else onSeek?.(dragStart.current);
        }}
        onPointerMove={(event) => {
          if (!dragging.current || dragStart.current == null) return;
          const time = timeAtRatio(points, ratioAt(event));
          if (brushMode && onBrush) onBrush(dragStart.current, time);
          else onSeek?.(time);
        }}
        onPointerUp={() => {
          dragging.current = false;
          dragStart.current = null;
        }}
        onPointerCancel={() => {
          dragging.current = false;
          dragStart.current = null;
        }}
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
        <path
          d={pathOf(points.map((item) => item.voltageV), yVoltage)}
          fill="none"
          stroke="#f59e0b"
          strokeWidth={1.2}
          strokeLinejoin="round"
        />
        <path
          d={pathOf(points.map((item) => item.currentA), yCurrent)}
          fill="none"
          stroke="#22d3ee"
          strokeWidth={1.2}
          strokeLinejoin="round"
        />
        {brushX && (
          <>
            <rect
              x={Math.min(brushX.from, brushX.to) * width}
              y={top}
              width={Math.max(0.8, Math.abs(brushX.from - brushX.to) * width)}
              height={bottom - top}
              fill="rgba(248, 250, 252, 0.14)"
            />
            <line
              x1={brushX.from * width}
              y1={top}
              x2={brushX.from * width}
              y2={bottom}
              stroke="#e2e8f0"
              strokeWidth={0.9}
            />
            <line
              x1={brushX.to * width}
              y1={top}
              x2={brushX.to * width}
              y2={bottom}
              stroke="#e2e8f0"
              strokeWidth={0.9}
            />
          </>
        )}
        <line
          x1={cursorX}
          y1={top}
          x2={cursorX}
          y2={bottom}
          stroke="rgba(226, 232, 240, 0.35)"
          strokeDasharray="2 2"
          strokeWidth={0.8}
        />
        <circle cx={cursorX} cy={yCurrent(point.currentA)} r={1.9} fill="#22d3ee" />
        <circle cx={cursorX} cy={yVoltage(point.voltageV)} r={1.9} fill="#f59e0b" />
      </svg>
    </div>
  );
}

/** 回放复盘：六项关键指标 + 可点击跳转的告警时间轴 */
function ReplayReview({
  review,
  durationS,
  onJump,
}: {
  review: TwinFlightSummary;
  durationS: number;
  onJump: (t: number) => void;
}) {
  const alerts = review.alerts;
  return (
    <div className="mt-1.5">
      <div className="grid grid-cols-3 gap-x-1 gap-y-0.5 tabular-nums">
        <ReplayStat label="最大高度" value={`${review.maxAltitudeM.toFixed(1)}m`} />
        <ReplayStat label="最大速度" value={`${review.maxSpeedMs.toFixed(1)}m/s`} />
        <ReplayStat label="平均油门" value={`${(review.avgThrottle * 100).toFixed(0)}%`} />
        <ReplayStat label="电机饱和" value={`${review.saturationS.toFixed(1)}s`} />
        <ReplayStat label="姿态超限" value={`${review.attitudeBreachS.toFixed(1)}s`} />
        <ReplayStat label="估算耗电" value={`${review.usedAh.toFixed(2)}Ah`} />
      </div>

      {/* 告警刻度直接叠在时间轴上，点一下跳到对应时刻 */}
      <div className="relative mt-1 h-1.5 rounded-full bg-white/10">
        {alerts.map((alert, index) => (
          <button
            key={`${alert.code}-${alert.t}-${index}`}
            type="button"
            onClick={() => onJump(alert.t)}
            title={`${alert.t.toFixed(1)}s ${alert.title} · ${alert.detail}`}
            aria-label={`跳到 ${alert.t.toFixed(1)} 秒：${alert.title}`}
            className="absolute -top-1 flex h-3.5 w-2.5 -translate-x-1/2 justify-center"
            style={{
              left: `${Math.min(100, Math.max(0, (alert.t / Math.max(0.001, durationS)) * 100))}%`,
            }}
          >
            <span
              className="block h-full w-[3px] rounded"
              style={{ backgroundColor: alert.level === 'danger' ? '#f87171' : '#fbbf24' }}
            />
          </button>
        ))}
      </div>
      <p className="mt-0.5 truncate text-[9px] text-slate-500">
        {alerts.length === 0
          ? '未检测到明显异常'
          : `告警 ${alerts.length} 处 · 首次 ${alerts[0].t.toFixed(1)}s ${alerts[0].title} ${alerts[0].detail}`}
      </p>
    </div>
  );
}

export default function AircraftFlowView({
  selectedId,
  onSelect,
  telemetry,
  variant: variantProp,
  onVariantChange,
}: AircraftFlowViewProps) {
  const backendOnline = useAppStore((s) => s.backendOnline);
  const twinDisabled = DEMO_MODE || backendOnline === false;
  const twinDisabledReason = DEMO_MODE
    ? '静态演示仅支持本地回放，实时孪生需要后端服务。'
    : backendOnline === false
      ? '后端未连接，当前仅支持本地回放；请先恢复连接。'
      : undefined;
  const [hovered, setHovered] = useState<string | null>(null);
  const [hoveredFlow, setHoveredFlow] = useState<number | null>(null);
  const [autoRotate, setAutoRotate] = useState(false);
  // 真机建模有两型：同一机架、不同载荷，切换时只换机体与螺旋桨
  const [innerVariant, setInnerVariant] = useState<AirframeVariant>('high');
  const variant = variantProp ?? innerVariant;
  const setVariant = (next: AirframeVariant) => {
    setInnerVariant(next);
    onVariantChange?.(next);
  };

  /* --------------------------- 真机飞行回放 --------------------------- */
  const [replay, setReplay] = useState<TwinReplay | null>(null);
  const [replayOn, setReplayOn] = useState(false);
  const [replayPlaying, setReplayPlaying] = useState(true);
  const [replayTime, setReplayTime] = useState(0);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [replayLogs, setReplayLogs] = useState<TwinLogInfo[]>([]);
  /** 空串表示用内置样例，后端不可用时也能离线回放 */
  const [replayLog, setReplayLog] = useState('');
  const [replayLoading, setReplayLoading] = useState(false);
  /** 对比日志：与主日志起飞点对齐后叠在同一个场景里 */
  const [compareLog, setCompareLog] = useState('');
  const [compareReplay, setCompareReplay] = useState<TwinReplay | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  /** 相机跟随当前机体；只在回放 / 实时孪生时可用 */
  const [follow, setFollow] = useState(false);
  /** 3D 标签开关：部件名与链路名一起收起，只看模型与走线 */
  const [labelsOn, setLabelsOn] = useState(true);
  /** 航迹着色通道：速度 / 高度 / 油门 */
  const [trailChannel, setTrailChannel] = useState<TrailChannel>('speed');
  /** 曲线刷选区间（秒），null 表示未刷选 */
  const [brush, setBrush] = useState<{ from: number; to: number } | null>(null);
  const [brushMode, setBrushMode] = useState(false);
  const [diagnostics, setDiagnostics] = useState(false);

  /* ----------------------------- 拆解装配 ----------------------------- */
  const [explodeOn, setExplodeOn] = useState(false);
  /** 0..ASSEMBLY_STEPS.length，达到长度表示全部部件已装配完成 */
  const [assembleStep, setAssembleStep] = useState(0);

  // 打开回放时拉一次日志列表；后端没启动就只保留内置样例
  useEffect(() => {
    if (!replayOn) return;
    let cancelled = false;
    fetchTwinLogs()
      .then((data) => {
        if (!cancelled) setReplayLogs(data.files);
      })
      .catch(() => {
        if (!cancelled) setReplayLogs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [replayOn]);

  // 打开回放或切换日志时重新载入，并从 0 开始
  useEffect(() => {
    if (!replayOn) return;
    let cancelled = false;
    setReplayLoading(true);
    setReplayError(null);
    const load = async () => {
      try {
        const data = replayLog ? await fetchTwinLog(replayLog) : await loadTwinReplay();
        if (cancelled) return;
        setReplay(data);
        setReplayTime(0);
        // 换日志后旧时间段不再对应，刷选立即释放
        setBrush(null);
      } catch (error) {
        if (!cancelled) setReplayError((error as Error).message);
      } finally {
        if (!cancelled) setReplayLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [replayOn, replayLog]);

  // 对比日志按需载入；关掉回放或清空选择时立即释放，避免旧航迹残留
  useEffect(() => {
    if (!replayOn || !compareLog || compareLog === replayLog) {
      setCompareReplay(null);
      setCompareError(null);
      return;
    }
    let cancelled = false;
    setCompareLoading(true);
    setCompareError(null);
    fetchTwinLog(compareLog)
      .then((data) => {
        if (!cancelled) setCompareReplay(data);
      })
      .catch((error) => {
        if (cancelled) return;
        setCompareReplay(null);
        setCompareError((error as Error).message);
      })
      .finally(() => {
        if (!cancelled) setCompareLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [replayOn, compareLog, replayLog]);

  // 按 ~16 Hz 推进时间轴，和日志本身的采样率接近，重渲染也不至于太频繁
  useEffect(() => {
    if (!replayOn || !replayPlaying || !replay) return;
    const timer = window.setInterval(() => {
      setReplayTime((time) => {
        const next = time + 0.062;
        return next >= replay.durationS ? next % replay.durationS : next;
      });
    }, 62);
    return () => window.clearInterval(timer);
  }, [replayOn, replayPlaying, replay]);

  const replayIndex = replay ? frameIndexAt(replay, replayTime) : 0;
  const replayFrame = replay ? replay.frames[replayIndex] : null;

  // 日志位姿按飞行包络铺到场景里：整条轨迹横向铺满约两个机长，换日志也不会飞出视野
  const replayBounds = useMemo(() => (replay ? boundsOf(replay.frames) : null), [replay]);
  const pose = useMemo(
    () => (replayFrame && replayBounds ? scenePose(replayFrame, replayBounds) : null),
    [replayFrame, replayBounds],
  );

  /* ------------------------- 双日志幽灵对比 ------------------------- */
  // 两段飞行时长可能不同，用归一化进度对齐；对比航迹以主日志起飞点为锚点
  const compareProgress = replay ? replayTime / Math.max(0.001, replay.durationS) : 0;
  const compareFrame = compareReplay
    ? compareReplay.frames[
        frameIndexAt(compareReplay, compareProgress * Math.max(0.001, compareReplay.durationS))
      ]
    : null;
  const ghostPose = useMemo(() => {
    if (!replay || !replayBounds || !compareReplay || !compareFrame) return null;
    const anchor = scenePose(replay.frames[0], replayBounds).position;
    return ghostScenePose(compareFrame, compareReplay.frames[0].p, replayBounds, anchor);
  }, [replay, replayBounds, compareReplay, compareFrame]);

  const compareStats = useMemo(
    () => (replay && compareReplay ? compareReplays(replay, compareReplay) : null),
    [replay, compareReplay],
  );

  // 对比日志的复盘摘要：参数 diff 与主日志共用同一套推导
  const compareReview = useMemo(
    () => (compareReplay ? analyzeTwinFlight(compareReplay, REAL_VEHICLES[variant]) : null),
    [compareReplay, variant],
  );

  // 对比航迹整条铺在场景里，颜色用琥珀区分主日志的青色
  const compareTrail = useMemo(() => {
    if (!replayOn || !replay || !replayBounds || !compareReplay) return null;
    const anchor = scenePose(replay.frames[0], replayBounds).position;
    const frames = compareReplay.frames;
    const step = Math.max(1, Math.ceil(frames.length / 220));
    const picked: TwinFrame[] = [];
    for (let index = 0; index < frames.length; index += step) picked.push(frames[index]);
    if (picked[picked.length - 1] !== frames[frames.length - 1]) {
      picked.push(frames[frames.length - 1]);
    }
    return picked.map((frame) =>
      airframePosePoint(
        ghostScenePose(frame, frames[0].p, replayBounds, anchor).position,
      ),
    );
  }, [replayOn, replay, replayBounds, compareReplay]);

  // 能耗与复盘都按页面当前机型标定；切换机型不用重新下载日志
  const replaySpec = REAL_VEHICLES[variant];
  const power = useMemo(
    () => (replay ? estimateTwinPower(replay, replaySpec) : null),
    [replay, replaySpec],
  );
  const review = useMemo(
    () => (replay ? analyzeTwinFlight(replay, replaySpec) : null),
    [replay, replaySpec],
  );

  const replaySpeed = replay ? speedAt(replay, replayIndex) : null;
  const replayAttitude = replayFrame ? attitudeDeg(replayFrame.q) : null;

  // 导出当前日志的复盘报告：指标、告警与能耗曲线打包成一页可打印 HTML
  const exportReport = () => {
    if (!replay || !review || !power) return;
    const html = buildFlightReport({
      replay,
      summary: review,
      power,
      variantLabel: REAL_VEHICLES[variant].label,
      checklist: buildChecklist(review),
      vibration,
    });
    downloadFlightReport(html, replay.source);
  };

  /* ------------------------- 实时孪生（后端 WS） ------------------------- */
  const [twinLive, setTwinLive] = useState(false);
  const [twinFrame, setTwinFrame] = useState<TwinPoseFrame | null>(null);
  const [twinHistory, setTwinHistory] = useState<TwinFrame[]>([]);
  const [twinState, setTwinState] = useState<TwinStreamState>('connecting');
  const [twinLogs, setTwinLogs] = useState<TwinLogInfo[]>([]);
  const [twinLogDir, setTwinLogDir] = useState('');
  /** null 表示跟随后端当前选中的日志；用户在下拉里切换后写入文件名 */
  const [twinLog, setTwinLog] = useState<string | null>(null);
  const [twinActiveLog, setTwinActiveLog] = useState<string | null>(null);

  // 实时与回放共用同一套位姿通道，所以两者互斥，避免姿态互相覆盖
  useEffect(() => {
    if (!twinLive) return;
    const close = openTwinStream(
      {
        onFrame: (frame) => {
          setTwinFrame(frame);
          setTwinHistory((history) => {
            const last = history[history.length - 1];
            // 循环回开头或切到另一份日志时，从当前帧重新累计能耗
            if (!last || frame.t <= last.t) return [frame];
            return history.length >= 900 ? [...history.slice(-899), frame] : [...history, frame];
          });
        },
        onState: setTwinState,
        onStatus: (status) => {
          // hello / status 里带着日志目录与可播放列表，下拉框据此更新
          setTwinLogs(status.logs);
          setTwinLogDir(status.dir);
          setTwinActiveLog(status.file);
        },
      },
      twinLog,
    );
    return () => {
      close();
      setTwinFrame(null);
      setTwinHistory([]);
    };
  }, [twinLive, twinLog]);

  const liveBounds = useMemo(
    () =>
      twinHistory.length >= 2
        ? boundsOf(twinHistory)
        : twinFrame
          ? boundsOf([twinFrame])
          : null,
    [twinHistory, twinFrame],
  );
  const livePose = useMemo(
    () => (twinFrame && liveBounds ? scenePose(twinFrame, liveBounds) : null),
    [twinFrame, liveBounds],
  );
  const liveAttitude = twinFrame ? attitudeDeg(twinFrame.q) : null;

  // 跟随目标换到画布世界坐标；回放优先，其次实时孪生
  const followTarget =
    replayOn && pose
      ? airframePoseWorldPoint(pose.position)
      : twinLive && livePose
        ? airframePoseWorldPoint(livePose.position)
        : null;

  // 实时流没有时间轴，用最近两帧差分出水平 / 垂直速度给 HUD
  const liveSpeed = useMemo(() => {
    if (twinHistory.length < 2) return null;
    const last = twinHistory[twinHistory.length - 1];
    const prev = twinHistory[twinHistory.length - 2];
    const dt = Math.max(0.001, last.t - prev.t);
    return {
      horizontal: Math.hypot(last.p[0] - prev.p[0], last.p[1] - prev.p[1]) / dt,
      vertical: -(last.p[2] - prev.p[2]) / dt,
    };
  }, [twinHistory]);

  // HUD 读数：回放优先，其次实时孪生；两者都没有时不叠仪表
  const hud =
    replayOn && replayFrame && replayAttitude && replaySpeed
      ? {
          roll: replayAttitude.roll,
          pitch: replayAttitude.pitch,
          yaw: replayAttitude.yaw,
          altitudeM: -replayFrame.p[2],
          speedMs: replaySpeed.horizontal,
          verticalMs: replaySpeed.vertical,
        }
      : twinLive && twinFrame && liveAttitude && liveSpeed
        ? {
            roll: liveAttitude.roll,
            pitch: liveAttitude.pitch,
            yaw: liveAttitude.yaw,
            altitudeM: -twinFrame.p[2],
            speedMs: liveSpeed.horizontal,
            verticalMs: liveSpeed.vertical,
          }
        : null;

  // 实时能耗曲线：滚动保留最近 900 帧，切日志或循环时自动重置
  const livePower = useMemo(
    () =>
      twinLive && twinHistory.length >= 2
        ? estimatePowerFromFrames(twinHistory, replaySpec)
        : null,
    [twinLive, twinHistory, replaySpec],
  );

  /**
   * 3D 飞行轨迹：回放取整份日志，实时取滚动历史；
   * 长日志按步长抽稀到约 220 点，曲线形状不变但渲染更轻。
   * 颜色由当前通道（速度 / 高度 / 油门）归一化后映射，和曲线刷选共用时间轴。
   */
  const trail = useMemo(() => {
    const frames = twinLive ? twinHistory : replayOn && replay ? replay.frames : [];
    if (frames.length < 2) return null;
    const step = Math.max(1, Math.ceil(frames.length / 220));
    const picked: TwinFrame[] = [];
    for (let index = 0; index < frames.length; index += step) picked.push(frames[index]);
    if (picked[picked.length - 1] !== frames[frames.length - 1]) {
      picked.push(frames[frames.length - 1]);
    }

    const bounds = twinLive ? (liveBounds ?? boundsOf(picked)) : boundsOf(picked);
    const points = picked.map((frame) =>
      airframePosePoint(scenePose(frame, bounds).position),
    );
    const samples = channelSamples(picked, trailChannel);
    return {
      points,
      times: picked.map((frame) => frame.t),
      colors: normalizeSamples(samples).map((ratio) => trailColor(ratio)),
      range: {
        min: Math.min(...samples),
        max: Math.max(...samples),
      },
    };
  }, [twinLive, twinHistory, replayOn, replay, liveBounds, trailChannel]);

  // 刷选区间内的航迹点：3D 场景里用亮色覆写，和面板统计对应
  const brushTrail = useMemo(() => {
    if (!trail || !brush) return null;
    const from = Math.min(brush.from, brush.to);
    const to = Math.max(brush.from, brush.to);
    const points = trail.points.filter(
      (_, index) => trail.times[index] >= from && trail.times[index] <= to,
    );
    return points.length >= 2 ? points : null;
  }, [trail, brush]);

  const brushWindow = useMemo(
    () => (replayOn && replay && brush ? summarizeWindow(replay, brush.from, brush.to) : null),
    [replayOn, replay, brush],
  );

  // 复盘诊断：体检清单在面板内生成；频谱与事件流只依赖当前日志
  const vibration = useMemo(() => (replay ? analyzeVibration(replay.frames) : null), [replay]);
  const flightEvents = useMemo(
    () => (replay && review ? buildFlightEvents(replay, review) : []),
    [replay, review],
  );

  const toggleReplay = () => {
    const next = !replayOn;
    setReplayOn(next);
    if (next) {
      setTwinLive(false);
      setExplodeOn(false);
    } else {
      setDiagnostics(false);
      setBrush(null);
      setBrushMode(false);
    }
  };
  const toggleTwin = () => {
    const next = !twinLive;
    setTwinLive(next);
    if (next) {
      setReplayOn(false);
      setExplodeOn(false);
      setDiagnostics(false);
    }
  };
  // 拆解 / 装配与回放、孪生互斥：同一时刻只讲一件事
  const toggleExplode = () => {
    const next = !explodeOn;
    setExplodeOn(next);
    if (next) {
      setReplayOn(false);
      setTwinLive(false);
      setFollow(false);
      setAssembleStep(0);
      setDiagnostics(false);
    }
  };

  /* --------------------------- 拆解装配状态推导 --------------------------- */
  const stepIndex = Math.min(assembleStep, ASSEMBLY_STEPS.length);
  const assemblyDone = stepIndex >= ASSEMBLY_STEPS.length;
  const currentStep = explodeOn && !assemblyDone ? ASSEMBLY_STEPS[stepIndex] : null;
  // 当前步骤之前的部件已经装回安装位，当前及之后的部件保持拆开
  const settledParts = useMemo(
    () =>
      explodeOn
        ? ASSEMBLY_STEPS.slice(0, stepIndex).flatMap((step) => step.parts)
        : [],
    [explodeOn, stepIndex],
  );
  const orbitTarget = currentStep ? currentStep.focus : VIEW_TARGET;

  // 飞控是拓扑默认焦点，此时按「整机总览」处理：所有链路保持暗态，先看清机体与走线
  const overview = selectedId === 'fc';

  const hotNodes = useMemo(
    () =>
      new Set<FlowNode>(
        overview ? [] : (HOT_GROUPS[selectedId] ?? [selectedId as FlowNode]),
      ),
    [selectedId, overview],
  );

  // 回放 / 孪生时用当前帧的油门与姿态驱动链路状态，而不是停在前端模拟遥测上
  const frameState = useMemo(() => {
    const frame = twinLive ? twinFrame : replayOn ? replayFrame : null;
    if (!frame) return null;
    const attitude = attitudeDeg(frame.q);
    return {
      throttle: frame.m.reduce((sum, command) => sum + command, 0) / 4,
      tilt: Math.hypot(attitude.roll, attitude.pitch),
      saturated: frame.m.some((command) => command > 0.95),
    };
  }, [twinLive, twinFrame, replayOn, replayFrame]);

  const activeThrottle = frameState?.throttle ?? null;
  // 回放 / 孪生时电压读数也换成能耗模型的反推值，链路仪表与 3D 面板保持一致
  const activeVoltage = replayOn
    ? (power?.points[replayIndex]?.voltageV ?? null)
    : twinLive
      ? (livePower?.points[livePower.points.length - 1]?.voltageV ?? null)
      : null;

  const severity = useMemo<Record<FlowNode, FlowSeverity>>(() => {
    if (!frameState) return deriveSeverity(telemetry);
    // 回放/孪生模式下不掺入 SITL 的模拟遥测，只反映日志本身的状态
    const base = deriveSeverity(null);
    const throttleLevel: FlowSeverity = frameState.saturated
      ? 'danger'
      : frameState.throttle > 0.85
        ? 'warn'
        : 'ok';
    return {
      ...base,
      esc: throttleLevel,
      motor: throttleLevel,
      fc: frameState.tilt > 35 ? 'warn' : 'ok',
    };
  }, [telemetry, frameState]);

  const alertLabels = [
    severity.power === 'ok' ? null : '电源',
    severity.telemetry === 'ok' && severity.gcs === 'ok' ? null : '链路',
  ].filter(Boolean) as string[];

  // 告警胶囊点一下就把告警链路选中，联动拓扑、消息流与曲线
  const alertNode: FlowNode | null =
    severity.power !== 'ok'
      ? 'power'
      : severity.telemetry !== 'ok' || severity.gcs !== 'ok'
        ? 'telemetry'
        : null;

  const handlePart = (id: PartId) => {
    const node = PART_TO_NODE[id];
    if (node) onSelect(node);
  };

  // 悬停某条链路时，在曲线中点浮出链路名称
  const hoveredItem = hoveredFlow == null ? null : FLOW_MESHES[hoveredFlow];

  return (
    <div className="overflow-hidden rounded-xl border border-line/80 bg-[radial-gradient(ellipse_at_50%_60%,#16233b_0%,#0b1220_58%,#070d18_100%)]">
      <div className="relative h-[380px] sm:h-[440px] lg:h-[500px]">
        <div className="grid-bg pointer-events-none absolute inset-0 opacity-40" aria-hidden="true" />

        <Canvas
          shadows
          dpr={[1, 2]}
          camera={{ position: [3.2, 1.9, 4.3], fov: 40 }}
          style={{ cursor: hovered || hoveredItem ? 'pointer' : 'grab' }}
        >
          <hemisphereLight args={['#dbeafe', '#0b1120', 0.8]} />
          <ambientLight intensity={0.55} />
          <directionalLight
            position={[5, 8, 4]}
            intensity={2.2}
            castShadow
            shadow-mapSize={[1024, 1024]}
          />
          <directionalLight position={[-5, 3, -4]} intensity={0.9} color="#22d3ee" />
          <directionalLight position={[0, 4, -6]} intensity={1.1} color="#7dd3fc" />

          <RealAirframe
            variant={variant}
            activePartId={
              explodeOn
                ? (currentStep?.parts[0] ?? null)
                : (NODE_TO_PART[selectedId] ?? null)
            }
            highlightParts={currentStep?.parts}
            hovered={hovered}
            onHover={setHovered}
            onSelect={handlePart}
            pose={explodeOn ? null : replayOn ? pose : twinLive ? livePose : null}
            motors={
              explodeOn
                ? null
                : replayOn
                  ? (replayFrame?.m ?? null)
                  : twinLive
                    ? (twinFrame?.m ?? null)
                    : null
            }
            explode={explodeOn}
            settled={settledParts}
            smooth={twinLive}
            overlay={
              explodeOn ? null : replayOn || twinLive ? (
                <>
                  {trail && <FlightTrail points={trail.points} colors={trail.colors} />}
                  {/* 曲线刷选的区段在 3D 里覆一层亮色，和时间刷选联动 */}
                  {brushTrail && (
                    <Line
                      points={brushTrail}
                      color="#f8fafc"
                      lineWidth={4.2}
                      transparent
                      opacity={0.9}
                      raycast={() => undefined}
                    />
                  )}
                  {/* 对比日志：琥珀色幽灵机体 + 半透明航迹 */}
                  {replayOn && compareTrail && (
                    <Line
                      points={compareTrail}
                      color="#f59e0b"
                      lineWidth={1.8}
                      transparent
                      opacity={0.5}
                      raycast={() => undefined}
                    />
                  )}
                  {replayOn && ghostPose && <GhostAirframe pose={ghostPose} />}
                </>
              ) : (
                <>
                {FLOW_MESHES.map((item, index) => (
                  <Flow
                    key={index}
                    spec={item.spec}
                    curve={item.curve}
                    geometry={item.geometry}
                    glowGeometry={item.glowGeometry}
                    hitGeometry={item.hitGeometry}
                    hot={hotNodes.has(item.spec.node)}
                    severity={severity[item.spec.node]}
                    hovered={hoveredFlow === index}
                    onHover={(state) => setHoveredFlow(state ? index : null)}
                    onSelect={onSelect}
                    showLabels={labelsOn}
                  />
                ))}
                {(Object.keys(BEACONS) as FlowNode[])
                  .filter((node) => severity[node] !== 'ok')
                  .map((node) => (
                    <AlertBeacon
                      key={node}
                      position={BEACONS[node] as [number, number, number]}
                      severity={severity[node]}
                    />
                  ))}
                <GroundStation
                  hot={hotNodes.has('gcs')}
                  severity={severity.gcs}
                  onSelect={onSelect}
                  showLabel={labelsOn}
                />
                <PartLabels show={labelsOn} />
                {hoveredItem && (
                  <Html
                    position={hoveredItem.tooltip}
                    center
                    zIndexRange={[15, 0]}
                    style={{ pointerEvents: 'none' }}
                  >
                    <div className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-white/10 bg-slate-950/85 px-2 py-1 text-[11px] text-slate-100 shadow-lg backdrop-blur-sm">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          backgroundColor:
                            ALERT_COLOR[severity[hoveredItem.spec.node]] || hoveredItem.spec.color,
                        }}
                      />
                      {LEGEND_LABEL.get(hoveredItem.spec.node) ?? '电调 → 电机'}
                      <span className="text-[10px] text-slate-500">点击聚焦</span>
                    </div>
                  </Html>
                )}
              </>
              )
            }
          />

          <CameraRig zoomOut={!explodeOn && (replayOn || twinLive)} focus={currentStep?.focus} />
          <FollowCam target={followTarget} enabled={follow} />
          <ContactShadows position={[0, -1.13, 0]} opacity={0.5} scale={12} blur={2.6} far={4} />
          <OrbitControls
            key={`${orbitTarget.join(',')}-${follow ? 'follow' : 'free'}`}
            makeDefault
            enablePan={false}
            target={orbitTarget}
            minDistance={2.6}
            maxDistance={14}
            autoRotate={autoRotate && !follow}
            autoRotateSpeed={0.55}
          />
        </Canvas>

        <div className="pointer-events-none absolute left-4 top-4">
          <p className="text-[10px] uppercase tracking-[0.3em] text-accent/80">Airframe View</p>
          <h3 className="mt-1 text-sm font-medium text-slate-100">机体数据流</h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {explodeOn
              ? assemblyDone
                ? '全部部件已回到安装位，拖动可检查装配关系'
                : `第 ${stepIndex + 1} / ${ASSEMBLY_STEPS.length} 步 · 高亮部件正被装配`
              : overview
                ? '总览：全部链路待命，点击线路或右侧清单聚焦'
                : '沿机体走线看每一路信号从哪来到哪去'}
          </p>
          <div className="pointer-events-auto mt-2 inline-flex overflow-hidden rounded border border-line/70 bg-slate-950/70 text-[10px]">
            {(Object.keys(AIRFRAME_VARIANTS) as AirframeVariant[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setVariant(key)}
                aria-pressed={variant === key}
                aria-label={`切换到${AIRFRAME_VARIANTS[key].label}真机模型`}
                className={`px-1.5 py-0.5 transition-colors ${
                  variant === key ? 'bg-accent/15 text-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {AIRFRAME_VARIANTS[key].label} · {AIRFRAME_VARIANTS[key].mass}
              </button>
            ))}
          </div>
          {/* 回放与实时孪生共用同一套位姿/油门通道，和数据流走线互斥 */}
          <div className="pointer-events-auto mt-1.5 flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={toggleReplay}
              aria-pressed={replayOn}
              aria-label={replayOn ? '退出真机回放' : '打开真机试飞回放'}
              className={`rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
                replayOn
                  ? 'border-accent/40 bg-accent/15 text-accent'
                  : 'border-line/70 bg-slate-950/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              {replayOn ? '退出回放' : '真机回放'}
            </button>
            <button
              type="button"
              onClick={toggleTwin}
              disabled={twinDisabled}
              title={twinDisabledReason}
              aria-pressed={twinLive}
              aria-label={twinLive ? '断开实时孪生数据流' : '接入实时孪生数据流'}
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
                twinLive
                  ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-line/70 bg-slate-950/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              {twinLive ? <Wifi size={10} /> : <WifiOff size={10} />}
              {twinLive ? '断开孪生' : '实时孪生'}
            </button>
            <button
              type="button"
              onClick={toggleExplode}
              aria-pressed={explodeOn}
              aria-label={explodeOn ? '退出拆解视图' : '打开拆解视图与装配序列'}
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
                explodeOn
                  ? 'border-cyan-400/40 bg-cyan-500/10 text-cyan-300'
                  : 'border-line/70 bg-slate-950/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              <RotateCw size={10} />
              {explodeOn ? '退出拆解' : '拆解视图'}
            </button>
            <button
              type="button"
              onClick={() => setLabelsOn((value) => !value)}
              aria-pressed={labelsOn}
              aria-label={labelsOn ? '隐藏 3D 标签' : '显示 3D 标签'}
              title="隐藏部件与链路标签，只看模型与走线"
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
                labelsOn
                  ? 'border-line/70 bg-slate-950/70 text-slate-400 hover:text-slate-200'
                  : 'border-slate-400/40 bg-slate-500/10 text-slate-300'
              }`}
            >
              <Tag size={10} />
              标签
            </button>
            <button
              type="button"
              onClick={() => setFollow((value) => !value)}
              disabled={!replayOn && !twinLive}
              aria-pressed={follow}
              aria-label={follow ? '关闭相机跟随' : '开启相机跟随'}
              title="相机始终跟随机体，可继续拖动旋转与缩放"
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                follow
                  ? 'border-amber-400/40 bg-amber-500/10 text-amber-300'
                  : 'border-line/70 bg-slate-950/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Crosshair size={10} />
              跟随
            </button>
            {replayOn && replayError && (
              <span className="text-[10px] text-rose-300">{replayError}</span>
            )}
          </div>
        </div>

        <div className="absolute right-3 top-3 flex max-w-[240px] flex-col items-end gap-1.5 text-[10px]">
          <div className="pointer-events-none flex items-center gap-1">
            <MetricPill
              label="电压"
              value={telemetry?.voltage}
              digits={1}
              unit=" V"
              severity={severity.power}
            />
            <MetricPill
              label="链路"
              value={telemetry?.link}
              digits={0}
              unit="%"
              severity={severity.telemetry === 'ok' ? severity.gcs : severity.telemetry}
            />
          </div>
          {alertLabels.length > 0 && alertNode && (
            <button
              type="button"
              onClick={() => onSelect(alertNode)}
              aria-label={`定位${alertLabels.join(' / ')}告警链路`}
              className="pointer-events-auto rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-rose-300 transition-colors hover:border-rose-400/70 hover:text-rose-200"
            >
              {alertLabels.join(' / ')}告警 · 报文减速 →
            </button>
          )}

          {/* 右侧链路清单：给每条链路一个名字、方向和实时状态，点击即聚焦 */}
          <div className="pointer-events-auto hidden w-[222px] overflow-hidden rounded-md border border-line/80 bg-slate-950/80 backdrop-blur-sm lg:block">
            <div className="flex items-center justify-between px-2 py-1 text-[9px] uppercase tracking-[0.18em] text-slate-500">
              <span>链路状态</span>
              <span>点击聚焦</span>
            </div>
            <div className="border-t border-line/60">
              {CHAIN_STATUS.map((item) => {
                const health = severity[item.node];
                const selected = selectedId === item.node || hotNodes.has(item.node);
                const ratio =
                  item.gauge === 'link'
                    ? // 日志里没有链路质量，回放/孪生时不显示模拟值
                      frameState
                      ? null
                      : (telemetry?.link ?? 0) / 100
                    : item.gauge === 'voltage'
                      ? // 6S 整包：21.0 V（空）→ 25.2 V（满）
                        ((activeVoltage ?? telemetry?.voltage ?? 0) - 21.0) / 4.2
                      : item.gauge === 'throttle'
                        ? activeThrottle
                        : null;
                return (
                  <button
                    key={item.node}
                    type="button"
                    onClick={() => onSelect(item.node)}
                    aria-pressed={selectedId === item.node}
                    aria-label={`查看${item.label}链路状态`}
                    className={[
                      'flex w-full items-center gap-2 border-b border-line/40 px-2 py-1.5 text-left transition-colors last:border-b-0',
                      selected ? 'bg-accent/10' : 'hover:bg-white/5',
                    ].join(' ')}
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: ALERT_COLOR[health] || item.color }}
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-baseline gap-1.5">
                        <span
                          className={`shrink-0 text-[11px] ${
                            selected ? 'text-slate-100' : 'text-slate-300'
                          }`}
                        >
                          {item.label}
                        </span>
                        <span className="truncate text-[10px] text-slate-500">{item.detail}</span>
                      </span>
                      {ratio != null && (
                        <span className="mt-1 block h-[2px] w-full overflow-hidden rounded-full bg-white/10">
                          <span
                            className="block h-full rounded-full transition-[width]"
                            style={{
                              width: `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`,
                              backgroundColor: ALERT_COLOR[health] || item.color,
                            }}
                          />
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <p className="pointer-events-none absolute bottom-3 right-4 text-[10px] text-slate-500">
          拖动旋转 · 滚轮缩放 · 点击部件或链路
        </p>

        {explodeOn && (
          <div className="absolute bottom-3 left-4 w-[264px] rounded-md border border-cyan-400/25 bg-slate-950/88 p-2 text-[10px] text-slate-300 backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 font-medium text-slate-200">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    assemblyDone ? 'bg-emerald-400' : 'bg-cyan-400 motion-safe:animate-pulse'
                  }`}
                />
                拆解视图 · 装配序列
              </span>
              <span className="tabular-nums text-[9px] text-slate-500">
                {assemblyDone
                  ? '装配完成'
                  : `${stepIndex + 1} / ${ASSEMBLY_STEPS.length}`}
              </span>
            </div>

            <p className="mt-1 text-[11px] font-medium text-cyan-200">
              {currentStep?.title ?? '整机装配完成'}
            </p>
            <p className="mt-0.5 text-[9px] leading-snug text-slate-400">
              {currentStep?.detail ??
                '全部部件已回到安装位。可拖动旋转检查装配关系，或重新拆解再看一遍。'}
            </p>

            {currentStep && (
              <div className="mt-1 flex flex-wrap gap-1">
                {currentStep.labels.map((label) => (
                  <span
                    key={label}
                    className="rounded border border-cyan-400/25 bg-cyan-500/10 px-1 py-0.5 text-[9px] text-cyan-200"
                  >
                    {label}
                  </span>
                ))}
              </div>
            )}

            <div className="mt-1.5 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAssembleStep((step) => Math.max(0, step - 1))}
                disabled={stepIndex === 0}
                aria-label="上一步装配"
                className="inline-flex flex-1 items-center justify-center gap-0.5 rounded border border-line px-1.5 py-0.5 text-slate-300 transition-colors hover:border-cyan-400/40 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft size={10} />
                上一步
              </button>
              {assemblyDone ? (
                <button
                  type="button"
                  onClick={() => setAssembleStep(0)}
                  aria-label="重新拆解"
                  className="inline-flex flex-1 items-center justify-center gap-0.5 rounded border border-cyan-400/40 bg-cyan-500/10 px-1.5 py-0.5 text-cyan-200 transition-colors hover:border-cyan-300/60"
                >
                  重新拆解
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setAssembleStep((step) => Math.min(ASSEMBLY_STEPS.length, step + 1))}
                  aria-label="下一步装配"
                  className="inline-flex flex-1 items-center justify-center gap-0.5 rounded border border-cyan-400/40 bg-cyan-500/10 px-1.5 py-0.5 text-cyan-200 transition-colors hover:border-cyan-300/60"
                >
                  下一步
                  <ChevronRight size={10} />
                </button>
              )}
            </div>
            <p className="mt-1 text-[9px] leading-snug text-slate-500">
              进入下一步时，上一批部件自动装回安装位；相机跟随当前部件推近。
            </p>
          </div>
        )}

        {replayOn && (
          <div className="absolute bottom-3 left-4 w-[264px] rounded-md border border-line/80 bg-slate-950/85 p-2 text-[10px] text-slate-300 backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 font-medium text-slate-200">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    replayPlaying && replay ? 'bg-emerald-400 motion-safe:animate-pulse' : 'bg-slate-500'
                  }`}
                />
                真机试飞回放
              </span>
              <span className="truncate pl-2 text-[9px] text-slate-500">
                {replayLoading
                  ? '载入中…'
                  : replay
                    ? replay.source.replace(/\.jsonl$/, '')
                    : '加载中…'}
              </span>
            </div>

            {/* 回放与孪生共用后端日志目录；内置样例保留离线兜底 */}
            {replayLogs.length > 0 && (
              <label className="mt-1.5 flex items-center gap-1 text-[9px] text-slate-500">
                日志
                <select
                  value={replayLog}
                  onChange={(event) => setReplayLog(event.target.value)}
                  disabled={replayLoading}
                  aria-label="选择回放日志"
                  title="来自后端扫描的 F:\jianmo 日志目录"
                  className="min-w-0 flex-1 rounded border border-line/70 bg-slate-950/80 px-1 py-0.5 text-[10px] text-slate-200 disabled:opacity-60"
                >
                  <option value="">内置样例（离线）</option>
                  {replayLogs.map((item) => (
                    <option key={item.name} value={item.name}>
                      {twinLogLabel(item)}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {/* 双日志对比：对比航迹以琥珀色幽灵叠加，起飞点自动对齐 */}
            {replayLogs.length > 0 && (
              <label className="mt-1 flex items-center gap-1 text-[9px] text-slate-500">
                对比
                <select
                  value={compareLog}
                  onChange={(event) => setCompareLog(event.target.value)}
                  disabled={replayLoading || compareLoading}
                  aria-label="选择对比日志"
                  title="以起飞点为锚点叠加另一份日志的航迹"
                  className="min-w-0 flex-1 rounded border border-line/70 bg-slate-950/80 px-1 py-0.5 text-[10px] text-slate-200 disabled:opacity-60"
                >
                  <option value="">不对比</option>
                  {replayLogs
                    .filter((item) => item.name !== replayLog)
                    .map((item) => (
                      <option key={item.name} value={item.name}>
                        {twinLogLabel(item)}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {compareLoading && (
              <p className="mt-1 text-[9px] text-slate-500">正在载入对比日志…</p>
            )}
            {compareError && (
              <p className="mt-1 text-[9px] text-rose-300">对比日志载入失败：{compareError}</p>
            )}
            {compareReplay && compareStats && (
              <div className="mt-1.5 rounded border border-amber-400/25 bg-amber-500/5 px-1.5 py-1 text-[9px] leading-snug text-amber-200/80">
                <span className="flex items-center justify-between gap-1">
                  <span className="truncate">
                    对比 {compareReplay.source.replace(/\.jsonl$/, '')}
                  </span>
                  <span className="flex-none text-[8px] text-amber-300/60">幽灵叠加</span>
                </span>
                <span className="mt-0.5 block tabular-nums">
                  最大横向 {compareStats.maxHorizontalM.toFixed(1)}m · 平均{' '}
                  {compareStats.meanHorizontalM.toFixed(1)}m · 高度差 ≤
                  {compareStats.maxVerticalM.toFixed(1)}m
                </span>
                <span className="mt-0.5 block text-[8px] text-amber-300/50">
                  青=主日志 · 琥珀=对比日志，按归一化时间同步
                </span>
              </div>
            )}

            {replay && replayFrame && replaySpeed && replayAttitude ? (
              <>
                <div className="mt-1.5 grid grid-cols-4 gap-1 tabular-nums">
                  <ReplayStat label="时间" value={`${replayTime.toFixed(1)}s`} />
                  <ReplayStat label="高度" value={`${(-replayFrame.p[2]).toFixed(1)}m`} />
                  <ReplayStat label="水平速" value={`${replaySpeed.horizontal.toFixed(1)}`} />
                  <ReplayStat
                    label="俯仰"
                    value={`${replayAttitude.pitch.toFixed(0)}°`}
                  />
                </div>

                {/* 四路油门：与机体上的四个桨一一对应，数字按 PX4 电机顺序 */}
                <div className="mt-1.5 grid grid-cols-4 gap-1">
                  {replayFrame.m.map((command, index) => (
                    <div key={index} className="flex flex-col gap-0.5">
                      <span className="h-[3px] w-full overflow-hidden rounded-full bg-white/10">
                        <span
                          className="block h-full rounded-full bg-cyan-400/80"
                          style={{ width: `${Math.round(command * 100)}%` }}
                        />
                      </span>
                      <span className="text-center text-[9px] tabular-nums text-slate-500">
                        M{index + 1} {(command * 100).toFixed(0)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* 通道着色 + 时间刷选：航迹颜色、曲线与 3D 高亮共用一条时间轴 */}
                <div className="mt-1.5 flex items-center gap-1">
                  <span className="text-[9px] text-slate-500">着色</span>
                  {TRAIL_CHANNELS.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setTrailChannel(item.key)}
                      aria-pressed={trailChannel === item.key}
                      aria-label={`航迹按${item.label}着色`}
                      title={`按${item.label}（${item.unit}）归一化后着色`}
                      className={`rounded border px-1 py-0.5 text-[9px] transition-colors ${
                        trailChannel === item.key
                          ? 'border-accent/40 bg-accent/10 text-accent'
                          : 'border-line/70 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !brushMode;
                      setBrushMode(next);
                      if (!next) setBrush(null);
                    }}
                    aria-pressed={brushMode}
                    aria-label={brushMode ? '退出时间刷选' : '开启时间刷选'}
                    title="在电流/电压曲线上拖动，框选要细看的时间段"
                    className={`ml-auto rounded border px-1 py-0.5 text-[9px] transition-colors ${
                      brushMode
                        ? 'border-slate-300/50 bg-white/10 text-slate-100'
                        : 'border-line/70 text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    刷选
                  </button>
                </div>

                {/* 四路油耗反推的能耗曲线：跟着时间轴走，电量与电流一眼可见 */}
                {power && (
                  <ReplayPowerChart
                    estimate={power}
                    index={replayIndex}
                    onSeek={setReplayTime}
                    brush={brush}
                    brushMode={brushMode}
                    onBrush={(from, to) => setBrush({ from, to })}
                  />
                )}

                {/* 刷选结果：3D 航迹同步高亮这一段，读数与曲线窗口一致 */}
                {brush && brushWindow && (
                  <div className="mt-1 flex items-center gap-1 rounded border border-slate-400/25 bg-white/5 px-1.5 py-1 text-[9px] leading-snug tabular-nums text-slate-300">
                    <span className="min-w-0 truncate">
                      {Math.min(brush.from, brush.to).toFixed(1)}–
                      {Math.max(brush.from, brush.to).toFixed(1)}s · 峰速{' '}
                      {brushWindow.maxSpeedMs.toFixed(1)}m/s · 峰高{' '}
                      {brushWindow.maxAltitudeM.toFixed(1)}m · 油门{' '}
                      {(brushWindow.meanThrottle * 100).toFixed(0)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setBrush(null)}
                      aria-label="清除时间刷选"
                      className="ml-auto flex-none text-slate-400 transition-colors hover:text-slate-200"
                    >
                      清除
                    </button>
                  </div>
                )}
                {brushMode && !brush && (
                  <p className="mt-1 text-[9px] text-slate-500">
                    在电流/电压曲线上拖动，框选要细看的时间段。
                  </p>
                )}

                {/* 复盘摘要与告警时间轴：告警刻度可点击跳转 */}
                {review && (
                  <ReplayReview
                    review={review}
                    durationS={replay.durationS}
                    onJump={setReplayTime}
                  />
                )}

                <div className="mt-1.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setReplayPlaying((value) => !value)}
                    aria-label={replayPlaying ? '暂停回放' : '继续回放'}
                    className="inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
                  >
                    {replayPlaying ? <Pause size={10} /> : <Play size={10} />}
                    {replayPlaying ? '暂停' : '播放'}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={replay.durationS}
                    step={0.1}
                    value={replayTime}
                    aria-label="回放进度"
                    onChange={(event) => setReplayTime(Number(event.target.value))}
                    className="h-1 flex-1 accent-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={exportReport}
                    aria-label="导出飞行复盘报告"
                    title="导出一页可打印的复盘报告（指标 / 告警 / 能耗曲线）"
                    className="inline-flex flex-none items-center gap-1 rounded border border-line px-1.5 py-0.5 text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
                  >
                    <Download size={10} />
                    报告
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiagnostics((value) => !value)}
                    aria-pressed={diagnostics}
                    aria-label={diagnostics ? '关闭深度诊断' : '打开深度诊断'}
                    title="体检清单 / 振动频谱 / 事件流 / 参数 diff"
                    className={`inline-flex flex-none items-center gap-1 rounded border px-1.5 py-0.5 transition-colors ${
                      diagnostics
                        ? 'border-cyan-400/40 bg-cyan-500/10 text-cyan-300'
                        : 'border-line text-slate-300 hover:border-accent/40 hover:text-accent'
                    }`}
                  >
                    <Activity size={10} />
                    诊断
                  </button>
                </div>
                <p className="mt-1 text-[9px] leading-snug text-slate-500">
                  姿态与四路油门取自真机日志；位置等比缩小显示，高度与速度读数为真实值。
                  点击或拖动电流/电压曲线可直接定位到该时刻，刷选后 3D 航迹同步高亮。
                  电流 / 电压按四路油门与 6S 10Ah 电池模型反推，属于估算值。
                </p>
              </>
            ) : (
              <p className="mt-1.5 text-[10px] text-slate-500">
                {replayLoading ? '正在载入真机日志…' : (replayError ?? '暂无可回放日志')}
              </p>
            )}
          </div>
        )}

        {/* 深度诊断抽屉：体检清单 / 振动频谱 / 事件流 / 参数 diff */}
        {replayOn && diagnostics && replay && review && (
          <FlightDiagnostics
            replay={replay}
            review={review}
            vibration={vibration}
            events={flightEvents}
            compare={
              compareReplay && compareReview
                ? { replay: compareReplay, review: compareReview }
                : null
            }
            onJump={setReplayTime}
            onClose={() => setDiagnostics(false)}
          />
        )}

        {/* 实时孪生：后端把 twin 日志循环推到 WS，这里按帧驱动同一套机体位姿 */}
        {twinLive && (
          <div className="absolute bottom-3 left-4 w-[264px] rounded-md border border-line/80 bg-slate-950/85 p-2 text-[10px] text-slate-300 backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 font-medium text-slate-200">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    twinState === 'open'
                      ? 'bg-emerald-400 motion-safe:animate-pulse'
                      : 'bg-amber-400'
                  }`}
                />
                实时孪生数据流
              </span>
              <span className="text-[9px] text-slate-500">
                {twinState === 'open'
                  ? 'WS 已连接'
                  : twinState === 'connecting'
                    ? '连接中…'
                    : '断开重连中…'}
              </span>
            </div>

            {/* F:\jianmo 下的每一份日志都能直接切换，后端按文件名重新推流 */}
            {twinLogs.length > 0 && (
              <label className="mt-1.5 flex items-center gap-1 text-[9px] text-slate-500">
                日志
                <select
                  value={twinLog ?? twinActiveLog ?? ''}
                  onChange={(event) => setTwinLog(event.target.value || null)}
                  aria-label="选择真机日志"
                  title={twinLogDir}
                  className="min-w-0 flex-1 rounded border border-line/70 bg-slate-950/80 px-1 py-0.5 text-[10px] text-slate-200"
                >
                  {twinLogs.map((item) => (
                    <option key={item.name} value={item.name}>
                      {twinLogLabel(item)}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {twinFrame ? (
              <>
                <div className="mt-1.5 grid grid-cols-4 gap-1 tabular-nums">
                  <ReplayStat label="时间" value={`${twinFrame.t.toFixed(1)}s`} />
                  <ReplayStat label="高度" value={`${(-twinFrame.p[2]).toFixed(1)}m`} />
                  <ReplayStat
                    label="俯仰"
                    value={`${(liveAttitude?.pitch ?? 0).toFixed(0)}°`}
                  />
                  <ReplayStat label="帧号" value={`#${twinFrame.index}`} />
                </div>

                <div className="mt-1.5 grid grid-cols-4 gap-1">
                  {twinFrame.m.map((command, index) => (
                    <div key={index} className="flex flex-col gap-0.5">
                      <span className="h-[3px] w-full overflow-hidden rounded-full bg-white/10">
                        <span
                          className="block h-full rounded-full bg-emerald-400/80"
                          style={{ width: `${Math.round(command * 100)}%` }}
                        />
                      </span>
                      <span className="text-center text-[9px] tabular-nums text-slate-500">
                        M{index + 1} {(command * 100).toFixed(0)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* 实时能耗：与回放共用同一套反推模型，滚动累计最近 900 帧 */}
                {livePower && (
                  <ReplayPowerChart
                    estimate={livePower}
                    index={livePower.points.length - 1}
                  />
                )}

                <p className="mt-1 break-all text-[9px] leading-snug text-slate-500">
                  {twinFrame.source} · 后端 /api/twin/ws（aeromind.twin.pose/1）；
                  位姿等比缩小显示，油门为日志原值。
                </p>
              </>
            ) : (
              <p className="mt-1.5 text-[10px] text-slate-500">
                {twinState === 'closed' ? '后端孪生流未连接，正在重试…' : '等待后端推送孪生帧…'}
              </p>
            )}
          </div>
        )}

        {/* 回放 / 孪生时叠加 HUD：姿态、罗盘、高度带与速度条 */}
        {hud && <FlightHud {...hud} />}
      </div>

      <div className="flex flex-wrap gap-1.5 border-t border-line/70 bg-slate-950/40 px-3 py-2">
        <button
          type="button"
          onClick={() => onSelect('fc')}
          aria-pressed={overview}
          aria-label="查看机体链路总览"
          className={[
            'inline-flex items-center gap-2 rounded border px-2.5 py-1.5 text-[13px] font-medium transition-colors',
            overview
              ? 'border-accent/40 bg-accent/10 text-slate-200'
              : 'border-line text-slate-300 hover:border-accent/30 hover:text-accent',
          ].join(' ')}
        >
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-slate-400" />
          总览
        </button>
        {LEGEND.map((item) => {
          const active = selectedId === item.node || hotNodes.has(item.node);
          const health = severity[item.node];
          return (
            <button
              key={item.node}
              type="button"
              onClick={() => onSelect(item.node)}
              aria-pressed={selectedId === item.node}
              aria-label={`聚焦${item.label}链路`}
              className={[
                'inline-flex items-center gap-2 rounded border px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                health === 'danger'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  : active
                    ? 'border-accent/40 bg-accent/10 text-slate-200'
                    : 'border-line text-slate-300 hover:border-accent/30 hover:text-accent',
              ].join(' ')}
            >
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: ALERT_COLOR[health] || item.color }}
              />
              {item.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setAutoRotate((value) => !value)}
          aria-pressed={autoRotate}
          aria-label="自动旋转机体视图"
          className={[
            'ml-auto inline-flex items-center gap-2 rounded border px-2.5 py-1.5 text-[13px] font-medium transition-colors',
            autoRotate
              ? 'border-accent/40 bg-accent/10 text-accent'
              : 'border-line text-slate-300 hover:border-accent/30 hover:text-accent',
          ].join(' ')}
        >
          <RotateCw
            size={13}
            aria-hidden="true"
            className={autoRotate ? 'animate-[spin_4s_linear_infinite]' : undefined}
          />
          自动旋转
        </button>
      </div>
    </div>
  );
}
