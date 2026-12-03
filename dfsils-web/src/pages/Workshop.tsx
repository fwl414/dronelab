import {
  AlertTriangle,
  BookOpen,
  Braces,
  CheckCircle2,
  Eye,
  PenLine,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ROUTES, isCourseNode } from '../data/routes';
import { useAppStore } from '../store/useAppStore';
import {
  MAX_DRAFTS,
  OPTION_LABELS,
  loadDrafts,
  mergeDrafts,
  newDraft,
  parseDraftBundle,
  saveDrafts,
  serializeDrafts,
  validateDraft,
  type WorkshopDraft,
} from '../lib/workshop';

type Status = { type: 'success' | 'error'; text: string } | null;

const formatTime = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '未知时间';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

/**
 * 创作工坊：一期只做单机 UGC 草稿编辑。
 * 草稿保存在当前浏览器 localStorage，不上传、不发布、不联机；支持 JSON 备份迁移。
 */
export default function Workshop() {
  const knowledgeNodes = useAppStore((s) => s.knowledgeNodes);
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const navigate = useNavigate();
  const courseNodes = knowledgeNodes.filter((node) => node.nodeKey && isCourseNode(node));

  const [drafts, setDrafts] = useState<WorkshopDraft[]>(() => loadDrafts());
  const [selectedId, setSelectedId] = useState<string | null>(
    () => loadDrafts()[0]?.id ?? null,
  );
  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewAnswer, setPreviewAnswer] = useState<number | null>(null);
  const [status, setStatus] = useState<Status>(null);

  const selected = drafts.find((draft) => draft.id === selectedId) ?? null;
  const errors = selected ? validateDraft(selected) : [];
  const linkedNode = selected?.nodeKey
    ? knowledgeNodes.find((node) => node.nodeKey === selected.nodeKey)
    : undefined;

  // 自制题绑定知识点后，预览结束可直接跳到知识库关卡
  const openLinkedNode = () => {
    if (!linkedNode) return;
    const route = ROUTES.find((item) => item.category === linkedNode.category);
    if (!route) return;
    setActivePartId(linkedNode.id);
    navigate(`/route/${route.id}`);
  };

  const apply = (next: WorkshopDraft[]) => {
    setDrafts(next);
    if (!saveDrafts(next)) {
      setStatus({ type: 'error', text: '本地保存失败，请检查浏览器是否禁用了站点存储。' });
    }
  };

  const selectDraft = (id: string) => {
    setSelectedId(id);
    setPreviewOpen(false);
    setPreviewAnswer(null);
    setStatus(null);
  };

  const create = () => {
    if (drafts.length >= MAX_DRAFTS) {
      setStatus({
        type: 'error',
        text: `最多保存 ${MAX_DRAFTS} 份草稿，请先删除旧草稿。`,
      });
      return;
    }
    const draft = newDraft();
    apply([draft, ...drafts]);
    selectDraft(draft.id);
  };

  const update = (patch: Partial<WorkshopDraft>) => {
    if (!selected) return;
    const next = drafts.map((draft) =>
      draft.id === selected.id
        ? { ...draft, ...patch, updatedAt: new Date().toISOString() }
        : draft,
    );
    apply(next);
    setPreviewAnswer(null);
    setStatus(null);
  };

  const updateOption = (index: number, value: string) => {
    if (!selected) return;
    const options = selected.options.map((option, current) =>
      current === index ? value : option,
    );
    update({ options });
  };

  const remove = () => {
    if (!selected) return;
    const next = drafts.filter((draft) => draft.id !== selected.id);
    apply(next);
    setSelectedId(next[0]?.id ?? null);
    setPreviewOpen(false);
    setPreviewAnswer(null);
    setStatus({ type: 'success', text: '草稿已从本机删除。' });
  };

  const save = () => {
    if (!selected) return;
    const problems = validateDraft(selected);
    if (problems.length > 0) {
      setStatus({
        type: 'error',
        text: `还有 ${problems.length} 项待补充：${problems.join('、')}。`,
      });
      return;
    }
    setStatus(
      saveDrafts(drafts)
        ? { type: 'success', text: '草稿已保存到当前浏览器。' }
        : { type: 'error', text: '本地保存失败，请检查浏览器存储权限。' },
    );
  };

  const generateJson = () => {
    if (drafts.length === 0) {
      setStatus({ type: 'error', text: '还没有草稿可导出。' });
      return;
    }
    setJsonText(serializeDrafts(drafts));
    setStatus({
      type: 'success',
      text: `已生成 ${drafts.length} 份草稿的 JSON，可复制备份。`,
    });
  };

  const importJson = () => {
    if (!jsonText.trim()) {
      setStatus({ type: 'error', text: '请先把 JSON 粘贴到文本框。' });
      return;
    }
    try {
      const incoming = parseDraftBundle(jsonText);
      const existingIds = new Set(drafts.map((draft) => draft.id));
      const newCount = incoming.filter((draft) => !existingIds.has(draft.id)).length;
      if (drafts.length + newCount > MAX_DRAFTS) {
        setStatus({
          type: 'error',
          text: `导入后会超过 ${MAX_DRAFTS} 份上限，请先删除部分草稿。`,
        });
        return;
      }

      const merged = mergeDrafts(drafts, incoming);
      apply(merged.drafts);
      setSelectedId(incoming[0].id);
      setPreviewOpen(false);
      setPreviewAnswer(null);
      setStatus({
        type: 'success',
        text: `已导入 ${incoming.length} 份草稿（新增 ${merged.added}、更新 ${merged.updated}）。`,
      });
    } catch (reason) {
      setStatus({
        type: 'error',
        text: reason instanceof Error ? reason.message : '导入失败，请检查 JSON。',
      });
    }
  };

  const togglePreview = () => {
    if (!selected || errors.length > 0) return;
    setPreviewOpen((open) => !open);
    setPreviewAnswer(null);
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
            <PenLine size={17} />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">创作工坊</h2>
            <p className="text-xs text-slate-500">
              本地 UGC 草稿 · 编辑题目与解析，支持 JSON 备份迁移
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
          <span className="rounded border border-line px-2 py-0.5 font-mono">
            草稿 {drafts.length}/{MAX_DRAFTS}
          </span>
          <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-amber-400">
            本地存储 · 未发布
          </span>
        </div>
      </div>

      <div className="mb-5 rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3">
        <p className="text-[11px] leading-5 text-amber-200/90">
          一期边界：草稿只保存在当前浏览器，不上传、不发布、不联机。清理浏览器数据会丢失草稿，
          请用「数据交换」生成 JSON 备份。
        </p>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={create}
          className="flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-xs text-accent transition-colors hover:bg-accent/20"
        >
          <Plus size={12} />
          新建草稿
        </button>
        <button
          type="button"
          onClick={() => setExchangeOpen((open) => !open)}
          className="flex items-center gap-2 rounded-lg border border-line px-4 py-2 text-xs text-slate-300 transition-colors hover:border-slate-600"
        >
          <Braces size={12} />
          数据交换
        </button>
        <span className="text-[10px] text-slate-500">编辑内容会即时保存到本机</span>
      </div>

      {status && (
        <p
          role="status"
          className={[
            'mb-4 rounded-lg border px-4 py-2 text-xs',
            status.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-300',
          ].join(' ')}
        >
          {status.text}
        </p>
      )}

      {exchangeOpen && (
        <section className="mb-5 rounded-xl border border-line bg-panel/70 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-medium text-slate-100">数据交换</h3>
            <p className="text-[10px] text-slate-500">
              导入时按 id 合并：同 id 以导入版本为准，未出现的草稿保留
            </p>
          </div>
          <label
            htmlFor="workshop-json"
            className="mt-3 block text-[11px] text-slate-400"
          >
            草稿 JSON
          </label>
          <textarea
            id="workshop-json"
            value={jsonText}
            onChange={(event) => setJsonText(event.target.value)}
            rows={6}
            placeholder="点击「生成 JSON」导出备份，或把备份内容粘贴到这里再导入。"
            className="mt-1 w-full rounded-lg border border-line bg-slate-950/60 px-3 py-2 font-mono text-[11px] text-slate-200 outline-none placeholder:text-slate-600 focus:border-accent/50"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={generateJson}
              className="rounded-lg border border-line px-3 py-1.5 text-[11px] text-slate-300 transition-colors hover:border-slate-600"
            >
              生成 JSON
            </button>
            <button
              type="button"
              onClick={importJson}
              className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-[11px] text-accent transition-colors hover:bg-accent/20"
            >
              导入草稿
            </button>
            <span className="text-[10px] text-slate-500">
              草稿只在浏览器内处理，不会发送到服务器
            </span>
          </div>
        </section>
      )}

      <div className="grid gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
        {/* 草稿列表 */}
        <section className="h-fit rounded-xl border border-line bg-panel/70 p-4">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-medium text-slate-100">草稿列表</h3>
            <span className="font-mono text-[11px] text-slate-500">
              {drafts.length}
            </span>
          </div>

          {drafts.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-line px-4 py-8 text-center">
              <p className="text-xs text-slate-400">还没有草稿</p>
              <p className="mt-1 text-[10px] leading-4 text-slate-500">
                新建一份题目草稿，练习把故障现象、选项与解析写清楚。
              </p>
              <button
                type="button"
                onClick={create}
                className="mt-3 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-[11px] text-accent transition-colors hover:bg-accent/20"
              >
                新建第一份草稿
              </button>
            </div>
          ) : (
            <ul className="mt-3 space-y-2">
              {drafts.map((draft) => {
                const draftErrors = validateDraft(draft);
                const active = draft.id === selectedId;
                return (
                  <li key={draft.id}>
                    <button
                      type="button"
                      onClick={() => selectDraft(draft.id)}
                      className={[
                        'w-full rounded-lg border px-3 py-2.5 text-left transition-colors',
                        active
                          ? 'border-accent/50 bg-accent/10'
                          : 'border-line bg-slate-900/30 hover:border-slate-600',
                      ].join(' ')}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-slate-200">
                          {draft.title.trim() || '未命名草稿'}
                        </span>
                        {draftErrors.length === 0 ? (
                          <CheckCircle2 size={12} className="shrink-0 text-emerald-400" />
                        ) : (
                          <AlertTriangle size={12} className="shrink-0 text-amber-400" />
                        )}
                      </span>
                      <span className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                        <span>{draftErrors.length === 0 ? '完整' : '待补充'}</span>
                        <span className="font-mono">{formatTime(draft.updatedAt)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* 编辑器 */}
        <section className="rounded-xl border border-line bg-panel/70 p-5">
          {!selected ? (
            <div className="rounded-lg border border-dashed border-line px-4 py-16 text-center">
              <p className="text-sm text-slate-400">选择左侧草稿，或新建一份</p>
              <p className="mt-1 text-[11px] text-slate-500">
                草稿包含标题、场景、题干、四个选项、正确答案与解析。
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-medium text-slate-100">编辑草稿</h3>
                  <p className="mt-1 text-[10px] text-slate-500">
                    最近更新 {formatTime(selected.updatedAt)} · 仅存本机
                  </p>
                </div>
                {errors.length === 0 ? (
                  <span className="flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-400">
                    <CheckCircle2 size={11} />
                    草稿完整
                  </span>
                ) : (
                  <span className="flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-400">
                    <AlertTriangle size={11} />
                    待补充 {errors.length} 项
                  </span>
                )}
              </div>

              <div className="mt-4 grid gap-4">
                <div>
                  <label
                    htmlFor="workshop-title"
                    className="text-[11px] text-slate-400"
                  >
                    关卡标题
                  </label>
                  <input
                    id="workshop-title"
                    value={selected.title}
                    onChange={(event) => update({ title: event.target.value })}
                    className="mt-1 w-full rounded-lg border border-line bg-slate-950/60 px-3 py-2 text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:border-accent/50"
                    placeholder="例如：电机转向与桨叶安装判断"
                  />
                </div>

                <div>
                  <label
                    htmlFor="workshop-scenario"
                    className="text-[11px] text-slate-400"
                  >
                    场景说明（可选）
                  </label>
                  <textarea
                    id="workshop-scenario"
                    value={selected.scenario}
                    onChange={(event) => update({ scenario: event.target.value })}
                    rows={2}
                    className="mt-1 w-full rounded-lg border border-line bg-slate-950/60 px-3 py-2 text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:border-accent/50"
                    placeholder="描述出现问题的场景，例如：四轴装机后首次解锁自转。"
                  />
                </div>

                <div>
                  <label
                    htmlFor="workshop-question"
                    className="text-[11px] text-slate-400"
                  >
                    题干
                  </label>
                  <textarea
                    id="workshop-question"
                    value={selected.question}
                    onChange={(event) => update({ question: event.target.value })}
                    rows={3}
                    className="mt-1 w-full rounded-lg border border-line bg-slate-950/60 px-3 py-2 text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:border-accent/50"
                    placeholder="把要考察的判断点写成一道单选题。"
                  />
                </div>

                <div>
                  <label
                    htmlFor="workshop-node"
                    className="text-[11px] text-slate-400"
                  >
                    关联知识点（可选）
                  </label>
                  <select
                    id="workshop-node"
                    value={selected.nodeKey ?? ''}
                    onChange={(event) => update({ nodeKey: event.target.value || null })}
                    className="mt-1 w-full rounded-lg border border-line bg-slate-950/60 px-3 py-2 text-xs text-slate-200 outline-none focus:border-accent/50"
                  >
                    <option value="">不关联知识点</option>
                    {courseNodes.map((node) => (
                      <option key={node.nodeKey} value={node.nodeKey}>
                        {node.title}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[10px] text-slate-500">
                    绑定后可在预览里跳到知识库，便于把自制题和课程内容对齐。
                  </p>
                </div>

                <fieldset>
                  <legend className="text-[11px] text-slate-400">
                    选项与正确答案
                  </legend>
                  <div className="mt-2 space-y-2">
                    {selected.options.map((option, index) => (
                      <div key={OPTION_LABELS[index]} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="workshop-correct"
                          aria-label={`设为正确答案：选项 ${OPTION_LABELS[index]}`}
                          checked={selected.correctIndex === index}
                          onChange={() => update({ correctIndex: index })}
                          className="h-3.5 w-3.5 shrink-0 accent-emerald-400"
                        />
                        <span className="w-4 shrink-0 font-mono text-[11px] text-slate-500">
                          {OPTION_LABELS[index]}
                        </span>
                        <input
                          aria-label={`选项 ${OPTION_LABELS[index]}`}
                          value={option}
                          onChange={(event) => updateOption(index, event.target.value)}
                          className="w-full rounded-lg border border-line bg-slate-950/60 px-3 py-1.5 text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:border-accent/50"
                          placeholder={`选项 ${OPTION_LABELS[index]}`}
                        />
                      </div>
                    ))}
                  </div>
                  <p className="mt-1.5 text-[10px] text-slate-500">
                    左侧圆点用于设置正确答案。
                  </p>
                </fieldset>

                <div>
                  <label
                    htmlFor="workshop-explanation"
                    className="text-[11px] text-slate-400"
                  >
                    答案解析（可选）
                  </label>
                  <textarea
                    id="workshop-explanation"
                    value={selected.explanation}
                    onChange={(event) => update({ explanation: event.target.value })}
                    rows={2}
                    className="mt-1 w-full rounded-lg border border-line bg-slate-950/60 px-3 py-2 text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:border-accent/50"
                    placeholder="解释为什么选这个答案，以及常见误区。"
                  />
                </div>
              </div>

              {errors.length > 0 && (
                <div className="mt-4 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2.5">
                  <p className="text-[11px] font-medium text-amber-300">待补充项</p>
                  <ul className="mt-1 space-y-0.5">
                    {errors.map((error) => (
                      <li key={error} className="text-[10px] leading-4 text-amber-200/80">
                        · {error}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={save}
                  className="flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-xs text-accent transition-colors hover:bg-accent/20"
                >
                  <Save size={12} />
                  保存草稿
                </button>
                <button
                  type="button"
                  onClick={togglePreview}
                  disabled={errors.length > 0}
                  className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs text-slate-300 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Eye size={12} />
                  {previewOpen ? '收起预览' : '预览答题'}
                </button>
                <button
                  type="button"
                  onClick={remove}
                  className="ml-auto flex items-center gap-2 rounded-lg border border-rose-500/30 px-3 py-2 text-xs text-rose-300 transition-colors hover:bg-rose-500/10"
                >
                  <Trash2 size={12} />
                  删除草稿
                </button>
                {errors.length > 0 && (
                  <span className="text-[10px] text-slate-500">
                    补全后才能预览
                  </span>
                )}
              </div>

              {previewOpen && errors.length === 0 && (
                <div className="mt-4 rounded-lg border border-line bg-slate-900/30 px-4 py-3">
                  <p className="text-[10px] uppercase tracking-wider text-slate-500">
                    预览答题 · 本地草稿
                  </p>
                  {selected.scenario.trim() && (
                    <p className="mt-2 text-[11px] leading-5 text-slate-400">
                      场景：{selected.scenario}
                    </p>
                  )}
                  {linkedNode && (
                    <button
                      type="button"
                      onClick={openLinkedNode}
                      className="mt-2 flex items-center gap-1.5 rounded-md border border-accent/30 bg-accent/5 px-2 py-1 text-[10px] text-accent/90 transition-colors hover:border-accent/60 hover:bg-accent/10"
                    >
                      <BookOpen size={11} />
                      关联知识点：{linkedNode.title}
                    </button>
                  )}
                  <p className="mt-1 text-xs leading-5 text-slate-200">
                    {selected.question}
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {selected.options.map((option, index) => {
                      const answered = previewAnswer !== null;
                      const chosen = previewAnswer === index;
                      const correct = selected.correctIndex === index;
                      const tone = !answered
                        ? 'border-line bg-slate-950/40 text-slate-300 hover:border-slate-600'
                        : chosen && correct
                          ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                          : chosen
                            ? 'border-rose-500/50 bg-rose-500/10 text-rose-300'
                            : correct
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'border-line bg-slate-950/40 text-slate-500';
                      return (
                        <button
                          key={OPTION_LABELS[index]}
                          type="button"
                          aria-label={`预览选项：${OPTION_LABELS[index]}`}
                          onClick={() => setPreviewAnswer(index)}
                          disabled={answered}
                          className={`block w-full rounded-lg border px-3 py-2 text-left text-[11px] transition-colors disabled:cursor-default ${tone}`}
                        >
                          <span className="mr-2 font-mono">
                            {OPTION_LABELS[index]}.
                          </span>
                          {option}
                        </button>
                      );
                    })}
                  </div>
                  {previewAnswer !== null && (
                    <div className="mt-2 text-[11px] leading-5">
                      <p
                        className={
                          previewAnswer === selected.correctIndex
                            ? 'text-emerald-300'
                            : 'text-rose-300'
                        }
                      >
                        {previewAnswer === selected.correctIndex
                          ? '回答正确'
                          : `回答错误，正确答案是 ${OPTION_LABELS[selected.correctIndex]}`}
                      </p>
                      {selected.explanation.trim() && (
                        <p className="mt-1 text-slate-400">
                          解析：{selected.explanation}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => setPreviewAnswer(null)}
                        className="mt-2 rounded-lg border border-line px-2.5 py-1 text-[10px] text-slate-300 transition-colors hover:border-slate-600"
                      >
                        重做预览
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
