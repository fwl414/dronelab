import type { ReactNode } from 'react';

/**
 * 配件卡片主图：16:9 的 2.5D 立体插画。
 * 每个部件由若干带明暗面的基本体（盒体 / 圆柱 / 杆件 / 螺栓）搭出来，
 * 主色取自所属系统（tone），明暗由 tone 与黑白混合推导，保证 17 张图配色统一。
 * 用矢量而不是第二个 WebGL 上下文：同屏 17 张大图也不抢 GPU。
 */
interface PartGlyphProps {
  partId: string;
  /** 分类主色（十六进制），用于高亮与自发光件 */
  tone: string;
}

interface Face {
  /** 受光主面 */
  base: string;
  /** 顶面 / 迎光面 */
  light: string;
  /** 背光侧面 */
  shade: string;
  /** 投影与缝隙 */
  deep: string;
  /** 高光描边 */
  line: string;
}

function hexToRgb(hex: string): [number, number, number] {
  const raw = hex.replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

/** 把两个颜色按比例混合，用于从主色推导高光与暗面 */
function mix(from: string, to: string, amount: number): string {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  const channel = (index: number) =>
    Math.round(a[index] + (b[index] - a[index]) * amount)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}

function makeFace(tone: string): Face {
  return {
    base: tone,
    light: mix(tone, '#ffffff', 0.44),
    shade: mix(tone, '#0b1017', 0.48),
    deep: mix(tone, '#0b1017', 0.74),
    line: mix(tone, '#ffffff', 0.66),
  };
}

/** 碳纤维件：深灰蓝，带环氧面层高光 */
const CARBON: Face = {
  base: '#232c38',
  light: '#3b4b5f',
  shade: '#141b24',
  deep: '#0a0f16',
  line: '#5d738f',
};

/** 铝合金 / 不锈钢机加工件 */
const METAL: Face = {
  base: '#8d99a8',
  light: '#c9d2dc',
  shade: '#525d6b',
  deep: '#2c3540',
  line: '#e6ecf3',
};

/** 阳极氧化黑 CNC 件 */
const CNC: Face = {
  base: '#1b1f26',
  light: '#394554',
  shade: '#0f1318',
  deep: '#070a0d',
  line: '#54637a',
};

/** 泡棉起落架 */
const FOAM: Face = {
  base: '#e3e8ef',
  light: '#ffffff',
  shade: '#aab4c1',
  deep: '#7c8794',
  line: '#ffffff',
};

/** PCB 阻焊 */
const PCB: Face = {
  base: '#14532d',
  light: '#1f7a44',
  shade: '#0b3a20',
  deep: '#062614',
  line: '#2f9d5c',
};

/** 机载计算机的红色外壳 */
const RED: Face = {
  base: '#b91c1c',
  light: '#ef4444',
  shade: '#7f1d1d',
  deep: '#4c0f0f',
  line: '#fca5a5',
};

/** 锂电外皮 */
const LIPO: Face = {
  base: '#12181f',
  light: '#2b3846',
  shade: '#0a0e13',
  deep: '#05080b',
  line: '#4a5c72',
};

/** 地面投影：让每个零件都“落在”台面上 */
function Shadow({ cx = 100, cy = 98, rx = 52, ry = 8 }: { cx?: number; cy?: number; rx?: number; ry?: number }) {
  return (
    <>
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="#020509" opacity={0.5} />
      <ellipse cx={cx} cy={cy - 1} rx={rx * 0.66} ry={ry * 0.5} fill="#020509" opacity={0.35} />
    </>
  );
}

/** 立方体：正面 + 右侧面 + 顶面，三面明暗直接读出体积 */
function Box({
  x,
  y,
  w,
  h,
  d = 9,
  face,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  d?: number;
  face: Face;
}) {
  const dy = d * 0.55;
  return (
    <>
      <polygon
        points={`${x},${y} ${x + d},${y - dy} ${x + w + d},${y - dy} ${x + w},${y}`}
        fill={face.light}
      />
      <polygon
        points={`${x + w},${y} ${x + w + d},${y - dy} ${x + w + d},${y - dy + h} ${x + w},${y + h}`}
        fill={face.shade}
      />
      <rect x={x} y={y} width={w} height={h} fill={face.base} />
      <line x1={x} y1={y} x2={x + w} y2={y} stroke={face.line} strokeWidth={1} opacity={0.7} />
      <line x1={x + w} y1={y} x2={x + w + d} y2={y - dy} stroke={face.line} strokeWidth={0.8} opacity={0.5} />
    </>
  );
}

/** 竖直圆柱：钟壳、电容、接头都用它 */
function Cylinder({
  cx,
  top,
  rx,
  ry,
  h,
  face,
  ribs = 0,
}: {
  cx: number;
  top: number;
  rx: number;
  ry: number;
  h: number;
  face: Face;
  /** 钟壳散热槽数量 */
  ribs?: number;
}) {
  const bodyPath = `M${cx - rx},${top} L${cx - rx},${top + h} A${rx},${ry} 0 0 0 ${cx + rx},${top + h} L${cx + rx},${top} Z`;
  return (
    <>
      <path d={bodyPath} fill={face.base} />
      <path
        d={`M${cx - rx},${top} L${cx - rx},${top + h} A${rx},${ry} 0 0 0 ${cx},${top + h + ry} L${cx},${top}`}
        fill={face.shade}
        opacity={0.55}
      />
      {Array.from({ length: ribs }).map((_, index) => {
        const t = (index + 1) / (ribs + 1);
        const x = cx - rx + t * rx * 2;
        const inset = Math.sqrt(Math.max(0, 1 - ((x - cx) / rx) ** 2)) * ry;
        return (
          <line
            key={index}
            x1={x}
            y1={top + 2}
            x2={x}
            y2={top + h + inset * 0.8}
            stroke={face.deep}
            strokeWidth={1.6}
            opacity={0.55}
          />
        );
      })}
      <ellipse cx={cx} cy={top} rx={rx} ry={ry} fill={face.light} />
      <ellipse cx={cx} cy={top} rx={rx * 0.7} ry={ry * 0.7} fill={face.base} />
      <ellipse cx={cx} cy={top} rx={rx * 0.42} ry={ry * 0.42} fill={face.deep} opacity={0.75} />
    </>
  );
}

/** 杆件：机臂、支腿、天线都用它，沿法向补一条高光 */
function Bar({
  x1,
  y1,
  x2,
  y2,
  w = 8,
  face,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w?: number;
  face: Face;
}) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const off = w / 2 - 1.6;
  return (
    <>
      <line
        x1={x1 + 2}
        y1={y1 + 3}
        x2={x2 + 2}
        y2={y2 + 3}
        stroke={face.deep}
        strokeWidth={w}
        strokeLinecap="round"
        opacity={0.5}
      />
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={face.base} strokeWidth={w} strokeLinecap="round" />
      <line
        x1={x1 + nx * off}
        y1={y1 + ny * off}
        x2={x2 + nx * off}
        y2={y2 + ny * off}
        stroke={face.light}
        strokeWidth={Math.max(1.2, w * 0.22)}
        strokeLinecap="round"
        opacity={0.85}
      />
    </>
  );
}

/** 螺栓 / 圆孔：机架上用得最多 */
function Bolt({ cx, cy, r = 4, face }: { cx: number; cy: number; r?: number; face: Face }) {
  return (
    <>
      <circle cx={cx + 0.8} cy={cy + 1} r={r} fill={face.deep} opacity={0.55} />
      <circle cx={cx} cy={cy} r={r} fill={face.base} />
      <circle cx={cx} cy={cy} r={r * 0.56} fill={face.light} opacity={0.85} />
    </>
  );
}

/** 四旋翼螺旋桨：顺 / 逆时针用桨叶走向与转向箭头区分 */
function PropGlyph({ accent, clockwise }: { accent: Face; clockwise: boolean }) {
  const dir = clockwise ? 1 : -1;
  const blade = (sign: number, key: string) => (
    <g key={key}>
      <path
        d={`M100,58 C${100 + sign * 30},${50 + dir * 3} ${100 + sign * 58},${44 - dir * 2} ${100 + sign * 76},${52}
            C${100 + sign * 58},${60} ${100 + sign * 30},${64} 100,58 Z`}
        fill={accent.base}
        stroke={accent.shade}
        strokeWidth={1.2}
      />
      <path
        d={`M100,57 C${100 + sign * 30},${50 + dir * 3} ${100 + sign * 58},${45 - dir * 2} ${100 + sign * 74},${52}`}
        fill="none"
        stroke={accent.light}
        strokeWidth={1.6}
        opacity={0.9}
      />
    </g>
  );

  return (
    <>
      {blade(-1, 'left')}
      {blade(1, 'right')}
      <Cylinder cx={100} top={52} rx={11} ry={5} h={7} face={CNC} />
      <ellipse cx={100} cy={52} rx={5} ry={2.4} fill={METAL.light} opacity={0.8} />
      <g transform={`translate(${clockwise ? 156 : 44}, 30)`}>
        <circle r={9} fill="#0b1017" opacity={0.55} />
        <circle r={9} fill="none" stroke={accent.base} strokeWidth={1.2} />
        <text x={0} y={4} textAnchor="middle" fontSize={12} fill={accent.light}>
          {clockwise ? '↻' : '↺'}
        </text>
      </g>
    </>
  );
}

/** 每个部件的主图，坐标统一在 200×112 的画布上 */
const GLYPHS: Record<string, (accent: Face) => ReactNode> = {
  frame_01: (accent) => (
    <>
      <Shadow rx={62} />
      {(
        [
          [66, 52, 34, 34],
          [66, 64, 34, 86],
          [134, 52, 166, 34],
          [134, 64, 166, 86],
        ] as [number, number, number, number][]
      ).map(([x1, y1, x2, y2], index) => (
        <Bar key={`arm-${index}`} x1={x1} y1={y1} x2={x2} y2={y2} w={9} face={CARBON} />
      ))}
      {[
        [34, 34],
        [34, 86],
        [166, 34],
        [166, 86],
      ].map(([cx, cy], index) => (
        <g key={`end-${index}`}>
          <ellipse cx={cx} cy={cy} rx={12} ry={5.5} fill={CNC.base} />
          <ellipse cx={cx} cy={cy} rx={12} ry={5.5} fill="none" stroke={accent.base} strokeWidth={1.2} />
          <ellipse cx={cx} cy={cy - 0.5} rx={5} ry={2.3} fill={METAL.base} />
        </g>
      ))}
      <Box x={54} y={46} w={92} h={16} d={16} face={CARBON} />
      <Box x={62} y={66} w={76} h={10} d={12} face={CNC} />
      {[
        [68, 54],
        [132, 54],
        [68, 62],
        [132, 62],
      ].map(([cx, cy], index) => (
        <Bolt key={`bolt-${index}`} cx={cx} cy={cy} r={3.4} face={METAL} />
      ))}
      <line x1={54} y1={46} x2={146} y2={46} stroke={accent.base} strokeWidth={1.6} opacity={0.7} />
    </>
  ),

  landing_01: (accent) => (
    <>
      <Shadow rx={48} cy={100} />
      <Box x={74} y={30} w={52} h={11} d={11} face={CARBON} />
      <Bar x1={84} y1={41} x2={68} y2={90} w={13} face={FOAM} />
      <Bar x1={116} y1={41} x2={132} y2={90} w={13} face={FOAM} />
      <Bar x1={84} y1={41} x2={68} y2={90} w={4} face={accent} />
      <Bar x1={116} y1={41} x2={132} y2={90} w={4} face={accent} />
      <Bar x1={62} y1={92} x2={138} y2={92} w={10} face={FOAM} />
      <ellipse cx={58} cy={93} rx={7} ry={4} fill="#0b0f14" stroke={FOAM.shade} strokeWidth={1} />
      <ellipse cx={142} cy={93} rx={7} ry={4} fill="#0b0f14" stroke={FOAM.shade} strokeWidth={1} />
      {[78, 122].map((cx) => (
        <rect key={cx} x={cx - 3} y={42} width={6} height={4} rx={1.5} fill={METAL.base} />
      ))}
    </>
  ),

  bay_01: (accent) => (
    <>
      <Shadow rx={50} cy={96} />
      <Box x={48} y={40} w={104} h={30} d={8} face={CNC} />
      <Box x={54} y={70} w={92} h={12} d={14} face={CARBON} />
      <rect x={58} y={46} width={84} height={22} fill="#05080b" opacity={0.75} />
      {[70, 130].map((x) => (
        <rect key={x} x={x} y={40} width={6} height={32} fill={accent.base} opacity={0.9} />
      ))}
      <line x1={54} y1={70} x2={146} y2={70} stroke={accent.light} strokeWidth={1.4} opacity={0.7} />
      {[54, 146].map((x) => (
        <rect key={`edge-${x}`} x={x - 1.5} y={38} width={3} height={34} fill={METAL.base} opacity={0.8} />
      ))}
    </>
  ),

  motor_01: (accent) => (
    <>
      <Shadow rx={36} cy={92} />
      <Box x={68} y={70} w={64} h={10} d={12} face={CNC} />
      {[
        [74, 74],
        [126, 74],
      ].map(([cx, cy], index) => (
        <Bolt key={`mount-${index}`} cx={cx} cy={cy} r={3.2} face={METAL} />
      ))}
      <Cylinder cx={100} top={30} rx={34} ry={12} h={38} face={METAL} ribs={9} />
      <ellipse cx={100} cy={68} rx={22} ry={8} fill="#b45309" opacity={0.9} />
      <ellipse cx={100} cy={68} rx={22} ry={8} fill="none" stroke="#f59e0b" strokeWidth={1.2} />
      <ellipse cx={100} cy={30} rx={12} ry={4.4} fill={CNC.base} />
      <ellipse cx={100} cy={30} rx={5} ry={2} fill={METAL.light} />
      <line x1={70} y1={44} x2={130} y2={44} stroke={accent.base} strokeWidth={1.4} opacity={0.6} />
    </>
  ),

  esc_01: (accent) => (
    <>
      <Shadow rx={52} cy={90} />
      <Box x={48} y={46} w={104} h={18} d={12} face={PCB} />
      {[52, 62, 72, 82, 92, 102, 112, 122, 132].map((x) => (
        <rect key={x} x={x} y={34} width={5} height={12} fill={METAL.base} />
      ))}
      <rect x={48} y={46} width={104} height={3} fill={METAL.light} opacity={0.7} />
      {[
        { x: 62, face: accent },
        { x: 92, face: METAL },
        { x: 122, face: accent },
      ].map(({ x, face }, index) => (
        <Cylinder key={`cap-${index}`} cx={x} top={62} rx={8} ry={3.4} h={9} face={face} />
      ))}
      {[
        '#dc2626',
        '#0b0d10',
        '#d7dee8',
      ].map((color, index) => (
        <line
          key={`wire-${index}`}
          x1={48}
          y1={66 + index * 2}
          x2={26 + index * 3}
          y2={84 + index * 4}
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
        />
      ))}
      <circle cx={140} cy={52} r={3} fill={accent.light} opacity={0.9} />
    </>
  ),

  fc_01: (accent) => (
    <>
      <Shadow rx={44} cy={94} />
      <Box x={60} y={40} w={80} h={36} d={16} face={CNC} />
      <Box x={68} y={34} w={64} h={10} d={14} face={CARBON} />
      <rect x={60} y={40} width={80} height={5} fill={accent.base} opacity={0.55} />
      {[68, 82, 96, 110, 124].map((x) => (
        <rect key={x} x={x} y={60} width={9} height={7} rx={1.5} fill="#05080b" />
      ))}
      <circle cx={132} cy={48} r={3} fill={accent.light} />
      <circle cx={124} cy={48} r={3} fill="none" stroke={accent.base} strokeWidth={1} />
      <path d="M100,52 l7,-6 0,3 8,0 0,6 -8,0 0,3 z" fill={FOAM.base} opacity={0.9} />
    </>
  ),

  gps_01: (accent) => (
    <>
      <Shadow rx={40} cy={94} />
      <Box x={86} y={84} w={28} h={6} d={8} face={CNC} />
      <Bar x1={100} y1={86} x2={100} y2={56} w={6} face={METAL} />
      <Bar x1={100} y1={86} x2={100} y2={56} w={2} face={accent} />
      <ellipse cx={100} cy={52} rx={36} ry={11} fill={FOAM.shade} opacity={0.75} />
      <path d="M64,52 C64,28 136,28 136,52 Z" fill={FOAM.base} />
      <path d="M64,52 C64,30 100,26 100,26 L100,52 Z" fill="#ffffff" opacity={0.55} />
      <ellipse cx={100} cy={52} rx={36} ry={11} fill="none" stroke={FOAM.shade} strokeWidth={1.2} />
      <ellipse cx={100} cy={52} rx={24} ry={7} fill={accent.base} opacity={0.35} />
      <ellipse cx={100} cy={52} rx={24} ry={7} fill="none" stroke={accent.base} strokeWidth={1.4} />
      <line x1={100} y1={26} x2={100} y2={18} stroke={accent.light} strokeWidth={2} opacity={0.8} />
    </>
  ),

  computer_01: (accent) => (
    <>
      <Shadow rx={48} cy={92} />
      <Box x={50} y={38} w={100} h={34} d={16} face={RED} />
      <rect x={58} y={46} width={36} height={5} rx={1.5} fill="#e6eaf0" opacity={0.9} />
      {[58, 70].map((x) => (
        <rect key={x} x={x} y={56} width={10} height={5} rx={1} fill="#1e3a8a" stroke="#0b1017" strokeWidth={0.8} />
      ))}
      {[84, 96, 108, 120].map((x) => (
        <rect key={x} x={x} y={56} width={6} height={5} rx={1} fill="#05080b" />
      ))}
      <rect x={100} y={44} width={34} height={8} rx={2} fill={CNC.base} />
      <circle cx={142} cy={68} r={2.4} fill={accent.light} />
    </>
  ),

  radio_01: (accent) => (
    <>
      <Shadow rx={46} cy={94} />
      <Box x={54} y={50} w={88} h={30} d={12} face={PCB} />
      <rect x={62} y={56} width={28} height={5} rx={1.5} fill="#e6eaf0" opacity={0.85} />
      <Bar x1={124} y1={52} x2={154} y2={24} w={4} face={METAL} />
      <circle cx={155} cy={23} r={3.2} fill={accent.base} stroke={accent.light} strokeWidth={1} />
      <Box x={108} y={40} w={16} h={10} d={5} face={METAL} />
      {[60, 68].map((x) => (
        <rect key={x} x={x} y={74} width={8} height={4} rx={1} fill={accent.base} opacity={0.8} />
      ))}
    </>
  ),

  rx_01: (accent) => (
    <>
      <Shadow rx={44} cy={94} />
      <Box x={72} y={58} w={56} h={24} d={12} face={CNC} />
      <Bar x1={80} y1={60} x2={56} y2={26} w={3} face={METAL} />
      <Bar x1={120} y1={60} x2={144} y2={26} w={3} face={METAL} />
      <circle cx={55} cy={24} r={3} fill={accent.base} stroke={accent.light} strokeWidth={1} />
      <circle cx={145} cy={24} r={3} fill={accent.base} stroke={accent.light} strokeWidth={1} />
      <rect x={82} y={64} width={24} height={4} rx={1} fill="#e6eaf0" opacity={0.85} />
      <circle cx={116} cy={74} r={2.2} fill={accent.light} />
    </>
  ),

  vtx_01: (accent) => (
    <>
      <Shadow rx={44} cy={94} />
      <Box x={58} y={54} w={68} h={26} d={12} face={PCB} />
      <Bar x1={104} y1={56} x2={116} y2={22} w={3} face={METAL} />
      {[0, 1, 2].map((index) => (
        <path
          key={index}
          d={`M${124 + index * 7},${20 + index * 6} Q${132 + index * 7},${34 + index * 6} ${124 + index * 7},${48 + index * 6}`}
          fill="none"
          stroke={accent.base}
          strokeWidth={1.6}
          opacity={0.85}
        />
      ))}
      <rect x={66} y={60} width={20} height={5} rx={1} fill="#e6eaf0" opacity={0.85} />
      <rect x={96} y={72} width={10} height={6} rx={1} fill={METAL.base} />
    </>
  ),

  battery_01: (accent) => (
    <>
      <Shadow rx={54} cy={92} />
      <Box x={44} y={42} w={104} h={38} d={14} face={LIPO} />
      <rect x={52} y={50} width={52} height={12} rx={2} fill="#f97316" opacity={0.92} />
      <rect x={52} y={66} width={34} height={6} rx={1.5} fill="#e6eaf0" opacity={0.85} />
      <rect x={94} y={66} width={14} height={6} rx={1.5} fill={accent.base} opacity={0.8} />
      {[74, 112].map((x) => (
        <rect key={x} x={x} y={42} width={5} height={38} fill="#05080b" opacity={0.5} />
      ))}
      <line x1={148} y1={62} x2={160} y2={70} stroke="#dc2626" strokeWidth={2} />
      <line x1={148} y1={66} x2={160} y2={74} stroke="#0b0d10" strokeWidth={2} />
      <rect x={156} y={70} width={16} height={11} rx={2} fill="#facc15" stroke={CNC.base} strokeWidth={1} />
      <rect x={160} y={73} width={8} height={5} rx={1} fill={CNC.base} />
    </>
  ),

  pm_01: (accent) => (
    <>
      <Shadow rx={48} cy={92} />
      <Box x={48} y={54} w={92} h={20} d={12} face={PCB} />
      <Box x={66} y={40} w={54} h={14} d={8} face={METAL} />
      {[72, 80, 88, 96, 104, 112].map((x) => (
        <rect key={x} x={x} y={34} width={4} height={8} fill={METAL.light} opacity={0.8} />
      ))}
      <rect x={50} y={76} width={26} height={12} rx={2} fill="#facc15" stroke={CNC.base} strokeWidth={1} />
      <line x1={50} y1={62} x2={30} y2={80} stroke="#dc2626" strokeWidth={2} strokeLinecap="round" />
      <line x1={54} y1={64} x2={38} y2={84} stroke="#0b0d10" strokeWidth={2} strokeLinecap="round" />
      <line x1={88} y1={60} x2={104} y2={82} stroke={accent.base} strokeWidth={1.6} strokeDasharray="4 3" />
      <circle cx={132} cy={50} r={2.6} fill={accent.light} />
    </>
  ),
};

export function PartGlyph({ partId, tone }: PartGlyphProps) {
  const accent = makeFace(tone);
  const isProp = partId.startsWith('prop_');
  const clockwise = partId === 'prop_fl' || partId === 'prop_br';
  const glyph = GLYPHS[partId];

  return (
    <svg
      viewBox="0 0 200 112"
      role="img"
      aria-hidden="true"
      preserveAspectRatio="xMidYMid meet"
      className="h-full w-full"
    >
      {isProp ? <PropGlyph accent={accent} clockwise={clockwise} /> : glyph?.(accent)}
    </svg>
  );
}
