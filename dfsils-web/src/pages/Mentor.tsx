import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Loader2,
  Send,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  askMentorStream,
  fetchMentorInfo,
  type MentorAnswer,
  type MentorInfo,
} from '../api/mentor';
import { useAppStore } from '../store/useAppStore';

/** 流式作答中的问答卡片：pending 表示仍在输出，degraded 表示模型中途降级 */
type MentorEntry = MentorAnswer & {
  id: number;
  pending?: boolean;
  degraded?: boolean;
  failed?: boolean;
};

/** 排查线索分组：与知识库抽屉保持同一套文案与配色 */
const TROUBLE_GROUPS = [
  { key: 'symptoms', label: '现象', tone: 'border-rose-500/30 bg-rose-500/10 text-rose-300' },
  { key: 'causes', label: '原因', tone: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
  { key: 'actions', label: '处置', tone: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
] as const;

/**
 * AI 导师（设计文档 4.5 / 进阶模块）
 * 所有问题先走本地知识库检索；配置了大模型才由模型基于片段作答，
 * 否则只展示知识库原文摘录，并在依据不足时明确提示。
 */
export default function Mentor() {
  const userId = useAppStore((s) => s.userId);
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const mentorPrefill = useAppStore((s) => s.mentorPrefill);
  const clearMentorPrefill = useAppStore((s) => s.clearMentorPrefill);
  const navigate = useNavigate();

  const [info, setInfo] = useState<MentorInfo | null>(null);
  const [question, setQuestion] = useState('');
  const [answers, setAnswers] = useState<MentorEntry[]>([]);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextAnswerId = useRef(0);
  const questionRef = useRef<HTMLTextAreaElement>(null);

  // 教程中心带来的问题：填入输入框后立即清空，避免下次打开时被重复覆盖
  useEffect(() => {
    if (!mentorPrefill) return;
    setQuestion(mentorPrefill);
    clearMentorPrefill();
    // 悬浮窗可能刚从最小化恢复，等一帧再聚焦
    window.setTimeout(() => questionRef.current?.focus(), 0);
  }, [mentorPrefill, clearMentorPrefill]);

  useEffect(() => {
    let alive = true;
    fetchMentorInfo()
      .then((data) => {
        if (alive) setInfo(data);
      })
      .catch((reason: unknown) => {
        console.warn('导师信息加载失败', reason);
        if (alive) setError('导师信息加载失败，请确认后端已启动。');
      });
    return () => {
      alive = false;
    };
  }, []);

  const trimmed = question.trim();
  const llmEnabled = info?.llmEnabled ?? false;

  const submit = async () => {
    if (trimmed.length < 2 || asking) return;
    setError(null);
    setAsking(true);
    setQuestion('');

    // 先插入占位卡片，随流式 delta 增量追加，避免整段答案一次性跳出来
    const askedQuestion = trimmed;
    nextAnswerId.current += 1;
    const id = nextAnswerId.current;
    setAnswers((prev) => [
      {
        id,
        question: askedQuestion,
        answer: '',
        mode: 'retrieval',
        citations: [],
        lowEvidence: false,
        suggestions: [],
        llmEnabled,
        pending: true,
      },
      ...prev,
    ]);

    const patch = (updater: (entry: MentorEntry) => MentorEntry) => {
      setAnswers((prev) =>
        prev.map((entry) => (entry.id === id ? updater(entry) : entry)),
      );
    };

    try {
      const final = await askMentorStream(askedQuestion, userId, {
        onMeta: (meta) => {
          setInfo((prev) =>
            prev ? { ...prev, suggestions: meta.suggestions } : prev,
          );
          patch((entry) => ({
            ...entry,
            mode: meta.mode,
            citations: meta.citations,
            lowEvidence: meta.lowEvidence,
            suggestions: meta.suggestions,
            llmEnabled: meta.llmEnabled,
            troubleshooting: meta.troubleshooting,
          }));
        },
        onDelta: (text) => {
          patch((entry) => ({ ...entry, answer: entry.answer + text }));
        },
        onDone: (answer) => {
          patch(() => ({ ...answer, id, pending: false }));
          setInfo((prev) =>
            prev ? { ...prev, suggestions: answer.suggestions } : prev,
          );
        },
      });

      if (!final) {
        setError('导师暂时无法作答，请确认后端已启动。');
        patch((entry) => ({ ...entry, pending: false, failed: true }));
      }
    } catch (reason) {
      console.warn('导师提问失败', reason);
      setError('导师暂时无法作答，请确认后端已启动。');
      // 保留已流出的半截内容，并标记中断；问题放回输入框方便重试
      patch((entry) => ({ ...entry, pending: false, failed: true }));
      setQuestion((prev) => prev || askedQuestion);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-slate-500">先检索知识库，再决定是否交给大模型</p>
        <span
          className={[
            'flex items-center gap-1 rounded border px-2 py-1 text-[10px]',
            llmEnabled
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
              : 'border-line bg-slate-900/40 text-slate-400',
          ].join(' ')}
        >
          <Sparkles size={11} />
          {llmEnabled ? '大模型已接入' : '本地检索模式'}
        </span>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-300">
          {error}
        </p>
      )}

      <section className="rounded-xl border border-line bg-panel/70 p-5">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label htmlFor="mentor-question" className="text-xs font-medium text-slate-200">
            向导师提问
          </label>
          <textarea
            id="mentor-question"
            ref={questionRef}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            rows={3}
            maxLength={300}
            placeholder="例如：串口 UART 接线为什么必须交叉？"
            className="mt-2 w-full resize-none rounded-lg border border-line bg-slate-900/40 px-3 py-2 text-[13px] leading-6 text-slate-200 placeholder:text-slate-600 focus:border-accent/50 focus:outline-none"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-slate-500">
              未接大模型时只返回知识库原文摘录，不会编造结论
            </p>
            <button
              type="submit"
              disabled={trimmed.length < 2 || asking}
              className="flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-xs text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {asking ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
              提问
            </button>
          </div>
        </form>

        {info && info.suggestions.length > 0 && (
          <div className="mt-4 border-t border-line pt-3">
            <p className="text-[11px] text-slate-500">可以试试：</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {info.suggestions.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setQuestion(item)}
                  className="rounded-full border border-line bg-slate-900/30 px-3 py-1 text-[11px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="mt-5 space-y-4">
        {answers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-10 text-center">
            <p className="text-sm text-slate-400">还没有提问记录</p>
            <p className="mx-auto mt-2 max-w-md text-[11px] leading-5 text-slate-500">
              导师会先从已发布知识点里检索片段，再给出答案与来源。
              排查类问题建议带上具体现象，例如“串口能打开但收不到心跳”。
            </p>
          </div>
        ) : (
          answers.map((entry) => (
            <article
              key={entry.id}
              className="rounded-xl border border-line bg-panel/70 p-5"
            >
              <p className="text-[10px] uppercase tracking-wider text-slate-500">你的问题</p>
              <p className="mt-1 text-[13px] text-slate-100">{entry.question}</p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span
                  className={[
                    'rounded border px-2 py-0.5 text-[10px]',
                    entry.mode === 'llm'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                      : 'border-line bg-slate-900/40 text-slate-400',
                  ].join(' ')}
                >
                  {entry.mode === 'llm' ? '模型作答（基于知识库片段）' : '知识库原文摘录'}
                </span>
                {entry.lowEvidence && (
                  <span className="flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
                    <AlertTriangle size={10} />
                    依据不足
                  </span>
                )}
                {entry.pending && (
                  <span className="flex items-center gap-1 rounded border border-line bg-slate-900/40 px-2 py-0.5 text-[10px] text-slate-400">
                    <Loader2 size={10} className="animate-spin" />
                    {entry.answer ? '正在输出' : '正在检索'}
                  </span>
                )}
                {entry.degraded && !entry.pending && (
                  <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
                    模型已降级
                  </span>
                )}
              </div>

              {entry.lowEvidence && (
                <p className="mt-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[11px] leading-5 text-amber-200/80">
                  知识库里没有足够匹配的已发布内容，以下回答仅供参考，建议补充相关知识点后再提问。
                </p>
              )}

              {entry.failed && (
                <p className="mt-2 rounded-lg border border-rose-500/20 bg-rose-500/5 px-3 py-2 text-[11px] leading-5 text-rose-200/80">
                  回答中断，已保留上面的部分内容，可以重新提问。
                </p>
              )}

              <p className="mt-3 whitespace-pre-wrap text-[13px] leading-6 text-slate-200">
                {entry.answer || (entry.pending ? '正在检索知识库…' : '')}
              </p>

              {entry.citations.length > 0 && (
                <div className="mt-4 border-t border-line pt-3">
                  <p className="flex items-center gap-1 text-[11px] text-slate-500">
                    <BookOpen size={11} />
                    引用来源（{entry.citations.length}）
                  </p>
                  <ul className="mt-2 space-y-2">
                    {entry.citations.map((citation, index) => (
                      <li
                        key={citation.nodeId}
                        className="rounded-lg border border-line bg-slate-900/30 px-3 py-2"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <p className="text-[12px] text-slate-200">
                            <span className="mr-1 font-mono text-[10px] text-accent">
                              [{index + 1}]
                            </span>
                            {citation.title}
                          </p>
                          <span className="shrink-0 font-mono text-[10px] text-slate-500">
                            {citation.score.toFixed(2)}
                          </span>
                        </div>
                        {(citation.section || citation.offsetStart !== undefined) && (
                          <p className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-slate-600">
                            {citation.section && <span>§ {citation.section}</span>}
                            {citation.offsetStart !== undefined &&
                              citation.offsetEnd !== undefined && (
                                <span className="font-mono">
                                  字符 {citation.offsetStart}–{citation.offsetEnd}
                                </span>
                              )}
                          </p>
                        )}
                        <p className="mt-1 text-[11px] leading-5 text-slate-400">
                          {citation.snippet}
                        </p>
                        {citation.sourceUrl && (
                          <a
                            href={citation.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-block text-[10px] text-accent/80 hover:text-accent"
                          >
                            查看原文
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {entry.troubleshooting && (
                <div className="mt-4 border-t border-line pt-3">
                  <p className="flex items-center gap-1 text-[11px] text-slate-500">
                    <Wrench size={11} />
                    排查线索
                    <span className="text-[10px] text-slate-600">
                      （点开后可在知识库继续沿链路查看）
                    </span>
                  </p>
                  <div className="mt-2 space-y-2">
                    {TROUBLE_GROUPS.map((group) => {
                      const nodes = entry.troubleshooting?.[group.key] ?? [];
                      if (nodes.length === 0) return null;
                      return (
                        <div key={group.key}>
                          <span
                            className={`inline-block rounded border px-1.5 py-0.5 text-[10px] ${group.tone}`}
                          >
                            {group.label}
                          </span>
                          <div className="mt-1.5 space-y-1.5">
                            {nodes.map((node) => (
                              <button
                                key={node.id}
                                type="button"
                                onClick={() => {
                                  setActivePartId(node.id);
                                  navigate('/knowledge');
                                }}
                                className="group/chain flex w-full items-center gap-2 rounded-lg border border-line bg-slate-900/40 px-3 py-2 text-left transition-colors hover:border-accent/40 hover:bg-slate-900"
                              >
                                <ArrowRight
                                  size={11}
                                  className="shrink-0 text-slate-600 group-hover/chain:text-accent"
                                />
                                <span className="min-w-0 flex-1 truncate text-[12px] text-slate-200 group-hover/chain:text-accent">
                                  {node.title}
                                </span>
                                {node.hops > 1 && (
                                  <span className="shrink-0 rounded border border-line px-1 py-0.5 text-[9px] text-slate-500">
                                    间接
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </article>
          ))
        )}
      </section>
    </div>
  );
}
