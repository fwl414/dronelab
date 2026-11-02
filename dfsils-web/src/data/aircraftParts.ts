// 配件库数据：按整机系统分类的四旋翼部件清单
// id 与知识点、3D 部件共用，点击卡片即可打开对应的知识抽屉

export type PartCategoryId = 'structure' | 'propulsion' | 'avionics' | 'link' | 'power';

export interface PartCategory {
  id: PartCategoryId;
  /** 分类名 */
  label: string;
  /** 一句话说明该系统在整机中的职责 */
  summary: string;
}

export interface AircraftPart {
  /** 知识点 / 3D 部件 ID */
  id: string;
  name: string;
  /** 型号或规格描述 */
  model: string;
  /** 装机数量 */
  quantity: number;
  /** 在整机里的作用 */
  role: string;
  /** 关键参数，卡片上以标签展示 */
  specs: string[];
  category: PartCategoryId;
}

export const PART_CATEGORIES: PartCategory[] = [
  {
    id: 'structure',
    label: '机架结构',
    summary: '承力骨架与安装基准，决定轴距、刚性与设备布局',
  },
  {
    id: 'propulsion',
    label: '动力系统',
    summary: '产生推力并执行飞控的姿态控制指令',
  },
  {
    id: 'avionics',
    label: '飞控与导航',
    summary: '感知姿态与位置，完成解算、控制与任务计算',
  },
  {
    id: 'link',
    label: '通信链路',
    summary: '在飞机与地面之间传递指令、遥测与视频',
  },
  {
    id: 'power',
    label: '电源系统',
    summary: '供给能量、转换电压并计量电量',
  },
];

export const AIRCRAFT_PARTS: AircraftPart[] = [
  // 机架结构
  {
    id: 'frame_01',
    name: '机架与机臂',
    model: '650 级碳纤维折叠机架',
    quantity: 1,
    role: '上下碳板用铝柱撑开，四根碳管机臂经快拆夹块折叠；轴距决定桨盘面积与抗风能力。',
    specs: ['轴距 650mm', '碳板 3–6mm', '折叠快拆夹块'],
    category: 'structure',
  },
  {
    id: 'landing_01',
    name: '起落架',
    model: '斜撑泡棉起落架',
    quantity: 4,
    role: '四条斜撑把机腹设备抬离地面，泡棉护套与橡胶脚垫吸收落地冲击。',
    specs: ['离地 15–25cm', '泡棉 + 脚垫', '运输可折收'],
    category: 'structure',
  },
  {
    id: 'bay_01',
    name: '电池仓',
    model: '机腹托板 + 扎带限位',
    quantity: 1,
    role: '把电池固定在重心附近，减小俯仰与横滚的转动惯量，姿态响应更干脆。',
    specs: ['双扎带固定', '靠近重心', 'XT90 走线'],
    category: 'structure',
  },

  // 动力系统
  {
    id: 'motor_01',
    name: '无刷电机',
    model: 'U8 级外转子无刷电机',
    quantity: 4,
    role: '在电调驱动下带动桨叶产生升力；对角同向、相邻反向，反扭矩两两抵消。',
    specs: ['24–28V', '低 KV 大扭矩', 'M8 桨座'],
    category: 'propulsion',
  },
  {
    id: 'esc_01',
    name: '四合一电调',
    model: '四路无刷电调',
    quantity: 1,
    role: '把电池直流逆变成三相驱动四台电机，并执行飞控下发的 PWM / DShot 指令。',
    specs: ['单路 60–80A', 'PWM / DShot', '朝下散热齿'],
    category: 'propulsion',
  },
  {
    id: 'prop_fl',
    name: '前左螺旋桨',
    model: '两叶折叠桨 · CW',
    quantity: 1,
    role: '装在 M3 电机上顺时针旋转；与对角的后右桨同向，与相邻桨反向。',
    specs: ['顺时针 CW', '两叶折叠', 'M3 桨位'],
    category: 'propulsion',
  },
  {
    id: 'prop_fr',
    name: '前右螺旋桨',
    model: '两叶折叠桨 · CCW',
    quantity: 1,
    role: '装在 M1 电机上逆时针旋转；与对角的后左桨同向，反扭矩相互抵消。',
    specs: ['逆时针 CCW', '两叶折叠', 'M1 桨位'],
    category: 'propulsion',
  },
  {
    id: 'prop_bl',
    name: '后左螺旋桨',
    model: '两叶折叠桨 · CCW',
    quantity: 1,
    role: '装在 M2 电机上逆时针旋转；与前右桨同向，参与偏航差速控制。',
    specs: ['逆时针 CCW', '两叶折叠', 'M2 桨位'],
    category: 'propulsion',
  },
  {
    id: 'prop_br',
    name: '后右螺旋桨',
    model: '两叶折叠桨 · CW',
    quantity: 1,
    role: '装在 M4 电机上顺时针旋转；与前左桨同向，是姿态控制的主要执行面之一。',
    specs: ['顺时针 CW', '两叶折叠', 'M4 桨位'],
    category: 'propulsion',
  },

  // 飞控与导航
  {
    id: 'fc_01',
    name: '飞控',
    model: 'Pixhawk / Cube 级飞控',
    quantity: 1,
    role: '完成姿态解算与控制律运算，输出 PWM / DShot 给电调，并经 TELEM 口与地面站通信。',
    specs: ['IMU 双冗余', 'PWM / DShot', 'TELEM2 7Pin'],
    category: 'avionics',
  },
  {
    id: 'gps_01',
    name: 'GPS / RTK 天线',
    model: 'NEO 级圆盘天线',
    quantity: 1,
    role: '提供经纬度与高度，接入 RTK 差分后可达厘米级定位，是定点与返航的基础。',
    specs: ['L1 / L2 双频', 'RTK 厘米级', '远离图传 ≥ 10cm'],
    category: 'avionics',
  },
  {
    id: 'computer_01',
    name: '机载计算机',
    model: '红色机载计算模块',
    quantity: 1,
    role: '跑视觉、避障与航线规划，通过 MAVLink 把目标位置与速度指令下发给飞控。',
    specs: ['5V / 12V BEC 供电', 'MAVLink 网口 / USB', '需减震散热'],
    category: 'avionics',
  },

  // 通信链路
  {
    id: 'radio_01',
    name: '数传电台',
    model: '915MHz / 2.4GHz 数传',
    quantity: 1,
    role: '回传遥测数据并把地面站指令发回飞控，链路协议为 MAVLink。',
    specs: ['57600 波特率', 'MAVLink', '天线垂直向下'],
    category: 'link',
  },
  {
    id: 'rx_01',
    name: '遥控接收机',
    model: '双天线接收模块',
    quantity: 1,
    role: '接收遥控器的 2.4G 指令，以 SBUS / CRSF 送入飞控 RC IN，并负责失控保护。',
    specs: ['2.4G / SBUS / CRSF', '双天线 90°', 'Failsafe 失控保护'],
    category: 'link',
  },
  {
    id: 'vtx_01',
    name: '图传',
    model: '5.8G 图传发射模块',
    quantity: 1,
    role: '把相机画面以 5.8G 回传地面端，功率与频点需与同场飞手错开。',
    specs: ['25 / 200 / 600mW', '5V / 9V / 12V', '先接天线再上电'],
    category: 'link',
  },

  // 电源系统
  {
    id: 'battery_01',
    name: '动力电池',
    model: '6S 锂聚合物电池',
    quantity: 1,
    role: '整机能量源，经 XT90 同时供给电调与电源模块；放电倍率决定瞬时电流上限。',
    specs: ['22.2V 6S', 'XT90 插头', '存放 3.8V / 片'],
    category: 'power',
  },
  {
    id: 'pm_01',
    name: '电源模块',
    model: 'PM02 电源模块',
    quantity: 1,
    role: '分压采样电压与电流供飞控估算电量，同时输出 5V BEC 给接收机、GPS 等航电。',
    specs: ['分压 + 电流采样', '5V BEC', '参数须按规格填写'],
    category: 'power',
  },
];

/** 分类下的部件数量，用于筛选标签 */
export function countParts(categoryId: PartCategoryId): number {
  return AIRCRAFT_PARTS.filter((part) => part.category === categoryId).length;
}
