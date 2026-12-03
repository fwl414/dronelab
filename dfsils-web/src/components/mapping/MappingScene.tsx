import { Edges, Line, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  PerspectiveCamera,
  Vector3,
} from 'three';
import {
  MAPPING_OBSTACLES,
  MAPPING_WORLD_SIZE,
  type CloudPoint,
  type MappingRobot,
} from '../../data/mappingScene';
import type { Point2 } from '../../lib/mappingPlanner';

export interface DronePose {
  x: number;
  z: number;
  /** 机头朝向：0 指向 +z，正角度绕 y 轴旋转 */
  heading: number;
}

interface MappingSceneProps {
  robot: MappingRobot;
  points: CloudPoint[];
  poseRef: MutableRefObject<DronePose>;
  /** 含起点的完整折线，用于绘制航线 */
  route: Point2[];
  target: Point2 | null;
  /** 建图开关：关闭时激光点云不再新增 */
  mapping: boolean;
  /** 地图重置计数，变化时清空已揭示的点 */
  resetKey: number;
  onPick: (point: Point2) => void;
  onCoverage: (ratio: number) => void;
}

/** 无人机巡航高度 */
export const CRUISE_ALTITUDE = 1.45;

/** 建筑物的暗色体块 */
function ObstacleBlocks() {
  return (
    <group>
      {MAPPING_OBSTACLES.map((obstacle) => (
        <mesh
          key={obstacle.id}
          position={[obstacle.x, obstacle.height / 2, obstacle.z]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[obstacle.width, obstacle.height, obstacle.depth]} />
          <meshStandardMaterial color="#142135" roughness={0.82} metalness={0.22} />
          <Edges color="#2f5477" />
        </mesh>
      ))}
    </group>
  );
}

/** 可见范围边界：用一圈细线标出扫描世界，避免误以为地图无限大 */
function WorldBounds() {
  const half = MAPPING_WORLD_SIZE / 2;
  const corners: [number, number, number][] = [
    [-half, 0.02, -half],
    [half, 0.02, -half],
    [half, 0.02, half],
    [-half, 0.02, half],
    [-half, 0.02, -half],
  ];
  return (
    <Line points={corners} color="#1e3a5f" lineWidth={1} transparent opacity={0.7} />
  );
}

/**
 * 激光点云：未扫到的点统一压到地面以下，进入雷达半径后才“抬”回真实位置。
 * 这样建图过程就是点云从无到有的增量揭示，和实机建图观感一致。
 */
function LidarCloud({
  points,
  poseRef,
  robot,
  mapping,
  resetKey,
  onCoverage,
}: {
  points: CloudPoint[];
  poseRef: MutableRefObject<DronePose>;
  robot: MappingRobot;
  mapping: boolean;
  resetKey: number;
  onCoverage: (ratio: number) => void;
}) {
  const geometry = useMemo(() => {
    const geo = new BufferGeometry();
    const positions = new Float32Array(points.length * 3);
    const colors = new Float32Array(points.length * 3);
    const low = new Color('#38bdf8');
    const high = new Color('#e879f9');
    const color = new Color();
    points.forEach((point, index) => {
      positions[index * 3] = point.x;
      positions[index * 3 + 1] = -40;
      positions[index * 3 + 2] = point.z;
      // 低处青蓝、高处品红，高度层次一眼可见
      color.copy(low).lerp(high, Math.min(1, Math.max(0, point.y / 3.2)));
      colors[index * 3] = color.r;
      colors[index * 3 + 1] = color.g;
      colors[index * 3 + 2] = color.b;
    });
    geo.setAttribute('position', new BufferAttribute(positions, 3));
    geo.setAttribute('color', new BufferAttribute(colors, 3));
    return geo;
  }, [points]);

  const revealed = useRef<Uint8Array>(new Uint8Array(points.length));
  const revealedCount = useRef(0);
  const lastReport = useRef(0);
  const coverageRef = useRef(onCoverage);
  coverageRef.current = onCoverage;

  // 机型切换或手动重置时，把点全部收回去
  useEffect(() => {
    revealed.current.fill(0);
    revealedCount.current = 0;
    const attribute = geometry.getAttribute('position') as BufferAttribute;
    for (let index = 0; index < points.length; index += 1) {
      attribute.setY(index, -40);
    }
    attribute.needsUpdate = true;
    coverageRef.current(0);
  }, [geometry, points.length, resetKey]);

  useFrame((state) => {
    if (!mapping) return;
    const pose = poseRef.current;
    const rangeSquared = robot.lidarRange * robot.lidarRange;
    const attribute = geometry.getAttribute('position') as BufferAttribute;
    let changed = false;

    for (let index = 0; index < points.length; index += 1) {
      if (revealed.current[index]) continue;
      const point = points[index];
      const dx = point.x - pose.x;
      const dz = point.z - pose.z;
      if (dx * dx + dz * dz > rangeSquared) continue;
      revealed.current[index] = 1;
      revealedCount.current += 1;
      attribute.setXYZ(index, point.x, point.y, point.z);
      changed = true;
    }

    if (changed) attribute.needsUpdate = true;

    // 覆盖率上报限流到 4Hz，避免每帧都触发 React 更新
    if (state.clock.elapsedTime - lastReport.current > 0.25) {
      lastReport.current = state.clock.elapsedTime;
      coverageRef.current(revealedCount.current / Math.max(1, points.length));
    }
  });

  return (
    <points geometry={geometry} frustumCulled={false}>
      <pointsMaterial
        size={0.075}
        vertexColors
        sizeAttenuation
        transparent
        opacity={0.92}
        depthWrite={false}
      />
    </points>
  );
}

/** 程序化四旋翼：机身、四臂、电机、旋转桨叶与起落架 */
function Quadcopter({
  robot,
  poseRef,
}: {
  robot: MappingRobot;
  poseRef: MutableRefObject<DronePose>;
}) {
  const group = useRef<Group>(null);
  const rotors = useRef<(Group | null)[]>([]);
  const arms: [number, number][] = [
    [0.34, 0.34],
    [-0.34, 0.34],
    [0.34, -0.34],
    [-0.34, -0.34],
  ];

  useFrame((_, delta) => {
    const pose = poseRef.current;
    if (group.current) {
      group.current.position.set(pose.x, CRUISE_ALTITUDE, pose.z);
      group.current.rotation.y = pose.heading;
    }
    rotors.current.forEach((rotor) => {
      if (rotor) rotor.rotation.y += delta * 46;
    });
  });

  return (
    <group ref={group} scale={robot.scale}>
      <mesh castShadow>
        <boxGeometry args={[0.46, 0.13, 0.46]} />
        <meshStandardMaterial color={robot.color} roughness={0.38} metalness={0.35} />
      </mesh>
      {/* 机头指向标 */}
      <mesh position={[0, 0.02, 0.29]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.05, 0.14, 12]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.5} />
      </mesh>

      {arms.map(([x, z], index) => {
        const angle = Math.atan2(x, z);
        const length = Math.hypot(x, z);
        return (
          <group key={`${x}-${z}`}>
            <mesh position={[x / 2, 0, z / 2]} rotation={[0, angle, 0]} castShadow>
              <boxGeometry args={[0.07, 0.045, length]} />
              <meshStandardMaterial color="#94a3b8" roughness={0.55} metalness={0.3} />
            </mesh>
            <mesh position={[x, 0.01, z]} castShadow>
              <cylinderGeometry args={[0.055, 0.06, 0.1, 14]} />
              <meshStandardMaterial color="#cbd5e1" roughness={0.4} metalness={0.55} />
            </mesh>
            <group
              ref={(node) => {
                rotors.current[index] = node;
              }}
              position={[x, 0.09, z]}
            >
              <mesh>
                <boxGeometry args={[0.4, 0.012, 0.05]} />
                <meshStandardMaterial color="#e2e8f0" transparent opacity={0.62} />
              </mesh>
              <mesh rotation={[0, Math.PI / 2, 0]}>
                <boxGeometry args={[0.4, 0.012, 0.05]} />
                <meshStandardMaterial color="#e2e8f0" transparent opacity={0.62} />
              </mesh>
            </group>
          </group>
        );
      })}

      {/* 起落架 */}
      {[0.14, -0.14].map((x) => (
        <mesh key={x} position={[x, -0.12, 0]} castShadow>
          <boxGeometry args={[0.03, 0.16, 0.34]} />
          <meshStandardMaterial color="#64748b" roughness={0.6} />
        </mesh>
      ))}
      {/* 机腹传感器吊舱 */}
      <mesh position={[0, -0.11, 0]}>
        <boxGeometry args={[0.16, 0.09, 0.16]} />
        <meshStandardMaterial color="#0f172a" roughness={0.5} metalness={0.4} />
      </mesh>
    </group>
  );
}

/** 目标点标记：地面双环 + 悬空光点 + 竖向虚线 */
function TargetMarker({ goal }: { goal: Point2 }) {
  return (
    <group position={[goal.x, 0, goal.z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <ringGeometry args={[0.42, 0.54, 36]} />
        <meshBasicMaterial color="#f472b6" transparent opacity={0.9} side={DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <ringGeometry args={[0.14, 0.2, 28]} />
        <meshBasicMaterial color="#fbcfe8" transparent opacity={0.85} side={DoubleSide} />
      </mesh>
      <mesh position={[0, CRUISE_ALTITUDE, 0]}>
        <sphereGeometry args={[0.085, 14, 14]} />
        <meshBasicMaterial color="#f472b6" toneMapped={false} />
      </mesh>
      <Line
        points={[
          [0, 0.05, 0],
          [0, CRUISE_ALTITUDE, 0],
        ]}
        color="#f472b6"
        lineWidth={1}
        transparent
        opacity={0.45}
        dashed
        dashSize={0.8}
        gapSize={0.45}
      />
    </group>
  );
}

/**
 * 手动双视口渲染：主相机全屏 + 右下角前视相机 PiP。
 * 一旦 useFrame 的优先级大于 0，R3F 就不再自动渲染，所以主画面也在这里画。
 */
function DoubleViewport({ poseRef }: { poseRef: MutableRefObject<DronePose> }) {
  const { gl, scene, camera, size } = useThree();
  const pipCamera = useMemo(() => new PerspectiveCamera(72, 1.6, 0.1, 120), []);
  const focus = useMemo(() => new Vector3(), []);

  useFrame(() => {
    const pose = poseRef.current;
    // 前视相机放在机头略前，看向前方 4m 处
    const forwardX = Math.sin(pose.heading);
    const forwardZ = Math.cos(pose.heading);
    pipCamera.position.set(pose.x + forwardX * 0.3, CRUISE_ALTITUDE - 0.04, pose.z + forwardZ * 0.3);
    focus.set(pose.x + forwardX * 4, CRUISE_ALTITUDE - 0.5, pose.z + forwardZ * 4);
    pipCamera.lookAt(focus);
    pipCamera.updateProjectionMatrix();

    gl.setScissorTest(false);
    gl.setViewport(0, 0, size.width, size.height);
    gl.render(scene, camera);

    const width = Math.min(244, size.width * 0.34);
    const height = width / 1.6;
    const x = size.width - width - 16;
    const y = 16;
    gl.setViewport(x, y, width, height);
    gl.setScissor(x, y, width, height);
    gl.setScissorTest(true);
    gl.render(scene, pipCamera);
    gl.setScissorTest(false);
  }, 1);

  return null;
}

function SceneContents({
  robot,
  points,
  poseRef,
  route,
  target,
  mapping,
  resetKey,
  onPick,
  onCoverage,
}: MappingSceneProps) {
  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    // 拖动旋转视角时也会触发 click，位移超过阈值就当作拖拽
    if (event.delta > 4) return;
    event.stopPropagation();
    onPick({ x: event.point.x, z: event.point.z });
  };

  return (
    <>
      <color attach="background" args={['#050a12']} />
      <fog attach="fog" args={['#050a12', 26, 58]} />
      <hemisphereLight args={['#dbeafe', '#050a12', 0.75]} />
      <ambientLight intensity={0.42} />
      <directionalLight
        position={[10, 16, 8]}
        intensity={2.2}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
        shadow-camera-far={48}
      />
      <directionalLight position={[-8, 6, -6]} intensity={0.7} color="#38bdf8" />

      {/* 地面：点击即可设置目标点 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow onClick={handleClick}>
        <planeGeometry args={[MAPPING_WORLD_SIZE, MAPPING_WORLD_SIZE]} />
        <meshStandardMaterial color="#0a1422" roughness={0.95} metalness={0.05} />
      </mesh>
      <gridHelper args={[MAPPING_WORLD_SIZE, 24, '#1f4460', '#0e1f2f']} position={[0, 0.008, 0]} />

      <WorldBounds />
      <ObstacleBlocks />

      <LidarCloud
        points={points}
        poseRef={poseRef}
        robot={robot}
        mapping={mapping}
        resetKey={resetKey}
        onCoverage={onCoverage}
      />

      {target && <TargetMarker goal={target} />}

      {route.length > 1 && (
        <>
          <Line
            points={route.map((point) => [point.x, CRUISE_ALTITUDE, point.z] as [number, number, number])}
            color="#22d3ee"
            lineWidth={7}
            transparent
            opacity={0.14}
            raycast={() => undefined}
          />
          <Line
            points={route.map((point) => [point.x, CRUISE_ALTITUDE, point.z] as [number, number, number])}
            color="#22d3ee"
            lineWidth={2.2}
            dashed
            dashSize={0.42}
            gapSize={0.24}
            raycast={() => undefined}
          />
        </>
      )}

      <Quadcopter robot={robot} poseRef={poseRef} />
      <DoubleViewport poseRef={poseRef} />

      <OrbitControls
        target={[0, 1, 0]}
        enablePan={false}
        minDistance={8}
        maxDistance={34}
        maxPolarAngle={Math.PI / 2.06}
      />
    </>
  );
}

/** 实时建图 3D 视口：障碍物、激光点云、航线、机型与 PiP 前视画面 */
export default function MappingScene(props: MappingSceneProps) {
  return (
    <Canvas
      shadows
      dpr={[1, 1.8]}
      camera={{ position: [12, 13, 15], fov: 42, far: 120 }}
      style={{ cursor: 'crosshair' }}
    >
      <SceneContents {...props} />
    </Canvas>
  );
}
