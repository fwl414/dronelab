import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  FileText,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CRASH_CAUSES,
  CRASH_CAUSE_LABELS,
  DAMAGE_LEVELS,
  DAMAGE_LABELS,
  createCrashRecord,
  fetchCrashRecords,
  type CrashRecord,
} from '../api/showcase';
import { useAppStore } from '../store/useAppStore';

/**
 * 事故复盘库：按原因与损坏等级筛选历史事故，沉淀损失、教训与日志附件，
 * 并从详情直接跳到飞行复盘 / 学习成果，形成「事故 → 诊断 → 改进」的闭环。
 */

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : '请求失败，请稍后再试';

const formatDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
};

const formatMoney = (value: number): string =>
  `¥${value.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}`;

const damageTone = (level: number): string => {
  if (level >= 4) return 'border-rose-500/40 bg-rose-500/10 text-rose-300';
  if (level === 3) return 'border-amber-500/40 bg-amber-500/10 text-amber-300';
  if (level === 2) return 'border-sky-500/40 bg-sky-500/10 text-sky-300';
  return 'border-slate-500/40 bg-slate-500/10 text-slate-300';
};

function StatBar({ records }: { records: CrashRecord[] }) {
  const stats = useMemo(() => {
    if (records.length === 0) {
      return { total: 0, average: 0, topCause: '—' };
    }
    const totalLoss = records.reduce((sum, record) => sum + record.lossAmount, 0);
    const counts = new Map<string, number>();
    records.forEach((record) => {
      counts.set(record.causeTag, (counts.get(record.causeTag) ?? 0) + 1);
    });
    let topCause = '—';
    let topCount = 0;
    counts.forEach((count, tag) => {
      if (count > topCount) {
        topCount = count;
        topCause = CRASH_CAUSE_LABELS[tag] ?? tag;
      }
    });
    return { total: records.length, average: Math.round(totalLoss / records.length), topCause };
  }, [records]);

  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-3">
      {[
        { label: '收录事故', value: String(stats.total), hint: '当前筛选范围' },
        { label: '平均损失', value: formatMoney(stats.average), hint: '按记录金额估算' },
        { label: '最常见原因', value: stats.topCause, hint: '按记录条数统计' },
      ].map((item) => (
        <div key={item.label} className="rounded-lg border border-line bg-panel/60 px-4 py-3">
          <p className="text-[10px] uppercase tracking-wider text-slate-500">{item.label}</p>
          <p className="mt-1 truncate font-mono text-base text-slate-200">{item.value}</p>
          <p className="mt-0.5 text-[10px] text-slate-500">{item.hint}</p>
        </div>
      ))}
    </div>
  );
}

/* ---------------- 发布事故记录 ---------------- */

function CrashForm({
  onCreated,
  onCancel,
}: {
  onCreated: (record: CrashRecord) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState('');
  const [aircraft, setAircraft] = useState('');
  const [causeTag, setCauseTag] = useState(CRASH_CAUSES[0].value);
  const [damageLevel, setDamageLevel] = useState(2);
  const [lossAmount, setLossAmount] = useState('0');
  const [description, setDescription] = useState('');
  const [lesson, setLesson] = useState('');
  const [logName, setLogName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (title.trim().length < 4) {
      setError('标题至少 4 个字符');
      return;
    }
    if (aircraft.trim().length < 2) {
      setError('请填写机型，例如 F450 训练机');
      return;
    }
    if (description.trim().length < 10) {
      setError('过程描述至少 10 个字符');
      return;
    }
    const loss = Number(lossAmount);
    if (!Number.isFinite(loss) || loss < 0) {
      setError('损失金额需为不小于 0 的数字');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const record = await createCrashRecord({
        title: title.trim(),
        aircraft: aircraft.trim(),
        causeTag,
        damageLevel,
        lossAmount: Math.round(loss),
        description: description.trim(),
        lesson,
        logName,
      });
      onCreated(record);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-xl border border-line bg-panel/70 p-5">
      <h3 className="text-sm font-medium text-slate-100">记录一次事故</h3>
      <p className="mt-1 text-[11px] text-slate-500">
        写清楚前因后果与处置，比只贴一张残骸照片更有价值。日志只记录文件名，不上传原始文件。
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className="text-[11px] text-slate-400">标题（4-120 字）</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            placeholder="例如：起飞 8 秒横滚失控，机臂断裂"
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          />
        </label>
        <label>
          <span className="text-[11px] text-slate-400">机型</span>
          <input
            value={aircraft}
            onChange={(event) => setAircraft(event.target.value)}
            maxLength={64}
            placeholder="F450 训练机"
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          />
        </label>
        <label>
          <span className="text-[11px] text-slate-400">损失金额（元）</span>
          <input
            value={lossAmount}
            onChange={(event) => setLossAmount(event.target.value)}
            inputMode="numeric"
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          />
        </label>
        <label>
          <span className="text-[11px] text-slate-400">原因标签</span>
          <select
            value={causeTag}
            onChange={(event) => setCauseTag(event.target.value)}
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          >
            {CRASH_CAUSES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="text-[11px] text-slate-400">损坏等级</span>
          <select
            value={damageLevel}
            onChange={(event) => setDamageLevel(Number(event.target.value))}
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          >
            {DAMAGE_LEVELS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label} · {item.hint}
              </option>
            ))}
          </select>
        </label>
        <label className="sm:col-span-2">
          <span className="text-[11px] text-slate-400">过程描述（10-2000 字）</span>
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={2000}
            rows={5}
            placeholder="当时的飞行阶段、操作、告警与处置经过"
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm leading-6 text-slate-200 outline-none focus:border-accent/60"
          />
        </label>
        <label className="sm:col-span-2">
          <span className="text-[11px] text-slate-400">教训与改进（可选，≤300 字）</span>
          <textarea
            value={lesson}
            onChange={(event) => setLesson(event.target.value)}
            maxLength={300}
            rows={2}
            placeholder="下次如何避免同类问题"
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          />
        </label>
        <label className="sm:col-span-2">
          <span className="text-[11px] text-slate-400">日志文件名（可选，≤120 字）</span>
          <input
            value={logName}
            onChange={(event) => setLogName(event.target.value)}
            maxLength={120}
            placeholder="2026-10-18_f450_roll.ulg"
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          />
        </label>
      </div>

      {error && (
        <p className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
          <AlertTriangle size={13} />
          {error}
        </p>
      )}

      <div className="mt-4 flex items-center gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={submitting}
          className="flex items-center gap-2 rounded-lg bg-accent/15 px-4 py-2 text-sm text-accent transition-colors hover:bg-accent/25 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
          {submitting ? '提交中…' : '发布记录'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-line px-3 py-2 text-xs text-slate-400 transition-colors hover:border-slate-600"
        >
          取消
        </button>
      </div>
    </section>
  );
}

/* ---------------- 页面主体 ---------------- */

export default function CrashLibrary() {
  const userId = useAppStore((s) => s.userId);

  const [records, setRecords] = useState<CrashRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [causeTag, setCauseTag] = useState('');
  const [damageLevel, setDamageLevel] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const selected = useMemo(
    () => records.find((record) => record.id === selectedId) ?? null,
    [records, selectedId],
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fetchCrashRecords({
      causeTag: causeTag || undefined,
      damageLevel: damageLevel || undefined,
      limit: 50,
    })
      .then((list) => {
        if (!alive) return;
        setRecords(list);
        setSelectedId((current) =>
          current && list.some((record) => record.id === current) ? current : list[0]?.id ?? null,
        );
      })
      .catch((reason: unknown) => {
        if (alive) setError(errorMessage(reason));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [causeTag, damageLevel, version]);

  const handleCreated = (record: CrashRecord) => {
    setFormOpen(false);
    setCauseTag('');
    setDamageLevel(0);
    setSelectedId(record.id);
    setVersion((value) => value + 1);
    setNotice('事故记录已发布，感谢你留下可复用的经验');
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-500/10 text-rose-300">
            <ShieldAlert size={17} />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">事故复盘库</h2>
            <p className="text-xs text-slate-500">
              按原因与损坏等级检索历史事故，把损失转化成下一次飞行的检查项
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setVersion((value) => value + 1)}
            aria-label="刷新事故列表"
            className="flex items-center gap-1 rounded-md border border-line px-2 py-1.5 text-[11px] text-slate-400 transition-colors hover:border-slate-600"
          >
            <RefreshCw size={11} />
            刷新
          </button>
          <button
            type="button"
            onClick={() => setFormOpen((open) => !open)}
            disabled={!userId}
            className="flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus size={13} />
            记录一次事故
          </button>
        </div>
      </div>

      {notice && (
        <p className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
          <CheckCircle2 size={13} />
          {notice}
        </p>
      )}

      {error && (
        <p className="mb-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
          <AlertTriangle size={13} />
          {error}
        </p>
      )}

      {formOpen && userId && (
        <div className="mb-5">
          <CrashForm onCreated={handleCreated} onCancel={() => setFormOpen(false)} />
        </div>
      )}

      <StatBar records={records} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setCauseTag('')}
          className={[
            'rounded-full border px-3 py-1 text-[11px] transition-colors',
            causeTag === ''
              ? 'border-accent/50 bg-accent/10 text-accent'
              : 'border-line text-slate-400 hover:border-slate-600',
          ].join(' ')}
        >
          全部原因
        </button>
        {CRASH_CAUSES.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setCauseTag(item.value)}
            className={[
              'rounded-full border px-3 py-1 text-[11px] transition-colors',
              causeTag === item.value
                ? 'border-accent/50 bg-accent/10 text-accent'
                : 'border-line text-slate-400 hover:border-slate-600',
            ].join(' ')}
          >
            {item.label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-[11px] text-slate-500">
          损坏等级
          <select
            value={damageLevel}
            onChange={(event) => setDamageLevel(Number(event.target.value))}
            aria-label="按损坏等级筛选"
            className="rounded-md border border-line bg-slate-900/60 px-2 py-1 text-[11px] text-slate-300 outline-none focus:border-accent/60"
          >
            <option value={0}>全部</option>
            {DAMAGE_LEVELS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {loading && records.length === 0 ? (
        <div className="space-y-2" aria-hidden>
          {[0, 1, 2].map((item) => (
            <div key={item} className="rounded-xl border border-line bg-panel/60 px-4 py-3">
              <div className="h-3.5 w-1/2 animate-pulse rounded bg-slate-800" />
              <div className="mt-2.5 h-2.5 w-1/3 animate-pulse rounded bg-slate-800/70" />
            </div>
          ))}
        </div>
      ) : records.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">当前筛选下没有事故记录</p>
          <p className="mt-1 text-[11px] text-slate-500">
            换一个原因或损坏等级，或者记录一次自己的处置经历。
          </p>
        </div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_440px]">
          <ul className="space-y-2">
            {records.map((record) => (
              <li key={record.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(record.id)}
                  aria-pressed={record.id === selectedId}
                  className={[
                    'w-full rounded-xl border px-4 py-3 text-left transition-colors',
                    record.id === selectedId
                      ? 'border-accent/50 bg-accent/10'
                      : 'border-line bg-panel/60 hover:border-slate-600',
                  ].join(' ')}
                >
                  <span className="flex flex-wrap items-start justify-between gap-2">
                    <span className="text-[13px] text-slate-100">{record.title}</span>
                    <span
                      className={[
                        'shrink-0 rounded border px-1.5 py-0.5 text-[10px]',
                        damageTone(record.damageLevel),
                      ].join(' ')}
                    >
                      {DAMAGE_LABELS[record.damageLevel] ?? `等级 ${record.damageLevel}`}
                    </span>
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    <span>{record.aircraft}</span>
                    <span>{CRASH_CAUSE_LABELS[record.causeTag] ?? record.causeTag}</span>
                    <span className="font-mono">{formatMoney(record.lossAmount)}</span>
                    <span>{formatDate(record.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <aside className="h-fit rounded-xl border border-line bg-panel/70 p-5 xl:sticky xl:top-4">
            {!selected ? (
              <p className="py-12 text-center text-xs text-slate-500">
                选择左侧记录查看经过与教训
              </p>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-base font-medium text-slate-100">{selected.title}</h3>
                  <span
                    className={[
                      'shrink-0 rounded border px-2 py-0.5 text-[10px]',
                      damageTone(selected.damageLevel),
                    ].join(' ')}
                  >
                    {DAMAGE_LABELS[selected.damageLevel] ?? `等级 ${selected.damageLevel}`}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {selected.aircraft} · {CRASH_CAUSE_LABELS[selected.causeTag] ?? selected.causeTag} ·{' '}
                  {selected.authorName} · {formatDate(selected.createdAt)}
                </p>

                <dl className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-lg border border-line bg-slate-900/40 px-3 py-2">
                    <dt className="text-[10px] text-slate-500">直接损失</dt>
                    <dd className="mt-0.5 font-mono text-sm text-slate-200">
                      {formatMoney(selected.lossAmount)}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-line bg-slate-900/40 px-3 py-2">
                    <dt className="text-[10px] text-slate-500">损坏等级</dt>
                    <dd className="mt-0.5 text-sm text-slate-200">
                      {DAMAGE_LABELS[selected.damageLevel] ?? selected.damageLevel}
                    </dd>
                  </div>
                </dl>

                <div className="mt-3 space-y-3">
                  {selected.description
                    .split(/\n{2,}/)
                    .filter(Boolean)
                    .map((paragraph, index) => (
                      <p
                        key={`${selected.id}-p-${index}`}
                        className="text-[12px] leading-6 text-slate-300"
                      >
                        {paragraph}
                      </p>
                    ))}
                </div>

                {selected.lesson && (
                  <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2">
                    <p className="text-[10px] uppercase tracking-wider text-amber-300">教训与改进</p>
                    <p className="mt-1 text-[11px] leading-5 text-amber-100/80">{selected.lesson}</p>
                  </div>
                )}

                {selected.logName && (
                  <p className="mt-3 flex items-center gap-2 rounded-lg border border-line bg-slate-900/40 px-3 py-2 text-[11px] text-slate-400">
                    <FileText size={12} className="shrink-0 text-slate-500" />
                    <span className="truncate font-mono">{selected.logName}</span>
                  </p>
                )}

                <div className="mt-4 grid gap-2 border-t border-line pt-3 sm:grid-cols-2">
                  <Link
                    to="/review"
                    className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-[11px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
                  >
                    <span className="flex items-center gap-1.5">
                      <History size={12} />
                      打开飞行复盘
                    </span>
                    <ArrowRight size={11} />
                  </Link>
                  <Link
                    to="/report"
                    className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-[11px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
                  >
                    <span className="flex items-center gap-1.5">
                      <BarChart3 size={12} />
                      查看学习成果
                    </span>
                    <ArrowRight size={11} />
                  </Link>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
