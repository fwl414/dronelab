import {
  Activity,
  BatteryMedium,
  Compass,
  Crosshair,
  Gauge,
  Layers,
  MapPin,
  Pause,
  Play,
  Radar,
  RotateCcw,
  Route as RouteIcon,
  Target,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MappingScene, { type DronePose } from '../components/mapping/MappingScene';
import {
  MAPPING_OBSTACLES,
  MAPPING_ROBOTS,
  MAPPING_START,
  MAPPING_TARGETS,
  MAPPING_WORLD_SIZE,
  samplePointCloud,
  type MappingRobot,
} from '../data/mappingScene';
import { planPath, type Point2 } from '../lib/mappingPlanner';

/** 仿真步长（秒）：120ms 推进一次，肉眼连贯又不会过度重渲染 */
const TICK_SECONDS = 0.12;

function SectionTitle({ icon: Icon, children }: { icon: typeof Radar; children: string }) {
  return (
    <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-300">
      <Icon size={13} className="text-accent" />
      {children}
    </p>
  );
}

function rowClass(active: boolean): string {
  return [
    'w-full rounded-lg border px-2.5 py-2 text-left transition-colors',
    active
      ? 'border-accent/50 bg-accent/10'
      : 'border-line/70 bg-slate-950/40 hover:border-accent/30 hover:bg-white/5',
  ].join(' ');
}

/**
 * 实时建图与航线规划
 * 对应素材视频中的「探索工作台」：选择机型 → 激光点云实时建图 → 点击目标规划航线 → 自动飞行，
 * 右下角为机头前视相机 PiP，左侧同步显示遥测与多传感器融合状态。
 */
export default function Mapping() {
  const points = useMemo(() => samplePointCloud(), []);
  const [robotId, setRobotId] = useState(MAPPING_ROBOTS[1].id);
  const robot: MappingRobot =
    MAPPING_ROBOTS.find((item) => item.id === robotId) ?? MAPPING_ROBOTS[1];

  const [mapping, setMapping] = useState(false);
  const [flying, setFlying] = useState(false);
  const [path, setPath] = useState<Point2[]>([]);
  const [route, setRoute] = useState<Point2[]>([]);
  const [target, setTarget] = useState<Point2 | null>(null);
  const [coverage, setCoverage] = useState(0);
  const [resetKey, setResetKey] = useState(0);
  const [notice, setNotice] = useState('先开建图扫描环境，再点击地面或右侧目标点规划航线');
  const [telemetry, setTelemetry] = useState({
    x: MAPPING_START.x,
    z: MAPPING_START.z,
    heading: 0,
    battery: 100,
  });

  const poseRef = useRef<DronePose>({ x: MAPPING_START.x, z: MAPPING_START.z, heading: 0 });
  const pathRef = useRef<Point2[]>([]);
  const batteryRef = useRef(100);

  // 飞行推进：沿航点逐段前进，抵达后弹出下一段
  useEffect(() => {
    if (!flying) return undefined;
    const timer = window.setInterval(() => {
      const pose = poseRef.current;
      const list = pathRef.current;
      if (list.length === 0) {
        setFlying(false);
        return;
      }
      const next = list[0];
      const dx = next.x - pose.x;
      const dz = next.z - pose.z;
      const distance = Math.hypot(dx, dz);
      const step = robot.speed * TICK_SECONDS;
      pose.heading = Math.atan2(dx, dz);

      if (distance <= step || distance < 0.02) {
        pose.x = next.x;
        pose.z = next.z;
        const rest = list.slice(1);
        pathRef.current = rest;
        setPath(rest);
        if (rest.length === 0) setFlying(false);
      } else {
        pose.x += (dx / distance) * step;
        pose.z += (dz / distance) * step;
      }
    }, TICK_SECONDS * 1000);
    return () => window.clearInterval(timer);
  }, [flying, robot.speed]);

  // 遥测面板：200ms 刷新一次，顺便按飞行时间消耗电量
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (flying) {
        batteryRef.current = Math.max(0, batteryRef.current - 0.18);
      }
      const pose = poseRef.current;
      setTelemetry({
        x: pose.x,
        z: pose.z,
        heading: pose.heading,
        battery: batteryRef.current,
      });
    }, 200);
    return () => window.clearInterval(timer);
  }, [flying]);

  const handleCoverage = useCallback((ratio: number) => setCoverage(ratio), []);

  const planTo = useCallback((goal: Point2) => {
    const pose = poseRef.current;
    const waypoints = planPath({ x: pose.x, z: pose.z }, goal, MAPPING_OBSTACLES, {
      bounds: MAPPING_WORLD_SIZE / 2,
      cell: 0.5,
      inflate: 0.45,
    });
    setTarget(goal);
    if (waypoints.length === 0) {
      pathRef.current = [];
      setPath([]);
      setRoute([]);
      setFlying(false);
      setNotice('目标点落在障碍物内或不可达，请换一个位置');
      return;
    }

    const start = { x: pose.x, z: pose.z };
    const polyline = [start, ...waypoints];
    let length = 0;
    for (let index = 1; index < polyline.length; index += 1) {
      length += Math.hypot(
        polyline[index].x - polyline[index - 1].x,
        polyline[index].z - polyline[index - 1].z,
      );
    }
    setRoute(polyline);
    pathRef.current = waypoints;
    setPath(waypoints);
    setFlying(false);
    setNotice(`航线已规划：${waypoints.length} 个航点，全程约 ${length.toFixed(1)} m`);
  }, []);

  const toggleFlight = () => {
    if (!flying && path.length === 0) {
      setNotice('当前没有可执行航线，请先点击地面或预设目标点');
      return;
    }
    setFlying((value) => !value);
    setNotice(flying ? '自动飞行已暂停，航点保持不变' : '开始沿航线自动飞行');
  };

  const resetFlight = () => {
    setFlying(false);
    pathRef.current = [];
    setPath([]);
    setRoute([]);
    setTarget(null);
    poseRef.current = { x: MAPPING_START.x, z: MAPPING_START.z, heading: 0 };
    setNotice('已回到起飞点，航线与目标点清空');
  };

  const toggleMapping = () => {
    setMapping((value) => !value);
    setNotice(mapping ? '建图已暂停，已扫描点云保持当前结果' : '激光雷达开始扫描，未扫区域仍为空白');
  };

  const resetMap = () => {
    setResetKey((value) => value + 1);
    setCoverage(0);
    setMapping(false);
    setNotice('地图已重置，点云清空；重新开始建图即可再次扫描');
  };

  const selectRobot = (next: MappingRobot) => {
    setRobotId(next.id);
    setFlying(false);
    setMapping(false);
    setResetKey((value) => value + 1);
    setCoverage(0);
    pathRef.current = [];
    setPath([]);
    setRoute([]);
    setTarget(null);
    batteryRef.current = 100;
    poseRef.current = { x: MAPPING_START.x, z: MAPPING_START.z, heading: 0 };
    setNotice(`已切换机型：${next.name}，地图与航线已重置`);
  };

  const headingDegrees = ((telemetry.heading * 180) / Math.PI + 360) % 360;
  const fusion = [
    { label: 'RTK 定位', value: '固定解', ok: true },
    {
      label: '激光雷达',
      value: mapping ? `扫描中 · ${robot.lidarRange.toFixed(1)} m` : `待机 · ${robot.lidarRange.toFixed(1)} m`,
      ok: mapping,
    },
    { label: '视觉里程计', value: flying ? '跟踪中' : '已就绪', ok: true },
    { label: 'IMU', value: '200 Hz', ok: true },
    { label: '融合定位', value: flying ? '激光 + 视觉融合' : '已锁定', ok: true },
  ];

  return (
    <div className="flex h-full flex-col lg:flex-row-reverse">
      {/* 3D 视口 */}
      <div className="relative h-[54vh] w-full shrink-0 bg-[#050a12] lg:h-full lg:min-w-0 lg:flex-1">
        <MappingScene
          robot={robot}
          points={points}
          poseRef={poseRef}
          route={route}
          target={target}
          mapping={mapping}
          resetKey={resetKey}
          onPick={planTo}
          onCoverage={handleCoverage}
        />

        {/* 操作提示 */}
        <div className="pointer-events-none absolute left-4 top-4 max-w-[260px] rounded-lg border border-line/70 bg-slate-950/70 px-3 py-2 text-[10px] leading-relaxed text-slate-400 backdrop-blur">
          <p className="flex items-center gap-1.5 text-[11px] text-slate-200">
            <Crosshair size={12} className="text-accent" />
            点击地面设置目标点
          </p>
          <p className="mt-1">拖动旋转 · 滚轮缩放 · 航线由 A* 绕障自动生成</p>
          <div className="mt-1.5 flex flex-wrap gap-2 text-[9px] text-slate-500">
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
              低处点云
            </span>
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-fuchsia-400" />
              高处点云
            </span>
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-3 rounded-full bg-cyan-400" />
              规划航线
            </span>
          </div>
        </div>

        {/* 遥测 */}
        <div className="pointer-events-none absolute bottom-4 left-4 rounded-lg border border-line/70 bg-slate-950/75 px-3 py-2 font-mono text-[10px] leading-relaxed text-slate-300 backdrop-blur">
          <p className="text-[9px] uppercase tracking-wider text-slate-500">TELEMETRY</p>
          <p>
            X {telemetry.x.toFixed(1)} m · Z {telemetry.z.toFixed(1)} m
          </p>
          <p>
            HDG {headingDegrees.toFixed(0)}° · ALT 1.5 m
          </p>
          <p className={telemetry.battery < 25 ? 'text-amber-300' : undefined}>
            BAT {telemetry.battery.toFixed(0)}% · SPD {flying ? robot.speed.toFixed(1) : '0.0'} m/s
          </p>
        </div>

        {/* PiP 前视画面边框：与 WebGL 视口同尺寸（宽度 min(244, 34%)，比例 8:5） */}
        <div className="pointer-events-none absolute bottom-4 right-4 flex aspect-[8/5] w-[34%] max-w-[244px] items-start justify-between rounded border border-cyan-400/45 bg-transparent p-1.5">
          <span className="rounded bg-slate-950/75 px-1.5 py-0.5 text-[9px] text-cyan-200">
            前视相机 · PiP
          </span>
          <span className="flex items-center gap-1 rounded bg-slate-950/75 px-1.5 py-0.5 text-[9px] text-slate-300">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
            REC
          </span>
        </div>
      </div>

      {/* 控制面板 */}
      <aside className="min-h-0 flex-1 overflow-y-auto border-line px-4 py-4 lg:w-[336px] lg:flex-none lg:border-r">
        <div className="mb-3">
          <h1 className="flex items-center gap-1.5 text-sm font-semibold text-slate-100">
            <Radar size={15} className="text-accent" />
            实时建图与航线规划
          </h1>
          <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
            激光点云增量建图 · A* 绕障规划 · 自动飞行与多传感器融合演示
          </p>
        </div>

        <p
          role="status"
          className="mb-4 rounded border border-line/70 bg-slate-950/50 px-2.5 py-2 text-[10px] leading-relaxed text-slate-400"
        >
          {notice}
        </p>

        {/* 机型 */}
        <section className="mb-4">
          <SectionTitle icon={Layers}>机型方案</SectionTitle>
          <div className="space-y-1.5">
            {MAPPING_ROBOTS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectRobot(item)}
                aria-pressed={item.id === robotId}
                className={rowClass(item.id === robotId)}
              >
                <span className="flex items-center justify-between text-[11px]">
                  <span className={item.id === robotId ? 'text-accent' : 'text-slate-200'}>
                    {item.name}
                  </span>
                  <span className="font-mono text-[9px] text-slate-500">
                    {item.speed.toFixed(1)} m/s · {item.lidarRange.toFixed(1)} m
                  </span>
                </span>
                <span className="mt-0.5 block text-[9px] leading-relaxed text-slate-500">
                  {item.description}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* 建图控制 */}
        <section className="mb-4">
          <SectionTitle icon={Radar}>建图控制</SectionTitle>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={toggleMapping}
              aria-pressed={mapping}
              className={[
                'inline-flex flex-1 items-center justify-center gap-1.5 rounded border px-2 py-1.5 text-[11px] transition-colors',
                mapping
                  ? 'border-amber-400/40 bg-amber-400/10 text-amber-300'
                  : 'border-accent/40 bg-accent/10 text-accent hover:bg-accent/15',
              ].join(' ')}
            >
              {mapping ? <Pause size={12} /> : <Play size={12} />}
              {mapping ? '暂停建图' : '开始建图'}
            </button>
            <button
              type="button"
              onClick={resetMap}
              className="inline-flex items-center justify-center gap-1.5 rounded border border-line px-2 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
            >
              <RotateCcw size={12} />
              重置地图
            </button>
          </div>
          <div className="mt-2 flex items-center justify-between text-[9px] text-slate-500">
            <span>点云覆盖率</span>
            <span className="font-mono text-slate-300">{(coverage * 100).toFixed(0)}%</span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-fuchsia-400 transition-all duration-300"
              style={{ width: `${Math.min(100, coverage * 100)}%` }}
            />
          </div>
        </section>

        {/* 规划控制 */}
        <section className="mb-4">
          <SectionTitle icon={Target}>规划控制</SectionTitle>
          <div className="grid grid-cols-2 gap-1.5">
            {MAPPING_TARGETS.map((item) => {
              const active = target !== null && target.x === item.point.x && target.z === item.point.z;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => planTo(item.point)}
                  aria-pressed={active}
                  className={[
                    'flex items-center gap-1 rounded border px-1.5 py-1.5 text-[10px] transition-colors',
                    active
                      ? 'border-rose-400/50 bg-rose-400/10 text-rose-200'
                      : 'border-line/70 bg-slate-950/40 text-slate-300 hover:border-accent/30 hover:text-accent',
                  ].join(' ')}
                >
                  <MapPin size={11} />
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="mt-2 flex gap-1.5">
            <button
              type="button"
              onClick={toggleFlight}
              disabled={!flying && path.length === 0}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-accent/40 bg-accent/10 px-2 py-1.5 text-[11px] text-accent transition-colors hover:bg-accent/15 disabled:cursor-not-allowed disabled:border-line disabled:bg-transparent disabled:text-slate-600"
            >
              {flying ? <Pause size={12} /> : <Play size={12} />}
              {flying ? '暂停飞行' : '自动飞行'}
            </button>
            <button
              type="button"
              onClick={resetFlight}
              className="inline-flex items-center justify-center gap-1.5 rounded border border-line px-2 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
            >
              <RotateCcw size={12} />
              返航
            </button>
          </div>
          <p className="mt-1.5 flex items-center gap-1 text-[9px] text-slate-500">
            <RouteIcon size={10} />
            剩余航点 <span className="font-mono text-slate-300">{path.length}</span>
          </p>
        </section>

        {/* 融合状态 */}
        <section className="mb-4">
          <SectionTitle icon={Activity}>传感器融合</SectionTitle>
          <ul className="space-y-1">
            {fusion.map((item) => (
              <li
                key={item.label}
                className="flex items-center justify-between rounded border border-line/60 bg-slate-950/35 px-2 py-1 text-[10px]"
              >
                <span className="flex items-center gap-1.5 text-slate-400">
                  <span
                    className={[
                      'h-1.5 w-1.5 rounded-full',
                      item.ok ? 'bg-emerald-400' : 'bg-slate-600',
                    ].join(' ')}
                  />
                  {item.label}
                </span>
                <span className="font-mono text-slate-300">{item.value}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* 关键读数 */}
        <section>
          <SectionTitle icon={Gauge}>飞行读数</SectionTitle>
          <div className="grid grid-cols-2 gap-1.5">
            {[
              { label: '航点', value: `${path.length}`, icon: RouteIcon },
              { label: '覆盖率', value: `${(coverage * 100).toFixed(0)}%`, icon: Radar },
              {
                label: '航向',
                value: `${headingDegrees.toFixed(0)}°`,
                icon: Compass,
              },
              {
                label: '电量',
                value: `${telemetry.battery.toFixed(0)}%`,
                icon: BatteryMedium,
              },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-lg border border-line/70 bg-slate-950/40 px-2.5 py-1.5"
              >
                <span className="flex items-center gap-1 text-[9px] text-slate-500">
                  <item.icon size={10} />
                  {item.label}
                </span>
                <b className="font-mono text-[13px] font-medium text-slate-200">{item.value}</b>
              </div>
            ))}
          </div>
        </section>
      </aside>
    </div>
  );
}
