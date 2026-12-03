import { BookOpen, ExternalLink, Loader2, PlayCircle, Search, Wrench, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  fetchKnowledgeChains,
  searchKnowledge,
  type KnowledgeChain,
  type KnowledgeSearchResult,
} from '../api/knowledge';
import { TroubleshootingChains } from '../components/knowledge/TroubleshootingChains';
import { stripMarkdown } from '../components/ui/MarkdownLite';
import { useAppStore } from '../store/useAppStore';
import { DEMO_MODE } from '../api/demo';

// 分类与难度筛选项：分类沿用后端三值，难度为 1/2/3
const CATEGORIES = ['ALL', 'HARDWARE', 'PROTOCOL', 'CODE'] as const;
const DIFFICULTIES = ['ALL', 1, 2, 3] as const;

// 知识库：列表来自后端 /api/knowledge（未连通时回退本地 Mock），搜索走本地词法 RAG
export default function Knowledge() {
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const nodes = useAppStore((s) => s.knowledgeNodes);
  const source = useAppStore((s) => s.knowledgeSource);

  const [query, setQuery] = useState('');
  const [result, setResult] = useState<KnowledgeSearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('ALL');
  const [difficulty, setDifficulty] = useState<(typeof DIFFICULTIES)[number]>('ALL');

  // 视图切换：知识点列表 / 排查链总览
  const [view, setView] = useState<'nodes' | 'chains'>('nodes');
  const [chains, setChains] = useState<KnowledgeChain[] | null>(null);
  const [chainsLoading, setChainsLoading] = useState(false);
  const [chainsError, setChainsError] = useState<string | null>(null);

  const keyword = query.trim();
  const visibleNodes = nodes.filter(
    (node) =>
      (category === 'ALL' || node.category === category) &&
      (difficulty === 'ALL' || node.difficulty === difficulty),
  );

  // 300ms 防抖后再请求，避免逐字调用检索接口
  useEffect(() => {
    if (!keyword) {
      setResult(null);
      setSearchError(null);
      setSearching(false);
      return;
    }
    let alive = true;
    setSearching(true);
    setSearchError(null);
    const timer = window.setTimeout(() => {
      searchKnowledge(keyword)
        .then((data) => {
          if (alive) setResult(data);
        })
        .catch((error: unknown) => {
          console.warn('知识检索失败', error);
          if (alive) {
            setResult(null);
            setSearchError('检索服务不可用，请确认后端已启动。');
          }
        })
        .finally(() => {
          if (alive) setSearching(false);
        });
    }, 300);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [keyword]);

  const clearSearch = () => {
    setQuery('');
    setResult(null);
    setSearchError(null);
  };

  // 排查链只在切到该视图时拉一次；失败不阻塞知识点浏览
  useEffect(() => {
    if (view !== 'chains' || chains) return;
    let alive = true;
    setChainsLoading(true);
    setChainsError(null);
    fetchKnowledgeChains()
      .then((data) => {
        if (alive) setChains(data);
      })
      .catch((reason: unknown) => {
        console.warn('排查链加载失败', reason);
        if (alive) setChainsError('排查链加载失败，请确认后端已启动。');
      })
      .finally(() => {
        if (alive) setChainsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [view, chains]);

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
          <BookOpen size={17} />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-slate-100">知识库</h2>
          <p className="text-xs text-slate-500">
            当前 {nodes.length} 个知识点 ·{' '}
            {nodes.filter((node) => node.videoUrl || node.videos?.length).length} 个含视频 ·{' '}
            {DEMO_MODE ? '本地演示内容' : source === 'api' ? '内容已同步' : '离线：仅显示本地部件简介'}
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-line bg-slate-900/40 p-1">
          {(
            [
              { key: 'nodes', label: '知识点', icon: BookOpen },
              { key: 'chains', label: '排查链', icon: Wrench },
            ] as const
          ).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              aria-pressed={view === key}
              className={[
                'flex items-center gap-1 rounded px-2.5 py-1 text-[11px] transition-colors',
                view === key
                  ? 'bg-accent/10 text-accent'
                  : 'text-slate-400 hover:text-slate-200',
              ].join(' ')}
            >
              <Icon size={11} />
              {label}
            </button>
          ))}
        </div>
      </div>

      {view === 'chains' && (
        <TroubleshootingChains
          chains={chains}
          loading={chainsLoading}
          error={chainsError}
          onOpen={(id) => setActivePartId(id)}
        />
      )}

      {view === 'nodes' && (
      <>
      <div className="mb-6 max-w-xl">
        <div className="relative">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索知识点，如「波特率」「换相」"
            className="w-full rounded-lg border border-line bg-slate-900/60 py-2 pl-9 pr-9 text-sm text-slate-200 outline-none placeholder:text-slate-500 focus:border-accent/50"
          />
          {keyword && (
            <button
              type="button"
              onClick={clearSearch}
              aria-label="清空搜索"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:text-slate-300"
            >
              <X size={14} />
            </button>
          )}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          {keyword
            ? DEMO_MODE
              ? '本地词法检索，结果按关键词覆盖率排序；未调用向量服务。'
              : '混合检索（词法 + 向量），结果按关键词覆盖率与向量相似度综合排序。'
            : '输入关键词后检索已发布知识点；点击结果可在讲解区查看完整内容。'}
        </p>
      </div>

      {!keyword && (
        <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
          <span className="text-slate-500">分类</span>
          {CATEGORIES.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCategory(item)}
              className={`rounded-full border px-3 py-1 transition-colors ${
                category === item
                  ? 'border-accent/50 bg-accent/10 text-accent'
                  : 'border-line text-slate-400 hover:border-accent/30 hover:text-slate-200'
              }`}
            >
              {item === 'ALL' ? '全部' : item}
            </button>
          ))}
          <span className="ml-2 text-slate-500">难度</span>
          {DIFFICULTIES.map((item) => (
            <button
              key={String(item)}
              type="button"
              onClick={() => setDifficulty(item)}
              className={`rounded-full border px-3 py-1 transition-colors ${
                difficulty === item
                  ? 'border-accent/50 bg-accent/10 text-accent'
                  : 'border-line text-slate-400 hover:border-accent/30 hover:text-slate-200'
              }`}
            >
              {item === 'ALL' ? '全部' : `D${item}`}
            </button>
          ))}
          <span className="ml-auto font-mono text-[11px] text-slate-500">
            {visibleNodes.length} / {nodes.length}
          </span>
        </div>
      )}

      {searchError && (
        <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
          {searchError}
        </div>
      )}

      {keyword ? (
        <section>
          <div className="mb-3 flex items-center gap-2 text-xs text-slate-500">
            <span>检索结果</span>
            {searching ? (
              <Loader2 size={13} className="animate-spin text-accent" />
            ) : (
              result && (
                <span>
                  {result.total} 条命中 ·{' '}
                  {result.ragMode === 'hybrid'
                    ? '混合检索（词法 + 向量）'
                    : result.ragMode === 'hybrid+embedding'
                      ? '混合检索（词法 + 外部向量）'
                      : result.ragMode === 'lexical'
                        ? '词法检索'
                        : result.ragMode}
                </span>
              )
            )}
          </div>

          {!searching && result && result.hits.length === 0 && (
            <p className="text-xs text-slate-500">没有检索到相关知识点，试试更短的关键词。</p>
          )}

          <div className="space-y-3">
            {result?.hits.map((hit) => (
              <div
                key={`${hit.nodeId}-${hit.score}`}
                role="button"
                tabIndex={0}
                onClick={() => setActivePartId(hit.nodeId)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setActivePartId(hit.nodeId);
                  }
                }}
                className="group block w-full cursor-pointer rounded-xl border border-line bg-panel/70 p-5 text-left transition-colors hover:border-accent/40 hover:bg-panel"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500">
                        {hit.category}
                      </span>
                      <span className="rounded border border-line px-1.5 py-0.5 text-[10px] text-slate-500">
                        D{hit.difficulty}
                      </span>
                    </div>
                    <h3 className="mt-1.5 truncate text-sm font-medium text-slate-100 group-hover:text-accent">
                      {hit.title}
                    </h3>
                  </div>
                  <span className="shrink-0 rounded bg-accent/10 px-2 py-0.5 text-[11px] font-mono text-accent">
                    {(hit.score * 100).toFixed(0)}%
                  </span>
                </div>

                <p className="mt-2 line-clamp-3 whitespace-pre-line text-xs leading-6 text-slate-400">
                  {hit.snippet}
                </p>

                <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="font-mono">{hit.nodeId}</span>
                  {hit.sourceUrl && (
                    <a
                      href={hit.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(event) => event.stopPropagation()}
                      className="flex items-center gap-1 hover:text-accent"
                    >
                      来源 <ExternalLink size={11} />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : visibleNodes.length === 0 ? (
        <p className="rounded-xl border border-line bg-panel/60 px-5 py-10 text-center text-xs text-slate-500">
          当前筛选条件下没有知识点，试试切换分类或难度。
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleNodes.map((node) => (
            <button
              key={node.id}
              type="button"
              onClick={() => setActivePartId(node.id)}
              className="group flex flex-col rounded-xl border border-line bg-panel/70 p-5 text-left transition-colors hover:border-accent/40 hover:bg-panel"
            >
              <span className="text-[10px] uppercase tracking-wider text-slate-500">
                {node.category}
              </span>
              <h3 className="mt-2 text-sm font-medium text-slate-100 group-hover:text-accent">
                {node.title}
              </h3>
              <p className="mt-2 line-clamp-3 text-xs leading-6 text-slate-400">
                {stripMarkdown(node.content)}
              </p>

              <div className="mt-4 flex items-center justify-between text-[11px] text-slate-500">
                <span className="font-mono">{node.id}</span>
                {node.videoUrl || node.videos?.length ? (
                  <span className="flex items-center gap-1 text-accent/80">
                    <PlayCircle size={12} /> 含视频
                  </span>
                ) : (
                  <span className="text-slate-600">图文</span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
      </>
      )}
    </div>
  );
}
