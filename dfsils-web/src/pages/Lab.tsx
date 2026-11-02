import { Canvas } from '@react-three/fiber';
import { ContactShadows, OrbitControls } from '@react-three/drei';
import { Boxes, FoldHorizontal, Info, MousePointerClick, UnfoldHorizontal, ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { MathUtils } from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { gainXp, recordDiscovery } from '../api/user';
import { DroneModel, type PartId } from '../components/lab/DroneModel';
import { mockKnowledge } from '../data/mockKnowledge';
import { useAppStore } from '../store/useAppStore';

/**
 * 3D 实验室
 * 按实机四旋翼结构搭建的程序化模型：
 * 上下碳板机架、碳管折叠机臂（带快拆夹块）、臂端圆形减重孔支架、CNC 镂空电机座、
 * U8 级外转子电机、折叠两叶桨（支持收拢/展开）、黑色 Cube 飞控与红色机载计算机、浅灰圆盘 GPS 长桅杆、
 * 机腹单包 LiPo 与四条红黑条纹斜撑起落架。
 * 四支螺旋桨各自对应一个教学锚点，电机、飞控、机载计算机、GPS、电池、电池仓、电台另有独立锚点。
 */

const PART_CONFIG: { id: PartId; label: string; hint: string }[] = [
  { id: 'prop_fr', label: '前右桨', hint: '点击前右桨叶' },
  { id: 'prop_fl', label: '前左桨', hint: '点击前左桨叶' },
  { id: 'prop_br', label: '后右桨', hint: '点击后右桨叶' },
  { id: 'prop_bl', label: '后左桨', hint: '点击后左桨叶' },
  { id: 'motor_01', label: '电机', hint: '点击电机本体' },
  { id: 'fc_01', label: '飞控', hint: '点击黑色飞控盒' },
  { id: 'computer_01', label: '机载计算机', hint: '点击红色模块' },
  { id: 'gps_01', label: 'GPS', hint: '点击顶部蘑菇天线' },
  { id: 'battery_01', label: '动力电池', hint: '点击机腹电池包' },
  { id: 'bay_01', label: '电池仓', hint: '点击电池托板与围框' },
  { id: 'radio_01', label: '数传电台', hint: '点击机腹电台模块' },
  { id: 'vtx_01', label: '图传', hint: '点击机腹图传模块与天线' },
  { id: 'rx_01', label: '遥控接收机', hint: '点击尾部双天线模块' },
  { id: 'esc_01', label: '电调', hint: '点击机腹散热齿模块' },
  { id: 'pm_01', label: '电源模块', hint: '点击飞控旁绿色小板' },
  { id: 'frame_01', label: '机架与机臂', hint: '点击碳板机身或折叠机臂' },
  { id: 'landing_01', label: '起落架', hint: '点击四条斜撑起落架' },
];

/** 爆炸视图标签用的短名：直接用图例里的标签，避免长标题互相遮挡 */
const PART_LABELS: Partial<Record<PartId, string>> = Object.fromEntries(
  PART_CONFIG.map((part) => [part.id, part.label]),
);

/** 常用视角：等轴 / 前 / 侧 / 顶，一键切到便于讲解的角度 */
const VIEWS: { label: string; position: [number, number, number] }[] = [
  { label: '等轴', position: [4.2, 3.0, 5.1] },
  { label: '前视', position: [0, 0.8, 7.2] },
  { label: '侧视', position: [7.2, 0.8, 0] },
  { label: '俯视', position: [0.01, 8.2, 0.01] },
];

/** 相机初始参数：必须是稳定引用，否则每次重渲染都会把视角预设覆盖回默认值 */
const CAMERA = { position: [4.2, 3.0, 5.1] as [number, number, number], fov: 42 };

export default function Lab() {
  const activePartId = useAppStore((s) => s.activePartId);
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const addXp = useAppStore((s) => s.addXp);
  const userId = useAppStore((s) => s.userId);
  const setUser = useAppStore((s) => s.setUser);
  const discoveredPartIds = useAppStore((s) => s.discoveredPartIds);
  const markDiscovered = useAppStore((s) => s.markDiscovered);
  const [hovered, setHovered] = useState<string | null>(null);
  const [exploded, setExploded] = useState(false);
  const [propsFolded, setPropsFolded] = useState(false);
  /** 当前预设视角；用户自己拖动后置空，避免高亮与实际姿态不一致 */
  const [activeView, setActiveView] = useState<string | null>('等轴');
  const controlsRef = useRef<OrbitControlsImpl>(null);

  const hoveredPart = hovered ? PART_CONFIG.find((part) => part.id === hovered) : null;
  const hoveredTitle = hoveredPart
    ? mockKnowledge.find((node) => node.id === hoveredPart.id)?.title ?? hoveredPart.label
    : null;

  /** 视角预设：把相机放到固定方位，观察点回到模型中心 */
  const setView = (label: string, position: [number, number, number]) => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.object.position.set(...position);
    controls.target.set(0, 0, 0);
    controls.update();
    setActiveView(label);
  };

  /** 手动旋转 / 缩放后不再高亮任何预设 */
  const clearActiveView = useCallback(() => setActiveView(null), []);

  // 缩放：沿相机到焦点的视线推拉，并限制在 OrbitControls 的最近/最远距离内
  const zoomBy = (factor: number) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const offset = controls.object.position.clone().sub(controls.target);
    const distance = MathUtils.clamp(
      offset.length() * factor,
      controls.minDistance,
      controls.maxDistance,
    );
    controls.object.position.copy(controls.target).add(offset.setLength(distance));
    controls.update();
  };

  // 首次发现才奖励 5 XP：本地先记账保证即时反馈，再把 XP 与 PART_DISCOVER 同步到后端
  const handleSelect = (id: string) => {
    if (!discoveredPartIds.includes(id)) {
      markDiscovered(id);
      addXp(5);
      if (userId) {
        gainXp(userId, 5)
          .then(setUser)
          .catch((error: unknown) => console.warn('XP 同步失败，已保留本地记录', error));
        recordDiscovery(userId, id).catch((error: unknown) =>
          console.warn('发现记录写入失败', error),
        );
      }
    }
    setActivePartId(id);
  };

  return (
    <div className="flex h-full flex-col lg:flex-row">
      {/* 3D 视口：宽屏占 70%，窄屏放在上方 */}
      <div className="relative h-[55%] w-full bg-[radial-gradient(ellipse_at_50%_58%,#1e293b_0%,#0f172a_45%,#0b1120_78%)] lg:h-full lg:w-[70%]">
        <Canvas
          shadows
          camera={CAMERA}
          style={{ cursor: hovered ? 'pointer' : 'default' }}
        >
          {/* 灯光：天光保证暗部有细节，主光塑造体积，两侧冷光勾出金属轮廓 */}
          <hemisphereLight args={['#dbeafe', '#0b1120', 0.55]} />
          <ambientLight intensity={0.32} />
          <directionalLight position={[5, 8, 4]} intensity={2.4} castShadow shadow-mapSize={[1024, 1024]} />
          <directionalLight position={[-5, 3, -4]} intensity={0.85} color="#22d3ee" />
          {/* 背后补一盏冷光，勾出机体轮廓 */}
          <directionalLight position={[0, 4, -6]} intensity={1.2} color="#7dd3fc" />

          <DroneModel
            activePartId={activePartId}
            hovered={hovered}
            onHover={setHovered}
            onSelect={handleSelect}
            exploded={exploded}
            folded={propsFolded}
            labels={PART_LABELS}
            showLabels={exploded}
          />

          {/* 接触阴影：让机体“落地”，提升质感 */}
          <ContactShadows position={[0, -1, 0]} opacity={0.58} scale={14} blur={2.4} far={4} />

          <OrbitControls
            ref={controlsRef}
            enablePan={false}
            minDistance={2.4}
            maxDistance={14}
            onStart={clearActiveView}
          />
        </Canvas>

        {/* 视角预设：讲结构时一键切到前 / 侧 / 顶视 */}
        <div className="absolute left-4 top-4 flex overflow-hidden rounded-lg border border-line bg-panel/85 text-[11px] backdrop-blur">
          {VIEWS.map((view, index) => (
            <button
              key={view.label}
              type="button"
              onClick={() => setView(view.label, view.position)}
              title={`切到${view.label}视角`}
              aria-pressed={activeView === view.label}
              className={[
                'px-2.5 py-1.5 transition-colors hover:bg-white/5 hover:text-accent',
                activeView === view.label ? 'bg-accent/10 text-accent' : 'text-slate-300',
                index > 0 ? 'border-l border-line' : '',
              ].join(' ')}
            >
              {view.label}
            </button>
          ))}
        </div>

        {/* 视图控制：爆炸视图开关 + 缩放，右上角统一入口 */}
        <div className="absolute right-4 top-4 flex flex-col overflow-hidden rounded-lg border border-line bg-panel/85 backdrop-blur">
          <button
            type="button"
            onClick={() => setExploded((value) => !value)}
            aria-label="爆炸视图"
            aria-pressed={exploded}
            title={exploded ? '合拢模型' : '展开爆炸视图'}
            className={[
              'p-2 transition-colors hover:bg-white/5',
              exploded ? 'bg-accent/10 text-accent' : 'text-slate-300 hover:text-accent',
            ].join(' ')}
          >
            <Boxes size={16} />
          </button>
          <button
            type="button"
            onClick={() => setPropsFolded((value) => !value)}
            aria-label="折叠桨叶"
            aria-pressed={propsFolded}
            title={propsFolded ? '展开桨叶' : '折叠桨叶'}
            className={[
              'border-t border-line p-2 transition-colors hover:bg-white/5',
              propsFolded ? 'bg-accent/10 text-accent' : 'text-slate-300 hover:text-accent',
            ].join(' ')}
          >
            {propsFolded ? <UnfoldHorizontal size={16} /> : <FoldHorizontal size={16} />}
          </button>
          <button
            type="button"
            onClick={() => zoomBy(0.8)}
            aria-label="放大模型"
            title="放大"
            className="border-t border-line p-2 text-slate-300 transition-colors hover:bg-white/5 hover:text-accent"
          >
            <ZoomIn size={16} />
          </button>
          <button
            type="button"
            onClick={() => zoomBy(1.25)}
            aria-label="缩小模型"
            title="缩小"
            className="border-t border-line p-2 text-slate-300 transition-colors hover:bg-white/5 hover:text-accent"
          >
            <ZoomOut size={16} />
          </button>
        </div>

        {/* 悬停部件名：给鼠标指到的部件一个即时标签 */}
        {hoveredPart && hoveredTitle && (
          <div className="pointer-events-none absolute bottom-5 right-5 rounded-lg border border-line bg-panel/85 px-3 py-2 text-right backdrop-blur">
            <p className="text-xs text-slate-200">{hoveredTitle}</p>
            <p className="mt-0.5 font-mono text-[10px] text-slate-500">{hoveredPart.id}</p>
          </div>
        )}

        {/* 操作提示 */}
        <div className="pointer-events-none absolute bottom-5 left-5 flex items-center gap-2 rounded-lg border border-line bg-panel/80 px-3 py-2 text-xs text-slate-400 backdrop-blur">
          <MousePointerClick size={14} className="text-accent" />
          {exploded
            ? '爆炸视图已展开 · 部件沿装配方向分离并显示名称 · 点击部件查看知识点'
            : propsFolded
              ? '桨叶已沿机臂收拢 · 右上按钮可展开 · 点击部件查看知识点'
              : '左键旋转 · 滚轮 / 右上按钮缩放 · 右上按钮展开爆炸视图或折叠桨叶 · 点击部件查看知识点'}
        </div>
      </div>

      {/* 右侧图例：宽屏占 30%，同时作为无 3D 操作能力时的备用入口 */}
      <div className="flex h-[45%] w-full flex-col border-t border-line bg-panel/40 px-6 py-6 lg:h-full lg:w-[30%] lg:border-l lg:border-t-0">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-slate-500">
          <Info size={14} />
          场景部件
        </div>

        <ul className="mt-4 space-y-2 overflow-y-auto pr-1">
          {PART_CONFIG.map((part) => {
            const node = mockKnowledge.find((n) => n.id === part.id);
            const isActive = activePartId === part.id;
            return (
              <li key={part.id}>
                <button
                  type="button"
                  onClick={() => handleSelect(part.id)}
                  className={[
                    'w-full rounded-lg border px-4 py-3 text-left transition-colors',
                    isActive
                      ? 'border-accent/50 bg-accent/10'
                      : 'border-line bg-slate-900/40 hover:border-slate-600 hover:bg-slate-900/70',
                  ].join(' ')}
                >
                  <p className="text-sm text-slate-200">{node?.title ?? part.label}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                    {part.id} · {part.hint}
                  </p>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="mt-auto space-y-2 text-[11px] leading-5 text-slate-500">
          <p>
            模型：按实机四旋翼搭建 —— 碳板机架、带快拆夹块的碳管折叠机臂、臂端圆形减重孔支架、
            CNC 镂空电机座、U8 级外转子电机与可折叠两叶桨（支持收拢/展开）、黑色 Cube 飞控与红色机载计算机
            （双 USB + 网口）、浅灰圆盘 GPS 长桅杆、机腹电池仓与可抽出的单包 LiPo（黄色 XT90 出线）、
            机腹数传电台、四条红黑条纹斜撑起落架，四支桨各带旋向与航灯，便于对照真机。
            机腹四合一电调与电源模块、尾部遥控接收机、右侧图传模块与天线也各自独立可点。
          </p>
        </div>
      </div>
    </div>
  );
}
