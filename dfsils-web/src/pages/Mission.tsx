import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Map,
  MapPin,
  Play,
  Route,
  RotateCcw,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  fetchMission,
  validateMission,
  type MissionOverview,
  type MissionPoint,
  type MissionPoi,
  type MissionScenario,
  type MissionValidateResult,
} from '../api/mission';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';

/** 地图坐标范围固定为 0~100，SVG 用同一套坐标直接绘制 */
function MissionMap({
  scenario,
  waypoints,
  result,
  onAddPoint,
}: {
  scenario: MissionScenario;
  waypoints: MissionPoint[];
  result: MissionValidateResult | null;
  onAddPoint: (point: MissionPoint) => void;
}) {
  const visited = new Set(result?.visitedPois ?? []);
  const missing = new Set(result?.missingPois ?? []);
  const path = [scenario.home, ...waypoints]
    .map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`)
    .join(' ');
  const gridLines = Array.from({ length: 9 }, (_, index) => (index + 1) * 10);

  const handleClick = (event: React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * scenario.width;
    const y = ((event.clientY - rect.top) / rect.height) * scenario.height;
    onAddPoint({
      x: Math.round(Math.min(Math.max(x, 0), scenario.width) * 10) / 10,
      y: Math.round(Math.min(Math.max(y, 0), scenario.height) * 10) / 10,
    });
  };

  return (
    <svg
      role="img"
      aria-label="航线地图"
      data-testid="mission-map"
      viewBox={`0 0 ${scenario.width} ${scenario.height}`}
      onClick={handleClick}
      className="aspect-square w-full cursor-crosshair rounded-lg border border-line bg-slate-950/70"
    >
      {/* 网格 */}
      {gridLines.map((value) => (
        <g key={`grid-${value}`}>
          <line
            x1={value}
            x2={value}
            y1={0}
            y2={scenario.height}
            stroke="#1e293b"
            strokeWidth={0.25}
          />
          <line
            x1={0}
            x2={scenario.width}
            y1={value}
            y2={value}
            stroke="#1e293b"
            strokeWidth={0.25}
          />
        </g>
      ))}

      {/* 禁飞区 */}
      {scenario.noFlyZones.map((zone) => (
        <g key={zone.id}>
          <rect
            x={zone.x}
            y={zone.y}
            width={zone.width}
            height={zone.height}
            rx={1}
            fill="#f43f5e"
            fillOpacity={0.16}
            stroke="#fb7185"
            strokeWidth={0.4}
            strokeDasharray="2 1.4"
          />
          <text
            x={zone.x + zone.width / 2}
            y={zone.y + zone.height / 2 + 0.9}
            fill="#fda4af"
            fontSize={2.6}
            textAnchor="middle"
          >
            {zone.label}
          </text>
        </g>
      ))}

      {/* 航线 */}
      {waypoints.length > 0 && (
        <polyline
          points={path}
          fill="none"
          stroke="#38bdf8"
          strokeWidth={0.8}
          strokeLinejoin="round"
          strokeLinecap="round"
          opacity={0.9}
        />
      )}

      {/* Home */}
      <g>
        <circle
          cx={scenario.home.x}
          cy={scenario.home.y}
          r={2.9}
          fill="none"
          stroke="#22d3ee"
          strokeWidth={0.5}
        />
        <polygon
          points={`${scenario.home.x},${scenario.home.y - 2} ${scenario.home.x - 2},${scenario.home.y + 1.6} ${scenario.home.x + 2},${scenario.home.y + 1.6}`}
          fill="#22d3ee"
        />
        <text
          x={scenario.home.x}
          y={scenario.home.y + 5}
          fill="#67e8f9"
          fontSize={2.6}
          textAnchor="middle"
        >
          Home
        </text>
      </g>

      {/* 巡检点 */}
      {scenario.pois.map((poi) => {
        const isVisited = visited.has(poi.id);
        const isMissing = Boolean(result) && missing.has(poi.id);
        return (
          <g key={poi.id}>
            <circle
              cx={poi.x}
              cy={poi.y}
              r={2.2}
              fill={isVisited ? '#34d399' : isMissing ? '#fbbf24' : '#22d3ee'}
              fillOpacity={0.85}
              stroke="#0f172a"
              strokeWidth={0.3}
            />
            <text
              x={poi.x}
              y={poi.y - 3.3}
              fill={isVisited ? '#6ee7b7' : isMissing ? '#fcd34d' : '#a5f3fc'}
              fontSize={2.6}
              textAnchor="middle"
            >
              {poi.name}
            </text>
          </g>
        );
      })}

      {/* 航点与编号 */}
      {waypoints.map((point, index) => (
        <g key={`wp-${index}-${point.x}-${point.y}`}>
          <circle
            cx={point.x}
            cy={point.y}
            r={1.9}
            fill="#0ea5e9"
            stroke="#e0f2fe"
            strokeWidth={0.3}
          />
          <text
            x={point.x}
            y={point.y + 0.8}
            fill="#f8fafc"
            fontSize={1.9}
            textAnchor="middle"
          >
            {index + 1}
          </text>
        </g>
      ))}
    </svg>
  );
}

function MetricCard({
  label,
  value,
  hint,
  ok,
}: {
  label: string;
  value: string;
  hint: string;
  ok: boolean;
}) {
  return (
    <div className="rounded-lg border border-line bg-slate-900/30 px-4 py-3">
      <p className="text-[10px] uppercase tracking-wider text-slate-500">{label}</p>
      <p
        className={[
          'mt-1 font-mono text-lg',
          ok ? 'text-emerald-300' : 'text-amber-300',
        ].join(' ')}
      >
        {value}
      </p>
      <p className="mt-0.5 text-[10px] text-slate-500">{hint}</p>
    </div>
  );
}

function PoiRow({
  poi,
  poiRadius,
  disabled,
  status,
  onAdd,
}: {
  poi: MissionPoi;
  poiRadius: number;
  disabled: boolean;
  status: 'visited' | 'missing' | 'idle';
  onAdd: () => void;
}) {
  const icon =
    status === 'visited' ? (
      <CheckCircle2 size={12} className="text-emerald-400" />
    ) : status === 'missing' ? (
      <AlertTriangle size={12} className="text-amber-400" />
    ) : (
      <MapPin size={12} className="text-slate-500" />
    );

  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-slate-900/30 px-3 py-2">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 truncate text-[11px] text-slate-200">
          {icon}
          {poi.name}
        </p>
        <p className="mt-0.5 truncate text-[10px] text-slate-500">
          {poi.hint} · 判定半径 {poiRadius}
        </p>
      </div>
      <button
        type="button"
        aria-label={`加入航线：${poi.name}`}
        onClick={onAdd}
        disabled={disabled}
        className="shrink-0 rounded border border-line px-2 py-1 text-[10px] text-slate-300 transition-colors hover:border-accent/50 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
      >
        加入
      </button>
    </div>
  );
}

/**
 * 航线沙盘：两个静态俯视场景，点击地图或巡检点列表添加航点，
 * 后端按覆盖、禁飞区、航程与返航约束判卷。
 */
export default function Mission() {
  const userId = useAppStore((s) => s.userId);
  const setUser = useAppStore((s) => s.setUser);

  const [overview, setOverview] = useState<MissionOverview | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [waypoints, setWaypoints] = useState<MissionPoint[]>([]);
  const [result, setResult] = useState<MissionValidateResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchMission(userId)
      .then((data) => {
        if (!alive) return;
        setOverview(data);
        setActiveId((current) => current ?? data.scenarios[0]?.id ?? null);
      })
      .catch((reason: unknown) => {
        console.warn('航线场景加载失败', reason);
        if (alive) setError('航线场景加载失败，请确认后端已启动。');
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  const active = useMemo(
    () => overview?.scenarios.find((scenario) => scenario.id === activeId) ?? null,
    [overview, activeId],
  );

  // 切换场景时清空本次草稿与上一次判卷结果
  useEffect(() => {
    setWaypoints([]);
    setResult(null);
  }, [active?.id]);

  const maxWaypoints = overview?.maxWaypoints ?? 30;
  const reachedLimit = waypoints.length >= maxWaypoints;

  const liveLength = useMemo(() => {
    if (!active) return 0;
    const path = [active.home, ...waypoints];
    return path.slice(1).reduce(
      (total, point, index) =>
        total + Math.hypot(point.x - path[index].x, point.y - path[index].y),
      0,
    );
  }, [active, waypoints]);

  const addPoint = (point: MissionPoint) => {
    setWaypoints((current) => {
      if (current.length >= maxWaypoints) return current;
      return [...current, point];
    });
    setResult(null);
  };

  const addPoi = (poi: MissionPoi) => addPoint({ x: poi.x, y: poi.y });

  const undo = () => {
    setWaypoints((current) => current.slice(0, -1));
    setResult(null);
  };

  const clear = () => {
    setWaypoints([]);
    setResult(null);
  };

  const run = async () => {
    if (!active || !userId || validating) return;
    setError(null);
    setValidating(true);
    try {
      const validated = await validateMission(active.id, waypoints, userId);
      setResult(validated);
      setOverview((prev) => {
        if (!prev) return prev;
        const scenarios = prev.scenarios.map((scenario) =>
          scenario.id === active.id
            ? {
                ...scenario,
                solved: scenario.solved || validated.passed,
                bestScore: Math.max(scenario.bestScore, validated.bestScore),
                attempts: validated.attempts,
              }
            : scenario,
        );
        return {
          ...prev,
          scenarios,
          solvedCount: scenarios.filter((scenario) => scenario.solved).length,
        };
      });
      if (validated.xpAwarded > 0) {
        const user = await fetchUser(userId);
        if (user) setUser(user);
      }
    } catch (reason) {
      console.warn('航线校验失败', reason);
      setError('航线校验失败，请确认后端已启动。');
    } finally {
      setValidating(false);
    }
  };

  const visitedIds = new Set(result?.visitedPois ?? []);
  const missingIds = new Set(result?.missingPois ?? []);

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
          <Map size={17} />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">航线沙盘</h2>
          <p className="text-xs text-slate-500">
            点击地图或巡检点列表规划航线，避开禁飞区并回到 Home
          </p>
        </div>
      </div>

      {!userId && (
        <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">后端用户尚未就绪，暂时无法记录航线方案</p>
          <p className="mt-1 text-[11px] text-slate-500">
            确认 FastAPI 已启动后刷新页面，系统会自动注册学习者账号。
          </p>
        </div>
      )}

      {userId && error && (
        <p className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-300">
          {error}
        </p>
      )}

      {userId && (
        <div className="grid gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
          {/* 场景与巡检点 */}
          <section className="h-fit space-y-4">
            <div className="rounded-xl border border-line bg-panel/70 p-5">
              <div className="flex items-baseline justify-between">
                <h3 className="text-sm font-medium text-slate-100">任务场景</h3>
                <span className="font-mono text-[11px] text-slate-500">
                  {overview?.solvedCount ?? 0}/{overview?.total ?? 0}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                每个场景首次达标 +{overview?.xpPerScenario ?? 40} XP，可反复调整航线
              </p>

              <ol className="mt-4 space-y-2">
                {(overview?.scenarios ?? []).map((scenario) => (
                  <li key={scenario.id}>
                    <button
                      type="button"
                      onClick={() => setActiveId(scenario.id)}
                      className={[
                        'w-full rounded-lg border px-3 py-2.5 text-left transition-colors',
                        scenario.id === activeId
                          ? 'border-accent/50 bg-accent/10'
                          : 'border-line bg-slate-900/30 hover:border-slate-600',
                      ].join(' ')}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-slate-200">
                          {scenario.title}
                        </span>
                        {scenario.solved ? (
                          <CheckCircle2 size={13} className="shrink-0 text-emerald-400" />
                        ) : (
                          <AlertTriangle size={13} className="shrink-0 text-amber-400" />
                        )}
                      </span>
                      <span className="mt-1 flex items-center gap-2 text-[10px] text-slate-500">
                        <span className="rounded border border-line px-1 py-0.5">
                          难度 {scenario.difficulty}
                        </span>
                        <span>最佳 {scenario.bestScore} 分</span>
                        <span>{scenario.attempts} 次校验</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>

            <div className="rounded-xl border border-line bg-panel/70 p-5">
              <h3 className="text-sm font-medium text-slate-100">必巡检点</h3>
              <p className="mt-1 text-[11px] text-slate-500">
                点击「加入」把航点落到点位中心，也可直接点地图手动规划
              </p>
              <div className="mt-3 space-y-2">
                {(active?.pois ?? []).map((poi) => (
                  <PoiRow
                    key={poi.id}
                    poi={poi}
                    poiRadius={active?.poiRadius ?? 5}
                    disabled={validating || reachedLimit}
                    status={
                      result
                        ? visitedIds.has(poi.id)
                          ? 'visited'
                          : missingIds.has(poi.id)
                            ? 'missing'
                            : 'idle'
                        : 'idle'
                    }
                    onAdd={() => addPoi(poi)}
                  />
                ))}
              </div>
            </div>
          </section>

          {/* 地图与判卷 */}
          <section className="rounded-xl border border-line bg-panel/70 p-5">
            {!active ? (
              <p className="rounded-lg border border-dashed border-line px-4 py-12 text-center text-xs text-slate-500">
                暂无可用航线场景
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium text-slate-100">{active.title}</h3>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {active.subtitle} · 航程上限 {active.maxRange} · 判定半径{' '}
                      {active.poiRadius}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {active.solved && (
                      <span className="flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-400">
                        <CheckCircle2 size={11} />
                        已达标
                      </span>
                    )}
                    <span className="rounded border border-line px-2 py-0.5 font-mono text-[10px] text-slate-400">
                      最佳 {Math.max(active.bestScore, result?.bestScore ?? 0)} 分
                    </span>
                  </div>
                </div>

                <p className="mt-3 text-[11px] leading-5 text-slate-500">
                  {active.description}
                </p>

                <div className="mt-4">
                  <MissionMap
                    scenario={active}
                    waypoints={waypoints}
                    result={result}
                    onAddPoint={addPoint}
                  />
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={run}
                    disabled={validating}
                    className="flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-xs text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {validating ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Play size={12} />
                    )}
                    {validating ? '校验中…' : '验证航线'}
                  </button>
                  <button
                    type="button"
                    onClick={undo}
                    disabled={validating || waypoints.length === 0}
                    className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs text-slate-300 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Undo2 size={12} />
                    撤销上一点
                  </button>
                  <button
                    type="button"
                    onClick={clear}
                    disabled={validating || waypoints.length === 0}
                    className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs text-slate-300 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Trash2 size={12} />
                    清空航线
                  </button>
                  <span className="flex items-center gap-1 text-[10px] text-slate-500">
                    <Route size={10} />
                    航点 {waypoints.length} / {maxWaypoints} · 当前航程{' '}
                    {liveLength.toFixed(1)}
                  </span>
                </div>

                {result && (
                  <>
                    <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      <MetricCard
                        label="总航程"
                        value={`${result.pathLength.toFixed(1)} / ${active.maxRange}`}
                        hint="含 Home 出发与最后一段"
                        ok={result.pathLength <= active.maxRange}
                      />
                      <MetricCard
                        label="巡检覆盖"
                        value={`${result.visitedPois.length} / ${active.pois.length}`}
                        hint={`共 ${active.pois.length} 个必巡检点`}
                        ok={result.visitedPois.length === active.pois.length}
                      />
                      <MetricCard
                        label="约束违规"
                        value={`${result.violations.filter((item) => item.code !== 'missing_poi').length} 项`}
                        hint="禁飞区 / 越界 / 航程 / 返航"
                        ok={
                          result.violations.filter((item) => item.code !== 'missing_poi')
                            .length === 0
                        }
                      />
                      <MetricCard
                        label="综合得分"
                        value={`${result.score} / 100`}
                        hint={`达标线 ${active.passLine} 分`}
                        ok={result.passed}
                      />
                    </div>

                    <div
                      className={[
                        'mt-4 rounded-lg border px-4 py-3',
                        result.passed
                          ? 'border-emerald-500/30 bg-emerald-500/10'
                          : 'border-amber-500/30 bg-amber-500/10',
                      ].join(' ')}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p
                          className={[
                            'flex items-center gap-1.5 text-xs',
                            result.passed ? 'text-emerald-300' : 'text-amber-300',
                          ].join(' ')}
                        >
                          {result.passed ? (
                            <CheckCircle2 size={13} />
                          ) : (
                            <AlertTriangle size={13} />
                          )}
                          {`${result.passed ? '航线验证通过' : '航线未通过'} · ${result.score} / 100 分`}
                        </p>
                        <span className="font-mono text-[10px] text-slate-500">
                          第 {result.attempts} 次提交 · 最佳 {result.bestScore} 分
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={[
                            'h-full rounded-full transition-all duration-500',
                            result.passed
                              ? 'bg-gradient-to-r from-emerald-500 to-cyan-400'
                              : 'bg-gradient-to-r from-amber-500 to-rose-400',
                          ].join(' ')}
                          style={{ width: `${Math.min(100, result.score)}%` }}
                        />
                      </div>
                      <p className="mt-2 text-[11px] leading-5 text-slate-400">
                        {result.feedback}
                      </p>
                      {result.xpAwarded > 0 && (
                        <p className="mt-1 font-mono text-[11px] text-accent">
                          +{result.xpAwarded} XP（首次达标，已写入黑匣子）
                        </p>
                      )}
                    </div>

                    {result.violations.length > 0 && (
                      <div className="mt-3 rounded-lg border border-rose-500/20 bg-rose-500/5 px-4 py-3">
                        <p className="flex items-center gap-1.5 text-[11px] font-medium text-rose-300">
                          <AlertTriangle size={12} />
                          违规与缺口
                        </p>
                        <ul className="mt-2 space-y-1.5">
                          {result.violations.map((violation) => (
                            <li
                              key={`${violation.code}-${violation.segmentIndex ?? 'x'}-${violation.message}`}
                              className="flex gap-2 text-[11px] leading-5 text-slate-400"
                            >
                              <span className="font-mono text-[9px] uppercase text-rose-400">
                                {violation.code}
                              </span>
                              <span>{violation.message}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="mt-3 rounded-lg border border-line bg-slate-900/30 px-4 py-3">
                      <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                        <Route size={12} className="text-accent" />
                        规划建议
                      </p>
                      <ul className="mt-2 space-y-1.5">
                        {result.suggestions.map((suggestion) => (
                          <li
                            key={suggestion}
                            className="flex gap-2 text-[11px] leading-5 text-slate-400"
                          >
                            <span className="text-accent">·</span>
                            <span>{suggestion}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-2 flex items-center gap-1 text-[10px] text-slate-600">
                        <RotateCcw size={10} />
                        调整航点后请重新点击「验证航线」
                      </p>
                    </div>
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
