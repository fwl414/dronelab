import { useFrame } from '@react-three/fiber';
import { Billboard, Html, RoundedBox } from '@react-three/drei';
import { useEffect, useRef, type MutableRefObject, type ReactNode } from 'react';
import {
  ExtrudeGeometry,
  Group,
  MathUtils,
  MeshStandardMaterial,
  Shape,
  type Material,
  type Mesh,
  type Object3D,
} from 'three';
import { EXPLODE_LEVEL_MAX, PART_EXPLODE_LAYER } from '../../data/labLayers';

/** 四个螺旋桨各自独立，才能做到「点哪支桨看哪支桨的知识点」 */
export type PropId = 'prop_fl' | 'prop_fr' | 'prop_bl' | 'prop_br';
export type PartId =
  | PropId
  | 'motor_01'
  | 'fc_01'
  | 'computer_01'
  | 'gps_01'
  | 'battery_01'
  | 'bay_01'
  | 'radio_01'
  | 'frame_01'
  | 'landing_01'
  | 'esc_01'
  | 'pm_01'
  | 'rx_01'
  | 'vtx_01'
  | 'gimbal_01';

/** 机架拆成子项后，同一张详情卡里可以按子项对位 */
export type FrameSubPart = 'fasteners' | 'topPlate' | 'arms' | 'bottomPlate';

/** 3D 点选附带的定位信息：清单点选不带，镜头用默认锚点 */
export interface PartSelectInfo {
  /** 点击位置（世界坐标）：单台电机、机架子件按点到的位置推近 */
  focus?: [number, number, number];
  /** 机架子项，详情卡据此高亮 */
  framePart?: FrameSubPart;
}

interface DroneModelProps {
  activePartId: string | null;
  hovered: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: PartId, info?: PartSelectInfo) => void;
  /** 当前特写点（世界坐标）：3D 点选的具体位置优先于部件默认锚点 */
  activeFocus?: [number, number, number] | null;
  /**
   * 选中突出：选中部件保持实色并显示标记，其它部件淡化。
   * 只在实验室开启；装配台与缩略图仍按原样渲染。
   */
  highlightSelection?: boolean;
  /** 拆解层位：0 为完整装配，12 为全部展开；逐层独立补间，同一层位往返取同一组变换 */
  explodeLevel?: number;
  /** 桨叶折叠：四支折叠桨沿机臂方向收拢 */
  folded?: boolean;
  /** 装配视图：只渲染清单内的部件；缺省渲染整机（实验室用） */
  visibleParts?: string[];
  /** 是否渲染可点击热点小球；烘焙卡片主图时关掉 */
  showHotspots?: boolean;
  /** 爆炸视图下的部件短名，键为部件 ID */
  labels?: Partial<Record<PartId, string>>;
  /** 是否显示爆炸视图标签（合拢时隐藏，避免遮挡整机） */
  showLabels?: boolean;
  /** 叠加在机体坐标系内的自定义内容，例如数据流走线；与模型共用同一套变换 */
  overlay?: ReactNode;
}

/** 爆炸视图动画时长（秒）：固定时长 + 缓入缓出，起止都更柔和 */
const EXPLODE_DURATION = 0.75;

/** 桨叶折叠动画时长（秒）：比爆炸视图稍长，收桨有起势和收尾 */
const FOLD_DURATION = 0.62;

/** 三次缓入缓出：起步与收尾都平滑，中段最快 */
const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/** 收桨缓动：先慢起、快摆、末端带一点回弹，像桨叶撞到铰链限位后轻轻一顿 */
const easeOutBack = (t: number): number => {
  const c1 = 1.2;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

/**
 * 每一层的分离进度：0 合拢、1 完全展开。
 * 层位一次跨多层时各层同时补间，但互不干扰；中途反向以当前位置为新起点，不会跳变。
 * 首帧按传入层位就位：从其它页面带着拆解状态回到 /lab 时不重播一遍展开动画。
 */
function useExplodeLevels(level: number): MutableRefObject<number[]> {
  const values = useRef<number[]>(
    Array.from({ length: EXPLODE_LEVEL_MAX }, (_, index) => (level > index ? 1 : 0)),
  );
  const tweens = useRef(
    values.current.map((value) => ({ from: value, to: value, elapsed: EXPLODE_DURATION })),
  );

  useFrame((_, delta) => {
    for (let index = 0; index < EXPLODE_LEVEL_MAX; index += 1) {
      const state = tweens.current[index];
      const target = level > index ? 1 : 0;
      if (target !== state.to) {
        state.from = values.current[index];
        state.to = target;
        state.elapsed = 0;
      }
      if (state.elapsed < EXPLODE_DURATION) {
        state.elapsed = Math.min(EXPLODE_DURATION, state.elapsed + delta);
        values.current[index] =
          state.from + (state.to - state.from) * easeInOutCubic(state.elapsed / EXPLODE_DURATION);
      } else if (values.current[index] !== state.to) {
        values.current[index] = state.to;
      }
    }
  });

  return values;
}

/** 桨叶折叠进度：0 展开、1 完全收拢，同样用固定时长补间 */
function useFoldProgress(folded: boolean): MutableRefObject<number> {
  // 同理：带折叠状态进入时首帧就收拢到位
  const value = useRef(folded ? 1 : 0);
  const tween = useRef({ from: value.current, to: value.current, elapsed: FOLD_DURATION });
  const lastTarget = useRef(folded ? 1 : 0);

  useFrame((_, delta) => {
    const state = tween.current;
    const target = folded ? 1 : 0;
    if (target !== lastTarget.current) {
      lastTarget.current = target;
      state.from = value.current;
      state.to = target;
      state.elapsed = 0;
    }
    if (state.elapsed < FOLD_DURATION) {
      state.elapsed = Math.min(FOLD_DURATION, state.elapsed + delta);
      value.current = state.from + (state.to - state.from) * easeOutBack(state.elapsed / FOLD_DURATION);
    } else if (value.current !== state.to) {
      value.current = state.to;
    }
  });

  return value;
}

/** 把一个部件包进可偏移的组，偏移量按它所属层的分离进度线性放大 */
function ExplodeGroup({
  layer,
  offset,
  progress,
  children,
}: {
  /** 所属装配层：1–12 */
  layer: number;
  offset: [number, number, number];
  progress: MutableRefObject<number[]>;
  children: ReactNode;
}) {
  const ref = useRef<Group>(null);
  useFrame(() => {
    const group = ref.current;
    if (!group) return;
    const p = progress.current[layer - 1] ?? 0;
    group.position.set(offset[0] * p, offset[1] * p, offset[2] * p);
  });
  return <group ref={ref}>{children}</group>;
}

/**
 * 拆解按 12 层装配顺序从上往下打开：GPS → 辅助航电 → 飞控 → 上板紧固 → 上中心板 →
 * 四桨 → 电机 → 机臂 → 动力分路 → 下中心板 → 电池仓 → 起落架。
 * 机架的子装配在第 4、5、8、10 层分别拆开；桨与电机再沿机臂方向外张，
 * 展开后是一个规整的装配阵列，而不是各自乱飞的散点。
 * 标签与部件共用同一份偏移与层进度，才能在逐层展开中始终贴着部件走。
 */
export const EXPLODE_OFFSETS: Partial<Record<PartId, [number, number, number]>> = {
  // 第 1 层：GPS 与桅杆抬到最高
  gps_01: [0, 0.95, 0],
  // 第 2 层：机载计算机
  computer_01: [0, 0.72, 0.02],
  // 第 3 层：飞控与尾部接收机
  fc_01: [0, 0.52, 0.2],
  rx_01: [0, 0.52, -0.58],
  // 第 6 层：四支桨抬到桨盘上方
  prop_fr: [0.24, 0.86, 0.24],
  prop_fl: [-0.24, 0.86, 0.24],
  prop_br: [0.24, 0.86, -0.24],
  prop_bl: [-0.24, 0.86, -0.24],
  // 第 7 层：电机比桨低一档，停在电机座上方
  motor_01: [0.24, 0.48, 0.24],
  // 第 9 层：机腹动力分路与链路模块
  pm_01: [-0.6, 0.24, 0.16],
  esc_01: [0.6, -0.3, 0.34],
  vtx_01: [0.72, -0.26, -0.32],
  radio_01: [-0.66, -0.26, -0.28],
  // 第 11 层：电池仓下沉，电池沿仓口向前抽出
  bay_01: [0, -0.36, 0],
  battery_01: [0, -0.58, 0.45],
  // 第 10 层：云台随下中心板一起下沉
  gimbal_01: [0, -0.34, 0.3],
  // 第 12 层：起落架沉到最低
  landing_01: [0, -0.82, 0],
};

/** 爆炸视图的部件名标签：跟着所属部件一起沿该层分离方向移动 */
function ExplodeLabel({
  text,
  position,
  offset,
  layer,
  progress,
}: {
  text: string;
  position: [number, number, number];
  offset: [number, number, number];
  layer: number;
  progress: MutableRefObject<number[]>;
}) {
  const ref = useRef<Group>(null);

  useFrame(() => {
    const group = ref.current;
    if (!group) return;
    const p = progress.current[layer - 1] ?? 0;
    group.position.set(
      position[0] + offset[0] * p,
      position[1] + offset[1] * p,
      position[2] + offset[2] * p,
    );
  });

  return (
    <group ref={ref}>
      <Html center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
        <div className="lab-label hidden whitespace-nowrap rounded-md border border-blue-400/50 bg-white/95 px-2 py-1 text-[11px] font-medium leading-none text-slate-700 shadow-[0_8px_20px_-14px_rgba(15,23,42,0.55)] sm:block">
          {text}
        </div>
      </Html>
    </group>
  );
}

/** 把一个部件包成可独立选中的组：点击 / 悬停都按自己的 ID 上报 */
function SelectableGroup({
  id,
  onSelect,
  onHover,
  framePart,
  children,
}: {
  id: PartId;
  onSelect: (id: PartId, info?: PartSelectInfo) => void;
  onHover: (id: string | null) => void;
  /** 机架子项：点哪块都算选中机架，但详情卡与镜头按这块对位 */
  framePart?: FrameSubPart;
  children: ReactNode;
}) {
  return (
    <group
      // 供选中淡化遍历归属：同一个部件可以有多个子组（机架）
      userData={{ partId: id }}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(id, {
          focus: event.point.toArray() as [number, number, number],
          framePart,
        });
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        onHover(id);
      }}
      onPointerOut={() => onHover(null)}
    >
      {children}
    </group>
  );
}

/**
 * 材质按实机构件分组：碳纤维板 / 碳管、铝合金、镀锌螺栓、铜绕组、
 * 外转子钟壳、锂电外皮、PCB、镜头玻璃与指示灯。
 *
 * 配色约定：同一个大类里各部件也各有主色，保证 3D 总装图和卡片主图上
 * 一眼能认出「这是哪个部件」——
 * 结构件＝蓝灰，动力件＝青铜 / 琥珀，航电＝青，链路＝紫 / 品红 / 蓝，电源＝绿。
 */
const MATERIALS = {
  /** 碳纤维复合板：结构件统一用偏冷的蓝灰，和电子件彻底拉开 */
  plate: new MeshStandardMaterial({ color: '#2a3644', metalness: 0.4, roughness: 0.4 }),
  /** 碳纤维机臂：比板材再亮一档，机臂轮廓在深色背景上更清楚 */
  carbon: new MeshStandardMaterial({ color: '#3c4e62', metalness: 0.45, roughness: 0.32 }),
  /** 铝合金机加工件（飞控外壳、电机座） */
  alloy: new MeshStandardMaterial({ color: '#98a4b4', metalness: 0.9, roughness: 0.26 }),
  /** 镀锌螺栓与铜柱 */
  steel: new MeshStandardMaterial({ color: '#c3cbd6', metalness: 0.95, roughness: 0.18 }),
  /** 电机铜绕组 */
  copper: new MeshStandardMaterial({ color: '#d97706', metalness: 0.8, roughness: 0.34 }),
  /** 电机外转子钟壳：青铜色，动力系统的暖色让电机一眼可辨 */
  bell: new MeshStandardMaterial({ color: '#8a5a2e', metalness: 0.88, roughness: 0.3 }),
  /** 钟壳散热槽 / 深色塑料件 */
  dark: new MeshStandardMaterial({ color: '#111827', metalness: 0.1, roughness: 0.68 }),
  /** 桨叶：深古铜，和蓝灰机臂分开，避免整机一片黑 */
  prop: new MeshStandardMaterial({ color: '#3a2f24', metalness: 0.42, roughness: 0.38 }),
  /** 顺时针桨略浅，便于肉眼区分旋向 */
  propCw: new MeshStandardMaterial({ color: '#4a3c2d', metalness: 0.4, roughness: 0.35 }),
  /** 锂电外皮：电源系统的深绿，和机架蓝灰形成冷暖对比 */
  battery: new MeshStandardMaterial({ color: '#1c3a2a', metalness: 0.08, roughness: 0.62 }),
  /** 电池标签与警示条 */
  label: new MeshStandardMaterial({ color: '#f97316', metalness: 0.1, roughness: 0.55 }),
  /** PCB 阻焊绿 */
  pcb: new MeshStandardMaterial({ color: '#14532d', metalness: 0.2, roughness: 0.55 }),
  /** 镜头玻璃 */
  glass: new MeshStandardMaterial({ color: '#0b1220', metalness: 0.85, roughness: 0.08 }),
  /** 橡胶：脚垫、减震棉 */
  rubber: new MeshStandardMaterial({ color: '#0b0f14', metalness: 0, roughness: 0.9 }),
  /** 白色贴纸 / 标签 */
  paper: new MeshStandardMaterial({ color: '#d7dee8', metalness: 0.05, roughness: 0.75 }),
  /** 黑色 CNC 件：电机座、机臂折叠夹块，哑光阳极氧化质感 */
  cnc: new MeshStandardMaterial({ color: '#242a33', metalness: 0.68, roughness: 0.36 }),
  /** 电池仓围框：比机架浅一档的钢蓝，同为结构件也能分得开 */
  baySteel: new MeshStandardMaterial({ color: '#4b5c70', metalness: 0.55, roughness: 0.42 }),
  /** 飞控壳体：深青，航电系统的青色调从飞控开始 */
  fcShell: new MeshStandardMaterial({ color: '#17313a', metalness: 0.5, roughness: 0.4 }),
  /** 飞控顶面板：更亮一点的青，壳体不再是一块黑 */
  fcPanel: new MeshStandardMaterial({ color: '#0e4a56', metalness: 0.45, roughness: 0.42 }),
  /** 数传电台：紫，链路系统里的第一个色块 */
  linkViolet: new MeshStandardMaterial({ color: '#6d28d9', metalness: 0.35, roughness: 0.48 }),
  /** 遥控接收机：品红，和数传、图传区分 */
  linkMagenta: new MeshStandardMaterial({ color: '#a21caf', metalness: 0.32, roughness: 0.5 }),
  /** 图传：蓝，链路系统里偏冷的一件 */
  linkSky: new MeshStandardMaterial({ color: '#2563eb', metalness: 0.35, roughness: 0.48 }),
  /** 红色飞控外壳：N3 系列整机最醒目的色块 */
  fcRed: new MeshStandardMaterial({ color: '#b91c1c', metalness: 0.5, roughness: 0.34 }),
  /** 飞控顶面深色面板 */
  fcTop: new MeshStandardMaterial({ color: '#27272a', metalness: 0.4, roughness: 0.45 }),
  /** 浅灰色 GPS 圆盘外壳：NEO 一类的整体注塑件，实机上是很浅的灰白 */
  gpsGrey: new MeshStandardMaterial({ color: '#d4dae2', metalness: 0.28, roughness: 0.52 }),
  /** 起落架泡棉：白色主体 */
  foam: new MeshStandardMaterial({ color: '#e6eaf0', metalness: 0, roughness: 0.88 }),
  /** 起落架红色条纹 */
  stripe: new MeshStandardMaterial({ color: '#dc2626', metalness: 0.05, roughness: 0.78 }),
  /** XT90 电源插头：黄色外壳 */
  xt90: new MeshStandardMaterial({ color: '#facc15', metalness: 0.1, roughness: 0.5 }),
  /** 机上线束：红 / 黑 */
  wireRed: new MeshStandardMaterial({ color: '#dc2626', metalness: 0.12, roughness: 0.62 }),
  wireBlack: new MeshStandardMaterial({ color: '#0b0d10', metalness: 0.1, roughness: 0.72 }),
  /** 散热齿铝块（电调）：黄铜色，动力系统的暖色延伸到机腹 */
  heatsink: new MeshStandardMaterial({ color: '#b08d57', metalness: 0.8, roughness: 0.32 }),
  /** 红色机载计算机正面的 USB-A 接口：深蓝黑色塑料口 */
  usbBlue: new MeshStandardMaterial({ color: '#1e3a8a', metalness: 0.25, roughness: 0.45 }),
  /** 机身侧的彩色信号线：绿 / 黄 / 橙，对照实机那一小把彩线 */
  wireGreen: new MeshStandardMaterial({ color: '#22c55e', metalness: 0.1, roughness: 0.6 }),
  wireYellow: new MeshStandardMaterial({ color: '#eab308', metalness: 0.1, roughness: 0.6 }),
  wireOrange: new MeshStandardMaterial({ color: '#f97316', metalness: 0.1, roughness: 0.6 }),
  ledCyan: new MeshStandardMaterial({
    color: '#22d3ee',
    emissive: '#06b6d4',
    emissiveIntensity: 1.5,
    roughness: 0.4,
  }),
  ledRed: new MeshStandardMaterial({
    color: '#fb7185',
    emissive: '#e11d48',
    emissiveIntensity: 1.5,
    roughness: 0.4,
  }),
  ledGreen: new MeshStandardMaterial({
    color: '#4ade80',
    emissive: '#16a34a',
    emissiveIntensity: 1.5,
    roughness: 0.4,
  }),
};

/**
 * 两叶桨叶：在展向平面上做一条带收窄和圆头的轮廓，挤出厚度后逐段扭转，
 * 形成真实的桨距角，比一块斜放的平板更接近实机。
 */
function createBladeGeometry(radius: number): ExtrudeGeometry {
  const hub = 0.052;
  const shape = new Shape();
  shape.moveTo(hub, -0.02);
  shape.bezierCurveTo(0.2, -0.062, 0.42, -0.056, radius - 0.04, -0.03);
  shape.quadraticCurveTo(radius, 0, radius - 0.04, 0.028);
  shape.bezierCurveTo(0.42, 0.058, 0.2, 0.064, hub, 0.022);
  shape.lineTo(hub, -0.02);

  const geometry = new ExtrudeGeometry(shape, {
    depth: 0.011,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geometry.translate(0, 0, -0.0055);

  // 沿展向逐渐加大桨距角，桨根平缓、桨尖接近 30°
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const twist = MathUtils.degToRad(6 + 24 * ((x - hub) / (radius - hub)));
    const y = position.getY(i);
    const z = position.getZ(i);
    position.setY(i, y * Math.cos(twist) - z * Math.sin(twist));
    position.setZ(i, y * Math.sin(twist) + z * Math.cos(twist));
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  // 桨盘转到水平面：展向 x、弦向 z、厚度 y
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

const BLADE_GEOMETRY = createBladeGeometry(0.68);

/** 六角螺栓：机架与电机座上的紧固件，数量多但每个只有 12 个三角面 */
function Bolt({
  position,
  size = 0.017,
  rotation,
}: {
  position: [number, number, number];
  size?: number;
  rotation?: [number, number, number];
}) {
  return (
    <mesh position={position} rotation={rotation} material={MATERIALS.steel}>
      <cylinderGeometry args={[size, size, 0.012, 6]} />
    </mesh>
  );
}

/** 机身坐标系：x 正为右、z 正为前，前右/前左/后右/后左四支桨互为对角 */
interface RotorSpec {
  propId: PropId;
  position: [number, number, number];
  /** PX4 Quad-X：前右、后左为逆时针，前左、后右为顺时针 */
  clockwise: boolean;
}

const ROTORS: RotorSpec[] = [
  { propId: 'prop_fr', position: [1.32, 0.3, 1.32], clockwise: false },
  { propId: 'prop_fl', position: [-1.32, 0.3, 1.32], clockwise: true },
  { propId: 'prop_br', position: [1.32, 0.3, -1.32], clockwise: true },
  { propId: 'prop_bl', position: [-1.32, 0.3, -1.32], clockwise: false },
];

/** 机臂：碳纤维圆管，根部带两片折叠快拆夹块，是实机最显眼的特征之一 */
function Arm({ position }: { position: [number, number, number] }) {
  const [x, , z] = position;
  const reach = Math.hypot(x, z);
  const inner = 0.3;
  const length = reach - inner;
  const centerDistance = (reach + inner) / 2;
  return (
    <group
      position={[(x / reach) * centerDistance, 0.21, (z / reach) * centerDistance]}
      rotation={[0, Math.atan2(-z, x), 0]}
    >
      <mesh material={MATERIALS.carbon} rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow>
        <cylinderGeometry args={[0.042, 0.038, length, 18]} />
      </mesh>
      {/* 折叠快拆夹块 */}
      <mesh position={[-length / 2 + 0.06, 0, 0]} material={MATERIALS.cnc} castShadow>
        <boxGeometry args={[0.115, 0.12, 0.12]} />
      </mesh>
      <mesh position={[-length / 2 + 0.06, 0.068, 0]} material={MATERIALS.steel}>
        <cylinderGeometry args={[0.013, 0.013, 0.022, 10]} />
      </mesh>
      <Bolt position={[-length / 2 + 0.06, 0, 0.062]} size={0.01} rotation={[Math.PI / 2, 0, 0]} />
      {/* 末端封头，避免圆管看起来像被切断 */}
      <mesh position={[length / 2 - 0.012, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={MATERIALS.dark} castShadow>
        <cylinderGeometry args={[0.042, 0.042, 0.026, 18]} />
      </mesh>
    </group>
  );
}

/** 电机座：黑色 CNC 镂空板 + 减重槽 + 四颗螺栓，把电机压在机臂末端 */
function MotorMount({ position }: { position: [number, number, number] }) {
  const [x, , z] = position;
  const yaw = Math.atan2(-z, x);
  return (
    <group position={[x, 0.228, z]} rotation={[0, yaw, 0]}>
      <RoundedBox
        args={[0.24, 0.016, 0.17]}
        radius={0.02}
        smoothness={2}
        material={MATERIALS.cnc}
        castShadow
        receiveShadow
      />
      {/* 中间镂空：用更深的薄板做视觉凹陷，替代布尔切孔 */}
      <mesh position={[0, 0.011, 0]} material={MATERIALS.dark}>
        <cylinderGeometry args={[0.055, 0.055, 0.006, 20]} />
      </mesh>
      {/* 两侧减重槽 */}
      {[-0.06, 0.06].map((bz, index) => (
        <mesh key={`slot-${index}`} position={[0, 0.01, bz]} material={MATERIALS.dark}>
          <boxGeometry args={[0.15, 0.005, 0.024]} />
        </mesh>
      ))}
      {[
        [0.088, 0.062],
        [0.088, -0.062],
        [-0.088, 0.062],
        [-0.088, -0.062],
      ].map(([bx, bz], index) => (
        <Bolt key={`bolt-${index}`} position={[bx, 0.014, bz]} size={0.011} />
      ))}
    </group>
  );
}

/** 臂端黑色支架：包住碳管末端并向下延伸成起落支架，侧面与底面开减重孔 */
function ArmEndBracket({ position }: { position: [number, number, number] }) {
  const [x, , z] = position;
  const yaw = Math.atan2(-z, x);
  return (
    <group position={[x * 0.94, 0.12, z * 0.94]} rotation={[0, yaw, 0]}>
      <mesh position={[0, 0.088, 0]} material={MATERIALS.cnc} castShadow>
        <boxGeometry args={[0.13, 0.03, 0.2]} />
      </mesh>
      {[0.082, -0.082].map((bz, index) => (
        <mesh key={`side-${index}`} position={[0, -0.012, bz]} material={MATERIALS.cnc} castShadow>
          <boxGeometry args={[0.13, 0.17, 0.018]} />
        </mesh>
      ))}
      <mesh position={[0, -0.096, 0]} material={MATERIALS.cnc} castShadow>
        <boxGeometry args={[0.13, 0.016, 0.2]} />
      </mesh>
      {/* 侧面减重孔：实机臂端支架上是三个圆孔，比方槽更接近 */}
      {[0.082, -0.082].map((bz, i) =>
        [0.042, 0, -0.042].map((bx, j) => (
          <mesh
            key={`hole-${i}-${j}`}
            position={[bx, -0.018, bz * 1.06]}
            rotation={[Math.PI / 2, 0, 0]}
            material={MATERIALS.dark}
          >
            <cylinderGeometry args={[0.021, 0.021, 0.01, 16]} />
          </mesh>
        )),
      )}
    </group>
  );
}

/** 外转子无刷电机：定子底座、铜绕组、带散热槽的钟壳、桨轴与锁紧螺母 */
function Motor({
  active,
  onSelect,
  onHover,
}: {
  active: boolean;
  onSelect: (id: PartId, info?: PartSelectInfo) => void;
  onHover: (id: string | null) => void;
}) {
  return (
    <group
      // 淡化遍历按电机归属：四台电机共用 motor_01
      userData={{ partId: 'motor_01' }}
      onClick={(event) => {
        event.stopPropagation();
        // 点哪台电机就对准哪台：用点击点而非电机组的固定锚点
        onSelect('motor_01', {
          focus: event.point.toArray() as [number, number, number],
        });
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        onHover('motor_01');
      }}
      onPointerOut={() => onHover(null)}
    >
      {/* 定子底座 */}
      <mesh position={[0, -0.13, 0]} material={MATERIALS.cnc} castShadow receiveShadow>
        <cylinderGeometry args={[0.155, 0.17, 0.05, 28]} />
      </mesh>
      {/* 铜绕组：大直径电机露出的一圈铜色 */}
      <mesh position={[0, -0.08, 0]} rotation={[Math.PI / 2, 0, 0]} material={MATERIALS.copper}>
        <torusGeometry args={[0.138, 0.022, 8, 30]} />
      </mesh>
      {/* 外转子钟壳：U8 级大直径钟壳，侧面带一圈散热筋 */}
      <mesh position={[0, 0.015, 0]} material={MATERIALS.bell} castShadow>
        <cylinderGeometry args={[0.172, 0.158, 0.15, 34]} />
      </mesh>
      <mesh position={[0, 0.095, 0]} material={MATERIALS.bell}>
        <cylinderGeometry args={[0.172, 0.172, 0.022, 34]} />
      </mesh>
      {/* 钟壳顶盖开口：实机从上方能直接看到铜绕组 */}
      <mesh position={[0, 0.108, 0]} rotation={[Math.PI / 2, 0, 0]} material={MATERIALS.copper}>
        <torusGeometry args={[0.104, 0.018, 8, 28]} />
      </mesh>
      <mesh position={[0, 0.114, 0]} material={MATERIALS.steel}>
        <cylinderGeometry args={[0.055, 0.055, 0.014, 20]} />
      </mesh>
      {/* 钟壳散热槽：一圈深色细条，远看就是电机特有的「筋」 */}
      {Array.from({ length: 12 }, (_, index) => {
        const angle = (index / 12) * Math.PI * 2;
        return (
          <mesh
            key={`vent-${index}`}
            position={[Math.cos(angle) * 0.168, 0.01, Math.sin(angle) * 0.168]}
            rotation={[0, -angle, 0]}
            material={MATERIALS.dark}
          >
            <boxGeometry args={[0.012, 0.09, 0.036]} />
          </mesh>
        );
      })}
      {/* 桨轴与锁紧螺母 */}
      <mesh position={[0, 0.145, 0]} material={MATERIALS.steel}>
        <cylinderGeometry args={[0.02, 0.02, 0.08, 12]} />
      </mesh>
      <mesh position={[0, 0.185, 0]} material={MATERIALS.alloy}>
        <cylinderGeometry args={[0.032, 0.032, 0.024, 6]} />
      </mesh>

      {/* 选中电机时在钟壳上打一个高亮环 */}
      {active && (
        <mesh position={[0, 0.02, 0]} rotation={[Math.PI / 2, 0, 0]} material={MATERIALS.ledCyan}>
          <torusGeometry args={[0.185, 0.009, 8, 30]} />
        </mesh>
      )}
    </group>
  );
}

/** 单片折叠桨叶：绕桨毂上的铰链销摆动，收拢时两片桨叶并到机臂同一侧 */
function Blade({
  spin,
  sign,
  clockwise,
  fold,
}: {
  spin: number;
  /** 折叠方向：两片桨叶取相反符号，最终才会并到同一侧 */
  sign: 1 | -1;
  clockwise: boolean;
  fold: MutableRefObject<number>;
}) {
  const ref = useRef<Group>(null);

  useFrame(() => {
    if (ref.current) ref.current.rotation.y = sign * (Math.PI / 2 - 0.05) * fold.current;
  });

  return (
    <group rotation={[0, spin, 0]}>
      {/* 铰链销：固定在桨毂上，桨叶绕它摆动 */}
      <mesh position={[0.055, 0, 0]} material={MATERIALS.steel}>
        <cylinderGeometry args={[0.008, 0.008, 0.032, 10]} />
      </mesh>
      {/* 桨根向回偏移，使桨叶绕铰链销而不是桨毂中心转动 */}
      <group position={[0.055, 0, 0]}>
        <group ref={ref}>
          <mesh
            geometry={BLADE_GEOMETRY}
            position={[-0.055, 0, 0]}
            material={clockwise ? MATERIALS.propCw : MATERIALS.prop}
            castShadow
          />
        </group>
      </group>
    </group>
  );
}

/** 单支桨：两片带桨距角的桨叶、桨毂与锁紧螺母，整体可点选 */
function Prop({
  propId,
  clockwise,
  active,
  fold,
  foldYaw,
  onSelect,
  onHover,
}: {
  propId: PropId;
  clockwise: boolean;
  active: boolean;
  /** 折叠进度：0 展开、1 收拢 */
  fold: MutableRefObject<number>;
  /** 桨毂朝向：让收拢后的桨叶沿机臂贴住 */
  foldYaw: number;
  onSelect: (id: PartId, info?: PartSelectInfo) => void;
  onHover: (id: string | null) => void;
}) {
  return (
    <group
      userData={{ partId: propId }}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(propId);
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        onHover(propId);
      }}
      onPointerOut={() => onHover(null)}
    >
      {/* 桨毂朝向机臂，两片桨叶各自绕铰链销摆动 */}
      <group rotation={[0, foldYaw, 0]}>
        <Blade spin={0} sign={1} clockwise={clockwise} fold={fold} />
        <Blade spin={Math.PI} sign={-1} clockwise={clockwise} fold={fold} />
      </group>
      {/* 桨毂与锁紧螺母 */}
      <mesh position={[0, 0, 0]} material={MATERIALS.cnc} castShadow>
        <cylinderGeometry args={[0.072, 0.078, 0.04, 22]} />
      </mesh>
      <mesh position={[0, 0.032, 0]} material={MATERIALS.alloy}>
        <cylinderGeometry args={[0.038, 0.038, 0.02, 6]} />
      </mesh>

      {active && (
        <mesh position={[0, 0.034, 0]} rotation={[Math.PI / 2, 0, 0]} material={MATERIALS.ledCyan}>
          <torusGeometry args={[0.085, 0.006, 8, 24]} />
        </mesh>
      )}
    </group>
  );
}

/** 单个电机 + 桨叶的组合：桨在电机上方，两者各自独立点选，爆炸时各自升到自己的层 */
function Rotor({
  spec,
  activePartId,
  hovered,
  fold,
  progress,
  onSelect,
  onHover,
  showMotor = true,
  showProp = true,
}: {
  spec: RotorSpec;
  activePartId: string | null;
  hovered: string | null;
  fold: MutableRefObject<number>;
  /** 各层分离进度：电机与桨分别属于第 7、6 层 */
  progress: MutableRefObject<number[]>;
  onSelect: (id: PartId) => void;
  onHover: (id: string | null) => void;
  /** 装配视图：电机与桨各自独立安装 */
  showMotor?: boolean;
  showProp?: boolean;
}) {
  const { propId, position, clockwise } = spec;
  // 收拢后桨叶沿机臂方向，机臂所在的方位角由电机坐标决定
  const foldYaw = Math.atan2(position[0], position[2]);
  // 桨与电机沿机臂向外张同一段距离，四个方向只需正负号
  const outward: [number, number] = [position[0] * 0.18, position[2] * 0.18];
  return (
    <group position={position}>
      {showMotor && (
        <ExplodeGroup layer={7} progress={progress} offset={[outward[0], 0.48, outward[1]]}>
          <Motor
            active={activePartId === 'motor_01' || hovered === 'motor_01'}
            onSelect={onSelect}
            onHover={onHover}
          />
        </ExplodeGroup>
      )}
      {showProp && (
        <ExplodeGroup layer={6} progress={progress} offset={[outward[0], 0.86, outward[1]]}>
          <group position={[0, 0.2, 0]}>
            <Prop
              propId={propId}
              clockwise={clockwise}
              active={activePartId === propId || hovered === propId}
              fold={fold}
              foldYaw={foldYaw}
              onSelect={onSelect}
              onHover={onHover}
            />
          </group>
        </ExplodeGroup>
      )}
    </group>
  );
}

/** 单条机臂线束：红黑电源线沿机臂走线，用扎带固定，实机上前很显眼 */
function ArmWiring({ rotor }: { rotor: RotorSpec }) {
  const [x, , z] = rotor.position;
  const reach = Math.hypot(x, z);
  const length = reach - 0.34;
  const distance = (reach + 0.34) / 2;
  return (
    <group
      position={[(x / reach) * distance, 0.252, (z / reach) * distance]}
      rotation={[0, Math.atan2(-z, x), 0]}
    >
      <mesh material={MATERIALS.wireBlack}>
        <boxGeometry args={[length, 0.013, 0.013]} />
      </mesh>
      <mesh position={[0, 0.015, 0]} material={MATERIALS.wireRed}>
        <boxGeometry args={[length, 0.011, 0.011]} />
      </mesh>
      {/* 扎带 */}
      {[0.16, -0.14].map((offset, tieIndex) => (
        <mesh key={`tie-${tieIndex}`} position={[offset, 0.008, 0]} material={MATERIALS.dark}>
          <boxGeometry args={[0.014, 0.032, 0.082]} />
        </mesh>
      ))}
    </group>
  );
}

/** 机身线束：顶部红色模块周围的白色电缆与左侧一小把彩色信号线 */
function FrameHarness() {
  return (
    <group>
      {/* 机身白色粗线束：绕顶部红色模块的半圈电缆，实机顶部最显眼的一团线 */}
      <mesh position={[0, 0.68, 0.1]} rotation={[Math.PI / 2, 0, 0.35]} material={MATERIALS.paper}>
        <torusGeometry args={[0.26, 0.015, 6, 30, Math.PI * 1.25]} />
      </mesh>
      <mesh position={[0, 0.61, 0.1]} rotation={[Math.PI / 2, 0, -0.5]} material={MATERIALS.paper}>
        <torusGeometry args={[0.24, 0.012, 6, 30, Math.PI * 1.1]} />
      </mesh>

      {/* 从模块两侧引下的白色电缆：把架高后的红色模块与机身之间连起来 */}
      <mesh position={[0.16, 0.59, 0.15]} rotation={[0.2, 0, -0.5]} material={MATERIALS.paper}>
        <torusGeometry args={[0.085, 0.009, 6, 22, Math.PI * 1.3]} />
      </mesh>
      <mesh position={[-0.16, 0.59, -0.12]} rotation={[0.2, 0, 0.5]} material={MATERIALS.paper}>
        <torusGeometry args={[0.085, 0.009, 6, 22, Math.PI * 1.3]} />
      </mesh>
      {/* 右侧黑色线束，对照实机上那根粗黑线 */}
      <mesh position={[0.21, 0.49, 0.06]} rotation={[Math.PI / 2, 0, 0.25]} material={MATERIALS.wireBlack}>
        <torusGeometry args={[0.14, 0.008, 6, 24, Math.PI * 0.9]} />
      </mesh>

      {/* 机身左侧的彩色信号线：绿 / 黄 / 橙，对照实机那一小把彩线 */}
      {[
        { position: [-0.235, 0.5, 0.12], rotation: [0.3, 0, 0.4], material: MATERIALS.wireGreen },
        { position: [-0.25, 0.53, 0.02], rotation: [0.2, 0, 0.25], material: MATERIALS.wireYellow },
        { position: [-0.235, 0.56, -0.08], rotation: [0.1, 0, 0.35], material: MATERIALS.wireOrange },
        { position: [-0.215, 0.47, -0.16], rotation: [0.35, 0, 0.2], material: MATERIALS.wireRed },
      ].map(({ position, rotation, material }, index) => (
        <mesh
          key={`signal-${index}`}
          position={position as [number, number, number]}
          rotation={rotation as [number, number, number]}
          material={material}
        >
          <cylinderGeometry args={[0.006, 0.006, 0.19, 6]} />
        </mesh>
      ))}
    </group>
  );
}

/** 上中心板：飞控与电池安装面，中间做一块深色减重凹陷（第 5 层） */
function FrameTopPlate() {
  return (
    <group>
      <RoundedBox
        args={[0.78, 0.026, 0.62]}
        radius={0.09}
        smoothness={3}
        position={[0, 0.41, 0.02]}
        material={MATERIALS.plate}
        castShadow
        receiveShadow
      />
      {/* 中间镂空：用一块更深的薄板做视觉凹陷，替代布尔切孔 */}
      <RoundedBox
        args={[0.44, 0.004, 0.3]}
        radius={0.06}
        smoothness={2}
        position={[0, 0.424, 0.02]}
        material={MATERIALS.dark}
      />
    </group>
  );
}

/** 上板紧固与支撑：四根铝柱、上下螺栓与板面螺栓（第 4 层） */
function FrameFasteners() {
  const pillars: [number, number][] = [
    [0.3, 0.24],
    [-0.3, 0.24],
    [0.3, -0.24],
    [-0.3, -0.24],
  ];

  return (
    <group>
      {pillars.map(([x, z], index) => (
        <group key={`pillar-${index}`}>
          <mesh position={[x, 0.31, z]} material={MATERIALS.steel}>
            <cylinderGeometry args={[0.017, 0.017, 0.19, 12]} />
          </mesh>
          <Bolt position={[x, 0.428, z]} size={0.014} />
          <Bolt position={[x, 0.196, z]} size={0.014} />
        </group>
      ))}

      {/* 上下板外侧的紧固螺栓 */}
      {[
        [0.31, 0.22],
        [-0.31, 0.22],
        [0.31, -0.2],
        [-0.31, -0.2],
      ].map(([x, z], index) => (
        <Bolt key={`plate-bolt-${index}`} position={[x, 0.426, z]} size={0.012} />
      ))}
    </group>
  );
}

/** 单条机臂总成：碳管、快拆夹块、电机座、臂端支架、航灯与线束（第 8 层） */
function FrameArm({ rotor }: { rotor: RotorSpec }) {
  return (
    <group>
      <Arm position={rotor.position} />
      <MotorMount position={rotor.position} />
      <ArmEndBracket position={rotor.position} />
      <ArmWiring rotor={rotor} />
      {/* 机臂末端航灯：前绿后红，与真机一致 */}
      <mesh
        position={[rotor.position[0] * 0.94, 0.262, rotor.position[2] * 0.94]}
        material={rotor.position[2] > 0 ? MATERIALS.ledGreen : MATERIALS.ledRed}
      >
        <sphereGeometry args={[0.014, 10, 10]} />
      </mesh>
    </group>
  );
}

/** 下中心板：机臂与起落架安装面（第 10 层） */
function FrameBottomPlate() {
  return (
    <RoundedBox
      args={[0.72, 0.02, 0.56]}
      radius={0.075}
      smoothness={3}
      position={[0, 0.21, 0.02]}
      material={MATERIALS.plate}
      castShadow
      receiveShadow
    />
  );
}

/** 飞控：黑色 Cube 风格立方体，四面成排接口、侧面 USB，顶面压着状态灯 */
function FlightController() {
  return (
    <group position={[0, 0.5, 0.14]}>
      {/* 减震棉 */}
      {[
        [0.1, 0.075],
        [0.1, -0.075],
        [-0.1, 0.075],
        [-0.1, -0.075],
      ].map(([x, z], index) => (
        <mesh key={`foam-${index}`} position={[x, -0.088, z]} material={MATERIALS.rubber}>
          <cylinderGeometry args={[0.022, 0.022, 0.03, 10]} />
        </mesh>
      ))}
      {/* 深青色立方壳体：航电系统的主色 */}
      <RoundedBox
        args={[0.21, 0.155, 0.19]}
        radius={0.012}
        smoothness={3}
        material={MATERIALS.fcShell}
        castShadow
      />
      {/* 顶面青色面板 */}
      <mesh position={[0, 0.078, 0]} material={MATERIALS.fcPanel}>
        <boxGeometry args={[0.17, 0.004, 0.15]} />
      </mesh>
      {/* 四面成排接口：每面 3 个接头，是 Cube 飞控最典型的特征 */}
      {[
        [0, 0.104, 0, 0],
        [0, -0.104, 0, 0],
        [0.107, 0, 0, Math.PI / 2],
        [-0.107, 0, 0, Math.PI / 2],
      ].map(([px, pz, , ry], index) => (
        <group key={`side-${index}`} position={[px, 0.005, pz]} rotation={[0, ry, 0]}>
          {[-0.06, 0, 0.06].map((offset, slot) => (
            <mesh key={`port-${slot}`} position={[offset, 0, 0]} material={MATERIALS.dark}>
              <boxGeometry args={[0.042, 0.03, 0.012]} />
            </mesh>
          ))}
        </group>
      ))}
      {/* 侧面 USB */}
      <mesh position={[0.107, -0.045, 0.055]} rotation={[0, Math.PI / 2, 0]} material={MATERIALS.steel}>
        <boxGeometry args={[0.022, 0.014, 0.02]} />
      </mesh>
      {/* 状态灯与安全开关 */}
      <mesh position={[0.03, 0.08, -0.03]} material={MATERIALS.ledGreen}>
        <boxGeometry args={[0.03, 0.004, 0.012]} />
      </mesh>
      <mesh position={[0.03, 0.08, -0.05]} material={MATERIALS.ledRed}>
        <boxGeometry args={[0.03, 0.004, 0.012]} />
      </mesh>
      <mesh position={[-0.06, 0.082, 0.05]} material={MATERIALS.ledRed}>
        <cylinderGeometry args={[0.012, 0.012, 0.012, 12]} />
      </mesh>
    </group>
  );
}

/** 红色机载计算机：实机顶部最醒目的红色模块，正面两个 USB-A 与网口，顶面贴白标签 */
function OnboardComputer() {
  return (
    <group position={[0, 0.65, 0.08]}>
      {/* 黑色安装板 */}
      <RoundedBox
        args={[0.36, 0.012, 0.27]}
        radius={0.016}
        smoothness={2}
        material={MATERIALS.plate}
        castShadow
      />
      {/* 四根铝柱把模块架高，正面照里模块与机身之间留有一指宽的走线空隙 */}
      {[
        [-0.14, -0.1],
        [0.14, -0.1],
        [-0.14, 0.1],
        [0.14, 0.1],
      ].map(([x, z], index) => (
        <mesh key={`standoff-${index}`} position={[x, -0.034, z]} material={MATERIALS.steel}>
          <cylinderGeometry args={[0.009, 0.009, 0.072, 10]} />
        </mesh>
      ))}
      {/* 红色外壳 */}
      <RoundedBox
        args={[0.31, 0.12, 0.23]}
        radius={0.014}
        smoothness={3}
        position={[0, 0.068, 0]}
        material={MATERIALS.fcRed}
        castShadow
      />
      {/* 顶面白色标签与散热格栅 */}
      <mesh position={[0.035, 0.131, 0]} material={MATERIALS.paper}>
        <boxGeometry args={[0.18, 0.003, 0.13]} />
      </mesh>
      {[-0.06, -0.03, 0, 0.03].map((z, index) => (
        <mesh key={`grille-${index}`} position={[-0.09, 0.131, z]} material={MATERIALS.dark}>
          <boxGeometry args={[0.08, 0.003, 0.008]} />
        </mesh>
      ))}
      {/* 顶面搭过的两根白色线缆 */}
      {[0.05, 0.1].map((z, index) => (
        <mesh
          key={`top-wire-${index}`}
          position={[0, 0.135, z]}
          rotation={[0, 0, Math.PI / 2]}
          material={MATERIALS.paper}
        >
          <cylinderGeometry args={[0.006, 0.006, 0.27, 8]} />
        </mesh>
      ))}
      {/* 正面接口：两个 USB-A + 一个网口 */}
      {[-0.1, -0.03].map((x, index) => (
        <mesh key={`usb-${index}`} position={[x, 0.082, 0.117]} material={MATERIALS.usbBlue}>
          <boxGeometry args={[0.05, 0.024, 0.01]} />
        </mesh>
      ))}
      <mesh position={[0.09, 0.078, 0.117]} material={MATERIALS.dark}>
        <boxGeometry args={[0.07, 0.032, 0.012]} />
      </mesh>
      {/* 侧面状态灯 */}
      <mesh position={[0.157, 0.1, 0.05]} material={MATERIALS.ledGreen}>
        <boxGeometry args={[0.004, 0.012, 0.012]} />
      </mesh>
    </group>
  );
}

/** 电池仓：机腹托板 + 四周围框 + 两根固定扎带，电池从仓内抽出 */
function BatteryBay() {
  const walls: { position: [number, number, number]; size: [number, number, number] }[] = [
    { position: [0, -0.02, -0.185], size: [0.56, 0.13, 0.014] },
    { position: [0, -0.02, 0.185], size: [0.56, 0.13, 0.014] },
    { position: [-0.275, -0.02, 0], size: [0.014, 0.13, 0.36] },
    { position: [0.275, -0.02, 0], size: [0.014, 0.13, 0.36] },
  ];

  return (
    <group position={[0, 0.13, -0.04]}>
      {/* 黑色电池托板 */}
      <RoundedBox
        args={[0.56, 0.016, 0.38]}
        radius={0.02}
        smoothness={2}
        position={[0, 0.062, 0]}
        material={MATERIALS.plate}
        castShadow
      />
      {/* 四周围框：矮挡板把电池限位在仓内，钢蓝色和机架区分 */}
      {walls.map((wall, index) => (
        <mesh key={`bay-wall-${index}`} position={wall.position} material={MATERIALS.baySteel}>
          <boxGeometry args={wall.size} />
        </mesh>
      ))}
      {/* 两条扎带 */}
      {[-0.14, 0.14].map((x, index) => (
        <mesh key={`strap-${index}`} position={[x, 0, 0]} material={MATERIALS.dark}>
          <boxGeometry args={[0.034, 0.135, 0.36]} />
        </mesh>
      ))}
    </group>
  );
}

/** 动力电池：吊在托板下的单包 LiPo，前缘挂黄色 XT90 */
function BatteryPack() {
  return (
    <group position={[0, 0.13, -0.04]}>
      {/* 电池本体 */}
      <RoundedBox
        args={[0.5, 0.1, 0.34]}
        radius={0.016}
        smoothness={2}
        position={[0, 0.005, 0]}
        material={MATERIALS.battery}
        castShadow
      />
      {/* 前缘白色标签与橙色警示条 */}
      <mesh position={[-0.02, 0.03, 0.172]} material={MATERIALS.paper}>
        <boxGeometry args={[0.24, 0.05, 0.004]} />
      </mesh>
      <mesh position={[0.16, 0.005, 0.172]} material={MATERIALS.label}>
        <boxGeometry args={[0.06, 0.03, 0.004]} />
      </mesh>
      {/* 电源出线：红黑两根短线接到 XT90，插头悬在电池前缘 */}
      <mesh position={[0.12, 0, 0.205]} rotation={[Math.PI / 2, 0, 0]} material={MATERIALS.wireRed}>
        <cylinderGeometry args={[0.012, 0.012, 0.07, 8]} />
      </mesh>
      <mesh position={[0.065, -0.03, 0.205]} rotation={[Math.PI / 2, 0, 0]} material={MATERIALS.wireBlack}>
        <cylinderGeometry args={[0.012, 0.012, 0.07, 8]} />
      </mesh>
      <mesh position={[0.16, -0.03, 0.245]} rotation={[Math.PI / 2, 0, 0]} material={MATERIALS.xt90}>
        <cylinderGeometry args={[0.022, 0.022, 0.07, 12]} />
      </mesh>
      <mesh position={[0.16, -0.03, 0.285]} rotation={[Math.PI / 2, 0, 0]} material={MATERIALS.dark}>
        <cylinderGeometry args={[0.014, 0.014, 0.02, 10]} />
      </mesh>
    </group>
  );
}

/** 数传电台：机腹后侧的小模块，鞭状天线向下伸出，与飞控 TELEM 口相连 */
function TelemetryRadio() {
  return (
    <group position={[-0.26, 0.16, -0.24]}>
      <RoundedBox
        args={[0.12, 0.028, 0.07]}
        radius={0.006}
        smoothness={2}
        material={MATERIALS.linkViolet}
        castShadow
      />
      {/* 模块上的功放与接口 */}
      <mesh position={[0.03, 0.02, 0]} material={MATERIALS.dark}>
        <boxGeometry args={[0.034, 0.014, 0.04]} />
      </mesh>
      <mesh position={[-0.035, 0.02, 0.034]} material={MATERIALS.paper}>
        <boxGeometry args={[0.036, 0.002, 0.016]} />
      </mesh>
      {/* 天线底座与鞭状天线，向下垂出机腹 */}
      <mesh position={[0.04, -0.01, 0]} material={MATERIALS.steel}>
        <cylinderGeometry args={[0.01, 0.01, 0.02, 10]} />
      </mesh>
      <mesh position={[0.04, -0.1, 0]} material={MATERIALS.steel}>
        <cylinderGeometry args={[0.007, 0.005, 0.18, 8]} />
      </mesh>
      <mesh position={[0.04, -0.19, 0]} material={MATERIALS.dark}>
        <sphereGeometry args={[0.01, 10, 10]} />
      </mesh>
    </group>
  );
}

/** 起落架：四条斜撑从机身四角向外下方伸出，下半段包红黑条纹泡棉管，底部为橡胶脚垫 */
function LandingGear() {
  const legs: [number, number][] = [
    [0.42, 0.36],
    [-0.42, 0.36],
    [0.42, -0.36],
    [-0.42, -0.36],
  ];

  return (
    <group>
      {legs.map(([x, z], index) => {
        const yaw = Math.atan2(-z, x);
        return (
          <group
            key={`leg-${index}`}
            position={[(x / Math.hypot(x, z)) * 0.24, 0.2, (z / Math.hypot(x, z)) * 0.24]}
            rotation={[0, yaw, 0]}
          >
            {/* 与下板连接的夹块 */}
            <mesh material={MATERIALS.cnc} castShadow>
              <boxGeometry args={[0.085, 0.065, 0.075]} />
            </mesh>
            {/* 斜撑碳管：从原点伸到 (0.36, -0.42) */}
            <mesh position={[0.18, -0.21, 0]} rotation={[0, 0, -2.43]} material={MATERIALS.carbon} castShadow>
              <cylinderGeometry args={[0.024, 0.024, 0.553, 12]} />
            </mesh>
            {/* 下半段泡棉护套：实机是黑色泡棉，外面缠红色条纹 */}
            <mesh position={[0.27, -0.315, 0]} rotation={[0, 0, -2.43]} material={MATERIALS.rubber} castShadow>
              <cylinderGeometry args={[0.041, 0.041, 0.3, 14]} />
            </mesh>
            {/* 红黑条纹 */}
            {[0.18, 0.33, 0.48, 0.63, 0.78, 0.92].map((t, stripeIndex) => (
              <mesh
                key={`stripe-${stripeIndex}`}
                position={[0.36 * t, -0.42 * t, 0]}
                rotation={[0, 0, -2.43]}
                material={MATERIALS.stripe}
              >
                <cylinderGeometry args={[0.044, 0.044, 0.036, 14]} />
              </mesh>
            ))}
            {/* 橡胶脚垫 */}
            <mesh position={[0.36, -0.44, 0]} material={MATERIALS.rubber}>
              <sphereGeometry args={[0.032, 12, 12]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/** 四合一电调：吊在机腹前侧的铝制散热块，朝下的散热齿把 MOS 管热量带走 */
function EscUnit() {
  return (
    <group position={[-0.02, 0.178, 0.22]}>
      <mesh material={MATERIALS.heatsink} castShadow>
        <boxGeometry args={[0.14, 0.05, 0.11]} />
      </mesh>
      {Array.from({ length: 5 }, (_, index) => (
        <mesh key={`fin-${index}`} position={[-0.054 + index * 0.027, -0.033, 0]} material={MATERIALS.heatsink}>
          <boxGeometry args={[0.009, 0.03, 0.1]} />
        </mesh>
      ))}
      {/* 电解电容：散热块前侧露出的一颗黑色圆柱 */}
      <mesh position={[0.052, -0.008, 0.04]} material={MATERIALS.dark}>
        <cylinderGeometry args={[0.017, 0.017, 0.044, 12]} />
      </mesh>
      {/* 白色规格标签 */}
      <mesh position={[-0.02, 0.028, 0]} rotation={[0, 0, 0]} material={MATERIALS.paper}>
        <boxGeometry args={[0.06, 0.002, 0.05]} />
      </mesh>
    </group>
  );
}

/** 电源模块 PM02：飞控旁的绿色小板，采样电池电压电流并给航电输出 5V */
function PowerModule() {
  return (
    <group position={[-0.24, 0.44, 0.06]}>
      <RoundedBox args={[0.09, 0.014, 0.05]} radius={0.006} smoothness={2} material={MATERIALS.pcb} />
      <mesh position={[0.03, 0.012, 0]} material={MATERIALS.dark}>
        <boxGeometry args={[0.028, 0.012, 0.026]} />
      </mesh>
      {/* 红黑采样线：从电池 XT90 引到模块，再进飞控模拟口 */}
      {[
        { z: 0.038, material: MATERIALS.wireRed },
        { z: 0.024, material: MATERIALS.wireBlack },
      ].map(({ z, material }, index) => (
        <mesh key={`pm-wire-${index}`} position={[-0.01, -0.004, z]} rotation={[Math.PI / 2, 0, 0]} material={material}>
          <cylinderGeometry args={[0.0035, 0.0035, 0.07, 6]} />
        </mesh>
      ))}
    </group>
  );
}

/** 遥控接收机：尾部小模块，两根 2.4G 天线互成 90°，避免同时进入信号盲区 */
function Receiver() {
  return (
    <group position={[0, 0.436, -0.24]}>
      <RoundedBox args={[0.075, 0.022, 0.05]} radius={0.006} smoothness={2} material={MATERIALS.linkMagenta} castShadow />
      <mesh position={[-0.008, 0.014, 0]} material={MATERIALS.paper}>
        <boxGeometry args={[0.03, 0.002, 0.022]} />
      </mesh>
      {/* 两根折角天线 */}
      <mesh position={[-0.022, 0.014, -0.018]} material={MATERIALS.steel}>
        <cylinderGeometry args={[0.005, 0.005, 0.016, 8]} />
      </mesh>
      <mesh position={[-0.028, 0.085, -0.032]} rotation={[0.34, 0, -0.3]} material={MATERIALS.wireBlack}>
        <cylinderGeometry args={[0.0035, 0.0025, 0.13, 8]} />
      </mesh>
      <mesh position={[0.022, 0.014, 0.018]} material={MATERIALS.steel}>
        <cylinderGeometry args={[0.005, 0.005, 0.016, 8]} />
      </mesh>
      <mesh position={[0.028, 0.08, 0.03]} rotation={[-0.3, 0, 0.3]} material={MATERIALS.wireBlack}>
        <cylinderGeometry args={[0.0035, 0.0025, 0.12, 8]} />
      </mesh>
    </group>
  );
}

/** 图传：机腹右侧的发射模块，向下伸出的全向天线把画面回传给地面端 */
function VideoTransmitter() {
  return (
    <group position={[0.24, 0.185, -0.26]}>
      <RoundedBox args={[0.1, 0.026, 0.062]} radius={0.006} smoothness={2} material={MATERIALS.linkSky} castShadow />
      {/* 金属屏蔽罩 */}
      <mesh position={[-0.015, 0.018, 0]} material={MATERIALS.steel}>
        <boxGeometry args={[0.04, 0.01, 0.04]} />
      </mesh>
      {/* 天线底座与向下的鞭状天线 */}
      <mesh position={[0.04, -0.005, 0]} material={MATERIALS.steel}>
        <cylinderGeometry args={[0.009, 0.009, 0.02, 10]} />
      </mesh>
      <mesh position={[0.04, -0.1, 0]} material={MATERIALS.carbon}>
        <cylinderGeometry args={[0.006, 0.004, 0.18, 8]} />
      </mesh>
      <mesh position={[0.04, -0.19, 0]} material={MATERIALS.dark}>
        <sphereGeometry args={[0.009, 8, 8]} />
      </mesh>
    </group>
  );
}

/** 云台相机：机腹前下挂的三轴小云台，镜头朝前 */
function GimbalCamera() {
  return (
    <group position={[0, -0.16, 0.5]}>
      {/* 减震板：云台与机腹之间的一层橡胶 */}
      <RoundedBox args={[0.16, 0.02, 0.16]} radius={0.005} smoothness={2} material={MATERIALS.cnc} castShadow />
      {/* 航向轴电机 */}
      <mesh position={[0, -0.05, 0]} material={MATERIALS.alloy}>
        <cylinderGeometry args={[0.045, 0.045, 0.05, 18]} />
      </mesh>
      {/* 横滚臂：从航向轴伸向相机 */}
      <mesh position={[0.065, -0.1, 0]} rotation={[0, 0, Math.PI / 2]} material={MATERIALS.cnc}>
        <cylinderGeometry args={[0.012, 0.012, 0.1, 12]} />
      </mesh>
      {/* 相机机身 */}
      <group position={[0, -0.14, 0]}>
        <RoundedBox args={[0.11, 0.08, 0.1]} radius={0.008} smoothness={2} material={MATERIALS.dark} castShadow />
        {/* 镜头筒与镜片 */}
        <mesh position={[0, 0, 0.06]} rotation={[Math.PI / 2, 0, 0]} material={MATERIALS.alloy}>
          <cylinderGeometry args={[0.03, 0.032, 0.03, 20]} />
        </mesh>
        <mesh position={[0, 0, 0.076]} material={MATERIALS.glass}>
          <sphereGeometry args={[0.024, 16, 12]} />
        </mesh>
      </group>
    </group>
  );
}

/** GPS：碳管长桅杆 + 浅灰圆盘天线，架在机身一侧，作为第三个教学锚点 */
function Gps({
  highlighted,
  onSelect,
  onHover,
}: {
  highlighted: boolean;
  onSelect: (id: PartId) => void;
  onHover: (id: string | null) => void;
}) {
  return (
    <group
      position={[0.3, 0.42, -0.22]}
      onClick={(event) => {
        event.stopPropagation();
        onSelect('gps_01');
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        onHover('gps_01');
      }}
      onPointerOut={() => onHover(null)}
    >
      {/* 桅杆底座与碳管 */}
      <RoundedBox args={[0.1, 0.018, 0.09]} radius={0.02} smoothness={2} material={MATERIALS.plate} castShadow />
      <mesh position={[0, 0.185, 0]} material={MATERIALS.carbon} castShadow>
        <cylinderGeometry args={[0.014, 0.014, 0.36, 12]} />
      </mesh>
      {/* 桅杆中段的快拆关节 */}
      <mesh position={[0, 0.2, 0]} material={MATERIALS.cnc}>
        <boxGeometry args={[0.045, 0.05, 0.04]} />
      </mesh>
      {/* 白色蘑菇头 GPS：浅灰顶盖 + 白色底盘，实机架在长桅杆上 */}
      <mesh position={[0, 0.375, 0]} material={MATERIALS.foam} castShadow>
        <cylinderGeometry args={[0.115, 0.12, 0.028, 26]} />
      </mesh>
      <mesh position={[0, 0.4, 0]} material={MATERIALS.gpsGrey} castShadow>
        <cylinderGeometry args={[0.075, 0.098, 0.032, 24]} />
      </mesh>
      <mesh position={[0, 0.418, 0]} material={MATERIALS.gpsGrey}>
        <sphereGeometry args={[0.075, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      <mesh position={[0, 0.388, 0]} rotation={[Math.PI / 2, 0, 0]} material={MATERIALS.ledCyan}>
        <torusGeometry args={[highlighted ? 0.09 : 0.082, highlighted ? 0.008 : 0.006, 8, 26]} />
      </mesh>
    </group>
  );
}

const HOTSPOTS: { id: PartId; position: [number, number, number]; color: string }[] = [
  ...ROTORS.map((rotor) => ({
    id: rotor.propId,
    position: [rotor.position[0], 0.52, rotor.position[2]] as [number, number, number],
    color: '#22d3ee',
  })),
  { id: 'motor_01', position: [1.32, 0.46, 1.32], color: '#f59e0b' },
  { id: 'fc_01', position: [0, 0.5, 0.25], color: '#e2e8f0' },
  { id: 'computer_01', position: [0, 0.86, 0.08], color: '#f87171' },
  { id: 'gps_01', position: [0.3, 0.94, -0.22], color: '#c084fc' },
  { id: 'battery_01', position: [0, 0.09, 0.22], color: '#f97316' },
  { id: 'bay_01', position: [0.26, 0.19, 0.14], color: '#94a3b8' },
  { id: 'radio_01', position: [-0.26, 0.16, -0.2], color: '#4ade80' },
  { id: 'frame_01', position: [-0.38, 0.45, 0.05], color: '#94a3b8' },
  { id: 'landing_01', position: [0.46, -0.26, 0.39], color: '#a3e635' },
  { id: 'esc_01', position: [-0.02, 0.13, 0.29], color: '#fbbf24' },
  { id: 'pm_01', position: [-0.24, 0.475, 0.06], color: '#22d3ee' },
  { id: 'rx_01', position: [0, 0.5, -0.28], color: '#e879f9' },
  { id: 'vtx_01', position: [0.24, 0.13, -0.27], color: '#38bdf8' },
  { id: 'gimbal_01', position: [0, -0.16, 0.5], color: '#60a5fa' },
];

/** 模型根组的装配变换：相机聚焦要按同一套位置/缩放换算锚点世界坐标 */
const MODEL_POSITION: [number, number, number] = [0, -0.72, 0];
const MODEL_SCALE = 1.35;

/**
 * 各部件锚点的世界坐标：由热点位置乘以模型缩放、再加上根组位移得到。
 * 选中部件时相机按这个点推近，和点击热点看到的位置一致。
 */
export const PART_FOCUS_POINTS: Partial<Record<PartId, [number, number, number]>> =
  Object.fromEntries(
    HOTSPOTS.map(({ id, position }) => [
      id,
      [
        position[0] * MODEL_SCALE + MODEL_POSITION[0],
        position[1] * MODEL_SCALE + MODEL_POSITION[1],
        position[2] * MODEL_SCALE + MODEL_POSITION[2],
      ],
    ]),
  ) as Partial<Record<PartId, [number, number, number]>>;

/** 部件在模型局部坐标下的锚点：导览关系线、装配虚线的端点直接复用这一份 */
export const PART_ANCHORS = Object.fromEntries(
  HOTSPOTS.map(({ id, position }) => [id, position]),
) as Partial<Record<PartId, [number, number, number]>>;

/**
 * 选中标记：蓝色双环 + 圆点，始终面向相机。
 * 部件没拆开时贴在锚点上；机架点选后贴到点击位置；拆解时跟着该层的分离进度走。
 */
function SelectionMarker({
  partId,
  localFocus,
  progress,
}: {
  partId: PartId;
  /** 3D 点选的局部坐标；清单点选为 null，用部件锚点 */
  localFocus: [number, number, number] | null;
  progress: MutableRefObject<number[]>;
}) {
  const ref = useRef<Group>(null);
  const anchor = PART_ANCHORS[partId] ?? ([0, 0, 0] as [number, number, number]);
  const offset = EXPLODE_OFFSETS[partId];
  const layer = PART_EXPLODE_LAYER[partId];

  useFrame(({ clock }) => {
    const group = ref.current;
    if (!group) return;
    const p = localFocus || !offset || !layer ? 0 : (progress.current[layer - 1] ?? 0);
    const dx = offset?.[0] ?? 0;
    const dy = offset?.[1] ?? 0;
    const dz = offset?.[2] ?? 0;
    group.position.set(
      localFocus ? localFocus[0] : anchor[0] + dx * p,
      localFocus ? localFocus[1] : anchor[1] + dy * p,
      localFocus ? localFocus[2] : anchor[2] + dz * p,
    );
    const pulse = 1 + Math.sin(clock.elapsedTime * 5) * 0.08;
    group.scale.setScalar(pulse);
  });

  return (
    <group ref={ref}>
      <Billboard>
        <mesh renderOrder={12}>
          <ringGeometry args={[0.085, 0.1, 40]} />
          <meshBasicMaterial color="#2563eb" transparent opacity={0.95} depthTest={false} />
        </mesh>
        <mesh renderOrder={12}>
          <circleGeometry args={[0.024, 20]} />
          <meshBasicMaterial color="#2563eb" transparent opacity={0.9} depthTest={false} />
        </mesh>
      </Billboard>
    </group>
  );
}

/** 程序化模型：按实机四旋翼搭建 —— 碳管折叠机臂、CNC 镂空电机座、臂端圆孔起落支架、
 *  U8 级外转子电机、折叠两叶桨、黑色 Cube 飞控 + 红色机载计算机、浅灰圆盘 GPS 长桅杆、
 *  机腹单包 LiPo 与四条红黑条纹斜撑起落架、四合一电调、电源模块、遥控接收机与图传 */
export function DroneModel({
  activePartId,
  hovered,
  onHover,
  onSelect,
  activeFocus = null,
  highlightSelection = false,
  explodeLevel = 0,
  folded = false,
  visibleParts,
  showHotspots = true,
  labels,
  showLabels = false,
  overlay,
}: DroneModelProps) {
  const level = Math.min(EXPLODE_LEVEL_MAX, Math.max(0, Math.round(explodeLevel)));
  const progress = useExplodeLevels(level);
  const fold = useFoldProgress(folded);
  // 装配视图按清单渲染：未安装的部件连同热点一起隐藏
  const show = (id: string) => !visibleParts || visibleParts.includes(id);

  /** 世界坐标的点击点换算到模型局部坐标，选中标记据此贴住被点的位置 */
  const localFocus = activeFocus
    ? (([
        (activeFocus[0] - MODEL_POSITION[0]) / MODEL_SCALE,
        (activeFocus[1] - MODEL_POSITION[1]) / MODEL_SCALE,
        (activeFocus[2] - MODEL_POSITION[2]) / MODEL_SCALE,
      ] as [number, number, number]))
    : null;

  const rootRef = useRef<Group>(null);

  /**
   * 选中淡化：选中某个部件时，其它部件临时换成半透明材质，选中项保持实色；
   * 清空选择（关闭详情卡）时逐项还原。热点、标签与导览线不挂在部件组里，不参与淡化。
   * 材质是模块级共享实例，所以淡化时给每个网格克隆一份，避免把选中项也一起改淡。
   */
  useEffect(() => {
    if (!highlightSelection) return;
    const root = rootRef.current;
    if (!root) return;
    const restores: Array<() => void> = [];

    root.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;

      // 向上找到最近的部件组：同一次遍历里机架四个子组都会归到 frame_01
      let node: Object3D | null = mesh;
      let owner: string | null = null;
      while (node) {
        const partId = node.userData?.partId;
        if (typeof partId === 'string') {
          owner = partId;
          break;
        }
        node = node.parent;
      }
      if (!owner) return;

      const dimmed = activePartId !== null && owner !== activePartId;
      const stored = mesh.userData.dimOriginals as
        | { materials: Material[]; wasArray: boolean }
        | undefined;

      if (dimmed && !stored) {
        const wasArray = Array.isArray(mesh.material);
        const originals = (wasArray ? mesh.material : [mesh.material]) as Material[];
        const clones = originals.map((material) => {
          const clone = material.clone();
          clone.transparent = true;
          clone.opacity = Math.min(clone.opacity, 0.3);
          clone.depthWrite = false;
          return clone;
        });
        mesh.userData.dimOriginals = { materials: originals, wasArray };
        mesh.material = (wasArray ? clones : clones[0]) as Mesh['material'];
        restores.push(() => {
          clones.forEach((clone) => clone.dispose());
          mesh.material = (wasArray ? originals : originals[0]) as Mesh['material'];
          delete mesh.userData.dimOriginals;
        });
      } else if (!dimmed && stored) {
        const clones = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[];
        clones.forEach((clone) => clone.dispose());
        mesh.material = (
          stored.wasArray ? stored.materials : stored.materials[0]
        ) as Mesh['material'];
        delete mesh.userData.dimOriginals;
      }
    });

    return () => restores.forEach((restore) => restore());
  }, [activePartId, highlightSelection]);

  return (
    <group ref={rootRef} position={MODEL_POSITION} scale={MODEL_SCALE}>
      {highlightSelection && activePartId && show(activePartId) && (
        <SelectionMarker
          partId={activePartId as PartId}
          localFocus={localFocus}
          progress={progress}
        />
      )}
      {/* 机架按装配层拆成四组：上板紧固 / 上中心板 / 四条机臂 / 下中心板，
          仍共用 frame_01 这个选中与发现记录；点任何一个子装配都算选中机架 */}
      {show('frame_01') && (
        <>
          <ExplodeGroup layer={4} progress={progress} offset={[0, 0.38, 0]}>
            <SelectableGroup
              id="frame_01"
              framePart="fasteners"
              onSelect={onSelect}
              onHover={onHover}
            >
              <FrameFasteners />
            </SelectableGroup>
          </ExplodeGroup>
          <ExplodeGroup layer={5} progress={progress} offset={[0, 0.26, 0]}>
            <SelectableGroup
              id="frame_01"
              framePart="topPlate"
              onSelect={onSelect}
              onHover={onHover}
            >
              <FrameTopPlate />
              <FrameHarness />
            </SelectableGroup>
          </ExplodeGroup>
          {ROTORS.map((rotor) => {
            const reach = Math.hypot(rotor.position[0], rotor.position[2]);
            // 机臂沿各自方位径向张开，四条臂不会朝同一个方向偏
            const offset: [number, number, number] = [
              (rotor.position[0] / reach) * 0.42,
              0,
              (rotor.position[2] / reach) * 0.42,
            ];
            return (
              <ExplodeGroup key={`frame-arm-${rotor.propId}`} layer={8} progress={progress} offset={offset}>
                <SelectableGroup
                  id="frame_01"
                  framePart="arms"
                  onSelect={onSelect}
                  onHover={onHover}
                >
                  <FrameArm rotor={rotor} />
                </SelectableGroup>
              </ExplodeGroup>
            );
          })}
          <ExplodeGroup layer={10} progress={progress} offset={[0, -0.26, 0]}>
            <SelectableGroup
              id="frame_01"
              framePart="bottomPlate"
              onSelect={onSelect}
              onHover={onHover}
            >
              <FrameBottomPlate />
            </SelectableGroup>
          </ExplodeGroup>
        </>
      )}

      {/* 飞控：黑色 Cube 盒独立选中，第 3 层向上抬起 */}
      {show('fc_01') && (
        <ExplodeGroup layer={3} progress={progress} offset={EXPLODE_OFFSETS.fc_01!}>
          <SelectableGroup id="fc_01" onSelect={onSelect} onHover={onHover}>
            <FlightController />
          </SelectableGroup>
        </ExplodeGroup>
      )}

      {/* 起落架：爆炸时整体沉到最低层 */}
      {show('landing_01') && (
        <ExplodeGroup layer={12} progress={progress} offset={EXPLODE_OFFSETS.landing_01!}>
          <SelectableGroup id="landing_01" onSelect={onSelect} onHover={onHover}>
            <LandingGear />
          </SelectableGroup>
        </ExplodeGroup>
      )}

      {/* 电调：机腹前侧散热块向右前方分离 */}
      {show('esc_01') && (
        <ExplodeGroup layer={9} progress={progress} offset={EXPLODE_OFFSETS.esc_01!}>
          <SelectableGroup id="esc_01" onSelect={onSelect} onHover={onHover}>
            <EscUnit />
          </SelectableGroup>
        </ExplodeGroup>
      )}

      {/* 电源模块：向右上方分离 */}
      {show('pm_01') && (
        <ExplodeGroup layer={9} progress={progress} offset={EXPLODE_OFFSETS.pm_01!}>
          <SelectableGroup id="pm_01" onSelect={onSelect} onHover={onHover}>
            <PowerModule />
          </SelectableGroup>
        </ExplodeGroup>
      )}

      {/* 接收机：向尾部后方分离 */}
      {show('rx_01') && (
        <ExplodeGroup layer={3} progress={progress} offset={EXPLODE_OFFSETS.rx_01!}>
          <SelectableGroup id="rx_01" onSelect={onSelect} onHover={onHover}>
            <Receiver />
          </SelectableGroup>
        </ExplodeGroup>
      )}

      {/* 图传：向右后方分离 */}
      {show('vtx_01') && (
        <ExplodeGroup layer={9} progress={progress} offset={EXPLODE_OFFSETS.vtx_01!}>
          <SelectableGroup id="vtx_01" onSelect={onSelect} onHover={onHover}>
            <VideoTransmitter />
          </SelectableGroup>
        </ExplodeGroup>
      )}

      {/* 云台相机：机腹前方下挂，随下中心板一起拆开 */}
      {show('gimbal_01') && (
        <ExplodeGroup layer={10} progress={progress} offset={EXPLODE_OFFSETS.gimbal_01!}>
          <SelectableGroup id="gimbal_01" onSelect={onSelect} onHover={onHover}>
            <GimbalCamera />
          </SelectableGroup>
        </ExplodeGroup>
      )}

      {/* 红色机载计算机：独立选中，爆炸时向上抬起 */}
      {show('computer_01') && (
        <ExplodeGroup layer={2} progress={progress} offset={EXPLODE_OFFSETS.computer_01!}>
          <SelectableGroup id="computer_01" onSelect={onSelect} onHover={onHover}>
            <OnboardComputer />
          </SelectableGroup>
        </ExplodeGroup>
      )}

      {/* 电池仓：爆炸时下沉，露出仓体围框 */}
      {show('bay_01') && (
        <ExplodeGroup layer={11} progress={progress} offset={EXPLODE_OFFSETS.bay_01!}>
          <SelectableGroup id="bay_01" onSelect={onSelect} onHover={onHover}>
            <BatteryBay />
          </SelectableGroup>
        </ExplodeGroup>
      )}

      {/* 动力电池：从电池仓向前抽出 */}
      {show('battery_01') && (
        <ExplodeGroup layer={11} progress={progress} offset={EXPLODE_OFFSETS.battery_01!}>
          <SelectableGroup id="battery_01" onSelect={onSelect} onHover={onHover}>
            <BatteryPack />
          </SelectableGroup>
        </ExplodeGroup>
      )}

      {/* 数传电台：向机腹左侧分离 */}
      {show('radio_01') && (
        <ExplodeGroup layer={9} progress={progress} offset={EXPLODE_OFFSETS.radio_01!}>
          <SelectableGroup id="radio_01" onSelect={onSelect} onHover={onHover}>
            <TelemetryRadio />
          </SelectableGroup>
        </ExplodeGroup>
      )}

      {ROTORS.map((rotor) => {
        const showMotor = show('motor_01');
        const showProp = show(rotor.propId);
        if (!showMotor && !showProp) return null;
        return (
          <Rotor
            key={`rotor-${rotor.propId}`}
            spec={rotor}
            activePartId={activePartId}
            hovered={hovered}
            fold={fold}
            progress={progress}
            onSelect={onSelect}
            onHover={onHover}
            showMotor={showMotor}
            showProp={showProp}
          />
        );
      })}

      {show('gps_01') && (
        <ExplodeGroup layer={1} progress={progress} offset={EXPLODE_OFFSETS.gps_01!}>
          <Gps
            highlighted={activePartId === 'gps_01' || hovered === 'gps_01'}
            onSelect={onSelect}
            onHover={onHover}
          />
        </ExplodeGroup>
      )}

      {/* 爆炸视图标签：只标已拆开的层，位置随该层分离进度实时更新 */}
      {showLabels &&
        labels &&
        HOTSPOTS.filter(
          ({ id }) =>
            show(id) &&
            EXPLODE_OFFSETS[id] &&
            (PART_EXPLODE_LAYER[id] ?? 0) <= level,
        ).map(({ id, position }) => {
          const text = labels[id];
          const offset = EXPLODE_OFFSETS[id];
          const layer = PART_EXPLODE_LAYER[id];
          if (!text || !offset || !layer) return null;
          // 桨和电机的标签抬高到桨盘上方，避免压在旋转平面上
          const anchor: [number, number, number] =
            id === 'motor_01' || id.startsWith('prop_')
              ? [position[0], 0.8, position[2]]
              : [position[0], position[1] + 0.16, position[2]];
          return (
            <ExplodeLabel
              key={`label-${id}`}
              text={text}
              position={anchor}
              offset={offset}
              layer={layer}
              progress={progress}
            />
          );
        })}

      {/* 热点：给每个教学部件一个明确的可点击视觉入口；展开时部件已分离，隐藏避免错位。
          烘焙卡片主图时关掉，避免产品图里出现发光小点 */}
      {showHotspots &&
        HOTSPOTS.filter(({ id }) => show(id)).map(({ id, position, color }) => {
          const isActive = activePartId === id;
          const isHovered = hovered === id;
          return (
            <mesh
              key={`hotspot-${id}`}
              position={position}
              visible={level === 0}
              scale={isHovered ? 1.7 : 1}
              onClick={(event) => {
                event.stopPropagation();
                onSelect(id);
              }}
              onPointerOver={(event) => {
                event.stopPropagation();
                onHover(id);
              }}
              onPointerOut={() => onHover(null)}
            >
              <sphereGeometry args={[0.022, 16, 16]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={isActive ? 1.4 : 0.55}
                transparent
                opacity={0.9}
              />
            </mesh>
          );
        })}

      {/* 外部叠加层（数据流走线等）与机体共用同一套位置与缩放，坐标直接写模型局部坐标 */}
      {overlay}
    </group>
  );
}
