import { Activity, AlertTriangle, Radio, RefreshCw, Satellite, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  fetchSitlStatus,
  openSitlStream,
  type SitlAttitude,
  type SitlMode,
  type SitlSnapshot,
  type SitlStatus,
  type SitlStreamState,
} from '../api/sitl';

const MODE_META: Record<SitlMode, { label: string; className: string }> = {
  live: { label: '实时 MAVLink', className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' },
  replay: { label: '录制回放', className: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  idle: { label: '等待数据', className: 'border-slate-600/60 bg-slate-800/60 text-slate-400' },
};

const STATE_TEXT: Record<SitlStreamState, string> = {
  connecting: '连接中…',
  open: '已连接',
  closed: '已断开，重连中…',
};

const fixed = (value: number | null | undefined, digits = 1): string =>
  value == null ? '--' : value.toFixed(digits);

/** 姿态球：用天空/地面分层 + 旋转表示 roll，平移表示 pitch。 */
function AttitudeBall({ attitude }: { attitude: SitlAttitude | null }) {
  const roll = attitude?.roll ?? 0;
  const pitch = attitude?.pitch ?? 0;

  return (
    <div className="relative h-44 w-44 shrink-0 overflow-hidden rounded-full border border-line bg-slate-900">
      <div
        className="absolute inset-[-60%] transition-transform duration-150"
        style={{ transform: `rotate(${-roll}deg) translateY(${pitch * 3.5}px)` }}
      >
        <div className="h-1/2 bg-gradient-to-b from-sky-500/80 to-sky-400/60" />
        <div className="h-1/2 bg-gradient-to-b from-amber-700/80 to-amber-900/80" />
        <div className="absolute inset-x-0 top-1/2 h-px bg-white/70" />
      </div>

      {/* 固定准星 */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="flex items-center gap-1">
          <span className="h-px w-6 bg-white/80" />
          <span className="h-1.5 w-1.5 rounded-full border border-white bg-slate-900/80" />
          <span className="h-px w-6 bg-white/80" />
        </div>
      </div>
      <div className="absolute bottom-2 left-0 right-0 text-center font-mono text-[10px] text-white/70">
        R {fixed(roll)}° / P {fixed(pitch)}°
      </div>
    </div>
  );
}

/** 航向罗盘：固定指针 + 旋转刻度。 */
function Compass({ heading }: { heading: number | null }) {
  const value = heading ?? 0;
  return (
    <div className="relative h-44 w-44 shrink-0 rounded-full border border-line bg-slate-900/70">
      <div className="absolute inset-2 rounded-full border border-slate-700/60">
        <div className="absolute inset-0 transition-transform duration-150" style={{ transform: `rotate(${-value}deg)` }}>
          <span className="absolute left-1/2 top-1 -translate-x-1/2 text-[10px] font-semibold text-rose-400">N</span>
          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[10px] text-slate-500">S</span>
          <span className="absolute left-1 top-1/2 -translate-y-1/2 text-[10px] text-slate-500">W</span>
          <span className="absolute right-1 top-1/2 -translate-y-1/2 text-[10px] text-slate-500">E</span>
          <span className="absolute left-1/2 top-1/2 h-7 w-px -translate-x-1/2 bg-rose-400/70" />
        </div>
      </div>
      <div className="absolute left-1/2 top-0 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border-l border-t border-accent" />
      <div className="absolute bottom-2 left-0 right-0 text-center font-mono text-[10px] text-white/70">
        HDG {heading == null ? '--' : heading.toFixed(0)}°
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  unit,
  tone = 'text-slate-100',
}: {
  label: string;
  value: string;
  unit: string;
  tone?: string;
}) {
  return (
    <div className="rounded-lg border border-line bg-slate-900/50 px-3 py-2.5">
      <p className="text-[10px] uppercase tracking-wider text-slate-500">{label}</p>
      <p className={`mt-1 font-mono text-lg leading-none ${tone}`}>
        {value}
        <span className="ml-1 text-[10px] font-normal text-slate-500">{unit}</span>
      </p>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[11px]">
      <span className="text-slate-500">{label}</span>
      <span className="truncate font-mono text-slate-300">{value}</span>
    </div>
  );
}

export default function Sitl() {
  const [snapshot, setSnapshot] = useState<SitlSnapshot | null>(null);
  const [status, setStatus] = useState<SitlStatus | null>(null);
  const [state, setState] = useState<SitlStreamState>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    fetchSitlStatus()
      .then((data) => {
        if (alive) setStatus(data);
      })
      .catch((reason: unknown) => {
        console.warn('SITL 状态加载失败', reason);
        if (alive) setError('SITL 桥接状态加载失败，请确认后端已启动。');
      });

    const close = openSitlStream({
      onSnapshot: setSnapshot,
      onStatus: setStatus,
      onState: setState,
    });

    return () => {
      alive = false;
      close();
    };
  }, [reloadKey]);

  const mode = snapshot?.mode ?? status?.mode ?? 'idle';
  const modeMeta = MODE_META[mode];
  const flight = snapshot?.flight ?? null;
  const attitude = snapshot?.attitude ?? null;
  const position = snapshot?.position ?? null;
  const velocity = snapshot?.velocity ?? null;
  const gps = snapshot?.gps ?? null;
  const battery = snapshot?.battery ?? null;
  const link = snapshot?.link ?? null;
  const heading = position?.heading ?? velocity?.heading ?? attitude?.yaw ?? null;
  const events = (snapshot?.events ?? []).slice(-6).reverse();
  const replayNote =
    mode === 'replay'
      ? `未收到实时 MAVLink 数据，正在循环播放${status?.replay.file ? `「${status.replay.file}」` : '内置样例'}，仅用于演示仪表。`
      : null;

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      {/* 标题 */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
            <Radio size={17} />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">SITL 遥测台</h2>
            <p className="text-xs text-slate-500">
              MAVLink UDP → WebSocket · 只读遥测，不下发任何飞控指令
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className={`rounded border px-2.5 py-1 text-[11px] ${modeMeta.className}`}>
            {modeMeta.label}
          </span>
          <span className="flex items-center gap-1.5 rounded border border-line bg-slate-900/60 px-2.5 py-1 text-[11px] text-slate-400">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                state === 'open' ? 'bg-emerald-400' : state === 'connecting' ? 'bg-amber-400' : 'bg-rose-400'
              }`}
            />
            {STATE_TEXT[state]}
          </span>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setReloadKey((key) => key + 1);
            }}
            className="inline-flex items-center gap-1.5 rounded border border-line px-2.5 py-1 text-[11px] text-slate-400 transition-colors hover:border-accent/40 hover:text-accent"
          >
            <RefreshCw size={12} /> 重连
          </button>
        </div>
      </div>

      {replayNote && (
        <p className="mb-4 flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] leading-5 text-amber-300">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          {replayNote}
        </p>
      )}

      {(error || status?.error) && (
        <p className="mb-4 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] leading-5 text-rose-300">
          <WifiOff size={13} className="mt-0.5 shrink-0" />
          {error ?? status?.error}
        </p>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* 左列：飞行仪表 */}
        <section className="rounded-xl border border-line bg-panel/70 p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-medium text-slate-100">
              <Activity size={14} className="text-accent" /> 飞行仪表
            </h3>
            <span
              className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                flight?.armed
                  ? 'bg-rose-500/15 text-rose-300'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {flight?.armed ? 'ARMED' : 'DISARMED'}
            </span>
          </div>

          <div className="mt-5 flex flex-wrap items-start gap-6">
            <AttitudeBall attitude={attitude} />
            <Compass heading={heading} />

            <div className="grid min-w-[220px] flex-1 grid-cols-2 gap-2.5">
              <StatCard
                label="相对高度"
                value={fixed(position?.relativeAlt)}
                unit="m"
              />
              <StatCard
                label="升降速度"
                value={fixed(velocity?.climb, 2)}
                unit="m/s"
                tone={(velocity?.climb ?? 0) < 0 ? 'text-amber-300' : 'text-slate-100'}
              />
              <StatCard label="地速" value={fixed(velocity?.groundspeed)} unit="m/s" />
              <StatCard label="空速" value={fixed(velocity?.airspeed)} unit="m/s" />
              <StatCard label="油门" value={fixed(velocity?.throttle, 0)} unit="%" />
              <StatCard
                label="飞行模式"
                value={flight?.mode ?? '--'}
                unit={flight?.autopilot ?? ''}
              />
            </div>
          </div>

          <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
            {/* 电池 */}
            <div className="rounded-lg border border-line bg-slate-900/50 px-3 py-3">
              <div className="flex items-baseline justify-between">
                <p className="text-[10px] uppercase tracking-wider text-slate-500">电池</p>
                <span className="font-mono text-sm text-slate-200">
                  {fixed(battery?.voltage, 2)} V
                  <span className="ml-2 text-[11px] text-slate-500">{fixed(battery?.current)} A</span>
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    (battery?.remaining ?? 0) < 20
                      ? 'bg-gradient-to-r from-rose-500 to-rose-400'
                      : 'bg-gradient-to-r from-cyan-500 to-sky-400'
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, battery?.remaining ?? 0))}%` }}
                />
              </div>
              <p className="mt-1.5 font-mono text-[10px] text-slate-500">
                剩余 {battery?.remaining == null ? '--' : battery.remaining}%
              </p>
            </div>

            {/* GPS */}
            <div className="rounded-lg border border-line bg-slate-900/50 px-3 py-3">
              <div className="flex items-center justify-between">
                <p className="text-[10px] uppercase tracking-wider text-slate-500">GPS</p>
                <Satellite size={13} className={gps ? 'text-emerald-400' : 'text-slate-600'} />
              </div>
              <p className="mt-1 font-mono text-sm text-slate-200">{gps?.fixLabel ?? '--'}</p>
              <div className="mt-1.5 flex gap-4 text-[10px] text-slate-500">
                <span>
                  卫星 <span className="font-mono text-slate-300">{gps?.satellites ?? '--'}</span>
                </span>
                <span>
                  EPH <span className="font-mono text-slate-300">{fixed(gps?.eph, 2)}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="mt-3 grid gap-1 rounded-lg border border-line bg-slate-900/40 px-3 py-2.5 font-mono text-[11px] text-slate-400 sm:grid-cols-3">
            <span>LAT {position ? position.lat.toFixed(6) : '--'}</span>
            <span>LON {position ? position.lon.toFixed(6) : '--'}</span>
            <span>ALT {fixed(position?.alt, 2)} m</span>
          </div>
        </section>

        {/* 右列：链路 / 事件 / 接入说明 */}
        <div className="space-y-5">
          <section className="rounded-xl border border-line bg-panel/70 p-4">
            <h3 className="text-sm font-medium text-slate-100">链路统计</h3>
            <div className="mt-3 space-y-2">
              <InfoRow label="监听地址" value={status?.bind ?? '--'} />
              <InfoRow label="数据源" value={snapshot?.source ?? status?.source ?? '--'} />
              <InfoRow label="帧率" value={`${link?.rate ?? status?.rate ?? 0} fps`} />
              <InfoRow label="数据报 / 帧" value={`${link?.packets ?? status?.packets ?? 0} / ${link?.frames ?? status?.frames ?? 0}`} />
              <InfoRow label="序列号丢包" value={String(link?.dropped ?? status?.dropped ?? 0)} />
              <InfoRow label="CRC 错误" value={String(link?.crcErrors ?? status?.crcErrors ?? 0)} />
              <InfoRow
                label="最近收包"
                value={
                  mode === 'replay'
                    ? '回放中'
                    : link?.lastPacketAgeMs == null
                      ? '--'
                      : `${link.lastPacketAgeMs} ms 前`
                }
              />
              {status?.replay.file && (
                <InfoRow label="回放素材" value={`${status.replay.file} · ${status.replay.frames} 帧`} />
              )}
              {status?.recordFile && <InfoRow label="录制输出" value={status.recordFile} />}
            </div>
          </section>

          <section className="rounded-xl border border-line bg-panel/70 p-4">
            <h3 className="text-sm font-medium text-slate-100">飞控消息</h3>
            {events.length ? (
              <ul className="mt-3 space-y-2">
                {events.map((event, index) => (
                  <li key={`${event.ts}-${index}`} className="flex gap-2 text-[11px] leading-5">
                    <span
                      className={`shrink-0 font-mono ${
                        event.severity === 'WARNING' || event.severity === 'ERROR'
                          ? 'text-amber-300'
                          : 'text-slate-500'
                      }`}
                    >
                      {event.severity}
                    </span>
                    <span className="text-slate-300">{event.text}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-[11px] leading-5 text-slate-500">
                暂无 STATUSTEXT。真实 SITL 解锁、切换模式时会在这里出现提示。
              </p>
            )}
          </section>

          <section className="rounded-xl border border-line bg-panel/70 p-4">
            <h3 className="text-sm font-medium text-slate-100">接入真实 SITL</h3>
            <p className="mt-2 text-[11px] leading-5 text-slate-500">
              后端默认监听 <span className="font-mono text-slate-300">127.0.0.1:14560</span>。
              启动 ArduPilot SITL 时把 MAVLink 输出指向这个端口即可：
            </p>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900/70 px-3 py-2 font-mono text-[10px] leading-5 text-slate-300">
              {`sim_vehicle.py -v ArduCopter \\\n  --out=udp:127.0.0.1:14560`}
            </pre>
            <p className="mt-2 text-[11px] leading-5 text-slate-500">
              端口可用 <span className="font-mono text-slate-300">SITL_BIND_PORT</span> 修改；
              超过 3 秒没有数据会自动切回回放，无需手动切换。
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
