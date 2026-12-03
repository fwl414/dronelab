import { useId, useState, type ReactNode } from 'react';
import { PART_MAP } from '../../data/wiringParts';

/**
 * 配件外观层：优先使用 public/wiring 下的写实配件照片，
 * 图片缺失或加载失败时回退到下方的 SVG 硬件绘图。
 * 交互焊盘仍由 WiringSimulator 覆盖在上面。
 */

interface VisualProps {
  partId: string;
  className?: string;
  /** 配件库缩略图用小尺寸，画布用卡片尺寸 */
  variant?: 'card' | 'thumb';
}

function Hole({ x, y, r = 5 }: { x: number; y: number; r?: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill="#0b1220" stroke="#3b5266" strokeWidth={1} />
      <circle cx={x} cy={y} r={r * 0.42} fill="#020617" />
    </g>
  );
}

function Chip({
  x,
  y,
  width,
  height,
  label,
  fill = '#0b1220',
  pins = 6,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
  fill?: string;
  pins?: number;
}) {
  const step = width / (pins + 1);
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={3} fill={fill} stroke="#334155" />
      {Array.from({ length: pins }, (_, index) => (
        <g key={index}>
          <rect x={x + step * (index + 1) - 2} y={y - 3} width={4} height={3} fill="#94a3b8" />
          <rect x={x + step * (index + 1) - 2} y={y + height} width={4} height={3} fill="#94a3b8" />
        </g>
      ))}
      {label && (
        <text
          x={x + width / 2}
          y={y + height / 2 + 3}
          textAnchor="middle"
          fontSize={Math.min(8, width / 6)}
          fill="#64748b"
          fontFamily="ui-monospace, monospace"
        >
          {label}
        </text>
      )}
    </g>
  );
}

function Pcb({
  width,
  height,
  from,
  to,
  stroke = '#1f3b52',
  children,
}: {
  width: number;
  height: number;
  from: string;
  to: string;
  stroke?: string;
  children?: ReactNode;
}) {
  const id = useId().replace(/:/g, '');
  return (
    <g>
      <defs>
        <linearGradient id={`pcb-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={from} />
          <stop offset="100%" stopColor={to} />
        </linearGradient>
      </defs>
      <rect
        x={1.5}
        y={1.5}
        width={width - 3}
        height={height - 3}
        rx={13}
        fill={`url(#pcb-${id})`}
        stroke={stroke}
      />
      <rect
        x={8}
        y={8}
        width={width - 16}
        height={height - 16}
        rx={9}
        fill="none"
        stroke="rgba(148,163,184,0.12)"
        strokeDasharray="3 5"
      />
      {children}
    </g>
  );
}

/** 电调 / 图传上常见的散热齿 */
function Heatsink({ x, y, width, height, fins = 6 }: { x: number; y: number; width: number; height: number; fins?: number }) {
  const step = width / fins;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={2} fill="#475569" stroke="#64748b" />
      {Array.from({ length: fins }, (_, index) => (
        <rect key={index} x={x + step * index + 1.5} y={y + 3} width={2} height={height - 6} fill="#1e293b" />
      ))}
    </g>
  );
}

function FlightController({ width, height }: { width: number; height: number }) {
  return (
    <Pcb width={width} height={height} from="#123047" to="#0a1a27">
      <Hole x={14} y={14} />
      <Hole x={width - 14} y={14} />
      <Hole x={14} y={height - 14} />
      <Hole x={width - 14} y={height - 14} />
      <text x={width / 2} y={36} textAnchor="middle" fontSize={16} fontWeight={600} fill="#7dd3fc" fontFamily="ui-monospace, monospace">
        F722
      </text>
      <text x={width / 2} y={50} textAnchor="middle" fontSize={7} fill="#64748b" fontFamily="ui-monospace, monospace">
        FLIGHT CONTROLLER · 30.5 × 30.5
      </text>
      <Chip x={width / 2 - 30} y={height / 2 - 34} width={60} height={60} label="STM32" pins={7} />
      <Chip x={width / 2 - 10} y={height / 2 + 34} width={22} height={18} label="GYRO" pins={3} />
      <Chip x={width / 2 + 22} y={height / 2 + 34} width={16} height={14} fill="#111827" pins={2} />
      <rect x={width / 2 - 16} y={height - 30} width={32} height={14} rx={4} fill="#94a3b8" stroke="#cbd5e1" />
      <rect x={width / 2 - 10} y={height - 27} width={20} height={8} rx={2} fill="#0f172a" />
      <circle cx={width / 2 - 44} cy={height / 2 + 60} r={3} fill="#22c55e" />
      <circle cx={width / 2 - 34} cy={height / 2 + 60} r={3} fill="#38bdf8" />
      <text x={width / 2 + 22} y={height - 58} fontSize={7} fill="#64748b" fontFamily="ui-monospace, monospace">
        USB
      </text>
      {/* 边缘沉金焊盘 */}
      {[52, 83, 114, 151, 187].map((y) => (
        <circle key={`l-${y}`} cx={19} cy={y} r={4} fill="#b45309" stroke="#fbbf24" strokeWidth={1} />
      ))}
      {[53, 86, 119, 154].map((x) => (
        <circle key={`b-${x}`} cx={x} cy={height - 11} r={4} fill="#b45309" stroke="#fbbf24" strokeWidth={1} />
      ))}
      {[52, 88, 124, 162, 200, 234].map((y) => (
        <circle key={`r-${y}`} cx={width - 11} cy={y} r={4} fill="#b45309" stroke="#fbbf24" strokeWidth={1} />
      ))}
    </Pcb>
  );
}

function EscBoard({ width, height }: { width: number; height: number }) {
  return (
    <Pcb width={width} height={height} from="#101a26" to="#070d16" stroke="#24364a">
      <Hole x={14} y={14} />
      <Hole x={width - 14} y={14} />
      <Hole x={14} y={height - 14} />
      <Hole x={width - 14} y={height - 14} />
      <text x={width / 2} y={32} textAnchor="middle" fontSize={12} fontWeight={600} fill="#cbd5e1" fontFamily="ui-monospace, monospace">
        4 IN 1 ESC · 45A
      </text>
      {[0, 1, 2, 3].map((index) => (
        <g key={index}>
          <rect
            x={width / 2 - 104 + index * 54}
            y={height / 2 - 46}
            width={40}
            height={40}
            rx={4}
            fill="#0f172a"
            stroke="#334155"
          />
          <rect x={width / 2 - 96 + index * 54} y={height / 2 - 38} width={24} height={24} rx={2} fill="#1e293b" />
          <text
            x={width / 2 - 84 + index * 54}
            y={height / 2 + 32}
            textAnchor="middle"
            fontSize={7}
            fill="#64748b"
            fontFamily="ui-monospace, monospace"
          >
            M{index + 1}
          </text>
        </g>
      ))}
      {[0, 1, 2].map((row) =>
        [0, 1, 2, 3, 4, 5, 6, 7, 8].map((col) => (
          <circle
            key={`${row}-${col}`}
            cx={58 + col * 22}
            cy={height / 2 + 26 + row * 22}
            r={3.4}
            fill="#b45309"
            stroke="#fbbf24"
            strokeWidth={0.8}
          />
        )),
      )}
      <rect x={10} y={height / 2 - 20} width={6} height={70} rx={2} fill="#f87171" opacity={0.5} />
      <rect x={width - 16} y={height / 2 - 20} width={6} height={70} rx={2} fill="#334155" />
    </Pcb>
  );
}

function BatteryPack({ width, height }: { width: number; height: number }) {
  return (
    <g>
      <defs>
        <linearGradient id="battery-sleeve" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1f2937" />
          <stop offset="100%" stopColor="#0b1220" />
        </linearGradient>
      </defs>
      <rect x={2} y={2} width={width - 4} height={height - 4} rx={10} fill="url(#battery-sleeve)" stroke="#334155" />
      <rect x={12} y={14} width={100} height={height - 28} rx={5} fill="#e2e8f0" />
      <text x={22} y={36} fontSize={11} fontWeight={700} fill="#0f172a" fontFamily="ui-monospace, monospace">
        6S LiPo
      </text>
      <text x={22} y={50} fontSize={8} fill="#334155" fontFamily="ui-monospace, monospace">
        22.2V · 1300mAh
      </text>
      <text x={22} y={62} fontSize={7} fill="#64748b" fontFamily="ui-monospace, monospace">
        100C · XT60
      </text>
      <path d={`M ${width - 34} 28 H ${width - 14}`} stroke="#ef4444" strokeWidth={4} strokeLinecap="round" />
      <path d={`M ${width - 34} ${height - 28} H ${width - 14}`} stroke="#0f172a" strokeWidth={4} strokeLinecap="round" />
      <rect x={width - 44} y={20} width={12} height={16} rx={2} fill="#facc15" stroke="#a16207" />
      <rect x={width - 44} y={height - 36} width={12} height={16} rx={2} fill="#facc15" stroke="#a16207" />
    </g>
  );
}

function Xt60Plug({ width, height }: { width: number; height: number }) {
  return (
    <g>
      <path d={`M 10 ${height / 2} H ${width * 0.42}`} stroke="#ef4444" strokeWidth={5} strokeLinecap="round" />
      <path d={`M ${width * 0.58} ${height / 2} H ${width - 8}`} stroke="#0f172a" strokeWidth={5} strokeLinecap="round" />
      <rect x={width * 0.42} y={height / 2 - 14} width={width * 0.16} height={28} rx={4} fill="#facc15" stroke="#a16207" />
      <rect x={width * 0.46} y={height / 2 - 5} width={width * 0.08} height={10} rx={2} fill="#a16207" opacity={0.6} />
      <text x={width / 2} y={height - 8} textAnchor="middle" fontSize={7} fill="#64748b" fontFamily="ui-monospace, monospace">
        XT60
      </text>
    </g>
  );
}

function Capacitor({ width, height }: { width: number; height: number }) {
  return (
    <g>
      <defs>
        <linearGradient id="cap-body" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#0b1220" />
          <stop offset="35%" stopColor="#1d4ed8" />
          <stop offset="65%" stopColor="#172554" />
          <stop offset="100%" stopColor="#0b1220" />
        </linearGradient>
      </defs>
      <rect x={width / 2 - 30} y={12} width={60} height={height - 40} rx={10} fill="url(#cap-body)" stroke="#334155" />
      <ellipse cx={width / 2} cy={13} rx={30} ry={9} fill="#cbd5e1" stroke="#94a3b8" />
      <path d={`M ${width / 2 - 12} 13 L ${width / 2 + 12} 13`} stroke="#475569" strokeWidth={2} />
      <path d={`M ${width / 2} 4 L ${width / 2} 22`} stroke="#475569" strokeWidth={2} />
      <rect x={width / 2 + 12} y={20} width={6} height={height - 56} fill="#e2e8f0" opacity={0.65} />
      <text x={width / 2 - 8} y={height / 2 + 4} textAnchor="middle" fontSize={14} fill="#e2e8f0" opacity={0.7} fontFamily="ui-monospace, monospace">
        −
      </text>
      <path d={`M ${width / 2 - 14} ${height - 28} V ${height - 6}`} stroke="#94a3b8" strokeWidth={3} />
      <path d={`M ${width / 2 + 14} ${height - 28} V ${height - 6}`} stroke="#94a3b8" strokeWidth={3} />
      <text x={width / 2} y={height - 2} textAnchor="middle" fontSize={7} fill="#64748b" fontFamily="ui-monospace, monospace">
        1000µF 35V
      </text>
    </g>
  );
}

function MotorBell({ width, height }: { width: number; height: number }) {
  const cx = width / 2;
  const cy = height / 2 - 4;
  return (
    <g>
      <defs>
        <radialGradient id="motor-bell" cx="0.35" cy="0.3" r="0.8">
          <stop offset="0%" stopColor="#475569" />
          <stop offset="55%" stopColor="#1e293b" />
          <stop offset="100%" stopColor="#020617" />
        </radialGradient>
      </defs>
      <circle cx={cx} cy={cy} r={38} fill="url(#motor-bell)" stroke="#64748b" strokeWidth={1.5} />
      <circle cx={cx} cy={cy} r={29} fill="none" stroke="#f59e0b" strokeWidth={1.2} opacity={0.75} />
      <circle cx={cx} cy={cy} r={10} fill="#0b1220" stroke="#334155" />
      <circle cx={cx} cy={cy} r={3.5} fill="#94a3b8" />
      {[0, 60, 120, 180, 240, 300].map((angle) => (
        <circle
          key={angle}
          cx={cx + Math.cos((angle * Math.PI) / 180) * 33}
          cy={cy + Math.sin((angle * Math.PI) / 180) * 33}
          r={2}
          fill="#64748b"
        />
      ))}
      <text x={cx} y={cy + 52} textAnchor="middle" fontSize={8} fill="#cbd5e1" fontFamily="ui-monospace, monospace">
        2207 · 1860KV
      </text>
      <path d={`M ${cx - 16} ${cy + 38} q -6 16 -24 22`} stroke="#f87171" strokeWidth={2} fill="none" />
      <path d={`M ${cx} ${cy + 40} q 0 18 0 24`} stroke="#facc15" strokeWidth={2} fill="none" />
      <path d={`M ${cx + 16} ${cy + 38} q 6 16 24 22`} stroke="#0f172a" strokeWidth={2} fill="none" />
    </g>
  );
}

function Receiver({ width, height }: { width: number; height: number }) {
  return (
    <Pcb width={width} height={height} from="#111c2b" to="#070d16" stroke="#24364a">
      <Hole x={12} y={12} r={3.5} />
      <Hole x={width - 12} y={12} r={3.5} />
      <Hole x={12} y={height - 12} r={3.5} />
      <Hole x={width - 12} y={height - 12} r={3.5} />
      <text x={width / 2} y={28} textAnchor="middle" fontSize={11} fontWeight={600} fill="#a5b4fc" fontFamily="ui-monospace, monospace">
        ELRS 2.4G
      </text>
      <Heatsink x={width / 2 - 36} y={40} width={72} height={38} fins={7} />
      <Chip x={width / 2 - 18} y={height - 46} width={36} height={24} label="SX1280" pins={4} />
      <circle cx={width - 34} cy={30} r={10} fill="#b45309" stroke="#fbbf24" strokeWidth={1.4} />
      <circle cx={width - 34} cy={30} r={3.5} fill="#020617" />
      {[38, 56, 74, 92].map((y) => (
        <circle key={y} cx={24} cy={(y / 100) * height} r={3.6} fill="#b45309" stroke="#fbbf24" strokeWidth={0.8} />
      ))}
    </Pcb>
  );
}

function GpsModule({ width, height }: { width: number; height: number }) {
  return (
    <g>
      <rect x={4} y={4} width={width - 8} height={height - 8} rx={10} fill="#1e293b" stroke="#334155" />
      <rect x={16} y={14} width={width - 32} height={height - 44} rx={4} fill="#e2e8f0" stroke="#94a3b8" />
      <g stroke="#cbd5e1" strokeWidth={0.8}>
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <path key={`h-${index}`} d={`M 16 ${22 + index * 12} H ${width - 16}`} />
        ))}
        {[0, 1, 2, 3, 4, 5, 6].map((index) => (
          <path key={`v-${index}`} d={`M ${24 + index * 20} 14 V ${height - 30}`} />
        ))}
      </g>
      <text x={width / 2} y={height - 34} textAnchor="middle" fontSize={12} fontWeight={700} fill="#0f172a" fontFamily="ui-monospace, monospace">
        GPS
      </text>
      <rect x={width / 2 - 18} y={height - 22} width={36} height={10} rx={2} fill="#0f172a" stroke="#475569" />
      <Hole x={12} y={height - 14} r={3} />
      <Hole x={width - 12} y={height - 14} r={3} />
    </g>
  );
}

function VtxBoard({ width, height }: { width: number; height: number }) {
  return (
    <Pcb width={width} height={height} from="#141c2b" to="#090f18" stroke="#2b3a4d">
      <Hole x={12} y={12} r={3.5} />
      <Hole x={width - 12} y={12} r={3.5} />
      <Hole x={12} y={height - 12} r={3.5} />
      <Hole x={width - 12} y={height - 12} r={3.5} />
      <text x={width / 2} y={30} textAnchor="middle" fontSize={11} fontWeight={600} fill="#fca5a5" fontFamily="ui-monospace, monospace">
        VTX 5.8G · 800mW
      </text>
      <Heatsink x={width / 2 - 34} y={44} width={68} height={58} fins={8} />
      <Chip x={width / 2 - 22} y={height - 40} width={44} height={22} label="PA" pins={5} />
      <circle cx={width - 34} cy={32} r={12} fill="#b45309" stroke="#fbbf24" strokeWidth={1.6} />
      <circle cx={width - 34} cy={32} r={4} fill="#020617" />
      {[38, 58, 78, 98].map((y) => (
        <circle key={y} cx={24} cy={(y / 100) * height} r={3.6} fill="#b45309" stroke="#fbbf24" strokeWidth={0.8} />
      ))}
    </Pcb>
  );
}

function CameraModule({ width, height }: { width: number; height: number }) {
  return (
    <g>
      <rect x={4} y={4} width={width - 8} height={height - 8} rx={8} fill="#0b1220" stroke="#334155" />
      <rect x={width * 0.2} y={height / 2 - 26} width={width * 0.52} height={52} rx={5} fill="#111827" stroke="#475569" />
      <circle cx={width * 0.78} cy={height / 2} r={24} fill="#1e293b" stroke="#475569" strokeWidth={2} />
      <circle cx={width * 0.78} cy={height / 2} r={15} fill="#020617" stroke="#64748b" />
      <circle cx={width * 0.78} cy={height / 2} r={7} fill="#172554" />
      <circle cx={width * 0.78 - 3} cy={height / 2 - 4} r={2} fill="#93c5fd" opacity={0.7} />
      <text x={width * 0.24} y={height / 2 - 34} fontSize={8} fill="#94a3b8" fontFamily="ui-monospace, monospace">
        CAM 1200TVL
      </text>
      {[34, 54, 74].map((y) => (
        <circle key={y} cx={24} cy={(y / 100) * height} r={3.4} fill="#b45309" stroke="#fbbf24" strokeWidth={0.8} />
      ))}
    </g>
  );
}

function LedStrip({ width, height }: { width: number; height: number }) {
  const colors = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#a855f7', '#ec4899'];
  return (
    <g>
      <rect x={4} y={height / 2 - 18} width={width - 8} height={36} rx={6} fill="#0b1220" stroke="#334155" />
      {colors.map((color, index) => (
        <rect
          key={color}
          x={width * 0.28 + index * ((width * 0.66) / colors.length)}
          y={height / 2 - 11}
          width={(width * 0.66) / colors.length - 4}
          height={22}
          rx={2}
          fill={color}
          opacity={0.85}
        />
      ))}
      {[34, 54, 74].map((y) => (
        <circle key={y} cx={24} cy={(y / 100) * height} r={3.4} fill="#b45309" stroke="#fbbf24" strokeWidth={0.8} />
      ))}
    </g>
  );
}

function Buzzer({ width, height }: { width: number; height: number }) {
  const cx = width / 2;
  const cy = height / 2 - 4;
  return (
    <g>
      <defs>
        <radialGradient id="buzz-body" cx="0.35" cy="0.3" r="0.85">
          <stop offset="0%" stopColor="#334155" />
          <stop offset="70%" stopColor="#0f172a" />
          <stop offset="100%" stopColor="#020617" />
        </radialGradient>
      </defs>
      <circle cx={cx} cy={cy} r={30} fill="url(#buzz-body)" stroke="#475569" strokeWidth={1.5} />
      <circle cx={cx} cy={cy} r={5} fill="#020617" stroke="#334155" />
      <path d={`M ${cx - 22} ${cy + 26} q -10 6 -16 12`} stroke="#f87171" strokeWidth={2} fill="none" />
      <path d={`M ${cx + 22} ${cy + 26} q 10 6 16 12`} stroke="#0f172a" strokeWidth={2} fill="none" />
      <text x={cx} y={height - 4} textAnchor="middle" fontSize={7} fill="#64748b" fontFamily="ui-monospace, monospace">
        BUZZER 5V
      </text>
    </g>
  );
}

function Antenna({ width, height }: { width: number; height: number }) {
  const cx = width / 2;
  return (
    <g>
      <rect x={cx - 6} y={14} width={12} height={height - 42} rx={6} fill="#0b1220" stroke="#334155" />
      <rect x={cx - 2.5} y={20} width={5} height={height - 54} rx={2.5} fill="#334155" />
      <circle cx={cx} cy={height - 22} r={10} fill="#b45309" stroke="#fbbf24" strokeWidth={1.6} />
      <circle cx={cx} cy={height - 22} r={3.5} fill="#020617" />
      <text x={cx} y={height - 3} textAnchor="middle" fontSize={7} fill="#64748b" fontFamily="ui-monospace, monospace">
        2.4G · 5.8G
      </text>
    </g>
  );
}

function renderArt(partId: string, width: number, height: number): ReactNode {
  switch (partId) {
    case 'fc':
      return <FlightController width={width} height={height} />;
    case 'esc':
      return <EscBoard width={width} height={height} />;
    case 'battery':
      return <BatteryPack width={width} height={height} />;
    case 'xt60':
      return <Xt60Plug width={width} height={height} />;
    case 'capacitor':
      return <Capacitor width={width} height={height} />;
    case 'motor':
      return <MotorBell width={width} height={height} />;
    case 'rx':
      return <Receiver width={width} height={height} />;
    case 'gps':
      return <GpsModule width={width} height={height} />;
    case 'vtx':
      return <VtxBoard width={width} height={height} />;
    case 'camera':
      return <CameraModule width={width} height={height} />;
    case 'led':
      return <LedStrip width={width} height={height} />;
    case 'buzzer':
      return <Buzzer width={width} height={height} />;
    case 'antenna':
      return <Antenna width={width} height={height} />;
    default:
      return null;
  }
}

export default function PartVisual({
  partId,
  className = 'h-full w-full',
  variant = 'card',
}: VisualProps) {
  const spec = PART_MAP[partId];
  const [failed, setFailed] = useState(false);
  if (!spec) return null;

  if (!failed) {
    return (
      <img
        src={`/wiring/${partId}.jpg`}
        alt=""
        draggable={false}
        loading={variant === 'thumb' ? 'lazy' : 'eager'}
        onError={() => setFailed(true)}
        className={`${className} object-cover ${variant === 'card' ? 'rounded-[10px]' : 'rounded-sm'}`}
      />
    );
  }

  return (
    <svg
      viewBox={`0 0 ${spec.width} ${spec.height}`}
      className={className}
      preserveAspectRatio="xMidYMid meet"
      role="presentation"
      aria-hidden="true"
    >
      {renderArt(partId, spec.width, spec.height)}
    </svg>
  );
}
