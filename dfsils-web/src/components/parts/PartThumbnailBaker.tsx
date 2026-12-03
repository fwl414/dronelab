import { Canvas, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useState } from 'react';
import { Box3, PerspectiveCamera, Sphere, Vector3 } from 'three';
import { AIRCRAFT_PARTS } from '../../data/aircraftParts';
import {
  AIRFRAME_AUX_PARTS,
  AirframeAuxPart,
  type AuxPartId,
} from '../dataflow/RealAirframe';
import { DroneModel } from '../lab/DroneModel';

/**
 * 配件卡片 3D 主图烘焙器。
 *
 * 17 张卡片如果各自开一个 Canvas，会占满 WebGL 上下文，浏览器会丢弃最早的那个。
 * 这里只在页面挂一个 320×180 的离屏 Canvas：按顺序把每个部件单独渲染一帧，
 * 用 toDataURL 取回静态图存进缓存，卡片只负责显示图片。
 * 每张图都按该部件的包围盒自动对焦，所以电机、GPS 这类小件也会占满画面。
 *
 * 每个部件烤 4 个方位角，卡片悬停时可以轮播成「旋转预览」，
 * 既不用给每张卡片开 WebGL 上下文，也能看到部件的背面。
 */

const SIZE = { width: 320, height: 180 };

/** 烘焙相机初值：稳定引用，避免重渲染时把 frameCamera 算好的机位重置 */
const BAKER_CAMERA = { position: [4.2, 3, 5.1] as [number, number, number], fov: 38 };

/** 环绕方位角（度）：0 为默认 3/4 视角，依次转一圈 */
const ANGLES = [0, 90, 180, 270];

/** 真机 GLB 缺的 5 件电子件：主图改用与数据流视图相同的低模，保证图物一致 */
const AUX_PART_IDS = new Set<string>(Object.keys(AIRFRAME_AUX_PARTS));

/** 低模只有厘米级，按单件实际尺寸放大到和 DroneModel 部件相近的取景范围 */
const AUX_THUMB_SCALE: Record<AuxPartId, number> = {
  esc_01: 6,
  pm_01: 9,
  rx_01: 10,
  radio_01: 6.5,
  vtx_01: 8,
};

/** 烘焙结果按部件 ID 缓存四个角度，同一会话内只算一次 */
const cache = new Map<string, string[]>();
const listeners = new Set<() => void>();
let snapshot: Record<string, string[]> = {};

function publish() {
  snapshot = Object.fromEntries(cache);
  listeners.forEach((notify) => notify());
}

/** 给卡片用：订阅已烘焙好的多角度主图 */
export function usePartThumbnails(): Record<string, string[]> {
  const [value, setValue] = useState(snapshot);
  useEffect(() => {
    const notify = () => setValue(snapshot);
    listeners.add(notify);
    notify();
    return () => {
      listeners.delete(notify);
    };
  }, []);
  return value;
}

/** 相机绕包围盒中心转到指定方位角，留一点边距 */
function frameCamera(camera: PerspectiveCamera, box: Box3, azimuth: number) {
  const center = box.getCenter(new Vector3());
  const radius = Math.max(box.getBoundingSphere(new Sphere()).radius, 0.4);
  const fov = (camera.fov * Math.PI) / 180;
  const distance = (radius / Math.sin(fov / 2)) * 1.22;
  const direction = new Vector3(0.85, 0.62, 1)
    .normalize()
    .applyAxisAngle(new Vector3(0, 1, 0), (azimuth * Math.PI) / 180);

  camera.position.copy(center).add(direction.multiplyScalar(distance));
  camera.near = Math.max(0.01, distance - radius * 2);
  camera.far = distance + radius * 4;
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}

function Baker({
  ids,
  onBake,
}: {
  ids: string[];
  onBake: (id: string, angleIndex: number, url: string) => void;
}) {
  const { gl, scene, camera } = useThree();
  const [partIndex, setPartIndex] = useState(0);
  const [angleIndex, setAngleIndex] = useState(0);
  const current = ids[partIndex];

  useEffect(() => {
    if (!current) return;
    let raf = 0;
    let attempts = 0;

    // 等一帧，让当前部件的节点真正挂进场景后再测包围盒
    const bake = () => {
      raf = window.requestAnimationFrame(() => {
        attempts += 1;
        const box = new Box3().setFromObject(scene);
        if (box.isEmpty() && attempts < 4) {
          bake();
          return;
        }

        frameCamera(camera as PerspectiveCamera, box, ANGLES[angleIndex]);
        gl.render(scene, camera);
        onBake(current, angleIndex, gl.domElement.toDataURL('image/png'));

        // 一个部件烤完四个角度再换下一个，全部烤完就停下
        if (angleIndex < ANGLES.length - 1) {
          setAngleIndex(angleIndex + 1);
          return;
        }
        setAngleIndex(0);
        setPartIndex(partIndex + 1);
      });
    };

    bake();
    return () => window.cancelAnimationFrame(raf);
  }, [angleIndex, current, camera, gl, onBake, partIndex, scene]);

  // 这 5 件在真机 GLB 里没有网格，主图直接渲染数据流视图里的同一套低模
  if (current && AUX_PART_IDS.has(current)) {
    const id = current as AuxPartId;
    return (
      <group scale={AUX_THUMB_SCALE[id]}>
        <AirframeAuxPart id={id} />
      </group>
    );
  }

  return (
    <DroneModel
      activePartId={null}
      hovered={null}
      onHover={() => undefined}
      onSelect={() => undefined}
      visibleParts={current ? [current] : []}
      showHotspots={false}
    />
  );
}

/** 挂在配件库页面，自身不可见，也不接收鼠标事件 */
export function PartThumbnailBaker() {
  const handleBake = useCallback((id: string, angleIndex: number, url: string) => {
    const frames = cache.get(id) ?? [];
    if (frames[angleIndex]) return;
    frames[angleIndex] = url;
    cache.set(id, frames);
    publish();
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed left-[-9999px] top-0 h-[180px] w-[320px] overflow-hidden"
    >
      <Canvas
        frameloop="never"
        dpr={1}
        gl={{ alpha: true, antialias: true, preserveDrawingBuffer: true }}
        camera={BAKER_CAMERA}
        style={{ width: SIZE.width, height: SIZE.height }}
      >
        <hemisphereLight args={['#dbeafe', '#0b1120', 0.6]} />
        <ambientLight intensity={0.4} />
        <directionalLight position={[5, 8, 4]} intensity={2.6} />
        <directionalLight position={[-5, 3, -4]} intensity={0.9} color="#22d3ee" />
        <directionalLight position={[0, 4, -6]} intensity={1.1} color="#7dd3fc" />
        <Baker ids={AIRCRAFT_PARTS.map((part) => part.id)} onBake={handleBake} />
      </Canvas>
    </div>
  );
}
