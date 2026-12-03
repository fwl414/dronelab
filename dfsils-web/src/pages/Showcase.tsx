import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Swords,
  Tag,
  ThumbsUp,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  SHOWCASE_CATEGORIES,
  SHOWCASE_CATEGORY_LABELS,
  createShowcasePost,
  fetchArenas,
  fetchShowcasePosts,
  toggleShowcaseLike,
  voteArena,
  type ArenaMatch,
  type ShowcasePost,
} from '../api/showcase';
import { useAppStore } from '../store/useAppStore';

/**
 * 方案广场：公开浏览配置/调参方案，登录后可点赞、发起对决投票与发布方案。
 * 内容发布即公开，不做二级审核；列表失败时保留上一次数据并提示重试。
 */

type TabKey = 'posts' | 'arena' | 'publish';

const TABS: { key: TabKey; label: string; icon: typeof Layers }[] = [
  { key: 'posts', label: '方案广场', icon: Layers },
  { key: 'arena', label: '方案对决', icon: Swords },
  { key: 'publish', label: '发布方案', icon: Send },
];

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : '请求失败，请稍后再试';

const formatDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
};

function PostMeta({ post }: { post: ShowcasePost }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
      <span>{SHOWCASE_CATEGORY_LABELS[post.category] ?? post.category}</span>
      <span>{post.authorName}</span>
      <span className="font-mono">♥ {post.likeCount}</span>
      <span>{formatDate(post.createdAt)}</span>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-2" aria-hidden>
      {[0, 1, 2].map((item) => (
        <div key={item} className="rounded-xl border border-line bg-panel/60 px-4 py-3">
          <div className="h-3.5 w-2/3 animate-pulse rounded bg-slate-800" />
          <div className="mt-2.5 h-2.5 w-1/2 animate-pulse rounded bg-slate-800/70" />
        </div>
      ))}
    </div>
  );
}

/* ---------------- 发布方案 ---------------- */

function PublishForm({
  onPublished,
  onCancel,
}: {
  onPublished: (post: ShowcasePost) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState('GENERAL');
  const [tagText, setTagText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const tags = useMemo(
    () =>
      Array.from(
        new Set(
          tagText
            .split(/[,，\s]+/)
            .map((tag) => tag.trim())
            .filter(Boolean),
        ),
      ).slice(0, 5),
    [tagText],
  );

  const submit = async () => {
    if (title.trim().length < 4) {
      setError('标题至少 4 个字符');
      return;
    }
    if (summary.trim().length < 10) {
      setError('摘要至少 10 个字符，方便其他同学快速判断是否相关');
      return;
    }
    if (content.trim().length < 20) {
      setError('正文至少 20 个字符');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const post = await createShowcasePost({
        title: title.trim(),
        summary: summary.trim(),
        content: content.trim(),
        category,
        tags,
      });
      setTitle('');
      setSummary('');
      setContent('');
      setTagText('');
      onPublished(post);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-xl border border-line bg-panel/70 p-5">
      <h3 className="text-sm font-medium text-slate-100">分享一套可复用的方案</h3>
      <p className="mt-1 text-[11px] text-slate-500">
        写清楚机型、动力/参数、适用场景与验证结果，方便他人直接复现。
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className="text-[11px] text-slate-400">标题（4-120 字）</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            placeholder="例如：PX4 室内巡检机：4S 动力 + 光流定位的稳定配置"
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          />
        </label>
        <label className="sm:col-span-2">
          <span className="text-[11px] text-slate-400">摘要（10-300 字）</span>
          <textarea
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            maxLength={300}
            rows={2}
            placeholder="一句话说明方案解决什么问题、关键改动是什么"
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          />
        </label>
        <label>
          <span className="text-[11px] text-slate-400">分类</span>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          >
            {SHOWCASE_CATEGORIES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="text-[11px] text-slate-400">标签（逗号分隔，最多 5 个）</span>
          <input
            value={tagText}
            onChange={(event) => setTagText(event.target.value)}
            placeholder="巡检, PX4, 光流"
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm text-slate-200 outline-none focus:border-accent/60"
          />
        </label>
        <label className="sm:col-span-2">
          <span className="text-[11px] text-slate-400">正文（20-4000 字，空行分段）</span>
          <textarea
            value={content}
            onChange={(event) => setContent(event.target.value)}
            maxLength={4000}
            rows={8}
            placeholder="硬件配置、关键参数、调试过程、验证结果与注意事项"
            className="mt-1 w-full rounded-lg border border-line bg-slate-900/60 px-3 py-2 text-sm leading-6 text-slate-200 outline-none focus:border-accent/60"
          />
        </label>
      </div>

      {tags.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <Tag size={12} className="text-slate-500" />
          {tags.map((tag) => (
            <span
              key={tag}
              className="rounded border border-line px-1.5 py-0.5 text-[10px] text-slate-400"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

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
          {submitting ? '发布中…' : '发布方案'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-line px-3 py-2 text-xs text-slate-400 transition-colors hover:border-slate-600"
        >
          返回广场
        </button>
      </div>
    </section>
  );
}

/* ---------------- 方案对决 ---------------- */

function ArenaCard({
  match,
  onVoted,
  disabled,
}: {
  match: ArenaMatch;
  onVoted: (result: { matchId: string; side: 'A' | 'B'; voteA: number; voteB: number }) => void;
  disabled: boolean;
}) {
  const [voting, setVoting] = useState<'A' | 'B' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const total = match.voteA + match.voteB;
  const percentA = total === 0 ? 50 : Math.round((match.voteA / total) * 100);
  const percentB = 100 - percentA;
  const closed = match.status !== 'OPEN';
  const voted = match.votedSide !== null;

  const cast = async (side: 'A' | 'B') => {
    setVoting(side);
    setError(null);
    try {
      const result = await voteArena(match.id, side);
      onVoted(result);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setVoting(null);
    }
  };

  return (
    <li className="rounded-xl border border-line bg-panel/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm text-slate-100">{match.title}</p>
          <p className="mt-1 text-[11px] text-slate-500">{match.description}</p>
        </div>
        <span
          className={[
            'shrink-0 rounded border px-2 py-0.5 text-[10px]',
            closed
              ? 'border-slate-500/30 bg-slate-500/10 text-slate-400'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
          ].join(' ')}
        >
          {closed ? '已结束' : '进行中'}
        </span>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {(
          [
            { side: 'A' as const, title: match.optionATitle, detail: match.optionADetail, percent: percentA },
            { side: 'B' as const, title: match.optionBTitle, detail: match.optionBDetail, percent: percentB },
          ]
        ).map((option) => (
          <div
            key={option.side}
            className={[
              'rounded-lg border px-3 py-2.5',
              match.votedSide === option.side
                ? 'border-accent/60 bg-accent/10'
                : 'border-line bg-slate-900/30',
            ].join(' ')}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-200">{option.title}</span>
              <span className="font-mono text-[11px] text-slate-400">{option.percent}%</span>
            </div>
            <p className="mt-1 text-[10px] leading-4 text-slate-500">{option.detail}</p>
            <button
              type="button"
              onClick={() => void cast(option.side)}
              disabled={disabled || voted || closed || voting !== null}
              aria-label={`投票给 ${option.title}`}
              className="mt-2 w-full rounded-md border border-line px-2 py-1 text-[11px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
            >
              {voting === option.side ? '提交中…' : match.votedSide === option.side ? '你投了这一侧' : '投它一票'}
            </button>
          </div>
        ))}
      </div>

      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className="h-full bg-gradient-to-r from-cyan-500 to-sky-400 transition-all duration-500"
          style={{ width: `${percentA}%` }}
        />
      </div>
      <p className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500">
        <span>共 {total} 票</span>
        <span>{voted ? '每人限投一次' : '投出后不可更改'}</span>
      </p>
      {error && <p className="mt-2 text-[11px] text-rose-300">{error}</p>}
    </li>
  );
}

/* ---------------- 页面主体 ---------------- */

export default function Showcase() {
  const userId = useAppStore((s) => s.userId);

  const [tab, setTab] = useState<TabKey>('posts');
  const [notice, setNotice] = useState<string | null>(null);

  const [posts, setPosts] = useState<ShowcasePost[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [postsError, setPostsError] = useState<string | null>(null);
  const [listVersion, setListVersion] = useState(0);
  const [category, setCategory] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [likeBusy, setLikeBusy] = useState(false);

  const [arenas, setArenas] = useState<ArenaMatch[]>([]);
  const [arenaLoading, setArenaLoading] = useState(false);
  const [arenaError, setArenaError] = useState<string | null>(null);
  const [arenaVersion, setArenaVersion] = useState(0);

  const selected = useMemo(
    () => posts.find((post) => post.id === selectedId) ?? null,
    [posts, selectedId],
  );

  useEffect(() => {
    if (tab !== 'posts') return;
    let alive = true;
    setPostsLoading(true);
    setPostsError(null);
    fetchShowcasePosts({ category: category || undefined, limit: 50 })
      .then((list) => {
        if (!alive) return;
        setPosts(list);
        setSelectedId((current) =>
          current && list.some((post) => post.id === current) ? current : list[0]?.id ?? null,
        );
      })
      .catch((error: unknown) => {
        if (alive) setPostsError(errorMessage(error));
      })
      .finally(() => {
        if (alive) setPostsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tab, category, listVersion]);

  useEffect(() => {
    if (tab !== 'arena') return;
    let alive = true;
    setArenaLoading(true);
    setArenaError(null);
    fetchArenas()
      .then((list) => {
        if (alive) setArenas(list);
      })
      .catch((error: unknown) => {
        if (alive) setArenaError(errorMessage(error));
      })
      .finally(() => {
        if (alive) setArenaLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tab, arenaVersion]);

  const like = async () => {
    if (!selected) return;
    setLikeBusy(true);
    try {
      const result = await toggleShowcaseLike(selected.id);
      setPosts((prev) =>
        prev.map((post) =>
          post.id === result.postId
            ? { ...post, liked: result.liked, likeCount: result.likeCount }
            : post,
        ),
      );
    } catch (error) {
      setPostsError(errorMessage(error));
    } finally {
      setLikeBusy(false);
    }
  };

  const applyVote = (result: {
    matchId: string;
    side: 'A' | 'B';
    voteA: number;
    voteB: number;
  }) => {
    setArenas((prev) =>
      prev.map((match) =>
        match.id === result.matchId
          ? { ...match, voteA: result.voteA, voteB: result.voteB, votedSide: result.side }
          : match,
      ),
    );
    setNotice('投票已记录');
  };

  const handlePublished = (post: ShowcasePost) => {
    setSelectedId(post.id);
    setCategory('');
    setTab('posts');
    setListVersion((value) => value + 1);
    setNotice('方案已发布');
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
            <Layers size={17} />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">方案广场</h2>
            <p className="text-xs text-slate-500">
              分享整机配置与调参方案，用投票对比不同思路
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setNotice(null);
                setTab(key);
              }}
              aria-pressed={tab === key}
              className={[
                'flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors',
                tab === key
                  ? 'border-accent/50 bg-accent/10 text-accent'
                  : 'border-line text-slate-400 hover:border-slate-600 hover:text-slate-200',
              ].join(' ')}
            >
              <Icon size={13} />
              {label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <p className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
          <CheckCircle2 size={13} />
          {notice}
        </p>
      )}

      {!userId && (
        <p className="mb-4 rounded-lg border border-line bg-panel/50 px-3 py-2 text-[11px] text-slate-500">
          学习者账号尚未就绪：可以浏览内容，登录状态恢复后即可点赞、投票与发布。
        </p>
      )}

      {/* 方案广场 */}
      {tab === 'posts' && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCategory('')}
              className={[
                'rounded-full border px-3 py-1 text-[11px] transition-colors',
                category === ''
                  ? 'border-accent/50 bg-accent/10 text-accent'
                  : 'border-line text-slate-400 hover:border-slate-600',
              ].join(' ')}
            >
              全部
            </button>
            {SHOWCASE_CATEGORIES.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => setCategory(item.value)}
                className={[
                  'rounded-full border px-3 py-1 text-[11px] transition-colors',
                  category === item.value
                    ? 'border-accent/50 bg-accent/10 text-accent'
                    : 'border-line text-slate-400 hover:border-slate-600',
                ].join(' ')}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setListVersion((value) => value + 1)}
              aria-label="刷新方案列表"
              className="ml-auto flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-slate-400 transition-colors hover:border-slate-600"
            >
              <RefreshCw size={11} />
              刷新
            </button>
          </div>

          {postsError && (
            <p className="mb-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
              <AlertTriangle size={13} />
              {postsError}
            </p>
          )}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
            <div>
              {postsLoading && posts.length === 0 ? (
                <ListSkeleton />
              ) : posts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
                  <p className="text-sm text-slate-400">还没有方案</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    点击右上角「发布方案」，把可复用的配置分享给同学。
                  </p>
                </div>
              ) : (
                <ul className="space-y-2">
                  {posts.map((post) => (
                    <li key={post.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(post.id)}
                        aria-pressed={post.id === selectedId}
                        className={[
                          'w-full rounded-xl border px-4 py-3 text-left transition-colors',
                          post.id === selectedId
                            ? 'border-accent/50 bg-accent/10'
                            : 'border-line bg-panel/60 hover:border-slate-600',
                        ].join(' ')}
                      >
                        <span className="flex items-start justify-between gap-3">
                          <span className="text-[13px] text-slate-100">{post.title}</span>
                          <span className="shrink-0 font-mono text-[11px] text-slate-500">
                            ♥ {post.likeCount}
                          </span>
                        </span>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-5 text-slate-400">
                          {post.summary}
                        </p>
                        <PostMeta post={post} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <aside className="h-fit rounded-xl border border-line bg-panel/70 p-5 xl:sticky xl:top-4">
              {!selected ? (
                <p className="py-12 text-center text-xs text-slate-500">
                  选择左侧方案查看完整内容
                </p>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-base font-medium text-slate-100">{selected.title}</h3>
                    <button
                      type="button"
                      onClick={() => void like()}
                      disabled={likeBusy}
                      aria-label={selected.liked ? '取消点赞' : '点赞方案'}
                      className={[
                        'flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition-colors disabled:opacity-50',
                        selected.liked
                          ? 'border-accent/50 bg-accent/10 text-accent'
                          : 'border-line text-slate-400 hover:border-accent/40 hover:text-accent',
                      ].join(' ')}
                    >
                      <ThumbsUp size={12} />
                      {selected.likeCount}
                    </button>
                  </div>
                  <PostMeta post={selected} />
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {(selected.tags ?? []).map((tag) => (
                      <span
                        key={tag}
                        className="rounded border border-line px-1.5 py-0.5 text-[10px] text-slate-400"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  <p className="mt-3 rounded-lg border border-line bg-slate-900/40 px-3 py-2 text-[11px] leading-5 text-slate-400">
                    {selected.summary}
                  </p>
                  <div className="mt-3 space-y-3">
                    {selected.content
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
                  <div className="mt-4 flex items-center gap-2 border-t border-line pt-3">
                    <Link
                      to="/review"
                      className="flex items-center gap-1 text-[11px] text-slate-500 transition-colors hover:text-accent"
                    >
                      <ArrowRight size={11} />
                      复现后到「复盘」查看飞行记录
                    </Link>
                  </div>
                </>
              )}
            </aside>
          </div>
        </>
      )}

      {/* 方案对决 */}
      {tab === 'arena' && (
        <>
          <div className="mb-4 flex items-center justify-between">
            <p className="text-[11px] text-slate-500">
              同一问题的两种方案，投票看群体选择；结果只代表偏好，不构成安全建议。
            </p>
            <button
              type="button"
              onClick={() => setArenaVersion((value) => value + 1)}
              aria-label="刷新对决列表"
              className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-slate-400 transition-colors hover:border-slate-600"
            >
              <RefreshCw size={11} />
              刷新
            </button>
          </div>

          {arenaError && (
            <p className="mb-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
              <AlertTriangle size={13} />
              {arenaError}
            </p>
          )}

          {arenaLoading && arenas.length === 0 ? (
            <ListSkeleton />
          ) : arenas.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
              <p className="text-sm text-slate-400">暂时没有进行中的对决</p>
              <p className="mt-1 text-[11px] text-slate-500">
                教研组会不定期放出动力、定位与调参方案对比。
              </p>
            </div>
          ) : (
            <ul className="grid gap-3 xl:grid-cols-2">
              {arenas.map((match) => (
                <ArenaCard
                  key={match.id}
                  match={match}
                  onVoted={applyVote}
                  disabled={!userId}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {/* 发布方案 */}
      {tab === 'publish' &&
        (userId ? (
          <PublishForm onPublished={handlePublished} onCancel={() => setTab('posts')} />
        ) : (
          <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
            <p className="text-sm text-slate-400">账号尚未就绪，暂时无法发布</p>
            <p className="mt-1 text-[11px] text-slate-500">
              确认后端已启动并刷新页面，系统会自动注册学习者账号。
            </p>
            <button
              type="button"
              onClick={() => setTab('posts')}
              className="mt-4 inline-flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs text-slate-300 transition-colors hover:border-slate-600"
            >
              <Plus size={12} />
              先浏览方案
            </button>
          </div>
        ))}
    </div>
  );
}
