import type { PartId } from '../components/lab/DroneModel';
import { MODEL } from './labSpecs';

/**
 * 部件清单：编号、中英文名、分组与参数表。
 * 数值按这套六轴级教学机的装配口径整理成示例值，用于对照视频里的参数卡密度，
 * 不代表任何一台实机的出厂数据。
 */

export type PartGroup = '机架结构' | '飞控系统' | '动力系统' | '链路系统';

export interface LabPart {
  id: PartId;
  /** 清单编号：01 起，与右侧列表和详情卡保持一致 */
  index: number;
  name: string;
  nameEn: string;
  group: PartGroup;
  /** 该编号代表的数量，例如四支桨各自成项、电机成组 */
  count: string;
  /** 参数表：标签 + 值 */
  specs: [string, string][];
  /** 一句话说明这个部件在整机里的角色 */
  note: string;
}

export const PART_GROUPS: PartGroup[] = ['机架结构', '飞控系统', '动力系统', '链路系统'];

export const LAB_PARTS: LabPart[] = [
  {
    id: 'frame_01',
    index: 1,
    name: '机架与机臂',
    nameEn: 'Frame & Arms',
    group: '机架结构',
    count: '×1',
    specs: [
      ['布局', MODEL.layout],
      ['轴距', `≈ ${MODEL.wheelbaseMm} mm`],
      ['中心板', '2.0 mm 碳板 ×2'],
      ['机臂', 'φ25 mm 碳管 · 夹块快拆'],
      ['机架重', `≈ ${MODEL.frameMassKg} kg`],
      ['整机参考质量', `≈ ${MODEL.referenceMassKg} kg（含 6S 电池）`],
    ],
    note: '所有部件的安装基准：机臂从中心板伸出，臂端装电机座。',
  },
  {
    id: 'landing_01',
    index: 2,
    name: '起落架',
    nameEn: 'Landing Gear',
    group: '机架结构',
    count: '×4',
    specs: [
      ['形式', '四条斜撑'],
      ['管径', 'φ12 mm'],
      ['离地高度', '≈ 180 mm'],
      ['单支重量', '≈ 28 g'],
    ],
    note: '把机身抬离地面，给机腹的电池、电调与图传留出空间。',
  },
  {
    id: 'fc_01',
    index: 3,
    name: '飞控',
    nameEn: 'Flight Controller',
    group: '飞控系统',
    count: '×1',
    specs: [
      ['尺寸', '62 × 42 × 22 mm'],
      ['重量', '≈ 68 g'],
      ['供电', '5 V / 1 A'],
      ['接口', '8 路 PWM · 2×UART'],
      ['传感器', '陀螺 + 加速度 + 气压'],
    ],
    note: '整机的中枢：读传感器、算姿态、给四个电调下发转速指令。',
  },
  {
    id: 'computer_01',
    index: 4,
    name: '机载计算机',
    nameEn: 'Companion Computer',
    group: '飞控系统',
    count: '×1',
    specs: [
      ['尺寸', '105 × 70 × 32 mm'],
      ['重量', '≈ 220 g'],
      ['功耗', '5–15 W'],
      ['接口', '2×USB-A · RJ45 · HDMI'],
    ],
    note: '跑视觉与任务逻辑，通过串口和飞控交换指令，不直接控制电机。',
  },
  {
    id: 'gps_01',
    index: 5,
    name: 'GPS 天线',
    nameEn: 'GPS Antenna',
    group: '飞控系统',
    count: '×1',
    specs: [
      ['天线直径', 'φ 65 mm'],
      ['重量', '≈ 42 g'],
      ['桅杆高度', '120 mm'],
      ['输出', 'UART · 10 Hz'],
      ['支持', 'GPS + GLONASS'],
    ],
    note: '桅杆把天线抬到桨盘以上，尽量避开电机与电源线的磁干扰。',
  },
  {
    id: 'pm_01',
    index: 6,
    name: '电源模块',
    nameEn: 'Power Module',
    group: '飞控系统',
    count: '×1',
    specs: [
      ['输入', '6S（18–26 V）'],
      ['输出', '5 V / 3 A'],
      ['电流量程', '0–90 A'],
      ['重量', '≈ 18 g'],
    ],
    note: '把电池电压分给电调，同时把电压电流报给飞控做低压保护。',
  },
  {
    id: 'rx_01',
    index: 7,
    name: '遥控接收机',
    nameEn: 'RC Receiver',
    group: '飞控系统',
    count: '×1',
    specs: [
      ['尺寸', '36 × 22 × 10 mm'],
      ['重量', '≈ 8 g'],
      ['通道', '16 通道'],
      ['协议', 'SBUS / CRSF'],
    ],
    note: '接收遥控器的通道信号，转成飞控能读的总线报文。',
  },
  {
    id: 'motor_01',
    index: 8,
    name: '无刷电机',
    nameEn: 'Brushless Motor',
    group: '动力系统',
    count: '×4',
    specs: [
      ['型号', MODEL.motor],
      ['定子尺寸', '28 × 12 mm'],
      ['外径 × 高', '35 × 26 mm'],
      ['重量', '≈ 78 g / 个'],
      ['输入', '6S 母线'],
      ['最大连续电流', '≈ 28 A'],
      ['安装', '4 × M3 底座沉孔'],
    ],
    note: '外转子直接带动桨叶，四只电机靠转速差产生升力与转向力矩。',
  },
  {
    id: 'prop_fr',
    index: 9,
    name: '前右桨',
    nameEn: 'Front Right Prop',
    group: '动力系统',
    count: '×1',
    specs: [
      ['规格', '15 × 5.5 in 两叶'],
      ['重量', '≈ 22 g'],
      ['旋向', 'CCW'],
      ['安装', 'M8 桨夹'],
    ],
    note: '右前位的反桨，与对角桨同向，相邻桨反向以抵消反扭矩。',
  },
  {
    id: 'prop_fl',
    index: 10,
    name: '前左桨',
    nameEn: 'Front Left Prop',
    group: '动力系统',
    count: '×1',
    specs: [
      ['规格', '15 × 5.5 in 两叶'],
      ['重量', '≈ 22 g'],
      ['旋向', 'CW'],
      ['安装', 'M8 桨夹'],
    ],
    note: '左前位的正桨，与前右桨旋向相反。',
  },
  {
    id: 'prop_br',
    index: 11,
    name: '后右桨',
    nameEn: 'Rear Right Prop',
    group: '动力系统',
    count: '×1',
    specs: [
      ['规格', '15 × 5.5 in 两叶'],
      ['重量', '≈ 22 g'],
      ['旋向', 'CW'],
      ['安装', 'M8 桨夹'],
    ],
    note: '右后位的正桨，与前左桨同向、与前右桨反向。',
  },
  {
    id: 'prop_bl',
    index: 12,
    name: '后左桨',
    nameEn: 'Rear Left Prop',
    group: '动力系统',
    count: '×1',
    specs: [
      ['规格', '15 × 5.5 in 两叶'],
      ['重量', '≈ 22 g'],
      ['旋向', 'CCW'],
      ['安装', 'M8 桨夹'],
    ],
    note: '左后位的反桨，与前右桨同向，形成对角同向的布局。',
  },
  {
    id: 'esc_01',
    index: 13,
    name: '电调',
    nameEn: 'ESC',
    group: '动力系统',
    count: '×1',
    specs: [
      ['集成', '四合一'],
      ['持续电流', '45 A × 4'],
      ['峰值电流', '60 A / 10 s'],
      ['输入', '6S 母线'],
      ['尺寸', '68 × 45 × 18 mm'],
      ['重量', '≈ 96 g'],
    ],
    note: '把直流母线斩成三相，按飞控指令改变换相频率来调速。',
  },
  {
    id: 'battery_01',
    index: 14,
    name: '动力电池',
    nameEn: 'LiPo Battery',
    group: '动力系统',
    count: '×1',
    specs: [
      ['电芯', MODEL.battery.cells],
      ['容量', `${MODEL.battery.capacityMah} mAh`],
      ['放电倍率', `${MODEL.battery.cRate}C`],
      ['尺寸', '78 × 42 × 35 mm'],
      ['重量', '≈ 235 g'],
      ['插头', 'XT90'],
    ],
    note: '整机唯一的能量来源，压降会随放电电流增大而变明显。',
  },
  {
    id: 'bay_01',
    index: 15,
    name: '电池仓',
    nameEn: 'Battery Bay',
    group: '动力系统',
    count: '×1',
    specs: [
      ['形式', '托板 + 围框'],
      ['内宽', '46 mm'],
      ['绑带', '2 条魔术贴'],
      ['承重', '≤ 400 g'],
    ],
    note: '把电池固定在重心附近，同时约束电池不在机动中移位。',
  },
  {
    id: 'radio_01',
    index: 16,
    name: '数传电台',
    nameEn: 'Telemetry Radio',
    group: '链路系统',
    count: '×1',
    specs: [
      ['频段', '433 MHz'],
      ['发射功率', '500 mW'],
      ['理论距离', '≈ 2 km'],
      ['重量', '≈ 12 g'],
    ],
    note: '和地面站交换航点、参数与状态，带宽低但距离远。',
  },
  {
    id: 'vtx_01',
    index: 17,
    name: '图传',
    nameEn: 'Video Transmitter',
    group: '链路系统',
    count: '×1',
    specs: [
      ['频段', '5.8 GHz'],
      ['发射功率', '600 mW'],
      ['延迟', '≈ 35 ms'],
      ['重量', '≈ 18 g'],
    ],
    note: '把机载画面实时传回地面，和数传分工：一个传视频，一个传数据。',
  },
  {
    id: 'gimbal_01',
    index: 18,
    name: '云台相机',
    nameEn: 'Gimbal Camera',
    group: '链路系统',
    count: '×1',
    specs: [
      ['控制轴', '三轴 · 航向 / 横滚 / 俯仰'],
      ['俯仰行程', '± 45°'],
      ['重量', '≈ 118 g'],
      ['挂载', '机腹减震板'],
    ],
    note: '三个无刷电机反向抵消机体姿态，相机在空中保持指向不变。',
  },
];

export const PART_TOTAL = LAB_PARTS.length;

export const findPart = (id: string | null): LabPart | undefined =>
  id ? LAB_PARTS.find((part) => part.id === id) : undefined;
