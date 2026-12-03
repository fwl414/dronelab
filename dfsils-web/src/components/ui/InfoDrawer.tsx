import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, ExternalLink, PlayCircle, Wrench, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  fetchKnowledgeLinks,
  type KnowledgeLinkedNode,
  type KnowledgeLinkRole,
  type KnowledgeLinks,
} from '../../api/knowledge';
import { findKnowledgeById } from '../../data/mockKnowledge';
import type { KnowledgeNode, KnowledgeVideo } from '../../types';
import { useAppStore } from '../../store/useAppStore';
import { KnowledgeFigure } from './KnowledgeFigure';
import { MarkdownLite } from './MarkdownLite';
import { QuizPanel } from './QuizPanel';

// 每个分类的配色，避免面板内出现“全灰”的观感
const categoryStyle: Record<string, string> = {
  HARDWARE: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30',
  PROTOCOL: 'bg-violet-500/10 text-violet-400 border-violet-500/30',
  CODE: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
};

type VideoPlatform = 'youtube' | 'bilibili' | 'other';

const PLATFORM_LABEL: Record<VideoPlatform, string> = {
  youtube: 'YouTube',
  bilibili: 'bilibili',
  other: '视频',
};

/** 解析视频平台、ID 与起始秒数，用于封面和“从 m:ss 开始”提示 */
function parseVideo(url: string): { platform: VideoPlatform; id: string | null; start: number | null } {
  const startMatch = url.match(/[?&]t=(\d+)/);
  const start = startMatch ? Number(startMatch[1]) : null;

  if (/youtu\.be|youtube\.com/.test(url)) {
    const id =
      url.match(/[?&]v=([A-Za-z0-9_-]{6,})/)?.[1] ??
      url.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/)?.[1] ??
      null;
    return { platform: 'youtube', id, start };
  }

  if (/bilibili\.com|b23\.tv/.test(url)) {
    return {
      platform: 'bilibili',
      id: url.match(/(BV[A-Za-z0-9]{10})/)?.[1] ?? null,
      start,
    };
  }

  return { platform: 'other', id: null, start };
}

const formatStart = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

const ROLE_LABEL: Record<KnowledgeLinkRole, string> = {
  SYMPTOM: '现象',
  CAUSE: '原因',
  ACTION: '处置',
};

/** 现象 / 原因 / 处置 + 相关原理 的展示顺序与配色，与后端 ROLE_ORDER 保持一致 */
const LINK_GROUPS: {
  role: KnowledgeLinkRole | 'RELATED';
  items: (links: KnowledgeLinks) => KnowledgeLinkedNode[];
  tone: string;
}[] = [
  {
    role: 'SYMPTOM',
    items: (links) => links.symptoms,
    tone: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  },
  {
    role: 'CAUSE',
    items: (links) => links.causes,
    tone: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  },
  {
    role: 'ACTION',
    items: (links) => links.actions,
    tone: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
  {
    role: 'RELATED',
    items: (links) => links.related,
    tone: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  },
];

const GROUP_LABEL: Record<KnowledgeLinkRole | 'RELATED', string> = {
  SYMPTOM: '现象',
  CAUSE: '原因',
  ACTION: '处置',
  RELATED: '相关原理',
};

/** 多视频候选优先；老数据只有单条 videoUrl 时也兼容 */
function collectVideos(node: KnowledgeNode): KnowledgeVideo[] {
  if (node.videos?.length) return node.videos;
  return node.videoUrl ? [{ url: node.videoUrl }] : [];
}

/**
 * 视频封面：YouTube 用官方缩略图，B 站等拿不到封面时用平台渐变占位，
 * 保证任何一条视频都有可点的大图，不再出现空白块。
 */
function VideoCover({ video }: { video: KnowledgeVideo }) {
  const meta = parseVideo(video.url);
  const cover =
    video.cover ??
    (meta.platform === 'youtube' && meta.id ? `https://i.ytimg.com/vi/${meta.id}/mqdefault.jpg` : null);
  const platform = PLATFORM_LABEL[meta.platform];

  return (
    <div
      className={`relative aspect-video w-full overflow-hidden ${
        meta.platform === 'bilibili'
          ? 'bg-gradient-to-br from-sky-500/25 via-slate-800 to-pink-500/25'
          : 'bg-gradient-to-br from-slate-700/60 via-slate-800 to-slate-900'
      }`}
    >
      {cover ? (
        <img
          src={cover}
          alt=""
          loading="lazy"
          onError={(event) => {
            // 缩略图加载失败时露出底层渐变，避免出现破图图标
            event.currentTarget.style.display = 'none';
          }}
          className="h-full w-full object-cover opacity-85 transition-opacity group-hover:opacity-100"
        />
      ) : (
        <div className="flex h-full items-center justify-center">
          <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">
            {platform}
          </span>
        </div>
      )}
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white transition-transform group-hover:scale-105">
          <PlayCircle size={18} />
        </span>
      </span>
      <span className="absolute bottom-1.5 right-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[9px] text-slate-200">
        {platform}
      </span>
      {meta.start != null && (
        <span className="absolute bottom-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[9px] text-slate-200">
          从 {formatStart(meta.start)}
        </span>
      )}
    </div>
  );
}

export function InfoDrawer() {
  const activePartId = useAppStore((s) => s.activePartId);
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const nodes = useAppStore((s) => s.knowledgeNodes);
  const source = useAppStore((s) => s.knowledgeSource);
  // 优先用已加载的知识点，未命中再回退本地 Mock（实验室场景）
  const node = activePartId
    ? nodes.find((item) => item.id === activePartId) ?? findKnowledgeById(activePartId)
    : undefined;
  const videos = node ? collectVideos(node) : [];
  const [links, setLinks] = useState<KnowledgeLinks | null>(null);
  // 抽屉内的浏览路径：沿着排查链跳转时记录来源，方便原路返回
  const [trail, setTrail] = useState<{ id: string; title: string }[]>([]);
  const navigatedRef = useRef<string | null>(null);

  // 排查链只来自后端；接口不可用或本地 Mock 模式下整块隐藏，不影响讲解阅读
  const nodeId = node?.id;
  useEffect(() => {
    if (!nodeId || source !== 'api') {
      setLinks(null);
      return;
    }
    let alive = true;
    setLinks(null);
    fetchKnowledgeLinks(nodeId)
      .then((data) => {
        if (alive) setLinks(data);
      })
      .catch((reason: unknown) => {
        console.warn('排查链加载失败', reason);
        if (alive) setLinks(null);
      });
    return () => {
      alive = false;
    };
  }, [nodeId, source]);

  // 从知识库卡片或 3D 部件切换过来时重置路径；只有自己发起的跳转才保留
  useEffect(() => {
    if (!nodeId) {
      setTrail([]);
      return;
    }
    if (navigatedRef.current === nodeId) {
      navigatedRef.current = null;
      return;
    }
    setTrail([]);
  }, [nodeId]);

  // Esc 关闭抽屉，键盘用户不必依赖鼠标寻找关闭按钮
  useEffect(() => {
    if (!node) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setActivePartId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [node, setActivePartId]);

  const goTo = (id: string) => {
    if (!node || id === node.id) return;
    // 路径最多保留 5 步，避免长链路把抽屉撑满
    setTrail((prev) => [...prev, { id: node.id, title: node.title }].slice(-5));
    navigatedRef.current = id;
    setActivePartId(id);
  };

  const goBack = () => {
    const last = trail[trail.length - 1];
    if (!last) return;
    setTrail((prev) => prev.slice(0, -1));
    navigatedRef.current = last.id;
    setActivePartId(last.id);
  };

  const linkGroups = links
    ? LINK_GROUPS.map((group) => ({ ...group, nodes: group.items(links) })).filter(
        (group) => group.nodes.length > 0,
      )
    : [];

  return (
    <AnimatePresence>
      {node && (
        <motion.aside
          key={node.id}
          initial={{ x: '100%', opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: '100%', opacity: 0 }}
          transition={{ type: 'spring', stiffness: 260, damping: 30 }}
          className="fixed right-0 top-0 z-40 flex h-full w-full max-w-[560px] flex-col border-l border-line bg-panel/95 backdrop-blur-xl"
        >
          {/* 头部：标题 + 关闭 */}
          <div className="flex items-start justify-between gap-3 border-b border-line px-6 py-5">
            <div>
              <div className="flex items-center gap-2">
                <span
                  className={`inline-block rounded border px-2 py-0.5 text-[10px] uppercase tracking-wider ${
                    categoryStyle[node.category] ?? categoryStyle.HARDWARE
                  }`}
                >
                  {node.category}
                </span>
                {node.difficulty != null && (
                  <span className="rounded border border-line px-1.5 py-0.5 text-[10px] text-slate-400">
                    难度 D{node.difficulty}
                  </span>
                )}
              </div>
              <h2 className="mt-2 text-lg font-semibold text-slate-100">{node.title}</h2>
              {source !== 'api' && (
                <p className="mt-1 text-[11px] text-amber-300/80">
                  离线部件简介 · 联网后显示完整知识讲解与随堂练习
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setActivePartId(null)}
              aria-label="关闭"
              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-100"
            >
              <X size={18} />
            </button>
          </div>

          {/* 讲解区与练习区各自独立滚动，长文本不再挤压练习入口 */}
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
              {trail.length > 0 && (
                <div className="mb-4 flex flex-wrap items-center gap-1.5 border-b border-line pb-3">
                  <button
                    type="button"
                    onClick={goBack}
                    className="flex items-center gap-1 rounded border border-line bg-slate-900/40 px-2 py-1 text-[10px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
                  >
                    <ArrowLeft size={10} />
                    返回：{trail[trail.length - 1].title}
                  </button>
                  <span className="text-[10px] text-slate-600">
                    路径 {trail.length + 1} 步
                  </span>
                </div>
              )}

              <MarkdownLite content={node.content} />

              {/* 原理图解：把抽象的三相换相、桨位旋向、信号流画出来 */}
              <KnowledgeFigure node={node} />

              {linkGroups.length > 0 && (
                <section className="mt-6">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                      <Wrench size={13} className="text-accent" /> 故障排查链
                    </h3>
                    {links && links.roles.length > 0 && (
                      <span className="shrink-0 text-[10px] text-slate-500">
                        当前：{links.roles.map((role) => ROLE_LABEL[role]).join(' / ')}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[10px] leading-4 text-slate-500">
                    现象 ↔ 原因 ↔ 处置 可双向跳转，标「间接」的是经原因中转的关系。
                  </p>

                  <div className="mt-3 space-y-3">
                    {linkGroups.map((group) => (
                      <div key={group.role}>
                        <span
                          className={`inline-block rounded border px-1.5 py-0.5 text-[10px] ${group.tone}`}
                        >
                          {GROUP_LABEL[group.role]}
                        </span>
                        <ul className="mt-1.5 space-y-1.5">
                          {group.nodes.map((item) => (
                            <li key={item.nodeId}>
                              <button
                                type="button"
                                onClick={() => goTo(item.nodeId)}
                                className="group/link flex w-full items-center gap-2 rounded-lg border border-line bg-slate-900/40 px-3 py-2 text-left transition-colors hover:border-accent/40 hover:bg-slate-900"
                              >
                                <ArrowRight
                                  size={11}
                                  className="shrink-0 text-slate-600 group-hover/link:text-accent"
                                />
                                <span className="min-w-0 flex-1 truncate text-[12px] text-slate-200 group-hover/link:text-accent">
                                  {item.title}
                                </span>
                                {item.hops > 1 && (
                                  <span className="shrink-0 rounded border border-line px-1 py-0.5 text-[9px] text-slate-500">
                                    间接
                                  </span>
                                )}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {videos.length > 0 && (
                <section className="mt-6">
                  <div className="flex items-baseline justify-between">
                    <h3 className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                      <PlayCircle size={13} className="text-accent" /> 视频讲解
                    </h3>
                    <span className="text-[10px] text-slate-500">{videos.length} 个可选</span>
                  </div>

                  <div
                    className={`mt-3 grid gap-3 ${
                      videos.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {videos.map((video) => {
                      const meta = parseVideo(video.url);
                      return (
                        <a
                          key={video.url}
                          href={video.url}
                          target="_blank"
                          rel="noreferrer"
                          className="group overflow-hidden rounded-lg border border-line bg-slate-900/60 transition-colors hover:border-accent/50 hover:bg-slate-900"
                        >
                          <VideoCover video={video} />
                          <div className="px-2.5 py-2">
                            <p className="line-clamp-2 min-h-10 text-xs leading-5 text-slate-200 transition-colors group-hover:text-accent">
                              {video.title ?? `${PLATFORM_LABEL[meta.platform]} 视频`}
                            </p>
                            <span className="mt-1.5 inline-flex items-center gap-1 rounded border border-accent/25 bg-accent/10 px-1.5 py-0.5 text-[10px] text-accent">
                              <ExternalLink size={10} /> 点击跳转观看
                            </span>
                          </div>
                        </a>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>

            {/* 随堂练习：题库只在后端可用时存在，加载不到会整块隐藏 */}
            {source === 'api' && (
              <div className="max-h-[45%] shrink-0 overflow-y-auto border-t border-line px-6 pb-4">
                <QuizPanel nodeId={node.id} />
              </div>
            )}
          </div>

          {/* 底部提示 */}
          <div className="border-t border-line px-6 py-4 text-[11px] text-slate-500">
            数据来源：{source === 'api' ? '后端 GET /api/knowledge' : '本地 Mock（接口未连接）'}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
