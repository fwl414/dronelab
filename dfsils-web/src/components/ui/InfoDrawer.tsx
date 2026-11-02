import { AnimatePresence, motion } from 'framer-motion';
import { ExternalLink, PlayCircle, X } from 'lucide-react';
import { findKnowledgeById } from '../../data/mockKnowledge';
import type { KnowledgeNode, KnowledgeVideo } from '../../types';
import { useAppStore } from '../../store/useAppStore';
import { KnowledgeFigure } from './KnowledgeFigure';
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

  return (
    <AnimatePresence>
      {node && (
        <motion.aside
          key={node.id}
          initial={{ x: '100%', opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: '100%', opacity: 0 }}
          transition={{ type: 'spring', stiffness: 260, damping: 30 }}
          className="fixed right-0 top-0 z-40 flex h-full w-[360px] flex-col border-l border-line bg-panel/95 backdrop-blur-xl"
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
              <p className="whitespace-pre-line text-sm leading-7 text-slate-300">
                {node.content}
              </p>

              {/* 原理图解：把抽象的三相换相、桨位旋向、信号流画出来 */}
              <KnowledgeFigure node={node} />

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
