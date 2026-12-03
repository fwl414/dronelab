import type { PartId } from '../components/lab/DroneModel';

/**
 * 3D 实验室 · 导览分步镜头
 * 每一步把相机推到固定机位，可同时指定拆解层位与几段关系线（供电 / 信号），
 * 配合一段讲解说明该层装配在看什么。
 * 机位是世界坐标（相机位置 + 观察点），与模型自身的 [0, -0.72, 0]、scale 1.35 变换对应；
 * 关系线端点用部件 ID，画线时再按锚点与当前层位换算，展开后也能贴住部件。
 */

export type TourLinkKind = 'power' | 'signal';

export interface TourLink {
  from: PartId;
  to: PartId;
  kind: TourLinkKind;
  /** 连线说明，显示在导览卡片的图例里 */
  label: string;
}

export interface TourStep {
  id: string;
  title: string;
  body: string;
  /** 相机位置（世界坐标） */
  camera: [number, number, number];
  /** 观察点（世界坐标） */
  target: [number, number, number];
  /** 该站使用的拆解层位：0 为整机，1–12 与层位控件一致 */
  explodeLevel: number;
  /** 该站的重点部件，用于高亮提示 */
  parts: PartId[];
  /** 装配空间里的供电 / 信号关系线 */
  links?: TourLink[];
  /** 本站的对应原理课：导览结尾可直接进课 */
  lesson?: { id: string; label: string };
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'overview',
    title: '整机与拆解概览',
    body: 'X 型四旋翼：四个动力组分别在四条机臂末端，机头朝前。整机先看布局，接着按 12 层装配顺序从上往下拆。',
    camera: [5.4, 3.7, 6.5],
    target: [0, -0.2, 0],
    explodeLevel: 0,
    parts: ['frame_01'],
  },
  {
    id: 'frame',
    title: '机架与折叠机臂',
    body: '上下两层碳板夹住机身，四条碳管机臂从根部的快拆夹块伸出。上板与紧固件拆开后，能看到飞控安装面与铝柱支撑。',
    camera: [2.7, 1.5, 3.3],
    target: [0, -0.15, 0],
    explodeLevel: 5,
    parts: ['frame_01'],
  },
  {
    id: 'power-train',
    title: '动力组：电机与桨',
    body: '臂端 CNC 镂空电机座固定外转子电机，桨夹把两叶桨压在电机轴上。电调把电池的直流电换成三相驱动，四个动力组里两正两反。',
    camera: [4.3, 2.4, 4.3],
    target: [1.55, -0.35, 1.55],
    explodeLevel: 7,
    parts: ['motor_01', 'prop_fr', 'esc_01'],
    links: [
      { from: 'battery_01', to: 'esc_01', kind: 'power', label: '电池 → 电调：6S 母线' },
      { from: 'esc_01', to: 'motor_01', kind: 'power', label: '电调 → 电机：三相驱动' },
      { from: 'fc_01', to: 'esc_01', kind: 'signal', label: '飞控 → 电调：PWM 指令' },
    ],
  },
  {
    id: 'flight-controller',
    title: '飞控与机载计算机',
    body: '黑色 Cube 飞控用减震垫装在机身中心，负责姿态解算与电机输出；红色机载计算机叠在上层板，跑视觉与航线任务。接收机把遥控通道转成总线报文。',
    camera: [1.9, 1.6, 2.6],
    target: [0, 0.15, 0.15],
    explodeLevel: 3,
    parts: ['fc_01', 'computer_01', 'rx_01'],
    links: [
      { from: 'fc_01', to: 'computer_01', kind: 'signal', label: '飞控 ↔ 机载计算机：串口' },
      { from: 'rx_01', to: 'fc_01', kind: 'signal', label: '接收机 → 飞控：SBUS' },
    ],
  },
  {
    id: 'gnss',
    title: 'GPS 与磁罗盘',
    body: '浅灰圆盘 GPS 用长桅杆抬高，远离动力线与碳板，内置磁罗盘一并避开了电磁干扰。航向来自罗盘，位置来自卫星，两者都进飞控做位置估计。',
    camera: [3.2, 2.6, -2.4],
    target: [0.35, 0.95, -0.3],
    explodeLevel: 1,
    parts: ['gps_01', 'fc_01'],
    links: [{ from: 'gps_01', to: 'fc_01', kind: 'signal', label: 'GPS / 罗盘 → 飞控：UART' }],
  },
  {
    id: 'power',
    title: '电池与起落架',
    body: '单包 LiPo 从机腹电池仓向前抽出，魔术贴绑带固定；电源模块采样电压电流并给航电供电。四条斜撑起落架把机身抬离地面，也留出了电池的拆装空间。',
    camera: [2.2, 0.1, 4.4],
    target: [0, -1.1, 0.5],
    explodeLevel: 11,
    parts: ['battery_01', 'bay_01', 'landing_01', 'pm_01'],
    links: [
      { from: 'battery_01', to: 'pm_01', kind: 'power', label: '电池 → 电源模块：5 V 航电' },
      { from: 'battery_01', to: 'esc_01', kind: 'power', label: '电池 → 电调：动力母线' },
    ],
    lesson: { id: 'power', label: '电池分电课' },
  },
];

/** 一站自动播放的停留时长（毫秒） */
export const TOUR_STEP_MS = 9000;
