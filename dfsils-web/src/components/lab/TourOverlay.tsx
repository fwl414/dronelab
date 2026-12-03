import { Line } from '@react-three/drei';
import { PART_EXPLODE_LAYER } from '../../data/labLayers';
import type { TourStep } from '../../data/labTour';
import { EXPLODE_OFFSETS, PART_ANCHORS, type PartId } from './DroneModel';

/**
 * 导览关系线：画在机体坐标系里，随模型一起旋转缩放。
 * - 装配虚线：已拆开的部件从装配位到分离位，标出这一层是怎么取下来的
 * - 供电 / 信号连线：电池、电调、飞控、GPS 之间的走向，颜色与导览卡片的图例一致
 * 端点按部件锚点加当前层位的偏移换算，逐层展开时线仍然贴着部件。
 */

const LINK_COLORS = {
  power: '#f97316',
  signal: '#0ea5e9',
} as const;

/** 部件在当前层位下的位置：层已拆开时加上该层的分离偏移 */
function anchorAt(id: PartId, level: number): [number, number, number] | null {
  const base = PART_ANCHORS[id];
  if (!base) return null;
  const offset = EXPLODE_OFFSETS[id];
  const layer = PART_EXPLODE_LAYER[id];
  if (!offset || !layer || layer > level) return [...base];
  return [base[0] + offset[0], base[1] + offset[1], base[2] + offset[2]];
}

interface AssemblyGuide {
  id: PartId;
  from: [number, number, number];
  to: [number, number, number];
}

export default function TourOverlay({ step }: { step: TourStep | null }) {
  if (!step) return null;

  const level = step.explodeLevel;
  const guides: AssemblyGuide[] = [];
  for (const [rawId, offset] of Object.entries(EXPLODE_OFFSETS)) {
    const id = rawId as PartId;
    const layer = PART_EXPLODE_LAYER[id];
    const base = PART_ANCHORS[id];
    if (!base || !offset || !layer || layer > level) continue;
    guides.push({
      id,
      from: base,
      to: [base[0] + offset[0], base[1] + offset[1], base[2] + offset[2]],
    });
  }

  return (
    <group>
      {guides.map((guide) => (
        <Line
          key={`assembly-${guide.id}`}
          points={[guide.from, guide.to]}
          color="#94a3b8"
          lineWidth={1}
          dashed
          dashSize={0.055}
          gapSize={0.045}
          transparent
          opacity={0.75}
        />
      ))}

      {step.links?.map((link) => {
        const from = anchorAt(link.from, level);
        const to = anchorAt(link.to, level);
        if (!from || !to) return null;
        return (
          <Line
            key={`${link.kind}-${link.from}-${link.to}`}
            points={[from, to]}
            color={LINK_COLORS[link.kind]}
            lineWidth={2}
            dashed={link.kind === 'signal'}
            dashSize={0.06}
            gapSize={0.035}
          />
        );
      })}
    </group>
  );
}
