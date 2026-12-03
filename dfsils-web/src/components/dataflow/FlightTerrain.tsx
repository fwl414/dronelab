import { Line, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { Mountain, Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Color, Float32BufferAttribute, PlaneGeometry, type Mesh } from 'three';
import { fetchTwinLog, fetchTwinLogs, type TwinLogInfo } from '../../api/twin';
import {
  TERRAIN_SIZE,
  buildTerrainRoute,
  terrainHeightAt,
  type TerrainRoute,
} from '../../lib/flightTerrain';
import type { TwinReplay } from '../../lib/twinReplay';

/** 地形网格分辨率：48×48 足够看出丘陵起伏，顶点数也不至于拖慢渲染 */
const TERRAIN_SEGMENTS = 48;

/** 回放头状态放在 ref 里，每帧推进不触发 React 重渲染 */
interface PlayHandle {
  value: number;
  playing: boolean;
}

function Terrain() {
  const geometry = useMemo(() => {
    const geo = new PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
    geo.rotateX(-Math.PI / 2);
    const position = geo.attributes.position;
    const colors = new Float32Array(position.count * 3);
    const low = new Color('#26473d');
    const mid = new Color('#506a58');
    const high = new Color('#93856b');
    const color = new Color();

    for (let index = 0; index < position.count; index += 1) {
      const x = position.getX(index);
      const z = position.getZ(index);
      const height = terrainHeightAt(x, z);
      position.setY(index, height);
      // 按高度从谷底深绿过渡到山脊灰褐，低模也有层次
      const t = Math.max(0, Math.min(1, (height + 1.4) / 2.2));
      if (t < 0.5) {
        color.copy(low).lerp(mid, t / 0.5);
      } else {
        color.copy(mid).lerp(high, (t - 0.5) / 0.5);
      }
      colors[index * 3] = color.r;
      colors[index * 3 + 1] = color.g;
      colors[index * 3 + 2] = color.b;
    }

    geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }, []);

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial
        vertexColors
        flatShading
        roughness={0.9}
        metalness={0.05}
        emissive="#0f1f1a"
        emissiveIntensity={0.35}
      />
    </mesh>
  );
}

function RouteScene({
  route,
  play,
}: {
  route: TerrainRoute;
  play: MutableRefObject<PlayHandle>;
}) {
  const head = useRef<Mesh>(null);
  const ring = useRef<Mesh>(null);

  // 每隔一段拉一条垂线到地面，航线与地形的高差一眼可见
  const drops = useMemo(() => {
    const result: { key: string; points: [[number, number, number], [number, number, number]] }[] =
      [];
    for (let index = 0; index < route.points.length; index += 14) {
      const point = route.points[index];
      result.push({
        key: `drop-${index}`,
        points: [point, [point[0], terrainHeightAt(point[0], point[2]) + 0.04, point[2]]],
      });
    }
    return result;
  }, [route]);

  useFrame((_, delta) => {
    const state = play.current;
    // 整条航线用 18 秒走完，长日志也能快速看完整段
    if (state.playing) state.value = (state.value + delta / 18) % 1;
    const lastIndex = route.points.length - 1;
    const index = Math.min(lastIndex, Math.floor(state.value * lastIndex));
    const point = route.points[index];
    if (head.current) head.current.position.set(point[0], point[1], point[2]);
    if (ring.current) {
      ring.current.position.set(point[0], terrainHeightAt(point[0], point[2]) + 0.03, point[2]);
    }
  });

  return (
    <group>
      <Terrain />

      {/* 航线本体：外圈辉光 + 速度着色主线 */}
      <Line
        points={route.points}
        color="#22d3ee"
        lineWidth={6}
        transparent
        opacity={0.12}
        raycast={() => undefined}
      />
      <Line
        points={route.points}
        vertexColors={route.colors}
        lineWidth={2.4}
        raycast={() => undefined}
      />
      {drops.map((drop) => (
        <Line
          key={drop.key}
          points={drop.points}
          color="#38bdf8"
          lineWidth={0.8}
          transparent
          opacity={0.22}
          raycast={() => undefined}
        />
      ))}

      {/* 起点与终点 */}
      <mesh position={route.start}>
        <sphereGeometry args={[0.12, 12, 12]} />
        <meshBasicMaterial color="#22c55e" toneMapped={false} />
      </mesh>
      <mesh position={route.end}>
        <sphereGeometry args={[0.12, 12, 12]} />
        <meshBasicMaterial color="#fb7185" toneMapped={false} />
      </mesh>

      {/* 回放头：空中光点 + 地面投影环 */}
      <mesh ref={head}>
        <sphereGeometry args={[0.17, 16, 16]} />
        <meshBasicMaterial color="#fbbf24" toneMapped={false} />
      </mesh>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.18, 0.27, 24]} />
        <meshBasicMaterial color="#fbbf24" transparent opacity={0.6} side={2} />
      </mesh>
    </group>
  );
}

/** 下拉里的短名，保留机型编号、帧数与时长 */
function logLabel(log: TwinLogInfo): string {
  const model = /^twin_log_(\d+)/.exec(log.name)?.[1] ?? log.name.replace(/\.jsonl$/i, '');
  return `#${model} · ${log.frames} 帧 / ${log.durationS.toFixed(0)} s`;
}

/**
 * 三维地形与航线复原：程序化低模地形 + 日志 N/E 航迹。
 * 与机体近景视图相互独立，用来从整段飞行的角度回看航线与高度。
 */
export default function FlightTerrain() {
  const [logs, setLogs] = useState<TwinLogInfo[]>([]);
  const [logName, setLogName] = useState('');
  const [replay, setReplay] = useState<TwinReplay | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(true);
  const play = useRef<PlayHandle>({ value: 0, playing: true });

  useEffect(() => {
    let cancelled = false;
    fetchTwinLogs()
      .then(({ files }) => {
        if (cancelled) return;
        setLogs(files);
        if (files.length > 0) {
          setLogName(files[0].name);
        } else {
          setLoading(false);
          setError('后端未启动，或日志目录里没有可复用的架次');
        }
      })
      .catch((cause) => {
        if (cancelled) return;
        setLoading(false);
        setError((cause as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!logName) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    play.current = { value: 0, playing: true };
    setPlaying(true);
    fetchTwinLog(logName)
      .then((data) => {
        if (!cancelled) setReplay(data);
      })
      .catch((cause) => {
        if (!cancelled) setError((cause as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [logName]);

  const route = useMemo(() => (replay ? buildTerrainRoute(replay.frames) : null), [replay]);

  const togglePlaying = () => {
    const next = !playing;
    play.current.playing = next;
    setPlaying(next);
  };

  return (
    <section className="mt-5 overflow-hidden rounded-xl border border-line bg-panel/60">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
        <p className="flex items-center gap-1.5 text-xs text-slate-300">
          <Mountain size={13} className="text-accent" />
          三维地形 · 航线复原
          <span className="hidden text-[10px] text-slate-600 sm:inline">
            无高程数据，地形为程序化丘陵；航线与回放头来自日志 N/E
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
          {logs.length > 1 && (
            <label className="flex items-center gap-1">
              日志
              <select
                value={logName}
                onChange={(event) => setLogName(event.target.value)}
                disabled={loading}
                aria-label="选择地形航线日志"
                className="max-w-[200px] rounded border border-line/70 bg-slate-950/80 px-1 py-0.5 text-[10px] text-slate-200 disabled:opacity-60"
              >
                {logs.map((item) => (
                  <option key={item.name} value={item.name}>
                    {logLabel(item)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            onClick={togglePlaying}
            disabled={!route}
            aria-label="切换三维航线回放头"
            className="inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-slate-300 transition-colors hover:border-accent/40 hover:text-accent disabled:opacity-40"
          >
            {playing ? <Pause size={10} /> : <Play size={10} />}
            {playing ? '航线运行' : '航线暂停'}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.001}
            defaultValue={0}
            disabled={!route}
            aria-label="拖动定位航线回放头"
            onChange={(event) => {
              play.current.value = Number(event.target.value);
            }}
            className="h-1 w-24 accent-cyan-400"
          />
        </div>
      </div>

      {error ? (
        <p className="m-4 rounded border border-dashed border-line px-3 py-2 text-[11px] text-slate-500">
          {error}
        </p>
      ) : loading ? (
        <p className="m-4 text-[11px] text-slate-500">正在载入真机航线…</p>
      ) : route ? (
        <>
          <div className="relative mt-3 h-[360px]">
            <Canvas shadows dpr={[1, 1.8]} camera={{ position: [11, 9, 11], fov: 42 }}>
              <color attach="background" args={['#070d18']} />
              <fog attach="fog" args={['#070d18', 22, 48]} />
              <hemisphereLight args={['#c7e4ff', '#0b1120', 1.1]} />
              <ambientLight intensity={0.5} />
              <directionalLight
                position={[8, 12, 6]}
                intensity={2.2}
                castShadow
                shadow-mapSize={[1024, 1024]}
              />
              <RouteScene route={route} play={play} />
              <OrbitControls
                target={[0, 1.6, 0]}
                enablePan={false}
                minDistance={7}
                maxDistance={26}
                maxPolarAngle={Math.PI / 2.08}
              />
            </Canvas>

            <div className="pointer-events-none absolute left-4 top-3 flex flex-col gap-0.5 rounded border border-line/60 bg-slate-950/65 px-2 py-1 text-[9px] text-slate-400 backdrop-blur-sm">
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                起飞点
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                结束点
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-300" />
                回放头
              </span>
              <span className="text-slate-600">拖动旋转 · 滚轮缩放</span>
            </div>
            <p className="pointer-events-none absolute bottom-3 right-4 text-[9px] text-slate-600">
              航线按飞行包络等比缩放，高度为相对值
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 px-4 py-3 sm:grid-cols-4">
            <div className="rounded-lg border border-line/70 bg-slate-950/40 px-2.5 py-1.5">
              <span className="block text-[9px] text-slate-500">航迹采样</span>
              <b className="font-mono text-[13px] font-medium text-slate-200">
                {route.points.length} 点
              </b>
            </div>
            <div className="rounded-lg border border-line/70 bg-slate-950/40 px-2.5 py-1.5">
              <span className="block text-[9px] text-slate-500">峰值水平速度</span>
              <b className="font-mono text-[13px] font-medium text-cyan-300">
                {route.maxSpeedMs.toFixed(1)} m/s
              </b>
            </div>
            <div className="rounded-lg border border-line/70 bg-slate-950/40 px-2.5 py-1.5">
              <span className="block text-[9px] text-slate-500">最大高度</span>
              <b className="font-mono text-[13px] font-medium text-slate-200">
                {replay ? replay.maxAltitudeM.toFixed(1) : '--'} m
              </b>
            </div>
            <div className="rounded-lg border border-line/70 bg-slate-950/40 px-2.5 py-1.5">
              <span className="block text-[9px] text-slate-500">日志时长</span>
              <b className="font-mono text-[13px] font-medium text-slate-200">
                {replay ? `${replay.durationS.toFixed(0)} s` : '--'}
              </b>
            </div>
          </div>
        </>
      ) : (
        <p className="m-4 text-[11px] text-slate-500">这份日志的帧数不足，无法生成航线。</p>
      )}
    </section>
  );
}
