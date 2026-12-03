import { useId } from 'react';

export interface FlightHudProps {
  /** 横滚角，度；右倾为正 */
  roll: number;
  /** 俯仰角，度；抬头为正 */
  pitch: number;
  /** 偏航角，度；北为 0 */
  yaw: number;
  /** 相对起飞点高度，米 */
  altitudeM: number;
  /** 水平速度，m/s */
  speedMs: number;
  /** 垂直速度，m/s；上升为正 */
  verticalMs: number;
}

const CARDINALS = ['N', 'E', 'S', 'W'];

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** 罗盘刻度：正北/东/南/西用字母，其余用角度数字 */
function compassLabel(deg: number): string {
  const norm = normalizeDeg(deg);
  if (norm % 90 === 0) return CARDINALS[norm / 90];
  return `${Math.round(norm)}`;
}

/**
 * 回放 / 孪生时的飞行 HUD：姿态仪、罗盘带、高度带与速度条。
 * 采用 SVG 叠在画布上，不引入额外的 3D 依赖；数据全部来自当前回放帧。
 */
export default function FlightHud({
  roll,
  pitch,
  yaw,
  altitudeM,
  speedMs,
  verticalMs,
}: FlightHudProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const attitudeClip = `hud-att-${uid}`;
  const compassClip = `hud-cmp-${uid}`;
  const altClip = `hud-alt-${uid}`;

  const heading = normalizeDeg(yaw);
  const altitude = Math.max(0, altitudeM);
  const speed = Math.max(0, speedMs);
  // 俯仰只平移天地线，幅度限制在圆内，倒飞时也能读
  const pitchOffset = Math.max(-40, Math.min(40, pitch * 2.4));

  // 罗盘带：每 15° 一格，覆盖当前航向左右各 90°
  const compassTicks: { value: number; x: number; major: boolean }[] = [];
  const firstDeg = Math.ceil((heading - 90) / 15) * 15;
  for (let value = firstDeg; value <= heading + 90; value += 15) {
    compassTicks.push({
      value,
      x: 150 + (value - heading) * 1.55,
      major: normalizeDeg(value) % 30 === 0,
    });
  }

  // 高度带：中心固定在 y=110，每 5 m 一格、每米 4 px
  const altTicks: { value: number; y: number; major: boolean }[] = [];
  const firstAlt = Math.floor((altitude - 16) / 5) * 5;
  for (let value = firstAlt; value <= altitude + 16; value += 5) {
    const y = 110 - (value - altitude) * 4;
    if (y < 54 || y > 175) continue;
    altTicks.push({ value, y, major: value % 10 === 0 });
  }

  // 速度条：量程按当前速度向上取整到 5 m/s，至少 10 m/s
  const speedMax = Math.max(10, Math.ceil(speed / 5) * 5);
  const speedHeight = 112;
  const speedRatio = Math.min(1, speed / speedMax);
  const speedTicks = Array.from(
    { length: Math.floor(speedMax / 5) + 1 },
    (_, index) => index * 5,
  ).map((value) => ({
    value,
    y: 172 - (value / speedMax) * speedHeight,
  }));

  return (
    <div className="pointer-events-none absolute bottom-8 right-3 hidden select-none sm:block">
      <div className="rounded-lg border border-cyan-400/25 bg-slate-950/70 px-1 pb-1 backdrop-blur-sm">
        <div className="mb-0.5 flex items-center justify-between px-1 pt-0.5 text-[8px] uppercase tracking-[0.18em] text-cyan-300/70">
          <span>HUD</span>
          <span className="text-slate-500">姿态 · 罗盘 · 高度 · 速度</span>
        </div>
        <svg
          viewBox="0 0 300 180"
          className="block h-[168px] w-[280px]"
          role="img"
          aria-label="飞行 HUD：姿态仪、罗盘、高度带与速度条"
        >
          <defs>
            <clipPath id={attitudeClip}>
              <circle cx={66} cy={110} r={48} />
            </clipPath>
            <clipPath id={compassClip}>
              <rect x={6} y={6} width={288} height={24} />
            </clipPath>
            <clipPath id={altClip}>
              <rect x={186} y={52} width={70} height={126} />
            </clipPath>
          </defs>

          {/* 罗盘带 */}
          <g>
            <rect
              x={6}
              y={6}
              width={288}
              height={24}
              rx={3}
              fill="#020617"
              fillOpacity={0.6}
              stroke="#22d3ee"
              strokeOpacity={0.25}
            />
            <g clipPath={`url(#${compassClip})`}>
              {compassTicks.map((tick) => (
                <g key={tick.value}>
                  <line
                    x1={tick.x}
                    y1={30}
                    x2={tick.x}
                    y2={tick.major ? 22 : 25}
                    stroke={tick.major ? '#67e8f9' : '#475569'}
                    strokeWidth={tick.major ? 0.8 : 0.5}
                  />
                  {tick.major && (
                    <text
                      x={tick.x}
                      y={18}
                      textAnchor="middle"
                      fontSize={6}
                      fill="#94a3b8"
                      fontFamily="monospace"
                    >
                      {compassLabel(tick.value)}
                    </text>
                  )}
                </g>
              ))}
            </g>
            {/* 当前航向指针与读数 */}
            <path d="M150 30 l3.5 5 h-7 z" fill="#22d3ee" />
            <text
              x={150}
              y={44}
              textAnchor="middle"
              fontSize={10}
              fill="#67e8f9"
              fontFamily="monospace"
            >
              {Math.round(heading).toString().padStart(3, '0')}°
            </text>
          </g>

          {/* 姿态仪 */}
          <g>
            <circle cx={66} cy={110} r={48} fill="#0b1220" stroke="#22d3ee" strokeOpacity={0.3} />
            <g clipPath={`url(#${attitudeClip})`}>
              <g transform={`rotate(${-roll} 66 110) translate(0 ${pitchOffset})`}>
                <rect x={10} y={-90} width={112} height={200} fill="#0c4a6e" />
                <rect x={10} y={110} width={112} height={200} fill="#3f2a14" />
                <line x1={10} y1={110} x2={122} y2={110} stroke="#e2e8f0" strokeWidth={1} />
                {[-20, -10, 10, 20].map((deg) => (
                  <line
                    key={deg}
                    x1={deg === 10 || deg === -10 ? 54 : 50}
                    y1={110 - deg * 2.2}
                    x2={deg === 10 || deg === -10 ? 78 : 82}
                    y2={110 - deg * 2.2}
                    stroke="#cbd5e1"
                    strokeOpacity={0.65}
                    strokeWidth={0.6}
                  />
                ))}
              </g>
            </g>

            {/* 滚转刻度与指针 */}
            {[-60, -30, 0, 30, 60].map((deg) => {
              const angle = (deg * Math.PI) / 180;
              return (
                <line
                  key={deg}
                  x1={66 + Math.sin(angle) * 48}
                  y1={110 - Math.cos(angle) * 48}
                  x2={66 + Math.sin(angle) * 52}
                  y2={110 - Math.cos(angle) * 52}
                  stroke="#64748b"
                  strokeWidth={0.6}
                />
              );
            })}
            <g transform={`rotate(${-roll} 66 110)`}>
              <path d="M66 57 l-2.6 4 h5.2 z" fill="#fbbf24" />
            </g>

            {/* 固定机位符号：横线 + 中心点 */}
            <g stroke="#fbbf24" strokeWidth={1.6} fill="none">
              <line x1={46} y1={110} x2={60} y2={110} />
              <line x1={72} y1={110} x2={86} y2={110} />
              <circle cx={66} cy={110} r={1.6} fill="#fbbf24" stroke="none" />
            </g>
            <text
              x={66}
              y={168}
              textAnchor="middle"
              fontSize={6}
              fill="#94a3b8"
              fontFamily="monospace"
            >
              R {roll.toFixed(0)}° P {pitch.toFixed(0)}°
            </text>
          </g>

          {/* 高度带 */}
          <g>
            <text x={186} y={56} fontSize={6} fill="#64748b" fontFamily="monospace">
              ALT
            </text>
            <line x1={206} y1={56} x2={206} y2={175} stroke="#22d3ee" strokeOpacity={0.35} />
            <g clipPath={`url(#${altClip})`}>
              {altTicks.map((tick) => (
                <g key={tick.value}>
                  <line
                    x1={206}
                    y1={tick.y}
                    x2={tick.major ? 199 : 202}
                    y2={tick.y}
                    stroke="#475569"
                    strokeWidth={0.6}
                  />
                  {tick.major && (
                    <text
                      x={196}
                      y={tick.y + 1.8}
                      textAnchor="end"
                      fontSize={5.5}
                      fill="#64748b"
                      fontFamily="monospace"
                    >
                      {tick.value}
                    </text>
                  )}
                </g>
              ))}
            </g>
            <path d="M204 110 l-4 3 v-6 z" fill="#22d3ee" />
            <rect
              x={180}
              y={103}
              width={26}
              height={14}
              rx={2}
              fill="#020617"
              stroke="#22d3ee"
              strokeOpacity={0.5}
            />
            <text
              x={193}
              y={113}
              textAnchor="middle"
              fontSize={7}
              fill="#67e8f9"
              fontFamily="monospace"
            >
              {altitude.toFixed(1)}
            </text>
          </g>

          {/* 速度条与垂直速度 */}
          <g>
            <text x={230} y={56} fontSize={6} fill="#64748b" fontFamily="monospace">
              SPD
            </text>
            <text
              x={230}
              y={68}
              fontSize={11}
              fill="#67e8f9"
              fontFamily="monospace"
            >
              {speed.toFixed(1)}
            </text>
            <text x={230} y={75} fontSize={5.5} fill="#64748b">
              m/s
            </text>
            <rect
              x={252}
              y={60}
              width={9}
              height={speedHeight}
              rx={2}
              fill="#020617"
              stroke="#22d3ee"
              strokeOpacity={0.3}
            />
            <rect
              x={252}
              y={172 - speedHeight * speedRatio}
              width={9}
              height={speedHeight * speedRatio}
              rx={2}
              fill="#22d3ee"
              fillOpacity={0.55}
            />
            {speedTicks.map((tick) => (
              <g key={tick.value}>
                <line
                  x1={261}
                  y1={tick.y}
                  x2={265}
                  y2={tick.y}
                  stroke="#475569"
                  strokeWidth={0.5}
                />
                <text
                  x={267}
                  y={tick.y + 1.8}
                  fontSize={5}
                  fill="#64748b"
                  fontFamily="monospace"
                >
                  {tick.value}
                </text>
              </g>
            ))}
            <text x={230} y={170} fontSize={5.5} fill="#64748b" fontFamily="monospace">
              VS {verticalMs >= 0 ? '+' : ''}
              {verticalMs.toFixed(1)}
            </text>
          </g>
        </svg>
      </div>
    </div>
  );
}
