import { useEffect, useState } from 'react';
import { PartGlyph } from './PartGlyph';

/**
 * 卡片主图：有烘焙好的多角度图时显示 3D 渲染图，
 * 悬停按方位角轮播成旋转预览；还没烤好（或 WebGL 不可用）时退回立体矢量插画。
 */
export function PartThumb({
  partId,
  tone,
  frames,
}: {
  partId: string;
  tone: string;
  frames?: string[];
}) {
  const [frameIndex, setFrameIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const total = frames?.length ?? 0;

  // 悬停时按 220ms 换一帧，四帧转一圈；离开后回到默认视角
  useEffect(() => {
    if (!hovered || total < 2) return;
    const timer = window.setInterval(
      () => setFrameIndex((value) => (value + 1) % total),
      220,
    );
    return () => window.clearInterval(timer);
  }, [hovered, total]);

  useEffect(() => {
    if (!hovered) setFrameIndex(0);
  }, [hovered]);

  if (!frames?.length) {
    return <PartGlyph partId={partId} tone={tone} />;
  }

  return (
    <div
      className="relative h-full w-full"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <img
        src={frames[frameIndex] ?? frames[0]}
        alt=""
        draggable={false}
        className="h-full w-full object-contain transition-opacity duration-200"
      />
      {hovered && total > 1 && (
        <span className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/50 px-1.5 py-0.5 text-[10px] text-slate-200 backdrop-blur">
          旋转预览
        </span>
      )}
    </div>
  );
}
