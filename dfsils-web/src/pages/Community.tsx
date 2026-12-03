import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Flag,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Swords,
  ThumbsUp,
  Trash2,
  Trophy,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ensureAuth, type AuthUser } from '../api/auth';
import {
  CATEGORY_LABELS,
  COMMUNITY_CATEGORIES,
  REPORT_REASONS,
  REPORT_REASON_LABELS,
  STATUS_LABELS,
  createEntry,
  fetchEntries,
  fetchLeaderboard,
  fetchMyEntries,
  fetchReports,
  fetchReviewQueue,
  likeEntry,
  playEntry,
  reportEntry,
  resolveReport,
  reviewEntry,
  withdrawEntry,
  type AdminEntry,
  type CommunityEntry,
  type CommunityReport,
  type CreateEntryInput,
  type LeaderboardRow,
  type PlayResult,
} from '../api/community';
import { createRoom } from '../api/rooms';
import { ROUTES, isCourseNode } from '../data/routes';
import { useAppStore } from '../store/useAppStore';

/**
 * 社区广场：公开浏览 + 令牌后发布/作答/点赞/举报 + 管理员审核。
 * 列表与排行榜不带令牌，令牌失效时仍能浏览；写操作失败直接把后端 detail 展示出来。
 */

type TabKey = 'square' | 'mine' | 'publish' | 'leaderboard' | 'review';

const TABS: { key: TabKey; label: string; icon: typeof Users }[] = [
  { key: 'square', label: '题目广场', icon: Users },
  { key: 'mine', label: '我的发布', icon: ClipboardList },
  { key: 'publish', label: '发布题目', icon: Send },
  { key: 'leaderboard', label: '排行榜', icon: Trophy },
];

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : '请求失败，请稍后再试';

const formatDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
};

const statusTone = (status: string): string => {
  if (status === 'PUBLISHED') return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400';
  if (status === 'PENDING') return 'border-amber-500/30 bg-amber-500/10 text-amber-300';
  if (status === 'REJECTED') return 'border-rose-500/30 bg-rose-500/10 text-rose-300';
  return 'border-slate-500/30 bg-slate-500/10 text-slate-400';
};

function DifficultyDots({ value }: { value: number }) {
  return (
    <span className="font-mono text-[11px] text-amber-300" aria-label={`难度 ${value}`}>
      {'●'.repeat(value)}
      <span className="text-slate-600">{'●'.repeat(Math.max(0, 5 - value))}</span>
    </span>
  );
}

function EntryMeta({ entry }: { entry: CommunityEntry }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
      <span>{CATEGORY_LABELS[entry.category] ?? entry.category}</span>
      <DifficultyDots value={entry.difficulty} />
      <span>{entry.authorName}</span>
      <span className="font-mono">
        {entry.correctCount}/{entry.playCount} 正确
      </span>
      <span className="font-mono">♥ {entry.likeCount}</span>
      <span>{formatDate(entry.createdAt)}</span>
    </div>
  );
}

/** 首屏加载占位：避免筛选切换时出现空白跳动 */
function ListSkeleton() {
  return (
    <div className="space-y-2" aria-hidden>
      {[0, 1, 2, 3].map((item) => (
        <div
          key={item}
          className="rounded-xl border border-line bg-panel/60 px-4 py-3"
        >
          <div className="h-3.5 w-2/3 animate-pulse rounded bg-slate-800" />
          <div className="mt-2.5 h-2.5 w-1/2 animate-pulse rounded bg-slate-800/70" />
        </div>
      ))}
    </div>
  );
}

/* ---------------- 发布表单 ---------------- */

function PublishForm({ onPublished }: { onPublished: (entry: CommunityEntry) => void }) {
  const knowledgeNodes = useAppStore((s) => s.knowledgeNodes);
  const courseNodes = useMemo(
    () => knowledgeNodes.filter((node) => node.nodeKey && isCourseNode(node)),
    [knowledgeNodes],
  );
  const [title, setTitle] = useState('');
  const [nodeKey, setNodeKey] = useState('');
  const [category, setCategory] = useState('GENERAL');
  const [difficulty, setDifficulty] = useState(2);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '', '', '']);
  const [answerIndex, setAnswerIndex] = useState(0);
  const [explanation, setExplanation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const updateOption = (index: number, value: string) => {
    setOptions((prev) => prev.map((option, i) => (i === index ? value : option)));
  };

  const removeOption = (index: number) => {
    setOptions((prev) => {
      const next = prev.filter((_, i) => i !== index);
      setAnswerIndex((current) => (current >= next.length ? Math.max(0, next.length - 1) : current));
      return next;
    });
  };

  const validate = (): string | null => {
    if (title.trim().length < 4) return '标题至少 4 个字符';
    if (question.trim().length < 4) return '题干至少 4 个字符';
    const cleaned = options.map((option) => option.trim());
    if (cleaned.some((option) => !option)) return '每个选项都需要填写';
    if (new Set(cleaned).size !== cleaned.length) return '选项内容不能重复';
    if (answerIndex >= cleaned.length) return '请选择正确答案';
    return null;
  };

  const submit = async () => {
    const invalid = validate();
    if (invalid) {
      setError(invalid);
      return;
    }
    const input: CreateEntryInput = {
      title,
      category,
      nodeKey: nodeKey || null,
      difficulty,
      question,
      options,
      answerIndex,
      explanation,
    };
    setSubmitting(true);
    setError(null);
    try {
      const entry = await createEntry(input);
      setTitle('');
      setNodeKey('');
      setQuestion('');
      setOptions(['', '', '', '']);
      setAnswerIndex(0);
      setExplanation('');
      onPublished(entry);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-xl border border-line bg-panel/70 p-5">
      <h3 className="text-sm font-medium text-slate-100">提交一道题</h3>
      <p className="mt-1 text-[11px] text-slate-500">
        提交后进入待审核队列，管理员通过后才会出现在广场。编辑过的题目会重新进入待审核。
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className="text-[11px] text-slate-400">标题（4-120 字）</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            placeholder="例如：PX4 中 EKF2 的作用是什么？"
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          />
        </label>
        <label className="sm:col-span-2">
          <span className="text-[11px] text-slate-400">关联知识点（可选）</span>
          <select
            value={nodeKey}
            onChange={(event) => {
              const key = event.target.value;
              setNodeKey(key);
              const node = courseNodes.find((item) => item.nodeKey === key);
              if (node) {
                // 选中知识点后自动带出分类与难度，保持社区题与课程口径一致
                setCategory(node.category);
                setDifficulty(node.difficulty ?? 2);
              }
            }}
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          >
            <option value="">不关联知识点</option>
            {courseNodes.map((node) => (
              <option key={node.nodeKey} value={node.nodeKey}>
                {node.title}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-[10px] text-slate-500">
            绑定后，作答者可直接跳到知识库查看对应讲解。
          </span>
        </label>
        <label>
          <span className="text-[11px] text-slate-400">分类</span>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          >
            {COMMUNITY_CATEGORIES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="text-[11px] text-slate-400">难度</span>
          <select
            value={difficulty}
            onChange={(event) => setDifficulty(Number(event.target.value))}
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          >
            {[1, 2, 3, 4, 5].map((value) => (
              <option key={value} value={value}>
                {'●'.repeat(value)} 难度 {value}
              </option>
            ))}
          </select>
        </label>
        <label className="sm:col-span-2">
          <span className="text-[11px] text-slate-400">题干（4-500 字）</span>
          <textarea
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            maxLength={500}
            rows={3}
            placeholder="描述场景并给出一个问题"
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          />
        </label>
      </div>

      <div className="mt-4">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-slate-400">选项（2-6 个，勾选正确答案）</span>
          <button
            type="button"
            onClick={() => setOptions((prev) => (prev.length >= 6 ? prev : [...prev, '']))}
            disabled={options.length >= 6}
            className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus size={12} />
            增加选项
          </button>
        </div>
        <div className="mt-2 space-y-2">
          {options.map((option, index) => (
            <div key={index} className="flex items-center gap-2">
              <input
                type="radio"
                name="community-answer"
                checked={answerIndex === index}
                onChange={() => setAnswerIndex(index)}
                aria-label={`设为正确答案 ${OPTION_LETTERS[index]}`}
                className="h-4 w-4 accent-cyan-500"
              />
              <span className="w-4 font-mono text-[11px] text-slate-500">{OPTION_LETTERS[index]}</span>
              <input
                value={option}
                onChange={(event) => updateOption(index, event.target.value)}
                maxLength={120}
                placeholder={`选项 ${OPTION_LETTERS[index]}`}
                className="min-w-0 flex-1 rounded-lg border border-line bg-slate-900/60 px-3 py-1.5 text-sm text-slate-200 outline-none focus:border-accent/60"
              />
              <button
                type="button"
                onClick={() => removeOption(index)}
                disabled={options.length <= 2}
                aria-label={`删除选项 ${OPTION_LETTERS[index]}`}
                className="rounded-md p-1 text-slate-500 transition-colors hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      </div>

      <label className="mt-4 block">
        <span className="text-[11px] text-slate-400">解析（可选，≤500 字，仅答完后展示）</span>
        <textarea
          value={explanation}
          onChange={(event) => setExplanation(event.target.value)}
          maxLength={500}
          rows={2}
          placeholder="解释为什么选这个答案"
          className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
        />
      </label>

      {error && (
        <p className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
          <AlertTriangle size={13} />
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={submit}
        disabled={submitting}
        className="mt-4 flex items-center gap-2 rounded-lg bg-accent/15 px-4 py-2 text-sm text-accent transition-colors hover:bg-accent/25 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {submitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
        {submitting ? '提交中…' : '提交审核'}
      </button>
    </section>
  );
}

/* ---------------- 管理员审核卡片 ---------------- */

function ReviewCard({ entry, onReviewed }: { entry: AdminEntry; onReviewed: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (action: 'approve' | 'reject') => {
    setBusy(true);
    setError(null);
    try {
      await reviewEntry(entry.id, action, note);
      onReviewed();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="rounded-lg border border-line bg-slate-900/40 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[13px] text-slate-200">{entry.title}</p>
          <EntryMeta entry={entry} />
        </div>
        <button
          type="button"
          onClick={() => void act('reject')}
          disabled={busy}
          className="shrink-0 rounded-md border border-rose-500/30 px-2 py-1 text-[11px] text-rose-300 transition-colors hover:bg-rose-500/10 disabled:opacity-40"
        >
          驳回
        </button>
      </div>
      <p className="mt-2 text-xs leading-6 text-slate-300">{entry.question}</p>
      <div className="mt-2 space-y-1">
        {entry.options.map((option, index) => (
          <p
            key={`${entry.id}-${index}`}
            className={`rounded px-2 py-1 text-[11px] ${
              index === entry.answerIndex ? 'bg-emerald-500/10 text-emerald-300' : 'text-slate-500'
            }`}
          >
            {OPTION_LETTERS[index]} {option}
          </p>
        ))}
      </div>
      {entry.explanation && (
        <p className="mt-2 text-[11px] leading-5 text-slate-400">解析：{entry.explanation}</p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={200}
          placeholder="审核意见（可选）"
          className="min-w-0 flex-1 rounded-md border border-line bg-slate-900/60 px-2 py-1 text-[11px] text-slate-200 outline-none focus:border-accent/60"
        />
        <button
          type="button"
          onClick={() => void act('approve')}
          disabled={busy}
          className="flex items-center gap-1 rounded-md border border-emerald-500/30 px-2 py-1 text-[11px] text-emerald-300 transition-colors hover:bg-emerald-500/10 disabled:opacity-40"
        >
          <CheckCircle2 size={12} />
          通过
        </button>
      </div>
      {error && <p className="mt-2 text-[11px] text-rose-300">{error}</p>}
    </li>
  );
}

/* ---------------- 页面主体 ---------------- */

export default function Community() {
  const navigate = useNavigate();
  const userId = useAppStore((s) => s.userId);
  const knowledgeNodes = useAppStore((s) => s.knowledgeNodes);
  const setActivePartId = useAppStore((s) => s.setActivePartId);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('square');
  const [notice, setNotice] = useState<string | null>(null);

  const [entries, setEntries] = useState<CommunityEntry[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [listVersion, setListVersion] = useState(0);
  const [category, setCategory] = useState('');
  const [difficulty, setDifficulty] = useState(0);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [playResult, setPlayResult] = useState<PlayResult | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playError, setPlayError] = useState<string | null>(null);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [likeBusy, setLikeBusy] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0].value);
  const [reportDetail, setReportDetail] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportDone, setReportDone] = useState(false);

  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [includeBuiltin, setIncludeBuiltin] = useState(true);
  const [questionCount, setQuestionCount] = useState(5);
  const [secondsPerQuestion, setSecondsPerQuestion] = useState(20);
  const [roomBusy, setRoomBusy] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);

  const [myEntries, setMyEntries] = useState<CommunityEntry[]>([]);
  const [myStatus, setMyStatus] = useState('');
  const [myLoading, setMyLoading] = useState(false);
  const [myError, setMyError] = useState<string | null>(null);
  const [mineVersion, setMineVersion] = useState(0);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);

  const [reviewQueue, setReviewQueue] = useState<AdminEntry[]>([]);
  const [reports, setReports] = useState<CommunityReport[]>([]);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewVersion, setReviewVersion] = useState(0);

  const isAdmin = authUser?.role === 'ADMIN';
  const detailRef = useRef<HTMLElement | null>(null);
  const selectedEntry = useMemo(
    () => entries.find((entry) => entry.id === selectedId) ?? null,
    [entries, selectedId],
  );
  const linkedNode = selectedEntry?.nodeKey
    ? knowledgeNodes.find((node) => node.nodeKey === selectedEntry.nodeKey)
    : undefined;

  // 社区题绑定知识点时，作答后可直接进入对应路线关卡
  const openLinkedNode = () => {
    if (!linkedNode) return;
    const route = ROUTES.find((item) => item.category === linkedNode.category);
    if (!route) return;
    setSelectedId(null);
    setActivePartId(linkedNode.id);
    navigate(`/route/${route.id}`);
  };

  // 令牌：等待学习者账号就绪后再认领，失败不影响公开浏览
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    ensureAuth()
      .then((session) => {
        if (alive) {
          setAuthUser(session.user);
          setAuthError(null);
        }
      })
      .catch((error: unknown) => {
        if (alive) setAuthError(errorMessage(error));
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  // 广场列表
  useEffect(() => {
    if (tab !== 'square') return;
    let alive = true;
    setListLoading(true);
    setListError(null);
    fetchEntries({
      category: category || undefined,
      difficulty: difficulty || undefined,
      limit: 50,
    })
      .then((list) => {
        if (alive) setEntries(list);
      })
      .catch((error: unknown) => {
        if (alive) setListError(errorMessage(error));
      })
      .finally(() => {
        if (alive) setListLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tab, category, difficulty, listVersion]);

  // 我的发布
  useEffect(() => {
    if (tab !== 'mine' || !userId) return;
    let alive = true;
    setMyLoading(true);
    setMyError(null);
    fetchMyEntries(myStatus || undefined)
      .then((list) => {
        if (alive) setMyEntries(list);
      })
      .catch((error: unknown) => {
        if (alive) setMyError(errorMessage(error));
      })
      .finally(() => {
        if (alive) setMyLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tab, myStatus, mineVersion, userId]);

  // 排行榜
  useEffect(() => {
    if (tab !== 'leaderboard') return;
    let alive = true;
    setLbLoading(true);
    setLbError(null);
    fetchLeaderboard(20)
      .then((rows) => {
        if (alive) setLeaderboard(rows);
      })
      .catch((error: unknown) => {
        if (alive) setLbError(errorMessage(error));
      })
      .finally(() => {
        if (alive) setLbLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tab]);

  // 管理员审核
  useEffect(() => {
    if (tab !== 'review' || !isAdmin) return;
    let alive = true;
    setReviewLoading(true);
    setReviewError(null);
    Promise.all([fetchReviewQueue(), fetchReports()])
      .then(([queue, reportList]) => {
        if (!alive) return;
        setReviewQueue(queue);
        setReports(reportList);
      })
      .catch((error: unknown) => {
        if (alive) setReviewError(errorMessage(error));
      })
      .finally(() => {
        if (alive) setReviewLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tab, isAdmin, reviewVersion]);

  const selectEntry = (entry: CommunityEntry) => {
    setSelectedId(entry.id);
    setPlayResult(null);
    setPlayError(null);
    setReportOpen(false);
    setReportDone(false);
    setReportDetail('');
    setReportError(null);
    // 窄屏下详情会移到列表上方，选中后滚回详情，避免用户停留在列表深处
    const narrow =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 1279px)').matches;
    if (narrow) {
      window.requestAnimationFrame(() =>
        detailRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }),
      );
    }
  };

  const answer = async (index: number) => {
    if (!selectedEntry || playResult || playing) return;
    setPlaying(true);
    setPlayError(null);
    try {
      const result = await playEntry(selectedEntry.id, index);
      setPlayResult(result);
      if (result.xpAwarded > 0) setNotice(`答对 +${result.xpAwarded} XP`);
      setEntries((prev) =>
        prev.map((entry) =>
          entry.id === result.entryId
            ? {
                ...entry,
                playCount: result.playCount,
                correctCount: entry.correctCount + (result.correct ? 1 : 0),
              }
            : entry,
        ),
      );
    } catch (error) {
      setPlayError(errorMessage(error));
    } finally {
      setPlaying(false);
    }
  };

  const toggleLike = async () => {
    if (!selectedEntry) return;
    setLikeBusy(true);
    try {
      const result = await likeEntry(selectedEntry.id);
      setLikedIds((prev) => {
        const next = new Set(prev);
        if (result.liked) next.add(result.entryId);
        else next.delete(result.entryId);
        return next;
      });
      setEntries((prev) =>
        prev.map((entry) =>
          entry.id === result.entryId ? { ...entry, likeCount: result.likeCount } : entry,
        ),
      );
    } catch (error) {
      setPlayError(errorMessage(error));
    } finally {
      setLikeBusy(false);
    }
  };

  const submitReport = async () => {
    if (!selectedEntry) return;
    setReportBusy(true);
    setReportError(null);
    try {
      await reportEntry(selectedEntry.id, reportReason, reportDetail);
      setReportDone(true);
      setReportOpen(false);
    } catch (error) {
      setReportError(errorMessage(error));
    } finally {
      setReportBusy(false);
    }
  };

  const togglePick = (entryId: string) => {
    setPickedIds((prev) => {
      if (prev.includes(entryId)) return prev.filter((id) => id !== entryId);
      if (prev.length >= 10) return prev;
      return [...prev, entryId];
    });
  };

  const buildRoom = async () => {
    setRoomBusy(true);
    setRoomError(null);
    try {
      const room = await createRoom({
        entryIds: pickedIds,
        includeBuiltin,
        questionCount,
        secondsPerQuestion,
      });
      navigate(`/rooms/${room.id}`);
    } catch (error) {
      setRoomError(errorMessage(error));
    } finally {
      setRoomBusy(false);
    }
  };

  const removeMine = async (entryId: string) => {
    try {
      await withdrawEntry(entryId);
      setRemovingId(null);
      setMineVersion((value) => value + 1);
      setNotice('已下架该题');
    } catch (error) {
      setRemovingId(null);
      setMyError(errorMessage(error));
    }
  };

  const resolve = async (reportId: string, action: 'dismiss' | 'remove') => {
    try {
      await resolveReport(reportId, action);
      setReviewVersion((value) => value + 1);
    } catch (error) {
      setReviewError(errorMessage(error));
    }
  };

  const tabs = isAdmin ? [...TABS, { key: 'review' as TabKey, label: '审核台', icon: ShieldCheck }] : TABS;

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
          <Users size={17} />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">社区广场</h2>
          <p className="text-xs text-slate-500">
            学员出题、互动作答与实时对战 · 题目经审核后公开，答对首题 +10 XP
          </p>
        </div>
      </div>

      {authError && (
        <p className="mb-4 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <AlertTriangle size={13} />
          当前设备未取得访问令牌：{authError}。公开内容仍可浏览，发布、作答与建房需要令牌。
        </p>
      )}

      {notice && (
        <p className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
          <span className="flex items-center gap-2">
            <CheckCircle2 size={13} />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="关闭提示"
            className="text-emerald-300/70 hover:text-emerald-200"
          >
            <X size={12} />
          </button>
        </p>
      )}

      <div className="mb-5 flex flex-wrap gap-1 rounded-xl border border-line bg-panel/60 p-1.5">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={[
              'flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs transition-colors',
              tab === key
                ? 'bg-accent/15 text-accent'
                : 'text-slate-400 hover:bg-white/5 hover:text-slate-200',
            ].join(' ')}
          >
            <Icon size={13} />
            {label}
          </button>
        ))}
      </div>

      {tab === 'square' && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                aria-label="按分类筛选"
                className="rounded-lg border border-line bg-slate-900/60 px-2 py-1.5 text-xs text-slate-300 outline-none focus:border-accent/60"
              >
                <option value="">全部分类</option>
                {COMMUNITY_CATEGORIES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
              <select
                value={difficulty}
                onChange={(event) => setDifficulty(Number(event.target.value))}
                aria-label="按难度筛选"
                className="rounded-lg border border-line bg-slate-900/60 px-2 py-1.5 text-xs text-slate-300 outline-none focus:border-accent/60"
              >
                <option value={0}>全部难度</option>
                {[1, 2, 3, 4, 5].map((value) => (
                  <option key={value} value={value}>
                    难度 {value}
                  </option>
                ))}
              </select>
              <span aria-live="polite" className="ml-auto text-[11px] text-slate-500">
                {listLoading ? '加载中…' : `${entries.length} 道题`}
              </span>
            </div>

            {listError && (
              <p
                role="alert"
                className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300"
              >
                <span className="flex items-center gap-2">
                  <AlertTriangle size={13} />
                  {listError}
                </span>
                <button
                  type="button"
                  onClick={() => setListVersion((value) => value + 1)}
                  className="flex items-center gap-1 rounded-md border border-rose-400/40 px-2 py-1 text-rose-200 transition-colors hover:bg-rose-500/10"
                >
                  <RefreshCw size={12} />
                  重试
                </button>
              </p>
            )}

            {listLoading && entries.length === 0 ? (
              <ListSkeleton />
            ) : entries.length === 0 ? (
              listError ? null : (
                <p className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center text-xs text-slate-500">
                  还没有已发布的题目。去「发布题目」提交第一道题，审核通过后会出现在这里。
                </p>
              )
            ) : (
              <ul
                aria-busy={listLoading}
                className={
                  listLoading ? 'space-y-2 opacity-60 transition-opacity' : 'space-y-2'
                }
              >
                {entries.map((entry) => (
                  <li key={entry.id}>
                    <div
                      className={[
                        'flex items-start gap-3 rounded-xl border px-4 py-3 transition-colors',
                        selectedId === entry.id
                          ? 'border-accent/50 bg-accent/5'
                          : 'border-line bg-panel/60 hover:border-slate-600',
                      ].join(' ')}
                    >
                      <input
                        type="checkbox"
                        checked={pickedIds.includes(entry.id)}
                        onChange={() => togglePick(entry.id)}
                        aria-label={`选择题目 ${entry.title}`}
                        className="mt-1 h-3.5 w-3.5 accent-cyan-500"
                      />
                      <button
                        type="button"
                        onClick={() => selectEntry(entry)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-sm text-slate-200">{entry.title}</p>
                        <EntryMeta entry={entry} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <section className="mt-5 rounded-xl border border-line bg-panel/70 p-4">
              <div className="flex items-center gap-2">
                <Swords size={15} className="text-accent" />
                <h3 className="text-sm font-medium text-slate-100">用选中题目建房</h3>
                <span className="ml-auto font-mono text-[11px] text-slate-500">
                  {pickedIds.length}/10
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                建房后房主进入房间等好友加入，最多 8 人；服务端权威计时与计分。
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeBuiltin}
                    onChange={(event) => setIncludeBuiltin(event.target.checked)}
                    className="h-3.5 w-3.5 accent-cyan-500"
                  />
                  不足时混入内置题库
                </label>
                <label className="flex items-center gap-1.5">
                  题目数
                  <select
                    value={questionCount}
                    onChange={(event) => setQuestionCount(Number(event.target.value))}
                    className="rounded border border-line bg-slate-900/60 px-1.5 py-0.5 text-slate-300 outline-none"
                  >
                    {[3, 5, 8, 10].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-1.5">
                  每题秒数
                  <select
                    value={secondsPerQuestion}
                    onChange={(event) => setSecondsPerQuestion(Number(event.target.value))}
                    className="rounded border border-line bg-slate-900/60 px-1.5 py-0.5 text-slate-300 outline-none"
                  >
                    {[10, 15, 20, 30, 60].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => void buildRoom()}
                  disabled={roomBusy || (pickedIds.length === 0 && !includeBuiltin)}
                  className="ml-auto flex items-center gap-1.5 rounded-lg bg-accent/15 px-3 py-1.5 text-xs text-accent transition-colors hover:bg-accent/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {roomBusy ? <Loader2 size={12} className="animate-spin" /> : <Swords size={12} />}
                  建房
                </button>
              </div>
              {roomError && <p className="mt-2 text-[11px] text-rose-300">{roomError}</p>}
            </section>
          </div>

          {/* 题目详情：移动端选中后置顶展示，桌面端固定在右侧 */}
          <aside
            ref={detailRef}
            className={[
              'xl:sticky xl:top-0 xl:self-start',
              selectedEntry ? 'order-first xl:order-none' : '',
            ].join(' ')}
          >
            {!selectedEntry ? (
              <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center text-xs text-slate-500">
                选择左侧任意题目查看题干并作答，正确答案与解析会在提交后显示。
              </div>
            ) : (
              <section className="rounded-xl border border-line bg-panel/70 p-5">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-sm font-medium leading-6 text-slate-100">
                    {selectedEntry.title}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    aria-label="关闭题目详情"
                    className="shrink-0 text-slate-500 hover:text-slate-300"
                  >
                    <X size={14} />
                  </button>
                </div>
                <EntryMeta entry={selectedEntry} />

                {linkedNode && (
                  <button
                    type="button"
                    onClick={openLinkedNode}
                    className="mt-3 flex w-full items-center gap-2 rounded-lg border border-accent/25 bg-accent/5 px-3 py-2 text-left text-[11px] text-accent/90 transition-colors hover:border-accent/50 hover:bg-accent/10"
                  >
                    <BookOpen size={12} />
                    <span className="flex-1">关联知识点：{linkedNode.title}</span>
                    <span className="text-[10px] text-accent/60">去学习 →</span>
                  </button>
                )}

                <p className="mt-3 text-[13px] leading-6 text-slate-200">{selectedEntry.question}</p>

                <div className="mt-3 space-y-2">
                  {selectedEntry.options.map((option, index) => {
                    const isAnswer = playResult?.answerIndex === index;
                    const isPicked = playResult?.selectedIndex === index;
                    const tone = playResult
                      ? isAnswer
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                        : isPicked
                          ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                          : 'border-line bg-slate-900/40 text-slate-500'
                      : 'border-line bg-slate-900/40 text-slate-300 hover:border-accent/40 hover:text-slate-100';
                    return (
                      <button
                        key={`${selectedEntry.id}-${index}`}
                        type="button"
                        onClick={() => void answer(index)}
                        disabled={Boolean(playResult) || playing}
                        className={`flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors disabled:cursor-default ${tone}`}
                      >
                        <span className="font-mono text-[10px] text-slate-500">
                          {OPTION_LETTERS[index]}
                        </span>
                        <span className="flex-1">{option}</span>
                        {playResult && isAnswer && <CheckCircle2 size={13} className="shrink-0" />}
                        {playResult && isPicked && !isAnswer && (
                          <XCircle size={13} className="shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {playing && (
                  <p className="mt-3 flex items-center gap-2 text-[11px] text-slate-400">
                    <Loader2 size={12} className="animate-spin" />
                    提交作答…
                  </p>
                )}

                {playError && (
                  <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
                    {playError}
                  </p>
                )}

                {playResult && (
                  <div className="mt-3 rounded-lg border border-line bg-slate-900/40 px-3 py-2">
                    <p
                      className={`flex items-center gap-2 text-xs ${
                        playResult.correct ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {playResult.correct ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                      {playResult.correct ? '回答正确' : '回答错误'}
                      <span className="font-mono text-[10px] text-slate-500">
                        {playResult.alreadyCredited ? '本题此前已得分' : `+${playResult.xpAwarded} XP`}
                      </span>
                    </p>
                    {playResult.explanation && (
                      <p className="mt-1.5 text-[11px] leading-5 text-slate-400">
                        {playResult.explanation}
                      </p>
                    )}
                  </div>
                )}

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void toggleLike()}
                    disabled={likeBusy}
                    className={[
                      'flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors disabled:opacity-40',
                      likedIds.has(selectedEntry.id)
                        ? 'border-accent/50 bg-accent/10 text-accent'
                        : 'border-line text-slate-400 hover:border-accent/40 hover:text-accent',
                    ].join(' ')}
                  >
                    <ThumbsUp size={12} />
                    {selectedEntry.likeCount}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReportOpen((open) => !open);
                      setReportDone(false);
                    }}
                    className="flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-[11px] text-slate-400 transition-colors hover:border-rose-500/40 hover:text-rose-300"
                  >
                    <Flag size={12} />
                    举报
                  </button>
                  <span className="ml-auto font-mono text-[10px] text-slate-500">
                    {statusLabel(selectedEntry.status)}
                  </span>
                </div>

                {reportDone && (
                  <p className="mt-2 text-[11px] text-emerald-300">举报已提交，管理员会尽快处理。</p>
                )}

                {reportOpen && (
                  <div className="mt-3 rounded-lg border border-line bg-slate-900/40 p-3">
                    <select
                      value={reportReason}
                      onChange={(event) => setReportReason(event.target.value)}
                      aria-label="举报原因"
                      className="w-full rounded-md border border-line bg-slate-900/60 px-2 py-1 text-[11px] text-slate-300 outline-none focus:border-accent/60"
                    >
                      {REPORT_REASONS.map((reason) => (
                        <option key={reason.value} value={reason.value}>
                          {reason.label}
                        </option>
                      ))}
                    </select>
                    <textarea
                      value={reportDetail}
                      onChange={(event) => setReportDetail(event.target.value)}
                      maxLength={200}
                      rows={2}
                      placeholder="补充说明（可选）"
                      className="mt-2 w-full rounded-md border border-line bg-slate-900/60 px-2 py-1 text-[11px] text-slate-200 outline-none focus:border-accent/60"
                    />
                    {reportError && <p className="mt-1 text-[11px] text-rose-300">{reportError}</p>}
                    <button
                      type="button"
                      onClick={() => void submitReport()}
                      disabled={reportBusy}
                      className="mt-2 flex items-center gap-1.5 rounded-md bg-rose-500/15 px-2 py-1 text-[11px] text-rose-300 transition-colors hover:bg-rose-500/25 disabled:opacity-40"
                    >
                      {reportBusy ? <Loader2 size={11} className="animate-spin" /> : <Flag size={11} />}
                      提交举报
                    </button>
                  </div>
                )}
              </section>
            )}
          </aside>
        </div>
      )}

      {tab === 'publish' && (
        <PublishForm
          onPublished={() => {
            setNotice('题目已提交，等待管理员审核');
            setTab('mine');
            setMineVersion((value) => value + 1);
          }}
        />
      )}

      {tab === 'mine' && (
        <section className="rounded-xl border border-line bg-panel/70 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium text-slate-100">我的发布</h3>
            <select
              value={myStatus}
              onChange={(event) => setMyStatus(event.target.value)}
              aria-label="按状态筛选我的发布"
              className="ml-auto rounded-lg border border-line bg-slate-900/60 px-2 py-1 text-[11px] text-slate-300 outline-none focus:border-accent/60"
            >
              <option value="">全部状态</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setMineVersion((value) => value + 1)}
              className="rounded-lg border border-line px-2 py-1 text-[11px] text-slate-400 transition-colors hover:border-accent/40 hover:text-accent"
            >
              刷新
            </button>
          </div>

          {myError && (
            <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
              {myError}
            </p>
          )}

          {myLoading ? (
            <p className="mt-4 text-[11px] text-slate-500">加载中…</p>
          ) : myEntries.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-line px-4 py-8 text-center text-xs text-slate-500">
              这里还没有题目。去「发布题目」提交后就能跟踪审核状态。
            </p>
          ) : (
            <ul className="mt-4 space-y-2">
              {myEntries.map((entry) => (
                <li
                  key={entry.id}
                  className="rounded-lg border border-line bg-slate-900/40 px-4 py-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] text-slate-200">{entry.title}</p>
                      <EntryMeta entry={entry} />
                    </div>
                    <span
                      className={`shrink-0 rounded border px-2 py-0.5 text-[10px] ${statusTone(entry.status)}`}
                    >
                      {statusLabel(entry.status)}
                    </span>
                  </div>
                  {entry.reviewNote && (
                    <p className="mt-2 text-[11px] text-slate-400">审核意见：{entry.reviewNote}</p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                    {removingId === entry.id ? (
                      <>
                        <span className="text-[11px] text-rose-300">
                          下架后将从广场移除，确定？
                        </span>
                        <button
                          type="button"
                          onClick={() => void removeMine(entry.id)}
                          className="rounded-md bg-rose-500/15 px-2 py-1 text-[11px] text-rose-300 transition-colors hover:bg-rose-500/25"
                        >
                          确认下架
                        </button>
                        <button
                          type="button"
                          onClick={() => setRemovingId(null)}
                          className="rounded-md border border-line px-2 py-1 text-[11px] text-slate-400 transition-colors hover:text-slate-200"
                        >
                          取消
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRemovingId(entry.id)}
                        disabled={entry.status === 'REMOVED'}
                        className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-slate-400 transition-colors hover:border-rose-500/40 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        <Trash2 size={11} />
                        下架
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'leaderboard' && (
        <section className="rounded-xl border border-line bg-panel/70 p-5">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-medium text-slate-100">社区答题榜</h3>
            <span className="text-[11px] text-slate-500">
              按答对数排序，不含作者自答
            </span>
          </div>
          {lbError && (
            <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
              {lbError}
            </p>
          )}
          {lbLoading ? (
            <p className="mt-4 text-[11px] text-slate-500">加载中…</p>
          ) : leaderboard.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-line px-4 py-8 text-center text-xs text-slate-500">
              还没有作答记录。先去广场答对几道题吧。
            </p>
          ) : (
            <table className="mt-4 w-full text-left text-xs">
              <thead className="text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-2 font-normal">名次</th>
                  <th className="py-2 font-normal">学习者</th>
                  <th className="py-2 text-right font-normal">答对</th>
                  <th className="py-2 text-right font-normal">XP</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((row, index) => (
                  <tr
                    key={row.userId}
                    className={index < 3 ? 'text-slate-100' : 'text-slate-400'}
                  >
                    <td className="py-2 font-mono text-[11px]">
                      {index + 1 === 1 ? '🥇' : index + 1 === 2 ? '🥈' : index + 1 === 3 ? '🥉' : index + 1}
                    </td>
                    <td className="py-2">{row.username}</td>
                    <td className="py-2 text-right font-mono">{row.correctCount}</td>
                    <td className="py-2 text-right font-mono">{row.xp}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {tab === 'review' && (
        <div className="grid gap-5 xl:grid-cols-2">
          <section className="rounded-xl border border-line bg-panel/70 p-5">
            <div className="flex items-baseline justify-between">
              <h3 className="text-sm font-medium text-slate-100">待审核题目</h3>
              <span className="text-[11px] text-slate-500">{reviewQueue.length} 条</span>
            </div>
            {!isAdmin && (
              <p className="mt-4 rounded-lg border border-dashed border-line px-4 py-8 text-center text-xs text-slate-500">
                仅管理员可访问审核队列。
              </p>
            )}
            {isAdmin && reviewLoading && <p className="mt-4 text-[11px] text-slate-500">加载中…</p>}
            {isAdmin && reviewError && (
              <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
                {reviewError}
              </p>
            )}
            {isAdmin && !reviewLoading && reviewQueue.length === 0 && (
              <p className="mt-4 rounded-lg border border-dashed border-line px-4 py-8 text-center text-xs text-slate-500">
                暂无待审题目。
              </p>
            )}
            {isAdmin && reviewQueue.length > 0 && (
              <ul className="mt-4 space-y-3">
                {reviewQueue.map((entry) => (
                  <ReviewCard
                    key={entry.id}
                    entry={entry}
                    onReviewed={() => setReviewVersion((value) => value + 1)}
                  />
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-line bg-panel/70 p-5">
            <div className="flex items-baseline justify-between">
              <h3 className="text-sm font-medium text-slate-100">待处理举报</h3>
              <span className="text-[11px] text-slate-500">{reports.length} 条</span>
            </div>
            {isAdmin && !reviewLoading && reports.length === 0 && (
              <p className="mt-4 rounded-lg border border-dashed border-line px-4 py-8 text-center text-xs text-slate-500">
                暂无待处理举报。
              </p>
            )}
            {isAdmin && reports.length > 0 && (
              <ul className="mt-4 space-y-2">
                {reports.map((report) => (
                  <li
                    key={report.id}
                    className="rounded-lg border border-line bg-slate-900/40 px-4 py-3"
                  >
                    <p className="text-[13px] text-slate-200">{report.entryTitle}</p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {REPORT_REASON_LABELS[report.reason] ?? report.reason}
                      {report.detail ? ` · ${report.detail}` : ''}
                      <span className="ml-2 font-mono">{formatDate(report.createdAt)}</span>
                    </p>
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void resolve(report.id, 'dismiss')}
                        className="rounded-md border border-line px-2 py-1 text-[11px] text-slate-400 transition-colors hover:border-accent/40 hover:text-accent"
                      >
                        驳回举报
                      </button>
                      <button
                        type="button"
                        onClick={() => void resolve(report.id, 'remove')}
                        className="rounded-md border border-rose-500/30 px-2 py-1 text-[11px] text-rose-300 transition-colors hover:bg-rose-500/10"
                      >
                        下架题目
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

const statusLabel = (status: string): string => STATUS_LABELS[status] ?? status;
