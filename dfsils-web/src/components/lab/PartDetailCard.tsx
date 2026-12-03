import { ArrowRight, BookOpen, X } from 'lucide-react';
import { PART_TOTAL, type LabPart } from '../../data/labParts';
import type { FrameSubPart } from './DroneModel';

/**
 * 部件详情卡：点击 3D 部件或右侧清单后出现在舞台左下角。
 * 与原理页、导览互斥，只描述这套模型的装配关系，不冒充实机规格表。
 */

interface Props {
  part: LabPart;
  onClose: () => void;
  /** 该部件对应的原理课入口：由页面决定开哪一课，卡片只负责显示 */
  lessons?: { id: string; label: string; onClick: () => void }[];
  /** 机架当前选中的子项：上板 / 下板 / 机臂 / 紧固件 */
  framePart?: FrameSubPart | null;
  /** 点击机架子项：保持同一张卡，只切换镜头焦点 */
  onFramePart?: (part: FrameSubPart) => void;
}

/** 机架子项的显示顺序：与装配自上而下的顺序一致 */
const FRAME_ITEMS: { key: FrameSubPart; label: string }[] = [
  { key: 'topPlate', label: '上中心板' },
  { key: 'bottomPlate', label: '下中心板' },
  { key: 'arms', label: '机臂与电机座' },
  { key: 'fasteners', label: '上板紧固' },
];

export default function PartDetailCard({
  part,
  onClose,
  lessons,
  framePart,
  onFramePart,
}: Props) {
  return (
    <section
      role="dialog"
      aria-label={`${part.name} 部件详情`}
      className="lab-light absolute inset-x-3 bottom-3 z-20 flex max-h-[calc(100%_-_24px)] flex-col overflow-y-auto rounded-2xl border border-slate-300/70 bg-white/95 p-4 shadow-[0_18px_45px_-20px_rgba(15,23,42,0.45)] backdrop-blur-md sm:inset-x-auto sm:bottom-5 sm:left-5 sm:w-[320px]"
    >
      <header className="flex items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 text-[10px] tracking-[0.16em] text-slate-500">
            <span className="font-mono text-slate-700">
              NO. {String(part.index).padStart(2, '0')}
            </span>
            <span className="text-slate-300">/</span>
            <span className="font-mono">{PART_TOTAL}</span>
            <span className="rounded border border-slate-300/80 bg-slate-50 px-1 py-px tracking-normal text-slate-500">
              {part.group}
            </span>
          </p>
          <h3 className="mt-1 flex items-baseline gap-1.5 text-base font-semibold text-slate-900">
            {part.name}
            <span className="text-[11px] font-normal text-slate-400">{part.count}</span>
          </h3>
          <p className="mt-0.5 text-[11px] tracking-wide text-slate-500">{part.nameEn}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭部件详情"
          className="rounded-full p-1 text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-slate-800"
        >
          <X size={15} />
        </button>
      </header>

      <dl className="mt-3 divide-y divide-slate-200/80 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5">
        {part.specs.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 py-1.5">
            <dt className="shrink-0 text-[11px] text-slate-500">{label}</dt>
            <dd className="text-right text-[11px] text-slate-800">{value}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-2.5 text-[11px] leading-[17px] text-slate-600">{part.note}</p>

      {part.id === 'frame_01' && onFramePart && (
        <div className="mt-3">
          <p className="text-[10px] tracking-[0.16em] text-slate-500">子项 · 点击对位</p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            {FRAME_ITEMS.map((item) => {
              const active = framePart === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onFramePart(item.key)}
                  aria-pressed={active}
                  className={[
                    'rounded-lg border px-2 py-1.5 text-[11px] transition-colors',
                    active
                      ? 'border-blue-500/60 bg-blue-50 font-medium text-blue-800'
                      : 'border-slate-300/80 text-slate-600 hover:border-slate-400 hover:bg-slate-50',
                  ].join(' ')}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {lessons && lessons.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {lessons.map((lesson) => (
            <button
              key={lesson.id}
              type="button"
              onClick={lesson.onClick}
              className="flex w-full items-center gap-2 rounded-xl border border-blue-500/40 bg-blue-50 px-3 py-2 text-left transition-colors hover:border-blue-600 hover:bg-blue-100"
            >
              <BookOpen size={13} className="shrink-0 text-blue-600" />
              <span className="flex-1 text-[11px] font-medium text-blue-800">
                打开{lesson.label}
              </span>
              <ArrowRight size={13} className="shrink-0 text-blue-500" />
            </button>
          ))}
        </div>
      )}

      <p className="mt-1.5 text-[10px] leading-4 text-slate-400">
        参数为教学示例口径，非出厂数据。
      </p>
    </section>
  );
}
