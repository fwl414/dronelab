import type { PartId } from '../components/lab/DroneModel';

/**
 * 12 层装配拆解配置。
 * 层号 1 是最上层（GPS 圆盘与桅杆），12 是最下层（起落架），0 表示完整装配。
 * frame_01 的紧固件、上下中心板与机臂分属第 4、5、8、10 层，
 * 由 DroneModel 按子装配拆开，因此这里统一记作 frame_01。
 */
export interface ExplodeLayer {
  level: number;
  /** 层名：层位控件、导览站与提示文案共用 */
  name: string;
  /** 该层拆开时露出的部件 */
  parts: PartId[];
}

export const EXPLODE_LAYERS: ExplodeLayer[] = [
  { level: 1, name: 'GPS 圆盘与桅杆', parts: ['gps_01'] },
  { level: 2, name: '辅助航电', parts: ['computer_01'] },
  { level: 3, name: '飞控层', parts: ['fc_01', 'rx_01'] },
  { level: 4, name: '上板紧固与支撑', parts: ['frame_01'] },
  { level: 5, name: '上中心板', parts: ['frame_01'] },
  { level: 6, name: '四桨', parts: ['prop_fl', 'prop_fr', 'prop_bl', 'prop_br'] },
  { level: 7, name: '电机', parts: ['motor_01'] },
  { level: 8, name: '机臂与电机座', parts: ['frame_01'] },
  { level: 9, name: '动力分路与链路模块', parts: ['esc_01', 'pm_01', 'radio_01', 'vtx_01'] },
  { level: 10, name: '下中心板', parts: ['frame_01', 'gimbal_01'] },
  { level: 11, name: '电池与电池仓', parts: ['battery_01', 'bay_01'] },
  { level: 12, name: '起落架', parts: ['landing_01'] },
];

export const EXPLODE_LEVEL_MAX = EXPLODE_LAYERS.length;

/** 部件所属层号：机架按子装配分层，不在这里登记 */
export const PART_EXPLODE_LAYER = Object.fromEntries(
  EXPLODE_LAYERS.flatMap((layer) =>
    layer.parts
      .filter((part) => part !== 'frame_01')
      .map((part) => [part, layer.level] as const),
  ),
) as Partial<Record<PartId, number>>;

/** 层位文案：0 显示完整装配，其它层取配置里的层名 */
export const layerName = (level: number): string =>
  level <= 0
    ? '完整装配'
    : (EXPLODE_LAYERS.find((layer) => layer.level === level)?.name ?? '完整装配');
