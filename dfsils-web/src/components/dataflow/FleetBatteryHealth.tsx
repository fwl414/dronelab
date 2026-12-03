import { BatteryCharging } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { fetchTwinLog, fetchTwinLogs, type TwinLogInfo } from '../../api/twin';
import { REAL_VEHICLES } from '../../data/realVehicle';
import {
  aggregateFleet,
  summarizeFlightEnergy,
  type FlightEnergyRow,
} from '../../lib/fleetHealth';

/** 同一架次可能导出了不同采样率的多份日志，按「机体 + 起飞时间」去重 */
function sortieKey(name: string): string {
  return name.replace(/_\d{8}-\d{6}\.jsonl$/i, '');
}

/** 下拉里的短名：#10 · 10:23 */
function sortieLabel(log: TwinLogInfo): string {
  const hit = /^twin_log_(\d+)_(.+?)_\d{8}-\d{6}\.jsonl$/i.exec(log.name);
  if (!hit) return log.name;
  const parts = hit[2].split('-');
  const clock = parts.length >= 4 ? `${parts[parts.length - 3]}:${parts[parts.length - 2]}` : '';
  return `#${hit[1]}${clock ? ` · ${clock}` : ''}`;
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-line/70 bg-slate-950/40 px-2.5 py-1.5">
      <span className="block text-[9px] text-slate-500">{label}</span>
      <b className={`font-mono text-[13px] font-medium ${tone ?? 'text-slate-200'}`}>{value}</b>
    </div>
  );
}

/**
 * 机队电池与能耗体检：按架次汇总放电深度、能量与电流，给电池使用强度一个整体视角。
 * 数据来自后端扫描的真机日志目录，和回放 / 对比共用同一套反推模型。
 */
export default function FleetBatteryHealth() {
  const [rows, setRows] = useState<FlightEnergyRow[]>([]);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const { files } = await fetchTwinLogs();
        if (files.length === 0) {
          if (!cancelled) setError('后端未启动，或日志目录里没有可解析的架次');
          return;
        }
        // 同一架次只取采样最完整的一份（后端按帧数倒序返回）
        const seen = new Set<string>();
        const picked = files.filter((file) => {
          const key = sortieKey(file.name);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        const replays = await Promise.all(
          picked.map((file) => fetchTwinLog(file.name).catch(() => null)),
        );
        if (cancelled) return;
        const nextLabels: Record<string, string> = {};
        const nextRows: FlightEnergyRow[] = [];
        replays.forEach((replay, index) => {
          if (!replay) return;
          nextLabels[replay.source] = sortieLabel(picked[index]);
          nextRows.push(summarizeFlightEnergy(replay, REAL_VEHICLES[replay.vehicle]));
        });
        if (nextRows.length === 0) {
          setError('日志里没有可用的位姿帧');
          return;
        }
        setLabels(nextLabels);
        setRows(nextRows);
      } catch (cause) {
        if (!cancelled) setError((cause as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const summary = useMemo(() => aggregateFleet(rows), [rows]);

  return (
    <section className="mt-5 rounded-xl border border-line bg-panel/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs text-slate-300">
          <BatteryCharging size={13} className="text-accent" />
          电池与能耗体检
          <span className="hidden text-[10px] text-slate-600 sm:inline">
            按架次汇总放电深度与能量，同一架次只计一次
          </span>
        </p>
        <span className="text-[10px] text-slate-600">
          反推模型：6S 10 Ah · 悬停 {REAL_VEHICLES.high.hover.powerW.toFixed(0)} W
        </span>
      </div>

      {error ? (
        <p className="mt-3 rounded border border-dashed border-line px-3 py-2 text-[11px] text-slate-500">
          {error}
        </p>
      ) : loading ? (
        <p className="mt-3 text-[11px] text-slate-500">正在汇总真机日志…</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="有效架次" value={`${summary.flights}`} />
            <Stat label="总飞行时长" value={`${(summary.durationS / 60).toFixed(1)} min`} />
            <Stat label="总能量" value={`${summary.energyWh.toFixed(0)} Wh`} />
            <Stat
              label="平均放电深度"
              value={`${(summary.avgDod * 100).toFixed(0)}%`}
              tone={summary.avgDod > 0.8 ? 'text-amber-300' : 'text-emerald-300'}
            />
            <Stat label="等效循环" value={`${summary.cycles.toFixed(2)} 次`} />
            <Stat
              label="最低电压"
              value={`${summary.minVoltageV.toFixed(2)} V`}
              tone={summary.minVoltageV < 22 ? 'text-amber-300' : 'text-slate-200'}
            />
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-line/60 text-[9px] uppercase tracking-wider text-slate-500">
                  <th className="pb-1 font-normal">架次</th>
                  <th className="pb-1 text-right font-normal">时长</th>
                  <th className="pb-1 text-right font-normal">能量</th>
                  <th className="pb-1 text-right font-normal">放电量</th>
                  <th className="pb-1 text-right font-normal">平均电流</th>
                  <th className="pb-1 text-right font-normal">峰值电流</th>
                  <th className="pb-1 text-right font-normal">最低电压</th>
                  <th className="pb-1 text-right font-normal">DoD</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.name} className="border-b border-line/40 last:border-b-0">
                    <td className="py-1 text-[10px] text-slate-400">
                      {labels[row.name] ?? row.name.replace(/\.jsonl$/i, '')}
                    </td>
                    <td className="py-1 text-right font-mono text-[11px] text-slate-300">
                      {row.durationS.toFixed(0)} s
                    </td>
                    <td className="py-1 text-right font-mono text-[11px] text-slate-300">
                      {row.energyWh.toFixed(0)} Wh
                    </td>
                    <td className="py-1 text-right font-mono text-[11px] text-slate-300">
                      {row.usedAh.toFixed(2)} Ah
                    </td>
                    <td className="py-1 text-right font-mono text-[11px] text-slate-300">
                      {row.avgCurrentA.toFixed(1)} A
                    </td>
                    <td className="py-1 text-right font-mono text-[11px] text-cyan-300">
                      {row.peakCurrentA.toFixed(1)} A
                    </td>
                    <td
                      className={`py-1 text-right font-mono text-[11px] ${
                        row.minVoltageV < 22 ? 'text-amber-300' : 'text-slate-300'
                      }`}
                    >
                      {row.minVoltageV.toFixed(2)} V
                    </td>
                    <td
                      className={`py-1 text-right font-mono text-[11px] ${
                        row.dod > 0.8 ? 'text-rose-300' : row.dod > 0.6 ? 'text-amber-300' : 'text-emerald-300'
                      }`}
                    >
                      {(row.dod * 100).toFixed(0)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
            DoD 为该架次放电量占电池标称容量的比例；等效循环按累计 Ah 折算。
            受日志长度限制，短架次的放电量会偏低，长期入库后趋势才有参考意义。
          </p>
        </>
      )}
    </section>
  );
}
