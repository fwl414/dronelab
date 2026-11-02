import type { KnowledgeNode } from '../../types';

/**
 * 知识抽屉的原理图解：纯文字太抽象，给硬件类节点补一张 SVG 示意图。
 * 按部件 ID 或标题关键词匹配，后端返回的节点命中关键词也能用上；
 * 没匹配到的节点不渲染，保持图文原样。
 */
type FigureKind = 'motor' | 'prop' | 'fc' | 'gps' | 'frame' | 'landing' | 'esc' | 'pm' | 'rx' | 'vtx';

type RotorKey = 'fl' | 'fr' | 'bl' | 'br';

const TITLE = { fill: '#e2e8f0', fontSize: 10.5, fontWeight: 600 } as const;
const NOTE = { fill: '#64748b', fontSize: 8.5 } as const;
const SUB = { fill: '#94a3b8', fontSize: 7.5 } as const;

/** 顺时针（CW）用琥珀色、逆时针（CCW）用青色，与下方的旋向说明对应 */
const CW_COLOR = '#fbbf24';
const CCW_COLOR = '#22d3ee';

const ROTORS: { key: RotorKey; m: string; pos: string; cw: boolean }[] = [
  { key: 'fl', m: 'M3', pos: '前左', cw: true },
  { key: 'fr', m: 'M1', pos: '前右', cw: false },
  { key: 'bl', m: 'M2', pos: '后左', cw: false },
  { key: 'br', m: 'M4', pos: '后右', cw: true },
];

const VIEWBOX: Record<FigureKind, string> = {
  motor: '0 0 320 176',
  prop: '0 0 320 196',
  fc: '0 0 320 170',
  gps: '0 0 320 166',
  frame: '0 0 320 170',
  landing: '0 0 320 180',
  esc: '0 0 320 176',
  pm: '0 0 320 176',
  rx: '0 0 320 176',
  vtx: '0 0 320 176',
};

const CAPTIONS: Record<FigureKind, string> = {
  motor:
    '电调把直流逆变成三相，定子的旋转磁场拖动转子；四旋翼对角同向、相邻反向，反扭矩两两抵消。',
  fc: '飞控闭环：IMU / 气压计 / 磁罗盘 → 姿态解算与控制律 → 电调、地面站与接收机。',
  gps: '卫星信号与 RTK 差分数据经模块解算后送入飞控；天线要远离 4G 与图传天线。',
  prop: '四旋翼桨叶对角同向、相邻反向：对角同向抵消反扭矩，相邻反向提供偏航控制力。',
  frame: '上下碳板用铝柱撑开，四根折叠机臂末端装 CNC 电机座；轴距决定桨盘面积，刚性不足会把振动传回 IMU。',
  landing: '四条斜撑把机腹设备抬离地面，泡棉护套与橡胶脚垫吸收落地冲击；硬着陆后先查脚垫与夹块。',
  esc: '飞控给出 PWM / DShot 信号，电调把直流逆变成三相驱动电机；MOS 热量经朝下的散热齿排出。',
  pm: '电池经 PM02 分压与采样后送飞控估算电量，同时输出 5V 给航电；参数需与硬件规格一致。',
  rx: '遥控器 → 2.4G → 接收机 → SBUS / CRSF → 飞控；双天线 90° 摆放，起飞前做失控保护测试。',
  vtx: '相机画面经 VTX 以 5.8G 回传地面端；天线先拧紧再上电，功率与频点要和同场飞手错开。',
};

/** 四个桨的旋向说明，键与部件 ID 的后缀一致 */
const PROP_INFO: Record<RotorKey, { m: string; pos: string; dir: string; pair: string }> = {
  fl: { m: 'M3', pos: '前左', dir: '顺时针（CW）', pair: 'M4 后右' },
  fr: { m: 'M1', pos: '前右', dir: '逆时针（CCW）', pair: 'M2 后左' },
  bl: { m: 'M2', pos: '后左', dir: '逆时针（CCW）', pair: 'M1 前右' },
  br: { m: 'M4', pos: '后右', dir: '顺时针（CW）', pair: 'M3 前左' },
};

function resolveFigure(node: KnowledgeNode): FigureKind | null {
  const { id, title } = node;
  if (id === 'frame_01') return 'frame';
  if (id === 'landing_01') return 'landing';
  if (id === 'esc_01') return 'esc';
  if (id === 'pm_01') return 'pm';
  if (id === 'rx_01') return 'rx';
  if (id === 'vtx_01') return 'vtx';
  if (id === 'motor_01' || /电机|motor|esc/i.test(title)) return 'motor';
  if (id.startsWith('prop_') || /螺旋桨|桨叶|propeller/i.test(title)) return 'prop';
  if (id === 'fc_01' || /飞控|flight controller|pixhawk|cauv/i.test(title)) return 'fc';
  if (id === 'gps_01' || /gps|rtk|定位/i.test(title)) return 'gps';
  return null;
}

function propKeyOf(nodeId: string): RotorKey | undefined {
  const key = nodeId.replace('prop_', '');
  return ROTORS.some((rotor) => rotor.key === key) ? (key as RotorKey) : undefined;
}

function propCaption(node: KnowledgeNode): string {
  const key = propKeyOf(node.id);
  if (!key) return CAPTIONS.prop;
  const info = PROP_INFO[key];
  return `${info.pos}桨装在 ${info.m} 电机上，${info.dir}；对角 ${info.pair} 同向，相邻两支持反向。`;
}

/** 细线箭头，只用于水平方向 */
function Arrow({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  const dir = x2 >= x1 ? 1 : -1;
  return (
    <g stroke="#475569" strokeWidth={1.3} fill="none">
      <line x1={x1} y1={y1} x2={x2 - dir * 3} y2={y2} />
      <path
        d={`M${x2 - dir * 5},${y2 - 3} L${x2},${y2} L${x2 - dir * 5},${y2 + 3}`}
        fill="#475569"
        stroke="none"
      />
    </g>
  );
}

/** 俯视 Quad-X 布局：桨位、编号、旋向一次看全，highlight 用来标出当前部件 */
function QuadX({
  cx,
  cy,
  dx,
  dy,
  r,
  highlight,
  labelSize = 8,
}: {
  cx: number;
  cy: number;
  dx: number;
  dy: number;
  r: number;
  highlight?: RotorKey;
  labelSize?: number;
}) {
  return (
    <g>
      <line x1={cx - dx} y1={cy - dy} x2={cx + dx} y2={cy + dy} stroke="#334155" strokeWidth={2} />
      <line x1={cx + dx} y1={cy - dy} x2={cx - dx} y2={cy + dy} stroke="#334155" strokeWidth={2} />
      <rect x={cx - 13} y={cy - 9} width={26} height={18} rx={4} fill="#111827" stroke="#334155" />
      {ROTORS.map((rotor) => {
        const x = rotor.key === 'fl' || rotor.key === 'bl' ? cx - dx : cx + dx;
        const y = rotor.key === 'fl' || rotor.key === 'fr' ? cy - dy : cy + dy;
        const active = highlight === rotor.key;
        const color = rotor.cw ? CW_COLOR : CCW_COLOR;
        const labelY = y < cy ? y - r - 5 : y + r + 11;
        return (
          <g key={rotor.key}>
            {active && <circle cx={x} cy={y} r={r + 5} fill="#06b6d4" opacity={0.14} />}
            <circle
              cx={x}
              cy={y}
              r={r}
              fill="#0f172a"
              stroke={active ? '#22d3ee' : color}
              strokeWidth={active ? 2 : 1.2}
            />
            <text x={x} y={y + r * 0.32} textAnchor="middle" fontSize={r * 0.9} fill={color}>
              {rotor.cw ? '↻' : '↺'}
            </text>
            <text
              x={x}
              y={labelY}
              textAnchor="middle"
              fontSize={labelSize}
              fill={active ? '#e2e8f0' : '#94a3b8'}
            >
              {rotor.m} {rotor.pos}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function MotorFigure() {
  return (
    <g>
      {/* 左半：电池 → 电调 → 定子三相 */}
      <text x={8} y={20} {...TITLE}>
        电调：直流 → 三相
      </text>

      <rect x={8} y={66} width={36} height={28} rx={4} fill="#111827" stroke="#334155" />
      <text x={26} y={81} textAnchor="middle" fontSize={9} fill="#cbd5e1">
        电池
      </text>
      <text x={26} y={91} textAnchor="middle" fontSize={7} fill="#64748b">
        DC
      </text>

      <Arrow x1={44} y1={80} x2={50} y2={80} />

      <rect x={50} y={58} width={46} height={44} rx={4} fill="#0e2431" stroke="#0e7490" />
      <text x={73} y={78} textAnchor="middle" fontSize={10} fill="#67e8f9">
        电调
      </text>
      <text x={73} y={91} textAnchor="middle" fontSize={7.5} fill="#67e8f9">
        逆变
      </text>

      <circle cx={140} cy={80} r={22} fill="#0f172a" stroke="#334155" />
      <circle cx={140} cy={80} r={8} fill="#1e293b" stroke="#64748b" />
      <path d="M96,66 Q108,60 118,74" stroke="#38bdf8" strokeWidth={1.4} fill="none" />
      <path d="M96,80 L118,80" stroke="#fbbf24" strokeWidth={1.4} />
      <path d="M96,94 Q108,100 118,86" stroke="#f87171" strokeWidth={1.4} fill="none" />
      <circle cx={118} cy={74} r={2.4} fill="#38bdf8" />
      <circle cx={118} cy={80} r={2.4} fill="#fbbf24" />
      <circle cx={118} cy={86} r={2.4} fill="#f87171" />

      <text x={8} y={134} fontSize={9} fill="#cbd5e1">
        旋转磁场拖动转子磁钢
      </text>
      <text x={8} y={150} {...NOTE}>
        交换任意两相 → 电机反转
      </text>

      <line x1={170} y1={10} x2={170} y2={166} stroke="#1e293b" />

      {/* 右半：Quad-X 旋向 */}
      <text x={178} y={20} {...TITLE}>
        Quad-X 旋向
      </text>
      <QuadX cx={242} cy={84} dx={50} dy={40} r={10} />
      <text x={242} y={158} textAnchor="middle" {...NOTE}>
        ↻ 顺时针 · ↺ 逆时针
      </text>
      <text x={242} y={170} textAnchor="middle" {...NOTE}>
        对角同向 · 相邻反向
      </text>
    </g>
  );
}

function PropFigure({ nodeId }: { nodeId: string }) {
  const highlight = propKeyOf(nodeId);
  return (
    <g>
      <text x={160} y={18} textAnchor="middle" {...TITLE}>
        桨位与旋向
      </text>
      <QuadX cx={160} cy={100} dx={82} dy={52} r={15} highlight={highlight} labelSize={9} />
      <text x={160} y={192} textAnchor="middle" {...NOTE}>
        ↻ 顺时针 · ↺ 逆时针 · 高亮为当前桨
      </text>
    </g>
  );
}

function FcFigure() {
  return (
    <g>
      <text x={8} y={20} {...TITLE}>
        飞控信号流
      </text>

      {/* 传感器输入 */}
      <rect x={8} y={34} width={70} height={28} rx={4} fill="#111827" stroke="#334155" />
      <text x={43} y={48} textAnchor="middle" fontSize={9} fill="#cbd5e1">
        IMU
      </text>
      <text x={43} y={58} textAnchor="middle" {...SUB}>
        角速度 / 加速度
      </text>

      <rect x={8} y={73} width={70} height={28} rx={4} fill="#111827" stroke="#334155" />
      <text x={43} y={87} textAnchor="middle" fontSize={9} fill="#cbd5e1">
        气压计
      </text>
      <text x={43} y={97} textAnchor="middle" {...SUB}>
        高度
      </text>

      <rect x={8} y={112} width={70} height={28} rx={4} fill="#111827" stroke="#334155" />
      <text x={43} y={126} textAnchor="middle" fontSize={9} fill="#cbd5e1">
        磁罗盘
      </text>
      <text x={43} y={136} textAnchor="middle" {...SUB}>
        航向
      </text>

      {/* 主控 */}
      <rect x={112} y={38} width={74} height={98} rx={5} fill="#0e2431" stroke="#0e7490" />
      <text x={149} y={82} textAnchor="middle" fontSize={11} fill="#67e8f9">
        飞控主控
      </text>
      <text x={149} y={96} textAnchor="middle" fontSize={8} fill="#67e8f9">
        姿态解算
      </text>
      <text x={149} y={108} textAnchor="middle" fontSize={8} fill="#67e8f9">
        + 控制律
      </text>

      {/* 执行器与外设 */}
      <rect x={240} y={34} width={72} height={28} rx={4} fill="#111827" stroke="#334155" />
      <text x={276} y={45} textAnchor="middle" fontSize={9} fill="#cbd5e1">
        电调 ×4
      </text>
      <text x={276} y={56} textAnchor="middle" {...SUB}>
        PWM / DShot
      </text>

      <rect x={240} y={73} width={72} height={28} rx={4} fill="#111827" stroke="#334155" />
      <text x={276} y={84} textAnchor="middle" fontSize={9} fill="#cbd5e1">
        地面站
      </text>
      <text x={276} y={95} textAnchor="middle" {...SUB}>
        TELEM2
      </text>

      <rect x={240} y={112} width={72} height={28} rx={4} fill="#111827" stroke="#334155" />
      <text x={276} y={123} textAnchor="middle" fontSize={9} fill="#cbd5e1">
        接收机
      </text>
      <text x={276} y={134} textAnchor="middle" {...SUB}>
        SBUS
      </text>

      <Arrow x1={80} y1={48} x2={110} y2={48} />
      <Arrow x1={80} y1={87} x2={110} y2={87} />
      <Arrow x1={80} y1={126} x2={110} y2={126} />

      <Arrow x1={188} y1={48} x2={238} y2={48} />
      <Arrow x1={188} y1={87} x2={238} y2={87} />
      <Arrow x1={238} y1={126} x2={188} y2={126} />

      <text x={8} y={160} {...NOTE}>
        传感器 → 姿态解算 → 控制律 → 执行器
      </text>
    </g>
  );
}

function GpsFigure() {
  return (
    <g>
      <text x={8} y={18} {...TITLE}>
        GPS / RTK 定位链路
      </text>

      {/* 卫星 */}
      <rect x={246} y={14} width={7} height={7} transform="rotate(45 249.5 17.5)" fill="#94a3b8" />
      <rect x={282} y={26} width={7} height={7} transform="rotate(45 285.5 29.5)" fill="#94a3b8" />
      <rect x={236} y={38} width={7} height={7} transform="rotate(45 239.5 41.5)" fill="#94a3b8" />
      <text x={262} y={12} textAnchor="middle" {...SUB}>
        卫星 L1 / L2
      </text>
      <path d="M246,22 L182,52" stroke="#475569" strokeDasharray="3 3" />
      <path d="M278,32 L184,54" stroke="#475569" strokeDasharray="3 3" />
      <path d="M240,42 L180,58" stroke="#475569" strokeDasharray="3 3" />

      {/* GPS 模块与天线 */}
      <ellipse cx={157} cy={52} rx={22} ry={7} fill="#1e293b" stroke="#475569" />
      <line x1={157} y1={52} x2={157} y2={64} stroke="#475569" />
      <rect x={112} y={64} width={90} height={42} rx={5} fill="#111827" stroke="#334155" />
      <text x={157} y={84} textAnchor="middle" fontSize={9} fill="#cbd5e1">
        GPS / RTK 模块
      </text>
      <text x={157} y={97} textAnchor="middle" {...SUB}>
        移动站
      </text>

      {/* 飞控 */}
      <rect x={238} y={64} width={74} height={42} rx={5} fill="#0e2431" stroke="#0e7490" />
      <text x={275} y={82} textAnchor="middle" fontSize={10} fill="#67e8f9">
        飞控
      </text>
      <text x={275} y={95} textAnchor="middle" fontSize={8} fill="#67e8f9">
        PX4
      </text>
      <Arrow x1={204} y1={86} x2={236} y2={86} />
      <text x={220} y={80} textAnchor="middle" {...SUB}>
        UART
      </text>

      {/* RTK 基站与数传 */}
      <rect x={8} y={112} width={76} height={34} rx={4} fill="#111827" stroke="#334155" />
      <text x={46} y={128} textAnchor="middle" fontSize={9} fill="#cbd5e1">
        RTK 基站
      </text>
      <text x={46} y={139} textAnchor="middle" {...SUB}>
        已知坐标
      </text>
      <path d="M84,126 L128,108" stroke="#475569" strokeDasharray="4 3" />
      <text x={86} y={104} {...SUB}>
        差分数据 · 数传
      </text>

      <text x={98} y={160} fontSize={8} fill="#fbbf24">
        天线远离 4G / 图传 ≥ 5–10cm
      </text>
    </g>
  );
}

/** 机架：侧视剖面，上下碳板、铝柱、折叠机臂与臂端电机座，标注轴距 */
function FrameFigure() {
  return (
    <g>
      <text x={8} y={18} {...TITLE}>
        机架剖面 · 轴距决定桨盘面积
      </text>

      {/* 上层碳板 */}
      <rect x={96} y={48} width={128} height={7} rx={2} fill="#334155" />
      {/* 下层碳板 */}
      <rect x={104} y={104} width={112} height={6} rx={2} fill="#334155" />
      {/* 铝柱 */}
      {[118, 158, 198].map((x, index) => (
        <rect key={`pillar-${index}`} x={x} y={55} width={5} height={49} fill="#94a3b8" />
      ))}

      {/* 左机臂：从下板向外上方伸出，带折叠夹块 */}
      <line x1={106} y1={106} x2={44} y2={122} stroke="#475569" strokeWidth={7} strokeLinecap="round" />
      <rect x={92} y={98} width={13} height={13} rx={2} fill="#1f2937" stroke="#64748b" />
      {/* 右机臂 */}
      <line x1={214} y1={106} x2={276} y2={122} stroke="#475569" strokeWidth={7} strokeLinecap="round" />
      <rect x={215} y={98} width={13} height={13} rx={2} fill="#1f2937" stroke="#64748b" />

      {/* 臂端电机座 */}
      <rect x={34} y={114} width={18} height={16} rx={2} fill="#1f2937" stroke="#64748b" />
      <rect x={268} y={114} width={18} height={16} rx={2} fill="#1f2937" stroke="#64748b" />

      {/* 轴距标注 */}
      <line x1={43} y1={142} x2={277} y2={142} stroke="#0e7490" />
      <line x1={43} y1={138} x2={43} y2={146} stroke="#0e7490" />
      <line x1={277} y1={138} x2={277} y2={146} stroke="#0e7490" />
      <text x={160} y={156} textAnchor="middle" fontSize={8.5} fill="#67e8f9">
        轴距 ↑ → 桨盘面积 ↑ · 效率与抗风 ↑ · 机动性 ↓
      </text>

      <text x={8} y={74} {...SUB}>
        碳板 3–6mm
      </text>
      <text x={8} y={90} {...SUB}>
        铝柱撑开
      </text>
      <text x={236} y={74} {...SUB}>
        折叠夹块
      </text>
      <text x={236} y={90} {...SUB}>
        + 锁紧销
      </text>

      <text x={8} y={164} {...NOTE}>
        结构偏软 → 振动传回 IMU → 姿态抖动 / 高度漂移
      </text>
    </g>
  );
}

/** 起落架：正视图，两条斜撑把机腹抬高，泡棉护套与脚垫吸收冲击 */
function LandingFigure() {
  return (
    <g>
      <text x={8} y={18} {...TITLE}>
        起落架 · 抬高机腹并吸收冲击
      </text>

      {/* 机身 */}
      <rect x={104} y={40} width={112} height={26} rx={4} fill="#111827" stroke="#334155" />
      <text x={160} y={57} textAnchor="middle" fontSize={9} fill="#cbd5e1">
        机身
      </text>
      {/* 机腹挂载的设备 */}
      <rect x={126} y={66} width={68} height={16} rx={3} fill="#1f2937" stroke="#64748b" />
      <text x={160} y={78} textAnchor="middle" {...SUB}>
        电池 / 电台 / 图传
      </text>

      {/* 两条斜撑 */}
      {[0, 1].map((side) => {
        const dir = side === 0 ? -1 : 1;
        const x0 = 160 + dir * 34;
        const x1 = 160 + dir * 96;
        return (
          <g key={`leg-${side}`}>
            {/* 上段碳管 */}
            <line x1={x0} y1={74} x2={160 + dir * 60} y2={104} stroke="#475569" strokeWidth={6} strokeLinecap="round" />
            {/* 下段泡棉护套 */}
            <line x1={160 + dir * 58} y1={103} x2={x1} y2={140} stroke="#1f2937" strokeWidth={9} strokeLinecap="round" />
            {/* 红色条纹 */}
            {[0.16, 0.36, 0.56, 0.76].map((t, index) => (
              <line
                key={`stripe-${index}`}
                x1={160 + dir * (58 + (x1 - (160 + dir * 58)) * (t - 0.055))}
                y1={103 + (140 - 103) * (t - 0.055)}
                x2={160 + dir * (58 + (x1 - (160 + dir * 58)) * (t + 0.055))}
                y2={103 + (140 - 103) * (t + 0.055)}
                stroke="#dc2626"
                strokeWidth={9}
              />
            ))}
            {/* 橡胶脚垫 */}
            <circle cx={x1} cy={143} r={6} fill="#0b0f14" stroke="#475569" />
            {/* 夹块 */}
            <rect x={x0 - 7} y={68} width={14} height={12} rx={2} fill="#1a1d22" stroke="#64748b" />
          </g>
        );
      })}

      {/* 离地间隙标注 */}
      <line x1={44} y1={82} x2={44} y2={143} stroke="#0e7490" />
      <line x1={40} y1={82} x2={48} y2={82} stroke="#0e7490" />
      <line x1={40} y1={143} x2={48} y2={143} stroke="#0e7490" />
      <text x={52} y={116} fontSize={8} fill="#67e8f9">
        离地
      </text>
      <text x={52} y={127} fontSize={8} fill="#67e8f9">
        15–25cm
      </text>

      <text x={8} y={166} {...NOTE}>
        泡棉护套减震防滑 · 运输时可折收 · 硬着陆后先查脚垫与夹块
      </text>
    </g>
  );
}

/** 电调：飞控信号 → MOS 桥 → 电机三相，右侧画出散热齿 */
function EscFigure() {
  return (
    <g>
      <text x={8} y={18} {...TITLE}>
        四合一电调 · 信号与功率流
      </text>

      {/* 飞控 */}
      <rect x={8} y={58} width={62} height={40} rx={4} fill="#0e2431" stroke="#0e7490" />
      <text x={39} y={76} textAnchor="middle" fontSize={9.5} fill="#67e8f9">
        飞控
      </text>
      <text x={39} y={89} textAnchor="middle" fontSize={7.5} fill="#67e8f9">
        PWM / DShot
      </text>
      <Arrow x1={70} y1={78} x2={92} y2={78} />

      {/* 电调本体 */}
      <rect x={94} y={44} width={96} height={86} rx={5} fill="#111827" stroke="#334155" />
      <text x={142} y={60} textAnchor="middle" fontSize={9.5} fill="#e2e8f0">
        四合一电调
      </text>
      {/* MOS 桥 */}
      <rect x={106} y={70} width={72} height={20} rx={3} fill="#1f2937" stroke="#64748b" />
      <text x={142} y={84} textAnchor="middle" fontSize={8} fill="#fbbf24">
        MOS 三相桥 ×4
      </text>
      {/* 散热齿 */}
      {Array.from({ length: 6 }, (_, index) => (
        <rect key={`fin-${index}`} x={108 + index * 12} y={98} width={7} height={22} rx={1} fill="#9aa4b2" />
      ))}
      <text x={142} y={126} textAnchor="middle" {...SUB}>
        朝下散热齿
      </text>

      {/* 电池输入 */}
      <line x1={142} y1={130} x2={142} y2={140} stroke="#475569" />
      <text x={142} y={152} textAnchor="middle" {...SUB}>
        电池 XT90 · 单路 60–80A
      </text>

      <Arrow x1={190} y1={78} x2={212} y2={78} />
      <circle cx={246} cy={78} r={26} fill="#0f172a" stroke="#334155" />
      <circle cx={246} cy={78} r={9} fill="#1e293b" stroke="#64748b" />
      <text x={246} y={124} textAnchor="middle" fontSize={9} fill="#cbd5e1">
        电机 ×4
      </text>
      {[
        { y: 64, offset: 0.42 },
        { y: 78, offset: 0.5 },
        { y: 92, offset: 0.58 },
      ].map(({ y, offset }, index) => (
        <line
          key={`phase-${index}`}
          x1={190}
          y1={78}
          x2={246 - Math.sin(offset) * 26}
          y2={y}
          stroke={['#38bdf8', '#fbbf24', '#f87171'][index]}
          strokeWidth={1.4}
        />
      ))}

      <text x={196} y={40} fontSize={8} fill="#f87171">
        任意对调两相 → 反转
      </text>
      <text x={8} y={166} {...NOTE}>
        行程校准必须拆桨；上电冒烟多为 MOS 击穿，高油门降功率多为散热不足
      </text>
    </g>
  );
}

/** 电源模块：电池 → PM02 分压采样 → 飞控，并分出一路 5V 给航电 */
function PowerModuleFigure() {
  return (
    <g>
      <text x={8} y={18} {...TITLE}>
        电源模块 PM02 · 采样与供电
      </text>

      {/* 电池 */}
      <rect x={8} y={62} width={58} height={38} rx={4} fill="#111827" stroke="#334155" />
      <text x={37} y={78} textAnchor="middle" fontSize={9} fill="#cbd5e1">
        电池
      </text>
      <text x={37} y={91} textAnchor="middle" {...SUB}>
        XT90
      </text>
      <Arrow x1={66} y1={81} x2={88} y2={81} />

      {/* PM02 模块 */}
      <rect x={90} y={52} width={94} height={58} rx={5} fill="#0e2431" stroke="#0e7490" />
      <text x={137} y={70} textAnchor="middle" fontSize={9} fill="#67e8f9">
        电源模块
      </text>
      <text x={137} y={83} textAnchor="middle" fontSize={8} fill="#67e8f9">
        分压 + 电流采样
      </text>
      <text x={137} y={97} textAnchor="middle" fontSize={8} fill="#67e8f9">
        BEC → 5V
      </text>

      {/* 到飞控的采样线 */}
      <Arrow x1={184} y1={72} x2={212} y2={72} />
      <text x={198} y={66} textAnchor="middle" {...SUB}>
        采样
      </text>

      {/* 飞控 */}
      <rect x={214} y={52} width={72} height={40} rx={4} fill="#111827" stroke="#334155" />
      <text x={250} y={70} textAnchor="middle" fontSize={9} fill="#e2e8f0">
        飞控
      </text>
      <text x={250} y={83} textAnchor="middle" {...SUB}>
        POWER 口
      </text>

      {/* 5V 航电支路 */}
      <path d="M137,110 L137,132 L282,132 L282,106" stroke="#475569" fill="none" strokeDasharray="4 3" />
      <rect x={238} y={96} width={64} height={26} rx={4} fill="#111827" stroke="#334155" />
      <text x={270} y={113} textAnchor="middle" fontSize={8.5} fill="#cbd5e1">
        接收机 / GPS
      </text>
      <text x={180} y={128} {...SUB}>
        5V BEC 支路
      </text>

      <text x={8} y={158} fontSize={8} fill="#fbbf24">
        参数须填对容量 / 分压比 / 电流系数，否则电量显示偏差大
      </text>
    </g>
  );
}

/** 接收机：遥控器 → 2.4G → 接收机 → SBUS/CRSF → 飞控，双天线 90° */
function ReceiverFigure() {
  return (
    <g>
      <text x={8} y={18} {...TITLE}>
        遥控链路 · SBUS / CRSF
      </text>

      {/* 遥控器 */}
      <rect x={8} y={58} width={62} height={46} rx={5} fill="#111827" stroke="#334155" />
      <text x={39} y={78} textAnchor="middle" fontSize={9} fill="#cbd5e1">
        遥控器
      </text>
      <text x={39} y={92} textAnchor="middle" {...SUB}>
        2.4G 发射
      </text>

      {/* 无线链路 */}
      <path d="M72,78 L108,78" stroke="#475569" strokeDasharray="5 4" />
      {[0, 1, 2].map((index) => (
        <path
          key={`wave-${index}`}
          d={`M${86 + index * 8},${70 - index * 5} Q${92 + index * 8},78 ${86 + index * 8},${86 + index * 5}`}
          stroke="#22d3ee"
          fill="none"
          strokeWidth={1.2}
        />
      ))}

      {/* 接收机 */}
      <rect x={112} y={64} width={72} height={32} rx={4} fill="#111827" stroke="#334155" />
      <text x={148} y={84} textAnchor="middle" fontSize={9} fill="#e2e8f0">
        接收机
      </text>
      {/* 双天线 90° */}
      <line x1={122} y1={64} x2={104} y2={44} stroke="#0b0d10" strokeWidth={3} strokeLinecap="round" />
      <line x1={174} y1={64} x2={192} y2={46} stroke="#0b0d10" strokeWidth={3} strokeLinecap="round" />
      <text x={96} y={38} textAnchor="middle" {...SUB}>
        天线 90°
      </text>

      <Arrow x1={186} y1={80} x2={210} y2={80} />
      <text x={198} y={72} textAnchor="middle" {...SUB}>
        SBUS
      </text>

      {/* 飞控 */}
      <rect x={212} y={60} width={74} height={40} rx={4} fill="#0e2431" stroke="#0e7490" />
      <text x={249} y={79} textAnchor="middle" fontSize={9.5} fill="#67e8f9">
        飞控
      </text>
      <text x={249} y={92} textAnchor="middle" fontSize={8} fill="#67e8f9">
        RC IN
      </text>

      <text x={8} y={128} fontSize={8.5} fill="#cbd5e1">
        对频 → 通道校准 → 失控保护测试（关遥控器应切模式 / 返航）
      </text>
      <text x={8} y={146} {...NOTE}>
        天线远离碳板与金属件 · 起飞前确认 RSSI / LQ
      </text>
      <text x={8} y={164} {...NOTE}>
        通常由飞控 5V 供电，注意协议与电压匹配
      </text>
    </g>
  );
}

/** 图传：相机 → VTX → 5.8G → 地面端，标注功率与天线要点 */
function VideoTransmitterFigure() {
  return (
    <g>
      <text x={8} y={18} {...TITLE}>
        图传链路 · 5.8G
      </text>

      {/* 相机 */}
      <rect x={8} y={62} width={58} height={36} rx={4} fill="#111827" stroke="#334155" />
      <circle cx={22} cy={80} r={7} fill="#0b1220" stroke="#64748b" />
      <text x={46} y={76} textAnchor="middle" fontSize={8.5} fill="#cbd5e1">
        相机
      </text>
      <text x={46} y={89} textAnchor="middle" {...SUB}>
        CVBS / MIPI
      </text>
      <Arrow x1={66} y1={80} x2={88} y2={80} />

      {/* VTX */}
      <rect x={90} y={54} width={86} height={52} rx={5} fill="#0e2431" stroke="#0e7490" />
      <text x={133} y={73} textAnchor="middle" fontSize={9} fill="#67e8f9">
        VTX
      </text>
      <text x={133} y={87} textAnchor="middle" fontSize={8} fill="#67e8f9">
        5.8G 发射
      </text>
      <text x={133} y={100} textAnchor="middle" fontSize={8} fill="#67e8f9">
        25 / 200 / 600mW
      </text>

      {/* 天线 */}
      <line x1={176} y1={80} x2={206} y2={80} stroke="#475569" />
      <line x1={206} y1={58} x2={206} y2={102} stroke="#334155" strokeWidth={3} strokeLinecap="round" />
      {[0, 1, 2].map((index) => (
        <path
          key={`wave-${index}`}
          d={`M${212 + index * 9},${70 - index * 6} Q${218 + index * 9},80 ${212 + index * 9},${90 + index * 6}`}
          stroke="#38bdf8"
          fill="none"
          strokeWidth={1.2}
        />
      ))}

      {/* 地面端 */}
      <rect x={246} y={62} width={66} height={36} rx={4} fill="#111827" stroke="#334155" />
      <text x={279} y={78} textAnchor="middle" fontSize={8.5} fill="#cbd5e1">
        地面端
      </text>
      <text x={279} y={91} textAnchor="middle" {...SUB}>
        眼镜 / 屏幕
      </text>

      <text x={8} y={132} fontSize={8.5} fill="#f87171">
        天线必须拧紧再上电 —— 空载发射会烧功放
      </text>
      <text x={8} y={150} {...NOTE}>
        供电 5V / 9V / 12V 不可接错 · 多机同飞错开频点
      </text>
      <text x={8} y={168} {...NOTE}>
        地面端天线与机载天线极化方向保持一致，距离更远
      </text>
    </g>
  );
}

export function KnowledgeFigure({ node }: { node: KnowledgeNode }) {
  const kind = resolveFigure(node);
  if (!kind) return null;

  const caption = kind === 'prop' ? propCaption(node) : CAPTIONS[kind];

  return (
    <figure className="mt-5 overflow-hidden rounded-lg border border-line bg-slate-950/60">
      <svg
        viewBox={VIEWBOX[kind]}
        role="img"
        aria-label={caption}
        className="block w-full"
      >
        {kind === 'motor' && <MotorFigure />}
        {kind === 'prop' && <PropFigure nodeId={node.id} />}
        {kind === 'fc' && <FcFigure />}
        {kind === 'gps' && <GpsFigure />}
        {kind === 'frame' && <FrameFigure />}
        {kind === 'landing' && <LandingFigure />}
        {kind === 'esc' && <EscFigure />}
        {kind === 'pm' && <PowerModuleFigure />}
        {kind === 'rx' && <ReceiverFigure />}
        {kind === 'vtx' && <VideoTransmitterFigure />}
      </svg>
      <figcaption className="border-t border-line px-3 py-2 text-[11px] leading-5 text-slate-500">
        {caption}
      </figcaption>
    </figure>
  );
}
