import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Inbox,
  Loader2,
  RefreshCw,
  Send,
  Workflow,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  approveCandidate,
  batchApproveCandidates,
  fetchCandidate,
  fetchCandidates,
  fetchPipelineRuns,
  publishCandidate,
  rejectCandidate,
  updateCandidateAnchor,
  type Candidate,
  type CandidateDetail,
  type PipelineRun,
} from '../api/pipeline';

/**
 * 采集管道审核台（设计文档 2.7 最小版）
 * 左列展示各状态的候选知识点，右列核对正文 / 题目 / 面试题后逐条审核，
 * 数据来自 /api/pipeline/candidates 与 /api/pipeline/runs，审核状态由后端状态机保证。
 */

const TABS = [
  { key: 'PENDING', label: '待审核' },
  { key: 'APPROVED', label: '已通过' },
  { key: 'PUBLISHED', label: '已发布' },
  { key: 'REJECTED', label: '已驳回' },
] as const;

const STAGE_LABELS: Record<string, string> = {
  crawl: '采集',
  parse: '解析',
  normalize: '切块',
  structurize: '结构化',
  validate: '校验',
  store: '入库',
};

const CATEGORY_STYLES: Record<string, string> = {
  HARDWARE: 'bg-amber-500/10 text-amber-300',
  PROTOCOL: 'bg-sky-500/10 text-sky-300',
  CODE: 'bg-emerald-500/10 text-emerald-300',
};

const STATUS_STYLES: Record<string, string> = {
  PENDING: 'bg-amber-500/10 text-amber-300',
  APPROVED: 'bg-sky-500/10 text-sky-300',
  PUBLISHED: 'bg-emerald-500/10 text-emerald-300',
  REJECTED: 'bg-rose-500/10 text-rose-300',
  MERGED: 'bg-slate-500/10 text-slate-300',
};

/** 3D 实验室里可被知识点关联的部件（与 DroneModel 的 PartId 一致） */
const PART_OPTIONS = [
  { value: 'prop_fr', label: '前右桨 prop_fr' },
  { value: 'prop_fl', label: '前左桨 prop_fl' },
  { value: 'prop_br', label: '后右桨 prop_br' },
  { value: 'prop_bl', label: '后左桨 prop_bl' },
  { value: 'motor_01', label: '电机 motor_01' },
  { value: 'fc_01', label: '飞控 fc_01' },
  { value: 'gps_01', label: 'GPS gps_01' },
];

const statusClass = (status: string): string =>
  STATUS_STYLES[status] ?? 'bg-slate-500/10 text-slate-300';

const anchorNumber = (anchor: Record<string, unknown> | null, key: string): string =>
  anchor && typeof anchor[key] === 'number' ? String(anchor[key]) : '0';

const formatTime = (value: string | null): string =>
  value
    ? new Date(value).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

/** Markdown 正文目前按纯文本预览，去掉最影响阅读的标记 */
const toPlainText = (markdown: string): string =>
  markdown
    .replace(/^\|[\s:|-]+\|$/gm, '')
    .replace(/\|/g, ' ')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export default function Pipeline() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [runs, setRuns] = useState<PipelineRun[]>([]);
  const [tab, setTab] = useState<string>('PENDING');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CandidateDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [anchorPart, setAnchorPart] = useState('');
  const [anchorX, setAnchorX] = useState('0');
  const [anchorY, setAnchorY] = useState('0');
  const [anchorZ, setAnchorZ] = useState('0');

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [list, runList] = await Promise.all([fetchCandidates(), fetchPipelineRuns()]);
      setCandidates(list);
      setRuns(runList);
      setSelectedId((current) => {
        if (current && list.some((item) => item.node_id === current)) return current;
        const firstPending = list.find((item) => item.review_status === 'PENDING');
        return firstPending?.node_id ?? list[0]?.node_id ?? null;
      });
    } catch (error) {
      console.warn('管道数据加载失败', error);
      setMessage('管道接口不可用，请确认后端已启动');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let alive = true;
    fetchCandidate(selectedId)
      .then((data) => {
        if (alive) setDetail(data);
      })
      .catch((error: unknown) => console.warn('候选详情加载失败', error));
    return () => {
      alive = false;
    };
  }, [selectedId]);

  // 切换候选或保存成功后，把锚点表单同步为后端返回值
  useEffect(() => {
    const anchor = detail?.model_anchor ?? null;
    setAnchorPart(typeof anchor?.partId === 'string' ? anchor.partId : '');
    setAnchorX(anchorNumber(anchor, 'x'));
    setAnchorY(anchorNumber(anchor, 'y'));
    setAnchorZ(anchorNumber(anchor, 'z'));
  }, [detail?.node_id, detail?.model_anchor]);

  const filtered = candidates.filter((item) => item.review_status === tab);
  const counts = TABS.reduce<Record<string, number>>((acc, item) => {
    acc[item.key] = candidates.filter((candidate) => candidate.review_status === item.key).length;
    return acc;
  }, {});

  const run = runs[0];
  // 与后端状态机一致：只有待审核 / 已通过允许编辑锚点
  const canEditAnchor = detail?.status === 'PENDING' || detail?.status === 'APPROVED';

  const act = async (action: () => Promise<unknown>, success: string) => {
    if (!selectedId) return;
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage(success);
      await reload();
      const refreshed = await fetchCandidate(selectedId);
      setDetail(refreshed);
    } catch (error) {
      console.warn('审核操作失败', error);
      setMessage('操作失败，请查看后端日志');
    } finally {
      setBusy(false);
    }
  };

  const saveAnchor = () => {
    if (!detail) return;
    const x = Number(anchorX);
    const y = Number(anchorY);
    const z = Number(anchorZ);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      setMessage('锚点 x / y / z 必须是数字');
      return;
    }
    void act(
      () =>
        updateCandidateAnchor(detail.node_id, {
          partId: anchorPart || undefined,
          x,
          y,
          z,
        }),
      '已保存 3D 部件锚点',
    );
  };

  const clearAnchor = () => {
    if (!detail) return;
    void act(() => updateCandidateAnchor(detail.node_id, null), '已解除 3D 部件关联');
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
            <Workflow size={17} />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">采集管道审核台</h2>
            <p className="text-xs text-slate-500">
              Crawl → Parse → Normalize → Structurize → Validate → Review → Publish
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {run && (
            <span className="rounded-full border border-line px-3 py-1 font-mono text-[11px] text-slate-400">
              {run.run_id} · {run.structurizer}
              {run.degraded ? '（降级）' : ''}
            </span>
          )}
          <button
            type="button"
            onClick={() => void reload()}
            disabled={loading}
            className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs text-slate-300 transition-colors hover:bg-white/5 disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            刷新
          </button>
          <button
            type="button"
            disabled={busy || counts.PENDING === 0}
            onClick={() => {
              setBusy(true);
              batchApproveCandidates()
                .then(async (result) => {
                  setMessage(`批量通过 ${result.approved} 条（仅自动校验全绿条目）`);
                  await reload();
                })
                .catch((error: unknown) => {
                  console.warn('批量通过失败', error);
                  setMessage('批量通过失败');
                })
                .finally(() => setBusy(false));
            }}
            className="flex items-center gap-2 rounded-lg bg-accent/15 px-3 py-2 text-xs text-accent transition-colors hover:bg-accent/25 disabled:opacity-40"
          >
            <CheckCircle2 size={14} />
            批量通过
          </button>
        </div>
      </div>

      {message && (
        <div className="mb-5 rounded-lg border border-line bg-panel/60 px-4 py-2 text-xs text-slate-300">
          {message}
        </div>
      )}

      {run && (
        <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <div className="rounded-xl border border-line bg-panel/70 px-5 py-4 xl:col-span-2">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[11px] uppercase tracking-wider text-slate-500">
                最近一次运行 · {run.source}
              </p>
              <span className={`rounded-full px-2 py-0.5 text-[10px] ${statusClass(run.status)}`}>
                {run.status}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(run.stages).map(([stage, info]) => (
                <div
                  key={stage}
                  className="flex items-center gap-2 rounded-lg border border-line/70 bg-base/40 px-3 py-1.5"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      info.status === 'success' ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  <span className="text-[11px] text-slate-400">{STAGE_LABELS[stage] ?? stage}</span>
                  <span className="font-mono text-[11px] text-slate-200">{info.count}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-slate-500">
              采集 {run.stats.crawl_count ?? 0} 页 · 解析 {run.stats.parse_count ?? 0} 篇 · 切块{' '}
              {run.stats.normalize_count ?? 0} · 待审核 {run.stats.validate_needs_review ?? 0} ·
              更新于 {formatTime(run.updated_at)}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-panel/70 px-5 py-4">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">审核进度</p>
            <div className="mt-2 space-y-2">
              {TABS.slice(0, 3).map((item) => (
                <div key={item.key} className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">{item.label}</span>
                  <span className="font-mono text-slate-200">{counts[item.key] ?? 0}</span>
                </div>
              ))}
            </div>
            {run.degraded && (
              <p className="mt-3 flex items-start gap-1.5 text-[11px] text-amber-400/90">
                <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                本轮无 LLM，正文与题目由原文规则抽取，必须人工核对后再发布。
              </p>
            )}
          </div>
        </section>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <section className="rounded-xl border border-line bg-panel/60">
          <div className="flex gap-1 border-b border-line px-3 py-2">
            {TABS.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`rounded-lg px-2.5 py-1.5 text-[11px] transition-colors ${
                  tab === item.key
                    ? 'bg-accent/10 text-accent'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                {item.label}
                <span className="ml-1 font-mono text-[10px] text-slate-500">
                  {counts[item.key] ?? 0}
                </span>
              </button>
            ))}
          </div>

          <div className="max-h-[calc(100vh-360px)] overflow-y-auto p-2">
            {filtered.length === 0 && (
              <div className="px-4 py-10 text-center text-xs text-slate-500">
                <Inbox size={18} className="mx-auto mb-2 text-slate-600" />
                该状态下暂无候选知识点
              </div>
            )}
            {filtered.map((item) => (
              <button
                key={item.node_id}
                type="button"
                onClick={() => setSelectedId(item.node_id)}
                className={`mb-1 w-full rounded-lg px-3 py-2.5 text-left transition-colors ${
                  selectedId === item.node_id
                    ? 'bg-accent/10 ring-1 ring-accent/30'
                    : 'hover:bg-white/5'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="truncate text-xs text-slate-200">{item.title}</span>
                  {item.warnings.length > 0 && (
                    <AlertTriangle size={11} className="shrink-0 text-amber-400" />
                  )}
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 text-[10px]">
                  <span
                    className={`rounded px-1.5 py-0.5 ${
                      CATEGORY_STYLES[item.category] ?? 'bg-slate-500/10 text-slate-300'
                    }`}
                  >
                    {item.category}
                  </span>
                  <span className="text-slate-500">L{item.difficulty}</span>
                  <span className="text-slate-600">·</span>
                  <span className="text-slate-500">{item.quiz_count} 题</span>
                  {item.has_interview && <span className="text-slate-500">· 面试题</span>}
                </div>
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-line bg-panel/60">
          {!detail && (
            <div className="flex h-64 items-center justify-center text-xs text-slate-500">
              {loading ? <Loader2 size={16} className="animate-spin" /> : '选择左侧候选查看详情'}
            </div>
          )}

          {detail && (
            <div className="flex max-h-[calc(100vh-300px)] flex-col">
              <div className="border-b border-line px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">{detail.title}</h3>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] ${statusClass(detail.status)}`}>
                    {detail.status}
                  </span>
                  {detail.warnings.map((warning) => (
                    <span
                      key={warning}
                      className="rounded-full bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-300"
                    >
                      {warning}
                    </span>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  {detail.category} · L{detail.difficulty} · {detail.quiz_count} 道题 · 更新于{' '}
                  {formatTime(detail.updated_at)}
                </p>
                {detail.source_url && (
                  <a
                    href={detail.source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300"
                  >
                    查看原文
                    <ArrowUpRight size={11} />
                  </a>
                )}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                <p className="mb-3 rounded-lg bg-base/50 px-3 py-2 text-[11px] leading-relaxed text-slate-400">
                  {detail.summary}
                </p>
                <pre className="whitespace-pre-wrap break-words rounded-lg bg-base/40 px-3 py-3 font-sans text-[11px] leading-relaxed text-slate-300">
                  {toPlainText(detail.content_markdown)}
                </pre>

                <div className="mt-5">
                  <p className="mb-2 text-[11px] uppercase tracking-wider text-slate-500">
                    随堂练习 · {detail.quizzes.length}
                  </p>
                  <div className="space-y-2">
                    {detail.quizzes.map((quiz, index) => (
                      <div key={quiz.id} className="rounded-lg border border-line/70 px-3 py-2.5">
                        <p className="text-[11px] text-slate-200">
                          {index + 1}. {quiz.question}
                        </p>
                        <div className="mt-2 grid gap-1 sm:grid-cols-2">
                          {quiz.options.map((option, optionIndex) => (
                            <span
                              key={`${quiz.id}-${optionIndex}`}
                              className={`rounded px-2 py-1 text-[11px] ${
                                optionIndex === quiz.answer_index
                                  ? 'bg-emerald-500/10 text-emerald-300'
                                  : 'bg-white/5 text-slate-400'
                              }`}
                            >
                              {String.fromCharCode(65 + optionIndex)}. {option}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                    {detail.quizzes.length === 0 && (
                      <p className="text-[11px] text-slate-500">本节未能抽出足够题目，建议驳回或人工改写。</p>
                    )}
                  </div>
                </div>

                <div className="mt-5">
                  <p className="mb-2 text-[11px] uppercase tracking-wider text-slate-500">面试题</p>
                  {detail.interview_questions.map((question) => (
                    <div key={question.id} className="rounded-lg border border-line/70 px-3 py-2.5">
                      <p className="text-[11px] text-slate-200">{question.question}</p>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {question.rubric_keywords.map((word) => (
                          <span
                            key={word}
                            className="rounded bg-accent/10 px-1.5 py-0.5 font-mono text-[10px] text-accent"
                          >
                            {word}
                          </span>
                        ))}
                      </div>
                      {question.reference_answer && (
                        <p className="mt-2 border-l-2 border-line pl-2 text-[11px] leading-relaxed text-slate-400">
                          {question.reference_answer}
                        </p>
                      )}
                    </div>
                  ))}
                  {detail.interview_questions.length === 0 && (
                    <p className="text-[11px] text-slate-500">本节未生成面试题。</p>
                  )}
                </div>

                <div className="mt-5 rounded-lg border border-line/70 px-3 py-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] uppercase tracking-wider text-slate-500">
                      3D 部件锚点
                    </p>
                    <span className="font-mono text-[10px] text-slate-500">
                      {detail.model_anchor ? '已关联' : '未关联'}
                    </span>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                    <label className="text-[10px] text-slate-500">
                      部件
                      <select
                        value={anchorPart}
                        onChange={(event) => setAnchorPart(event.target.value)}
                        disabled={!canEditAnchor}
                        className="mt-1 w-full rounded border border-line bg-slate-900/60 px-2 py-1.5 text-[11px] text-slate-200 outline-none focus:border-accent/50 disabled:opacity-50"
                      >
                        <option value="">不关联</option>
                        {PART_OPTIONS.map((part) => (
                          <option key={part.value} value={part.value}>
                            {part.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    {[
                      { key: 'x', label: 'X', value: anchorX, setter: setAnchorX },
                      { key: 'y', label: 'Y', value: anchorY, setter: setAnchorY },
                      { key: 'z', label: 'Z', value: anchorZ, setter: setAnchorZ },
                    ].map((field) => (
                      <label key={field.key} className="text-[10px] text-slate-500">
                        {field.label}
                        <input
                          type="number"
                          step="0.01"
                          value={field.value}
                          onChange={(event) => field.setter(event.target.value)}
                          disabled={!canEditAnchor}
                          className="mt-1 w-full rounded border border-line bg-slate-900/60 px-2 py-1.5 font-mono text-[11px] text-slate-200 outline-none focus:border-accent/50 disabled:opacity-50"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || !canEditAnchor}
                      onClick={saveAnchor}
                      className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-[11px] text-accent transition-colors hover:bg-accent/20 disabled:opacity-40"
                    >
                      保存锚点
                    </button>
                    <button
                      type="button"
                      disabled={busy || !canEditAnchor || !detail.model_anchor}
                      onClick={clearAnchor}
                      className="rounded-lg border border-line px-3 py-1.5 text-[11px] text-slate-400 transition-colors hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-40"
                    >
                      解除关联
                    </button>
                    {!canEditAnchor && (
                      <span className="text-[10px] text-slate-500">
                        仅待审核 / 已通过条目可修改锚点
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
                <button
                  type="button"
                  disabled={busy || detail.status !== 'PENDING'}
                  onClick={() => void act(() => approveCandidate(detail.node_id), '已通过审核')}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-500/15 px-3 py-2 text-xs text-sky-300 transition-colors hover:bg-sky-500/25 disabled:opacity-40"
                >
                  <CheckCircle2 size={14} />
                  通过
                </button>
                <button
                  type="button"
                  disabled={busy || detail.status !== 'PENDING'}
                  onClick={() =>
                    void act(() => rejectCandidate(detail.node_id, '人工审核驳回'), '已驳回该候选')
                  }
                  className="flex items-center gap-1.5 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-40"
                >
                  <XCircle size={14} />
                  驳回
                </button>
                <button
                  type="button"
                  disabled={busy || detail.status !== 'APPROVED'}
                  onClick={() => void act(() => publishCandidate(detail.node_id), '已发布到知识库')}
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-2 text-xs text-emerald-300 transition-colors hover:bg-emerald-500/25 disabled:opacity-40"
                >
                  <Send size={14} />
                  发布
                </button>
                <span className="ml-auto font-mono text-[10px] text-slate-600">
                  review: {detail.review_status}
                </span>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
