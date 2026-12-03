import { BookOpen, ChevronLeft, ChevronRight, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { TourStep } from '../../data/labTour';

/**
 * 导览卡片：配合分步镜头，展示「第几站 + 讲解 + 图例 + 播放控制」。
 * 相机由 Lab 内的 TourCamera 负责推拉，卡片不参与三维逻辑；
 * 自动播放由 Lab 的定时器驱动，卡片只负责把播放状态报上去。
 */

interface Props {
  step: TourStep;
  index: number;
  total: number;
  playing: boolean;
  onPrev: () => void;
  onNext: () => void;
  onTogglePlay: () => void;
  onReplay: () => void;
  onClose: () => void;
  /** 最后一站的原理课入口：由页面负责开课并退出导览 */
  onOpenPrinciple?: (id: string) => void;
}

const LEGEND = [
  { key: 'assembly', label: '装配虚线', className: 'border-t border-dashed border-slate-400' },
  { key: 'power', label: '供电连线', className: 'border-t-2 border-orange-500' },
  { key: 'signal', label: '信号连线', className: 'border-t-2 border-dashed border-sky-500' },
] as const;

export default function TourPanel({
  step,
  index,
  total,
  playing,
  onPrev,
  onNext,
  onTogglePlay,
  onReplay,
  onClose,
  onOpenPrinciple,
}: Props) {
  const last = index >= total - 1;
  const kinds = new Set(step.links?.map((link) => link.kind) ?? []);
  const showAssembly = step.explodeLevel > 0;
  const hasLegend = showAssembly || kinds.size > 0;

  return (
    <section
      role="dialog"
      aria-label={`导览：${step.title}`}
      className="lab-light absolute inset-x-3 bottom-3 z-20 flex max-h-[calc(100%_-_24px)] flex-col overflow-y-auto rounded-2xl border border-slate-300/70 bg-white/95 p-4 shadow-[0_18px_45px_-20px_rgba(15,23,42,0.45)] backdrop-blur-md sm:inset-x-auto sm:bottom-5 sm:left-5 sm:w-[340px]"
    >
      <header className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[10px] tracking-[0.18em] text-slate-500">
            导览 · {index + 1}/{total} ·{' '}
            {step.explodeLevel === 0 ? '整机' : `第 ${step.explodeLevel} 层`}
          </p>
          <h3 className="mt-0.5 text-base font-semibold text-slate-900">{step.title}</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="结束导览"
          className="rounded-full p-1 text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-slate-800"
        >
          <X size={15} />
        </button>
      </header>

      <p className="mt-2 text-[12px] leading-[18px] text-slate-600">{step.body}</p>

      {hasLegend && (
        <ul className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 border-t border-slate-200 pt-2 text-[10px] text-slate-500">
          {LEGEND.filter(
            (item) =>
              (item.key === 'assembly' && showAssembly) ||
              (item.key !== 'assembly' && kinds.has(item.key)),
          ).map((item) => (
            <li key={item.key} className="flex items-center gap-1.5">
              <span className={['inline-block w-5', item.className].join(' ')} aria-hidden="true" />
              {item.label}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={onPrev}
          disabled={index === 0}
          aria-label="上一步"
          className="inline-flex items-center gap-0.5 rounded-full border border-slate-300 px-2 py-1 text-[10px] text-slate-600 transition-colors hover:bg-slate-900/5 disabled:opacity-40"
        >
          <ChevronLeft size={11} /> 上一步
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={playing ? '暂停导览' : '播放导览'}
          aria-pressed={playing}
          className="inline-flex items-center gap-1 rounded-full border border-slate-300 px-2.5 py-1 text-[10px] text-slate-700 transition-colors hover:bg-slate-900/5"
        >
          {playing ? <Pause size={11} /> : <Play size={11} />}
          {playing ? '暂停' : '继续'}
        </button>

        <button
          type="button"
          onClick={onNext}
          disabled={last}
          aria-label="下一步"
          className="inline-flex items-center gap-0.5 rounded-full border border-slate-300 px-2 py-1 text-[10px] text-slate-600 transition-colors hover:bg-slate-900/5 disabled:opacity-40"
        >
          下一步 <ChevronRight size={11} />
        </button>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex gap-1" aria-hidden="true">
          {Array.from({ length: total }, (_, dot) => (
            <span
              key={dot}
              className={[
                'h-1.5 rounded-full transition-all',
                dot === index ? 'w-4 bg-slate-900' : 'w-1.5 bg-slate-300',
              ].join(' ')}
            />
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          {last && step.lesson && onOpenPrinciple && (
            <button
              type="button"
              onClick={() => onOpenPrinciple(step.lesson!.id)}
              aria-label={`打开${step.lesson.label}`}
              className="inline-flex items-center gap-1 rounded-full border border-blue-500/50 bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-800 transition-colors hover:border-blue-600 hover:bg-blue-100"
            >
              <BookOpen size={10} /> 打开{step.lesson.label}
            </button>
          )}
          {last && (
            <button
              type="button"
              onClick={onReplay}
              aria-label="从第一站重播"
              title="从第一站重播"
              className="inline-flex items-center gap-1 rounded-full border border-slate-300 px-2 py-0.5 text-[10px] text-slate-600 transition-colors hover:bg-slate-900/5"
            >
              <RotateCcw size={10} /> 重播
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="完成导览"
            className="inline-flex items-center gap-0.5 rounded-full bg-slate-900 px-2.5 py-0.5 text-[10px] text-white"
          >
            完成
          </button>
        </div>
      </div>
    </section>
  );
}
