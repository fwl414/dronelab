/**
 * 机型参数唯一来源。
 * 页头、右侧规格、部件详情与原理课的读数都从这里取，
 * 避免同一台模型在不同位置出现互相矛盾的数字。
 *
 * 数值口径：按公开装配资料整理的教学示例，不是任何实机的出厂数据；
 * 机架重与整机参考质量分开记录，前者用于结构讲解，后者用于升力与续航估算。
 */

export const MODEL = {
  name: '四旋翼整机',
  code: 'DL650',
  version: 'v1.0',
  nature: '个人学习整理 · 非官方',
  layout: 'X 型四旋翼',
  /** 对角电机轴间距（mm） */
  wheelbaseMm: 650,
  /** 机架重（kg）：碳板、机臂、起落架与紧固件，不含动力与航电 */
  frameMassKg: 1.5,
  /** 整机参考质量（kg）：含一块 6S 电池，不含载荷 */
  referenceMassKg: 2.8,
  motor: '2812 级外转子',
  prop: '两叶折叠桨',
  battery: {
    cells: '6S LiPo',
    /** 串联电芯数：整包标称电压按它派生，面板与原理课不再各写一份 */
    cellCount: 6,
    /** 单芯标称电压（V） */
    nominalCellV: 3.7,
    capacityMah: 1300,
    cRate: 100,
  },
  /** 参数适用的机型范围 */
  applicability: '650 mm 级 X 型四旋翼教学机',
  /** 参数来源与口径 */
  source: '公开装配资料整理 · 教学示例口径',
  sourceNote: '数值用于课程对比与量级理解，不代表任何实机的出厂数据',
} as const;

export interface ModelSpec {
  key: string;
  label: string;
  /** 数值本身，不含单位 */
  value: string;
  /** 单位；无量纲时为空串 */
  unit: string;
  /** 这项参数表示什么 */
  meaning: string;
}

/** 规格条：布局与主要参数按同一份 MODEL 派生，单位单独一列 */
export const MODEL_SPECS: ModelSpec[] = [
  {
    key: 'layout',
    label: '布局',
    value: MODEL.layout,
    unit: '',
    meaning: '四个动力组在平面上的对称布置',
  },
  {
    key: 'wheelbase',
    label: '轴距',
    value: String(MODEL.wheelbaseMm),
    unit: 'mm',
    meaning: '对角两只电机轴之间的距离',
  },
  {
    key: 'frameMass',
    label: '机架重',
    value: `≈ ${MODEL.frameMassKg}`,
    unit: 'kg',
    meaning: '碳板、机臂、起落架与紧固件合计，不含动力与航电',
  },
  {
    key: 'referenceMass',
    label: '整机参考质量',
    value: `≈ ${MODEL.referenceMassKg}`,
    unit: 'kg',
    meaning: '机架、动力、航电与一块 6S 电池的合计，不含载荷',
  },
  {
    key: 'motor',
    label: '电机',
    value: '外转子',
    unit: '',
    meaning: '四只同型号外转子无刷电机',
  },
  {
    key: 'prop',
    label: '桨',
    value: '两叶折叠',
    unit: '',
    meaning: '两叶折叠桨，装箱时可沿铰链收拢',
  },
  {
    key: 'battery',
    label: '电池',
    value: `${MODEL.battery.cells} · ${MODEL.battery.capacityMah} mAh`,
    unit: '',
    meaning: '一块 6S 锂聚合物电池，容量、放电倍率与压降见电池详情',
  },
  {
    key: 'nominalVoltage',
    label: '标称电压',
    // 串数 × 单芯标称电压：与原理课的相电压换算读同一个数
    value: (MODEL.battery.cellCount * MODEL.battery.nominalCellV).toFixed(1),
    unit: 'V',
    meaning: '6 颗电芯串联的标称电压，满电约 25.2 V',
  },
];
