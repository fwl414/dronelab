import { ChevronLeft, ChevronRight, X } from 'lucide-react';

/**
 * 首次进入的三步引导：压暗舞台、用虚线环圈出该点的地方，配一张贴边说明气泡。
 * 气泡固定左上角，不压在模型与部件卡上，环内仍可直接操作。
 * 只看一次（看过写入本地），之后可从标题行的「引导」重新打开。
 */

interface GuideStep {
  title: string;
  body: string;
  /** 高亮环的位置与尺寸，按舞台百分比给，适配不同宽度 */
  ring: { left: string; top: string; width: number; height: number };
}

export const GUIDE_STEPS: GuideStep[] = [
  {
    title: '① 先点一台电机',
    body: '机臂末端那圈铜色的圆柱就是无刷电机。转到能看见它的角度，点一下。',
    ring: { left: '55%', top: '70%', width: 200, height: 180 },
  },
  {
    title: '② 参数卡在左下角',
    body: '选中后左下角出现编号、中英文名与参数表；关掉卡片，镜头会回到原来的机位。',
    ring: { left: '21%', top: '82%', width: 350, height: 300 },
  },
  {
    title: '③ 原理和导览都在底部',
    body: '点「原理」看升力怎么产生，点「导览」按六站把整机走一遍。两条路都不影响拆解。',
    ring: { left: '78%', top: '94%', width: 440, height: 60 },
  },
];

interface Props {
  step: number;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}

export default function LabGuide({ step, onNext, onPrev, onClose }: Props) {
  const current = GUIDE_STEPS[step];
  if (!current) return null;
  const isLast = step === GUIDE_STEPS.length - 1;
  /** 环在左侧时气泡去右上，环在右侧时气泡留在左上：始终避开被讲解的部件 */
  const ringOnLeft = parseFloat(current.ring.left) < 45;

  return (
    <div className="pointer-events-none absolute inset-0 z-40">
      {/* 高亮环：环内透明，环外用超大阴影把整块舞台压暗 */}
      <div
        className="pointer-events-none absolute rounded-2xl border-2 border-dashed border-blue-500/80"
        style={{
          left: current.ring.left,
          top: current.ring.top,
          width: current.ring.width,
          height: current.ring.height,
          transform: 'translate(-50%, -50%)',
          boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.28)',
        }}
      >
        <span className="lab-ring-pulse absolute inset-0 block rounded-2xl border border-blue-400/60" />
      </div>

      <section
        role="dialog"
        aria-label="3D 实验室新手引导"
        className={[
          'pointer-events-auto absolute top-4 w-[318px] max-w-[calc(100%-2rem)] rounded-2xl border border-slate-300/70 bg-white/95 p-4 shadow-[0_18px_45px_-20px_rgba(15,23,42,0.45)] backdrop-blur-md sm:top-6',
          ringOnLeft ? 'right-4 sm:right-6' : 'left-4 sm:left-6',
        ].join(' ')}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[10px] tracking-[0.2em] text-slate-500">
              GUIDE · {step + 1}/{GUIDE_STEPS.length}
            </p>
            <h3 className="mt-1 text-[15px] font-semibold text-slate-900">{current.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭引导"
            className="rounded-full p-1 text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-slate-800"
          >
            <X size={14} />
          </button>
        </div>

        <p className="mt-2 text-[12px] leading-[19px] text-slate-600">{current.body}</p>

        <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] text-slate-500 transition-colors hover:text-slate-900"
          >
            跳过
          </button>
          <div className="flex items-center gap-1.5">
            {step > 0 && (
              <button
                type="button"
                onClick={onPrev}
                className="inline-flex items-center gap-0.5 rounded-full border border-slate-300/80 px-2.5 py-1 text-[11px] text-slate-600 transition-colors hover:border-slate-400"
              >
                <ChevronLeft size={12} />
                上一步
              </button>
            )}
            <button
              type="button"
              onClick={isLast ? onClose : onNext}
              className="inline-flex items-center gap-0.5 rounded-full bg-slate-900 px-3 py-1 text-[11px] font-medium text-white transition-colors hover:bg-slate-700"
            >
              {isLast ? '开始体验' : '下一步'}
              {!isLast && <ChevronRight size={12} />}
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex justify-center gap-1">
          {GUIDE_STEPS.map((item, index) => (
            <span
              key={item.title}
              className={[
                'h-1 rounded-full transition-all',
                index === step ? 'w-4 bg-slate-900' : 'w-1 bg-slate-300',
              ].join(' ')}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
