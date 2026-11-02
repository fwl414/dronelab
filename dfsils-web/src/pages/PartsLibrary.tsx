import { Canvas } from '@react-three/fiber';
import { ContactShadows, OrbitControls } from '@react-three/drei';
import {
  ArrowUpRight,
  BatteryCharging,
  Check,
  Cpu,
  Fan,
  Focus,
  GripVertical,
  Layers,
  Package,
  Plane,
  Radio,
  RotateCcw,
  Search,
} from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { DroneModel } from '../components/lab/DroneModel';
import { PartThumb } from '../components/parts/PartThumb';
import { PartThumbnailBaker, usePartThumbnails } from '../components/parts/PartThumbnailBaker';
import {
  AIRCRAFT_PARTS,
  PART_CATEGORIES,
  countParts,
  type PartCategoryId,
} from '../data/aircraftParts';
import { useAppStore } from '../store/useAppStore';

// 分类配色：同一套色值只写在页面里，避免 Tailwind 无法识别动态类名
const ACCENT: Record<PartCategoryId, { icon: string; dot: string; tone: string }> = {
  structure: { icon: 'bg-slate-500/10 text-slate-300', dot: 'bg-slate-400', tone: '#94a3b8' },
  propulsion: { icon: 'bg-amber-500/10 text-amber-300', dot: 'bg-amber-400', tone: '#fbbf24' },
  avionics: { icon: 'bg-cyan-500/10 text-cyan-300', dot: 'bg-cyan-400', tone: '#22d3ee' },
  link: { icon: 'bg-violet-500/10 text-violet-300', dot: 'bg-violet-400', tone: '#a78bfa' },
  power: { icon: 'bg-emerald-500/10 text-emerald-300', dot: 'bg-emerald-400', tone: '#4ade80' },
};

const CATEGORY_ICON = {
  structure: Layers,
  propulsion: Fan,
  avionics: Cpu,
  link: Radio,
  power: BatteryCharging,
} as const;

const PART_IDS = new Set(AIRCRAFT_PARTS.map((part) => part.id));

/** 装配台相机参数：必须是稳定引用，否则每次重渲染都会重建相机、把用户转好的视角复位 */
const STAGE_CAMERA = { position: [4.2, 3.0, 5.1] as [number, number, number], fov: 42 };

type Filter = PartCategoryId | 'ALL';

// 配件库：左侧按系统分类列配件，右侧装配台把卡片拖到 3D 飞机上安装
export default function PartsLibrary() {
  const activePartId = useAppStore((s) => s.activePartId);
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const installedPartIds = useAppStore((s) => s.installedPartIds);
  const installPart = useAppStore((s) => s.installPart);
  const uninstallPart = useAppStore((s) => s.uninstallPart);
  const resetAssembly = useAppStore((s) => s.resetAssembly);
  // 3D 烘焙图：先出矢量插画占位，烘好后替换成真模型渲染图
  const thumbnails = usePartThumbnails();

  const [filter, setFilter] = useState<Filter>('ALL');
  const [query, setQuery] = useState('');
  const [hovered, setHovered] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [lastInstalled, setLastInstalled] = useState<string | null>(null);
  const stageControlsRef = useRef<OrbitControlsImpl>(null);

  /** 装配台视角回正：讲解时转乱了的模型可以一键回到 3/4 视角 */
  const resetStageView = () => {
    const controls = stageControlsRef.current;
    if (!controls) return;
    controls.object.position.set(...STAGE_CAMERA.position);
    controls.target.set(0, 0, 0);
    controls.update();
  };

  // 安装成功的提示 2 秒后自动收起
  useEffect(() => {
    if (!lastInstalled) return;
    const timer = window.setTimeout(() => setLastInstalled(null), 2000);
    return () => window.clearTimeout(timer);
  }, [lastInstalled]);

  // 搜索：名称 / 型号 / 作用 / ID 都能命中，和分类筛选叠加生效
  const keyword = query.trim().toLowerCase();
  const matchesQuery = (part: (typeof AIRCRAFT_PARTS)[number]) =>
    !keyword ||
    [part.name, part.model, part.role, part.id].some((text) =>
      text.toLowerCase().includes(keyword),
    );
  const sections = PART_CATEGORIES.filter((category) => filter === 'ALL' || category.id === filter)
    .map((category) => ({
      category,
      parts: AIRCRAFT_PARTS.filter(
        (part) => part.category === category.id && matchesQuery(part),
      ),
    }))
    .filter((section) => section.parts.length > 0);

  const installedCount = installedPartIds.length;
  // 装配台上还缺哪些部件：够 3 个时省成「等 N 件」
  const missingParts = AIRCRAFT_PARTS.filter((part) => !installedPartIds.includes(part.id));
  const missingPreview = missingParts
    .slice(0, 3)
    .map((part) => part.name)
    .join('、');
  const lastInstalledName = lastInstalled
    ? AIRCRAFT_PARTS.find((part) => part.id === lastInstalled)?.name
    : null;
  const draggingName = draggingId
    ? AIRCRAFT_PARTS.find((part) => part.id === draggingId)?.name
    : null;

  const toggleInstall = (id: string) => {
    if (installedPartIds.includes(id)) {
      uninstallPart(id);
      setLastInstalled(null);
      return;
    }
    installPart(id);
    setLastInstalled(id);
  };

  const handleDragStart = (event: DragEvent<HTMLDivElement>, id: string) => {
    event.dataTransfer.setData('text/plain', id);
    event.dataTransfer.effectAllowed = 'copy';
    setDraggingId(id);
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDropActive(false);
    setDraggingId(null);
    const id = event.dataTransfer.getData('text/plain');
    if (!id || !PART_IDS.has(id)) return;
    installPart(id);
    setLastInstalled(id);
  };

  const openDrawer = (id: string) => setActivePartId(id);

  const handleCardKeyDown = (event: KeyboardEvent<HTMLDivElement>, id: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openDrawer(id);
    }
  };

  return (
    <div className="flex h-full flex-col lg:flex-row">
      {/* 离屏烘焙 17 张 3D 主图，本身不可见 */}
      <PartThumbnailBaker />

      {/* 左：配件清单 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 sm:py-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
            <Package size={17} />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">配件库</h2>
            <p className="text-xs text-slate-500">
              共 {AIRCRAFT_PARTS.length} 个部件 · {PART_CATEGORIES.length} 类系统 · 把卡片拖到右侧装配台即可安装
            </p>
          </div>
        </div>

        <div className="mb-7 flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setFilter('ALL')}
            className={`rounded-full border px-3 py-1 transition-colors ${
              filter === 'ALL'
                ? 'border-accent/50 bg-accent/10 text-accent'
                : 'border-line text-slate-400 hover:border-accent/30 hover:text-slate-200'
            }`}
          >
            全部 {AIRCRAFT_PARTS.length}
          </button>
          {PART_CATEGORIES.map((category) => {
            const total = countParts(category.id);
            const done = AIRCRAFT_PARTS.filter(
              (part) => part.category === category.id && installedPartIds.includes(part.id),
            ).length;
            return (
              <button
                key={category.id}
                type="button"
                onClick={() => setFilter(category.id)}
                className={`flex items-center gap-1.5 rounded-full border px-3 py-1 transition-colors ${
                  filter === category.id
                    ? 'border-accent/50 bg-accent/10 text-accent'
                    : 'border-line text-slate-400 hover:border-accent/30 hover:text-slate-200'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${ACCENT[category.id].dot}`} />
                {category.label} {total}
                {done > 0 && (
                  <span className="font-mono text-[10px] text-emerald-300">
                    已装 {done}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* 搜索：和分类筛选叠加，按名称 / 型号 / 作用 / ID 命中 */}
        <div className="relative mb-6">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索部件名称、型号或 ID，例如 GPS、电机、fc_01"
            className="w-full rounded-lg border border-line bg-slate-900/50 py-2 pl-9 pr-9 text-xs text-slate-200 placeholder:text-slate-600 focus:border-accent/50 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-500 hover:text-slate-200"
            >
              清除
            </button>
          )}
        </div>

        <div className="space-y-10">
          {sections.map(({ category, parts }) => {
            const Icon = CATEGORY_ICON[category.id];
            return (
              <section key={category.id}>
                <div className="mb-4 flex items-center gap-3">
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-lg ${ACCENT[category.id].icon}`}
                  >
                    <Icon size={15} />
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">{category.label}</h3>
                    <p className="text-[11px] text-slate-500">
                      {category.summary} · {parts.length} 个部件
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                  {parts.map((part) => {
                    const installed = installedPartIds.includes(part.id);
                    return (
                      <div
                        key={part.id}
                        role="button"
                        tabIndex={0}
                        draggable
                        onDragStart={(event) => handleDragStart(event, part.id)}
                        onDragEnd={() => setDraggingId(null)}
                        onClick={() => openDrawer(part.id)}
                        onKeyDown={(event) => handleCardKeyDown(event, part.id)}
                        className={`group flex cursor-grab flex-col overflow-hidden rounded-xl border bg-panel/70 text-left transition-colors active:cursor-grabbing ${
                          installed
                            ? 'border-emerald-500/30 hover:border-emerald-400/50'
                            : 'border-line hover:border-accent/40'
                        } hover:bg-panel`}
                      >
                        {/* 主图：悬停可用四个方位角轮播的 3D 渲染图；未烤好时退回矢量插画 */}
                        <div className="relative aspect-[16/9] w-full overflow-hidden bg-[radial-gradient(ellipse_at_50%_118%,#1e293b_0%,#111c2e_55%,#0b1120_100%)]">
                          <PartThumb
                            partId={part.id}
                            tone={ACCENT[part.category].tone}
                            frames={thumbnails[part.id]}
                          />
                          <span className="absolute right-2.5 top-2.5 rounded border border-line bg-black/45 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 backdrop-blur">
                            ×{part.quantity}
                          </span>
                          {installed && (
                            <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300 backdrop-blur">
                              <Check size={10} /> 已安装
                            </span>
                          )}
                          <span
                            className={`absolute inset-x-0 bottom-0 h-0.5 ${ACCENT[part.category].dot} opacity-50`}
                          />
                        </div>

                        <div className="flex flex-1 flex-col p-4">
                          <h4 className="text-sm font-medium text-slate-100 group-hover:text-accent">
                            {part.name}
                          </h4>
                          <p className="mt-1 font-mono text-[11px] text-slate-500">{part.model}</p>

                          <p className="mt-2 line-clamp-2 text-xs leading-6 text-slate-400">
                            {part.role}
                          </p>

                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {part.specs.map((spec) => (
                              <span
                                key={spec}
                                className="rounded border border-line bg-slate-900/50 px-1.5 py-0.5 font-mono text-[10px] text-slate-400"
                              >
                                {spec}
                              </span>
                            ))}
                          </div>

                          <div className="mt-auto flex items-center justify-between pt-3 text-[11px] text-slate-500">
                            <span className="flex items-center gap-1 font-mono">
                              <GripVertical size={11} className="text-slate-600" />
                              {part.id}
                            </span>
                            <span className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  toggleInstall(part.id);
                                }}
                                className={`rounded border px-2 py-0.5 transition-colors ${
                                  installed
                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                    : 'border-accent/40 bg-accent/10 text-accent hover:bg-accent/20'
                                }`}
                              >
                                {installed ? '移除' : '安装'}
                              </button>
                              <span className="flex items-center gap-1 transition-colors group-hover:text-accent">
                                查看知识点 <ArrowUpRight size={12} />
                              </span>
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {sections.length === 0 && (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-line bg-panel/40 px-6 py-12 text-center">
              <Search size={22} className="text-slate-600" />
              <p className="text-sm text-slate-300">没有匹配的配件</p>
              <p className="text-xs text-slate-500">
                换个关键词，或点「全部 {AIRCRAFT_PARTS.length}」恢复列表
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setFilter('ALL');
                }}
                className="mt-2 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs text-accent hover:bg-accent/20"
              >
                重置筛选
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 右：3D 装配台 */}
      <aside
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setDropActive(true);
        }}
        onDragLeave={(event) => {
          // 画布、提示层都是 aside 的子元素，指针在内部穿梭时不算离开，
          // 只有真正移到 aside 之外才收起落区高亮，避免虚线框闪烁
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDropActive(false);
          }
        }}
        onDrop={handleDrop}
        className="flex h-[46vh] w-full shrink-0 flex-col border-t border-line bg-panel/40 lg:h-full lg:w-[38%] lg:min-w-[360px] lg:border-l lg:border-t-0"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <p className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-slate-500">
              <Plane size={13} /> 装配台
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              已安装 <span className="font-mono text-slate-300">{installedCount}</span> /{' '}
              {AIRCRAFT_PARTS.length} 个部件
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={resetStageView}
              title="回正视角"
              aria-label="回正视角"
              className="rounded-lg border border-line p-1.5 text-slate-400 transition-colors hover:border-accent/40 hover:text-accent"
            >
              <Focus size={12} />
            </button>
            <button
              type="button"
              onClick={resetAssembly}
              disabled={installedCount === 0}
              className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[11px] text-slate-400 transition-colors hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw size={12} /> 清空
            </button>
          </div>
        </div>

        <div className="h-1 w-full bg-slate-800">
          <div
            className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-300"
            style={{ width: `${(installedCount / AIRCRAFT_PARTS.length) * 100}%` }}
          />
        </div>

        <div className="relative min-h-0 flex-1 bg-[radial-gradient(ellipse_at_50%_58%,#1e293b_0%,#0f172a_45%,#0b1120_78%)]">
          <Canvas
            shadows
            camera={STAGE_CAMERA}
            style={{ cursor: hovered ? 'pointer' : 'grab' }}
          >
            <hemisphereLight args={['#dbeafe', '#0b1120', 0.55]} />
            <ambientLight intensity={0.32} />
            <directionalLight
              position={[5, 8, 4]}
              intensity={2.4}
              castShadow
              shadow-mapSize={[1024, 1024]}
            />
            <directionalLight position={[-5, 3, -4]} intensity={0.85} color="#22d3ee" />
            <directionalLight position={[0, 4, -6]} intensity={1.2} color="#7dd3fc" />

            <DroneModel
              activePartId={activePartId}
              hovered={hovered}
              onHover={setHovered}
              onSelect={openDrawer}
              visibleParts={installedPartIds}
            />

            <ContactShadows position={[0, -1, 0]} opacity={0.58} scale={14} blur={2.4} far={4} />
            <OrbitControls
              ref={stageControlsRef}
              enablePan={false}
              minDistance={2.4}
              maxDistance={14}
            />
          </Canvas>

          {/* 空台提示 */}
          {installedCount === 0 && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 px-8 text-center">
              <Package size={26} className="text-slate-600" />
              <p className="text-sm text-slate-300">装配台是空的</p>
              <p className="text-xs leading-5 text-slate-500">
                从左侧把配件卡片拖到这里，按安装顺序装到飞机上
                <br />
                也可以点卡片底部的「安装」
              </p>
            </div>
          )}

          {/* 拖动悬停提示 */}
          {dropActive && draggingId && (
            <div className="pointer-events-none absolute inset-3 rounded-xl border-2 border-dashed border-accent/60 bg-accent/5">
              <p className="absolute left-1/2 top-4 -translate-x-1/2 rounded-full bg-accent/15 px-3 py-1 text-xs text-accent">
                松开安装 · {draggingName}
              </p>
            </div>
          )}

          {/* 安装成功提示 */}
          {lastInstalledName && (
            <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300">
              已安装 · {lastInstalledName}
            </div>
          )}

          {installedCount === AIRCRAFT_PARTS.length && (
            <div className="pointer-events-none absolute bottom-4 right-4 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300">
              整机装配完成
            </div>
          )}
        </div>

        <div className="border-t border-line px-5 py-3 text-[11px] leading-5">
          {installedCount === 0 ? (
            <p className="text-slate-500">
              拖动卡片到装配台即可安装，装好的部件会出现在 3D 飞机上；
              点击卡片或模型部件可查看对应的知识点与原理图。
            </p>
          ) : missingParts.length === 0 ? (
            <p className="flex items-center gap-1.5 text-emerald-300">
              <Check size={12} /> {AIRCRAFT_PARTS.length} 个部件全部装齐，整机装配完成
            </p>
          ) : (
            <p className="text-slate-500">
              还缺 <span className="font-mono text-slate-300">{missingParts.length}</span> 件：
              {missingPreview}
              {missingParts.length > 3 && ' 等'} · 拖动卡片或点「安装」继续
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
