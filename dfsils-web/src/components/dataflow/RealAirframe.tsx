import { Html, useGLTF } from '@react-three/drei';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  type MutableRefObject,
  type ReactNode,
} from 'react';
import {
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Object3D,
} from 'three';
import type { PartId } from '../lab/DroneModel';

/** 两型真机共用同一套机架几何，只有载荷不同 */
export type AirframeVariant = 'high' | 'low';

export const AIRFRAME_VARIANTS: Record<
  AirframeVariant,
  { label: string; mass: string; model: string }
> = {
  high: { label: '高性能款', mass: '5.1 kg', model: '/models/quad_high.glb' },
  low: { label: '低性能款', mass: '3.6 kg', model: '/models/quad_low.glb' },
};

/**
 * 真机模型按实测 64 cm 对角缩放：Blender 里电机中心 ±0.2263 m，
 * 放大后与原来的示意机体尺度接近；起落架贴到 y=-0.30。
 */
export const AIRFRAME_SCALE = 3.2;
const GROUND_Y = -0.2986;
/** 机体整体左移一点，给右侧链路清单让出空间 */
const AIRFRAME_X = -0.45;
const AIRFRAME_Y = -0.3 - GROUND_Y * AIRFRAME_SCALE;

/** 最外层 group 的缩放与升降：相机聚焦要换到同一套世界坐标 */
export const AIRFRAME_GROUP_SCALE = 1.35;
export const AIRFRAME_GROUP_Y = -0.72;

/** 机体局部坐标（overlay 同坐标系）→ 画布世界坐标 */
export function airframeWorldPoint([x, y, z]: [number, number, number]): [number, number, number] {
  return [
    x * AIRFRAME_GROUP_SCALE,
    y * AIRFRAME_GROUP_SCALE + AIRFRAME_GROUP_Y,
    z * AIRFRAME_GROUP_SCALE,
  ];
}

/** 回放 / 孪生位姿（inner group 相对位移）→ 画布世界坐标 */
export function airframePoseWorldPoint([
  x,
  y,
  z,
]: [number, number, number]): [number, number, number] {
  return airframeWorldPoint([AIRFRAME_X + x, AIRFRAME_Y + y, z]);
}

/** 把模型原始米制坐标（Y 向上）换算到数据流场景坐标 */
export function airframePoint([x, y, z]: [number, number, number]): [number, number, number] {
  return [x * AIRFRAME_SCALE + AIRFRAME_X, y * AIRFRAME_SCALE + AIRFRAME_Y, z * AIRFRAME_SCALE];
}

/** 日志位姿的落点换算到覆盖层局部坐标：回放轨迹与机体共用同一套偏移 */
export function airframePosePoint([x, y, z]: [number, number, number]): [number, number, number] {
  return [AIRFRAME_X + x, AIRFRAME_Y + y, z];
}

/** 模型里的网格名 → 部件 ID，点机体就能联动右侧链路 */
const MESH_PART: { match: RegExp; part: PartId }[] = [
  { match: /^battery|^xt60/i, part: 'battery_01' },
  { match: /FMUK66|NXP_|RDDRONE/i, part: 'fc_01' },
  { match: /^gnss/i, part: 'gps_01' },
  { match: /motor_base/i, part: 'motor_01' },
  { match: /jetson|d435i|switch|sfp|wifi_antenna/i, part: 'computer_01' },
  { match: /Landing|skid_wrap/i, part: 'landing_01' },
  { match: /CarbonFiber|Metal|Rails/i, part: 'frame_01' },
];

function partOf(name: string): PartId | null {
  const hit = MESH_PART.find((item) => item.match.test(name));
  return hit ? hit.part : null;
}

/**
 * 拆解视图的分离方向（模型局部米制坐标）。
 * 每个部件沿「装进去的方向」反向拉开，顺序与真实装配顺序一致：
 * 先拆载荷与桨，再拆电子件，最后是电池与机架。
 */
const EXPLODE_OFFSETS: Partial<Record<PartId, [number, number, number]>> = {
  frame_01: [0, 0, 0],
  landing_01: [0, -0.2, 0],
  battery_01: [0, -0.15, 0],
  bay_01: [0, -0.13, 0],
  fc_01: [0, 0.19, 0],
  gps_01: [0, 0.32, 0],
  computer_01: [0, 0.2, 0.24],
  esc_01: [0.16, -0.11, 0.05],
  pm_01: [-0.15, 0.13, 0.07],
  rx_01: [0.03, 0.15, -0.2],
  radio_01: [-0.2, 0.11, -0.22],
  vtx_01: [0.22, -0.09, -0.07],
};

/** 单个部件的拆解位移；电机按所在机臂方向朝外拉开 */
export function explodeOffsetOf(
  part: PartId,
  base: [number, number, number],
): [number, number, number] {
  if (part === 'motor_01') {
    const sx = base[0] === 0 ? 0 : Math.sign(base[0]);
    const sz = base[2] === 0 ? 0 : Math.sign(base[2]);
    return [sx * 0.24, 0.17, sz * 0.24];
  }
  return EXPLODE_OFFSETS[part] ?? [0, 0, 0];
}

/** 帧率无关的平滑系数：dt 越大追得越多，60 fps 时 response=8 约 12.5% */
export function smoothingAlpha(delta: number, response = 8): number {
  return 1 - Math.exp(-response * Math.min(0.1, Math.max(0, delta)));
}

/** 拆解动画时长（秒）：与实验室的示意机体一致，开合都有缓动 */
const EXPLODE_DURATION = 0.68;

const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/** 拆解进度：0 合拢、1 全展开，固定时长缓动，中途反向不跳变 */
function useExplodeProgress(exploded: boolean): MutableRefObject<number> {
  const value = useRef(0);
  const tween = useRef({ from: 0, to: 0, elapsed: EXPLODE_DURATION });
  const lastTarget = useRef(exploded ? 1 : 0);

  useFrame((_, delta) => {
    const state = tween.current;
    const target = exploded ? 1 : 0;
    if (target !== lastTarget.current) {
      lastTarget.current = target;
      state.from = value.current;
      state.to = target;
      state.elapsed = 0;
    }
    if (state.elapsed < EXPLODE_DURATION) {
      state.elapsed = Math.min(EXPLODE_DURATION, state.elapsed + delta);
      value.current =
        state.from + (state.to - state.from) * easeInOutCubic(state.elapsed / EXPLODE_DURATION);
    } else if (value.current !== state.to) {
      value.current = state.to;
    }
  });

  return value;
}

/** 已装配回位的部件不再拆开；其余部件保持当前拆解进度 */
function explodeFactor(
  part: PartId | undefined,
  progress: MutableRefObject<number>,
  settled?: PartId[],
): number {
  if (part && settled?.includes(part)) return 0;
  return progress.current;
}

/** 四个电机位置（原始米制坐标），螺旋桨挂在同一处 */
const MOTOR_POINTS: [number, number, number][] = [
  [0.2263, 0.0442, -0.2263],
  [-0.2263, 0.0442, -0.2263],
  [0.2263, 0.0442, 0.2263],
  [-0.2263, 0.0442, 0.2263],
];

function Propellers({
  motors,
  explode,
  settled,
}: {
  motors?: number[] | null;
  explode: MutableRefObject<number>;
  settled?: PartId[];
}) {
  const { scene } = useGLTF('/models/prop.glb', '/draco/');
  const props = useRef<(Group | null)[]>([]);
  // 转速平滑跟随油门，回放换帧时不会一格一格地跳
  const speedRef = useRef([2, 2, 2, 2]);
  const blades = useMemo(
    () => MOTOR_POINTS.map(() => scene.clone(true) as unknown as Object3D),
    [scene],
  );

  useFrame((_, delta) => {
    const factor = explodeFactor('motor_01', explode, settled);
    props.current.forEach((group, index) => {
      if (!group) return;
      // 对角同向、相邻反向，和真机桨的转向一致
      const direction = index === 0 || index === 3 ? 1 : -1;
      const command = motors?.[index];
      // 回放时按日志油门给转速：怠速也保留一点点转动，避免看起来「停桨」
      const target = command == null ? 9 : 1.5 + Math.max(0, Math.min(1, command)) * 30;
      speedRef.current[index] += (target - speedRef.current[index]) * Math.min(1, delta * 6);
      group.rotation.y += delta * speedRef.current[index] * direction;

      // 拆解时桨跟着电机一起沿机臂向外抬起，装配完成后回到安装位
      const base = MOTOR_POINTS[index];
      const offset = explodeOffsetOf('motor_01', base);
      group.position.set(
        base[0] + offset[0] * factor,
        base[1] + 0.012 + offset[1] * factor,
        base[2] + offset[2] * factor,
      );
    });
  });

  return (
    <>
      {MOTOR_POINTS.map((point, index) => (
        <group
          key={`prop-${index}`}
          ref={(group) => {
            props.current[index] = group;
          }}
          position={[point[0], point[1] + 0.012, point[2]]}
        >
          <primitive object={blades[index]} />
        </group>
      ))}
    </>
  );
}

function AirframeBody({
  variant,
  activePartId,
  highlightParts,
  hovered,
  onHover,
  onSelect,
  explode,
  settled,
}: {
  variant: AirframeVariant;
  activePartId: string | null;
  highlightParts?: string[];
  hovered: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: PartId) => void;
  explode: MutableRefObject<number>;
  settled?: PartId[];
}) {
  const { scene } = useGLTF(AIRFRAME_VARIANTS[variant].model, '/draco/');

  // 每个网格复制一份材质，高亮时不会把同一材质的其他部件一起点亮
  useEffect(() => {
    scene.traverse((obj) => {
      const mesh = obj as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.material = (mesh.material as MeshStandardMaterial).clone();
      const material = mesh.material as MeshStandardMaterial;
      // 没有环境贴图时，高金属度会渲染成纯黑；压一档金属度让真机细节看得见
      if (typeof material.metalness === 'number') {
        material.metalness = Math.min(material.metalness, 0.35);
      }
      if (typeof material.roughness === 'number') {
        material.roughness = Math.max(material.roughness, 0.45);
      }
      const part = partOf(mesh.name);
      if (part) mesh.userData.partId = part;
      // 拆解位移以原始安装位置为基准，合拢时才能准确回到原位
      mesh.userData.basePosition = mesh.position.clone();
      mesh.userData.baseEmissive = (mesh.material as MeshStandardMaterial).emissive.getHex();
    });
  }, [scene]);

  useEffect(() => {
    scene.traverse((obj) => {
      const mesh = obj as Mesh;
      if (!mesh.isMesh) return;
      const material = mesh.material as MeshStandardMaterial;
      if (!material.emissive) return;
      const part = mesh.userData.partId as PartId | undefined;
      const lit =
        part != null &&
        (part === activePartId || part === hovered || highlightParts?.includes(part));
      if (lit) {
        material.emissive.set('#38bdf8');
        material.emissiveIntensity = 0.55;
      } else {
        material.emissive.setHex(mesh.userData.baseEmissive ?? 0x000000);
        material.emissiveIntensity = 1;
      }
    });
  }, [scene, activePartId, highlightParts, hovered]);

  // 拆解 / 装配时按部件把网格拉到安装位之外，未映射的机架结构保持不动
  useFrame(() => {
    scene.traverse((obj) => {
      const mesh = obj as Mesh;
      if (!mesh.isMesh) return;
      const base = mesh.userData.basePosition as { x: number; y: number; z: number } | undefined;
      if (!base) return;
      const part = mesh.userData.partId as PartId | undefined;
      if (!part) return;
      const factor = explodeFactor(part, explode, settled);
      const offset = explodeOffsetOf(part, [base.x, base.y, base.z]);
      mesh.position.set(
        base.x + offset[0] * factor,
        base.y + offset[1] * factor,
        base.z + offset[2] * factor,
      );
    });
  });

  return (
    <primitive
      object={scene}
      onPointerDown={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        const part = event.object.userData.partId as PartId | undefined;
        if (part) onSelect(part);
      }}
      onPointerOver={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        const part = event.object.userData.partId as PartId | undefined;
        if (part) onHover(part);
      }}
      onPointerOut={() => onHover(null)}
    />
  );
}

/* ------------------------ 真机缺失的 5 件电子件低模 ------------------------ */

/** 实物 GLB 只建了机架、动力与载荷，这 5 件电子件用低模补在实测安装位置 */
export type AuxPartId = 'esc_01' | 'pm_01' | 'rx_01' | 'radio_01' | 'vtx_01';

/**
 * 安装坐标直接取自日志与 Blender 实测（单位米，模型局部坐标）：
 * 电调在机腹中心、电源模块贴顶板左侧、接收机在尾部顶板、
 * 数传与图传分列左右后方，天线朝下避开桨盘。
 */
export const AIRFRAME_AUX_PARTS: Record<
  AuxPartId,
  { label: string; position: [number, number, number] }
> = {
  esc_01: { label: '四合一电调', position: [0, 0.006, 0.04] },
  pm_01: { label: '电源模块', position: [-0.092, 0.074, 0.036] },
  rx_01: { label: '遥控接收机', position: [0.016, 0.08, -0.1] },
  radio_01: { label: '数传电台', position: [-0.1, 0.042, -0.104] },
  vtx_01: { label: '图传', position: [0.116, -0.026, 0.02] },
};

/** 低模统一材质：选中 / 悬停时整体发蓝光，和 GLB 部件的高亮保持一致 */
function AuxBox({
  size,
  position,
  rotation,
  color,
  lit,
  metalness = 0.35,
  roughness = 0.5,
}: {
  size: [number, number, number];
  position?: [number, number, number];
  rotation?: [number, number, number];
  color: string;
  lit: boolean;
  metalness?: number;
  roughness?: number;
}) {
  return (
    <mesh position={position} rotation={rotation} castShadow receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial
        color={lit ? '#7dd3fc' : color}
        emissive={lit ? '#38bdf8' : '#000000'}
        emissiveIntensity={lit ? 0.6 : 0}
        metalness={metalness}
        roughness={roughness}
      />
    </mesh>
  );
}

function AuxCylinder({
  size,
  position,
  rotation,
  color,
  lit,
  metalness = 0.6,
  roughness = 0.35,
}: {
  size: [number, number, number];
  position?: [number, number, number];
  rotation?: [number, number, number];
  color: string;
  lit: boolean;
  metalness?: number;
  roughness?: number;
}) {
  return (
    <mesh position={position} rotation={rotation} castShadow>
      <cylinderGeometry args={[size[0], size[1], size[2], 10]} />
      <meshStandardMaterial
        color={lit ? '#7dd3fc' : color}
        emissive={lit ? '#38bdf8' : '#000000'}
        emissiveIntensity={lit ? 0.6 : 0}
        metalness={metalness}
        roughness={roughness}
      />
    </mesh>
  );
}

/** 单件低模，坐标以安装点为原点；配件库烘焙器也直接复用这套几何 */
export function AirframeAuxPart({ id, lit = false }: { id: AuxPartId; lit?: boolean }) {
  switch (id) {
    case 'esc_01':
      // 四合一电调：PCB + 四颗 MOS + 电容 + 朝下散热齿
      return (
        <>
          <AuxBox size={[0.11, 0.008, 0.085]} color="#14532d" lit={lit} roughness={0.6} />
          {[
            [0.036, 0.026],
            [0.036, -0.026],
            [-0.036, 0.026],
            [-0.036, -0.026],
          ].map(([x, z]) => (
            <AuxBox
              key={`mos-${x}-${z}`}
              size={[0.022, 0.008, 0.026]}
              position={[x, 0.008, z]}
              color="#1f2937"
              lit={lit}
              metalness={0.5}
              roughness={0.4}
            />
          ))}
          <AuxCylinder
            size={[0.009, 0.009, 0.03]}
            position={[0.046, 0.02, 0.03]}
            color="#0b0f14"
            lit={lit}
            metalness={0.2}
          />
          {Array.from({ length: 5 }, (_, index) => (
            <AuxBox
              key={`fin-${index}`}
              size={[0.008, 0.018, 0.07]}
              position={[-0.04 + index * 0.02, -0.014, 0]}
              color="#b08d57"
              lit={lit}
              metalness={0.85}
              roughness={0.3}
            />
          ))}
        </>
      );
    case 'pm_01':
      // 电源模块 PMU：小板 + 电流采样电阻 + XT60 插头 + 排线
      return (
        <>
          <AuxBox size={[0.05, 0.006, 0.032]} color="#14532d" lit={lit} roughness={0.6} />
          <AuxBox
            size={[0.014, 0.01, 0.018]}
            position={[-0.012, 0.008, 0.002]}
            color="#0f172a"
            lit={lit}
            metalness={0.45}
          />
          <AuxBox
            size={[0.016, 0.012, 0.014]}
            position={[0.026, 0.008, 0]}
            color="#facc15"
            lit={lit}
            metalness={0.1}
            roughness={0.5}
          />
          <AuxCylinder
            size={[0.0035, 0.0035, 0.03]}
            position={[-0.032, 0.002, 0.008]}
            rotation={[Math.PI / 2, 0, 0]}
            color="#dc2626"
            lit={lit}
            metalness={0.1}
          />
          <AuxCylinder
            size={[0.0035, 0.0035, 0.03]}
            position={[-0.032, 0.002, -0.002]}
            rotation={[Math.PI / 2, 0, 0]}
            color="#0b0d10"
            lit={lit}
            metalness={0.1}
          />
        </>
      );
    case 'rx_01':
      // 遥控接收机：模块 + 两根 90° 双天线 + 状态灯
      return (
        <>
          <AuxBox
            size={[0.042, 0.009, 0.028]}
            color="#a21caf"
            lit={lit}
            metalness={0.3}
            roughness={0.55}
          />
          {[-1, 1].map((sign) => (
            <AuxCylinder
              key={`ant-${sign}`}
              size={[0.0032, 0.0024, 0.055]}
              position={[sign * 0.016, 0.032, sign * 0.008]}
              rotation={[sign * 0.32, 0, -sign * 0.42]}
              color="#0b0d10"
              lit={lit}
              metalness={0.1}
              roughness={0.7}
            />
          ))}
          <mesh position={[0.014, 0.008, 0]}>
            <sphereGeometry args={[0.0035, 8, 8]} />
            <meshStandardMaterial
              color="#4ade80"
              emissive="#22c55e"
              emissiveIntensity={lit ? 2 : 1.2}
              roughness={0.4}
            />
          </mesh>
        </>
      );
    case 'radio_01':
      // 数传电台：带屏蔽罩的模块 + SMA 座 + 朝下垂的鞭状天线
      return (
        <>
          <AuxBox
            size={[0.062, 0.016, 0.042]}
            color="#6d28d9"
            lit={lit}
            metalness={0.35}
            roughness={0.5}
          />
          <AuxBox
            size={[0.022, 0.006, 0.022]}
            position={[-0.012, 0.011, 0]}
            color="#c3cbd6"
            lit={lit}
            metalness={0.9}
            roughness={0.25}
          />
          <AuxCylinder
            size={[0.006, 0.006, 0.012]}
            position={[0.022, -0.012, 0]}
            color="#98a4b4"
            lit={lit}
            metalness={0.9}
          />
          <AuxCylinder
            size={[0.0032, 0.0024, 0.09]}
            position={[0.022, -0.062, 0]}
            color="#0b0d10"
            lit={lit}
            metalness={0.1}
            roughness={0.7}
          />
        </>
      );
    case 'vtx_01':
      // 图传：蓝色发射模块 + 屏蔽罩 + 朝下的天线
      return (
        <>
          <AuxBox
            size={[0.05, 0.012, 0.034]}
            color="#2563eb"
            lit={lit}
            metalness={0.35}
            roughness={0.5}
          />
          <AuxBox
            size={[0.02, 0.005, 0.02]}
            position={[-0.008, 0.009, 0]}
            color="#c3cbd6"
            lit={lit}
            metalness={0.9}
            roughness={0.25}
          />
          <AuxCylinder
            size={[0.005, 0.005, 0.01]}
            position={[0.018, -0.009, 0]}
            color="#98a4b4"
            lit={lit}
            metalness={0.9}
          />
          <AuxCylinder
            size={[0.003, 0.0022, 0.075]}
            position={[0.018, -0.052, 0]}
            color="#0b0d10"
            lit={lit}
            metalness={0.1}
            roughness={0.7}
          />
        </>
      );
  }
}

/** 把 5 件低模按安装坐标摆进真机，并接上悬停 / 点选联动 */
function AuxParts({
  activePartId,
  highlightParts,
  hovered,
  onHover,
  onSelect,
  explode,
  settled,
}: {
  activePartId: string | null;
  highlightParts?: string[];
  hovered: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: PartId) => void;
  explode: MutableRefObject<number>;
  settled?: PartId[];
}) {
  const groups = useRef<Partial<Record<AuxPartId, Group | null>>>({});
  const ids = Object.keys(AIRFRAME_AUX_PARTS) as AuxPartId[];

  // 低模没有网格级部件标记，按整组做拆解位移，和 GLB 部件保持同一进度
  useFrame(() => {
    ids.forEach((id) => {
      const group = groups.current[id];
      if (!group) return;
      const base = AIRFRAME_AUX_PARTS[id].position;
      const factor = explodeFactor(id, explode, settled);
      const offset = explodeOffsetOf(id, base);
      group.position.set(
        base[0] + offset[0] * factor,
        base[1] + offset[1] * factor,
        base[2] + offset[2] * factor,
      );
    });
  });

  return (
    <>
      {ids.map((id) => {
        const lit =
          activePartId === id || hovered === id || (highlightParts?.includes(id) ?? false);
        return (
          <group
            key={id}
            ref={(group) => {
              groups.current[id] = group;
            }}
            position={AIRFRAME_AUX_PARTS[id].position}
            onPointerDown={(event: ThreeEvent<PointerEvent>) => {
              event.stopPropagation();
              onSelect(id);
            }}
            onPointerOver={(event: ThreeEvent<PointerEvent>) => {
              event.stopPropagation();
              onHover(id);
            }}
            onPointerOut={() => onHover(null)}
          >
            <AirframeAuxPart id={id} lit={lit} />
          </group>
        );
      })}
    </>
  );
}

interface RealAirframeProps {
  variant: AirframeVariant;
  activePartId: string | null;
  /** 装配步骤里需要同时高亮的部件，与 activePartId 取并集 */
  highlightParts?: string[];
  hovered: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: PartId) => void;
  /** 与机体共用同一套变换的叠加内容：数据流走线、标签、地面站 */
  overlay?: ReactNode;
  /** 真机回放姿态：位置与四元数均已在场景坐标下 */
  pose?: AirframePose | null;
  /** 四路归一化油门，驱动桨叶转速 */
  motors?: number[] | null;
  /** 拆解视图：部件沿安装方向拉开，便于看装配关系 */
  explode?: boolean;
  /** 已装配回位的部件，其余部件保持拆开 */
  settled?: PartId[];
  /** 实时孪生位姿按帧率无关的指数平滑跟随，避免 WS 帧率跳动 */
  smooth?: boolean;
}

/** 回放位姿，坐标系与覆盖层一致（外侧 group 的局部坐标） */
export interface AirframePose {
  position: [number, number, number];
  /** [x, y, z, w] */
  quaternion: [number, number, number, number];
}

/**
 * 真机机体：直接用 F:\jianmo 里按实物建的 FBX 转出的 GLB，
 * 保持与原来 DroneModel 相同的场景变换，overlay 里的走线坐标可直接复用。
 */
export function RealAirframe({
  variant,
  activePartId,
  highlightParts,
  hovered,
  onHover,
  onSelect,
  overlay,
  pose,
  motors,
  explode = false,
  settled,
  smooth = false,
}: RealAirframeProps) {
  const progress = useExplodeProgress(explode);
  const poseGroup = useRef<Group>(null);
  const targetPosition = useRef(new Vector3());
  const targetQuaternion = useRef(new Quaternion());
  const poseReady = useRef(false);

  // 实时孪生每收到一帧才更新目标位姿，这里在渲染帧里做指数平滑；
  // alpha 用 1 - exp(-k·dt)，掉帧或高刷屏的跟随速度都一致。
  useFrame((_, delta) => {
    const group = poseGroup.current;
    if (!group) return;
    targetPosition.current.set(
      AIRFRAME_X + (pose?.position[0] ?? 0),
      AIRFRAME_Y + (pose?.position[1] ?? 0),
      pose?.position[2] ?? 0,
    );
    if (pose) {
      const [x, y, z, w] = pose.quaternion;
      targetQuaternion.current.set(x, y, z, w).normalize();
    } else {
      targetQuaternion.current.identity();
    }

    if (!smooth || !poseReady.current) {
      group.position.copy(targetPosition.current);
      group.quaternion.copy(targetQuaternion.current);
      poseReady.current = true;
      return;
    }

    const alpha = smoothingAlpha(delta);
    group.position.lerp(targetPosition.current, alpha);
    group.quaternion.slerp(targetQuaternion.current, alpha);
  });

  return (
    <group position={[0, AIRFRAME_GROUP_Y, 0]} scale={AIRFRAME_GROUP_SCALE}>
      {/* 回放时整机按日志位姿飞起来；旋转支点就是机体中心，静止时这一层是单位变换 */}
      <group ref={poseGroup} scale={AIRFRAME_SCALE}>
        <Suspense fallback={<AirframeLoading />}>
          <AirframeBody
            variant={variant}
            activePartId={activePartId}
            highlightParts={highlightParts}
            hovered={hovered}
            onHover={onHover}
            onSelect={onSelect}
            explode={progress}
            settled={settled}
          />
          <Propellers motors={motors} explode={progress} settled={settled} />
        </Suspense>
        {/* 机架 / 动力 / 载荷来自 GLB，这 5 件电子件用低模补在实测安装位 */}
        <AuxParts
          activePartId={activePartId}
          highlightParts={highlightParts}
          hovered={hovered}
          onHover={onHover}
          onSelect={onSelect}
          explode={progress}
          settled={settled}
        />
      </group>
      {overlay}
    </group>
  );
}

/** 模型还在下载时的占位，避免画布一片空白 */
export function AirframeLoading() {
  return (
    <Html center style={{ pointerEvents: 'none' }}>
      <div className="whitespace-nowrap rounded border border-white/10 bg-slate-950/70 px-2 py-1 text-[10px] text-slate-400">
        真机模型加载中…
      </div>
    </Html>
  );
}
