/**
 * 接线模拟器的内置配件库与完整示例。
 * 焊盘坐标是相对配件卡片的百分比，net 用于判卷时的电平/信号匹配。
 */

export type PadNet =
  | 'GND'
  | 'VBAT'
  | '5V'
  | '3V3'
  | 'SIG1'
  | 'SIG2'
  | 'SIG3'
  | 'SIG4'
  | 'M1A'
  | 'M1B'
  | 'M1C'
  | 'M2A'
  | 'M2B'
  | 'M2C'
  | 'M3A'
  | 'M3B'
  | 'M3C'
  | 'M4A'
  | 'M4B'
  | 'M4C'
  | 'MOTOR_A'
  | 'MOTOR_B'
  | 'MOTOR_C'
  | 'UART_TX'
  | 'UART_RX'
  | 'VIDEO'
  | 'LED'
  | 'BUZZ_P'
  | 'BUZZ_N'
  | 'RF'
  | 'CURRENT';

export type PartCategory =
  | 'power'
  | 'flight'
  | 'propulsion'
  | 'video'
  | 'radio'
  | 'peripheral';

export interface WiringPad {
  id: string;
  label: string;
  /** 相对配件卡片的百分比坐标 */
  x: number;
  y: number;
  net: PadNet;
  /** 该焊盘是 5V/3V3 电源输出，用于检测多电源并联冲突 */
  source?: boolean;
}

export interface WiringPartSpec {
  id: string;
  name: string;
  category: PartCategory;
  width: number;
  height: number;
  description: string;
  pads: WiringPad[];
  /** 判卷时要求必须接线的焊盘 */
  requiredPads: string[];
}

export interface PlacedPart {
  instanceId: string;
  partId: string;
  x: number;
  y: number;
  /** 水平镜像后焊盘落在另一侧，仅影响显示与连线锚点 */
  mirror?: boolean;
}

export interface WireEnd {
  instanceId: string;
  padId: string;
}

export interface Wire {
  id: string;
  from: WireEnd;
  to: WireEnd;
}

export const PART_CATEGORY_LABELS: Record<PartCategory, string> = {
  power: '电源',
  flight: '飞控 / 电调',
  propulsion: '动力',
  video: '图传 / 相机',
  radio: '接收 / 导航',
  peripheral: '外设',
};

/** 画布逻辑尺寸，缩放时只改变显示比例，不改变坐标 */
export const WIRING_CANVAS = { width: 1440, height: 900 };

const pad = (
  id: string,
  label: string,
  x: number,
  y: number,
  net: PadNet,
  source = false,
): WiringPad => ({ id, label, x, y, net, source });

export const WIRING_PARTS: WiringPartSpec[] = [
  {
    id: 'fc',
    name: 'F722 飞控',
    category: 'flight',
    width: 240,
    height: 260,
    description: '主控与电源管理，提供 5V/3V3 输出和四路电机信号。',
    requiredPads: ['bat', 'gnd', 'm1', 'm2', 'm3', 'm4'],
    pads: [
      pad('bat', 'BAT', 3, 12, 'VBAT'),
      pad('gnd', 'GND', 3, 21, 'GND'),
      pad('cur', 'CUR', 3, 30, 'CURRENT'),
      pad('3v3', '3V3', 3, 48, '3V3', true),
      pad('m1', 'M1', 12, 97, 'SIG1'),
      pad('m2', 'M2', 24, 97, 'SIG2'),
      pad('m3', 'M3', 36, 97, 'SIG3'),
      pad('m4', 'M4', 48, 97, 'SIG4'),
      // 右列依次是外设供电与信号，与右侧外设自上而下对齐
      pad('5v', '5V', 97, 4, '5V', true),
      pad('pgnd', 'GND', 97, 10, 'GND'),
      pad('s1', 'S1 · TX', 97, 18, 'UART_TX'),
      pad('r1', 'R1 · RX', 97, 27, 'UART_RX'),
      pad('s2', 'S2 · TX', 97, 36, 'UART_TX'),
      pad('r2', 'R2 · RX', 97, 45, 'UART_RX'),
      pad('cam', 'CAM', 97, 55, 'VIDEO'),
      pad('vtx', 'VTX', 97, 64, 'VIDEO'),
      pad('led', 'LED', 97, 73, 'LED'),
      pad('buz+', 'BUZ+', 97, 84, 'BUZZ_P'),
      pad('buz-', 'BUZ-', 97, 93, 'BUZZ_N'),
    ],
  },
  {
    id: 'esc',
    name: '四合一电调',
    category: 'flight',
    width: 290,
    height: 260,
    description: '接收飞控电机信号，把电池电压分配到四路三相输出。',
    requiredPads: ['bat+', 'bat-', 'm1', 'm2', 'm3', 'm4'],
    pads: [
      pad('bat+', 'BAT+', 10, 3, 'VBAT'),
      pad('bat-', 'BAT-', 19, 3, 'GND'),
      pad('cur', 'CUR', 28, 3, 'CURRENT'),
      pad('m1', 'M1', 50, 3, 'SIG1'),
      pad('m2', 'M2', 61, 3, 'SIG2'),
      pad('m3', 'M3', 72, 3, 'SIG3'),
      pad('m4', 'M4', 83, 3, 'SIG4'),
      pad('m1a', 'M1A', 3, 36, 'M1A'),
      pad('m1b', 'M1B', 3, 44, 'M1B'),
      pad('m1c', 'M1C', 3, 52, 'M1C'),
      pad('m2a', 'M2A', 3, 62, 'M2A'),
      pad('m2b', 'M2B', 3, 70, 'M2B'),
      pad('m2c', 'M2C', 3, 78, 'M2C'),
      pad('m3a', 'M3A', 97, 36, 'M3A'),
      pad('m3b', 'M3B', 97, 44, 'M3B'),
      pad('m3c', 'M3C', 97, 52, 'M3C'),
      pad('m4a', 'M4A', 97, 62, 'M4A'),
      pad('m4b', 'M4B', 97, 70, 'M4B'),
      pad('m4c', 'M4C', 97, 78, 'M4C'),
    ],
  },
  {
    id: 'battery',
    name: '6S 锂电池',
    category: 'power',
    width: 170,
    height: 100,
    description: '整机主电源，XT60 输出正负极。',
    requiredPads: ['pos', 'neg'],
    pads: [pad('pos', 'XT60+', 97, 28, 'VBAT'), pad('neg', 'XT60-', 97, 70, 'GND')],
  },
  {
    id: 'xt60',
    name: 'XT60 电源线',
    category: 'power',
    width: 160,
    height: 80,
    description: '主电源分线，把电池接到电调与飞控。',
    requiredPads: ['pos', 'neg'],
    pads: [pad('pos', '+', 6, 50, 'VBAT'), pad('neg', '-', 94, 50, 'GND')],
  },
  {
    id: 'capacitor',
    name: '1000µF 电容',
    category: 'power',
    width: 160,
    height: 90,
    description: '吸收电调开关瞬间的电压尖峰，必须跨接在电源正负极。',
    requiredPads: ['pos', 'neg'],
    pads: [pad('pos', '正极', 6, 45, 'VBAT'), pad('neg', '负极', 94, 45, 'GND')],
  },
  {
    id: 'motor',
    name: '2207 电机',
    category: 'propulsion',
    width: 160,
    height: 110,
    description: '三相无刷电机，按电调三相输出逐相对接。',
    requiredPads: ['a', 'b', 'c'],
    pads: [
      pad('a', 'A', 97, 26, 'MOTOR_A'),
      pad('b', 'B', 97, 46, 'MOTOR_B'),
      pad('c', 'C', 97, 66, 'MOTOR_C'),
    ],
  },
  {
    id: 'rx',
    name: 'ELRS 接收机',
    category: 'radio',
    width: 200,
    height: 130,
    description: '遥控链路接收机，串口与飞控交叉连接。',
    requiredPads: ['5v', 'gnd', 'tx', 'rx'],
    pads: [
      pad('5v', '5V', 4, 22, '5V'),
      pad('gnd', 'GND', 4, 38, 'GND'),
      pad('tx', 'TX', 4, 56, 'UART_TX'),
      pad('rx', 'RX', 4, 74, 'UART_RX'),
      pad('ipex', 'IPEX', 97, 26, 'RF'),
    ],
  },
  {
    id: 'gps',
    name: '通用 GPS',
    category: 'radio',
    width: 200,
    height: 140,
    description: '定位模块，供电后通过串口回传星数与坐标。',
    requiredPads: ['vcc', 'gnd', 'tx', 'rx'],
    pads: [
      pad('vcc', 'VCC', 4, 22, '5V'),
      pad('gnd', 'GND', 4, 38, 'GND'),
      pad('tx', 'TX', 4, 56, 'UART_TX'),
      pad('rx', 'RX', 4, 74, 'UART_RX'),
    ],
  },
  {
    id: 'vtx',
    name: '模拟图传',
    category: 'video',
    width: 210,
    height: 160,
    description: '把摄像头画面调制到 5.8G 发射，支持 7-26V 直接供电。',
    requiredPads: ['vin', 'gnd', 'video'],
    pads: [
      pad('vin', '7-26V IN', 4, 20, 'VBAT'),
      pad('gnd', 'GND', 4, 36, 'GND'),
      pad('video', 'VIDEO', 4, 54, 'VIDEO'),
      pad('5vout', '5V OUT', 4, 72, '5V', true),
      pad('ipex', 'IPEX', 97, 22, 'RF'),
    ],
  },
  {
    id: 'camera',
    name: '模拟摄像头',
    category: 'video',
    width: 190,
    height: 120,
    description: '输出模拟视频信号，通常由图传的 5V 输出供电。',
    requiredPads: ['5v', 'gnd', 'vid'],
    pads: [
      pad('5v', '5V', 4, 26, '5V'),
      pad('gnd', 'GND', 4, 46, 'GND'),
      pad('vid', 'VID', 4, 66, 'VIDEO'),
    ],
  },
  {
    id: 'led',
    name: 'LED 灯条',
    category: 'peripheral',
    width: 190,
    height: 110,
    description: '可编程灯条，DIN 接飞控 LED 焊盘；多根灯条按 DOUT → DIN 串接。',
    requiredPads: ['5v', 'din', 'gnd'],
    pads: [
      pad('5v', '5V', 4, 24, '5V'),
      pad('din', 'DIN', 4, 46, 'LED'),
      pad('dout', 'DOUT', 97, 46, 'LED'),
      pad('gnd', 'GND', 4, 68, 'GND'),
    ],
  },
  {
    id: 'buzzer',
    name: '有源蜂鸣器',
    category: 'peripheral',
    width: 160,
    height: 90,
    description: '上电与解锁提示音，注意正负极性。',
    requiredPads: ['pos', 'neg'],
    pads: [pad('pos', '+', 6, 36, 'BUZZ_P'), pad('neg', '-', 94, 36, 'BUZZ_N')],
  },
  {
    id: 'antenna',
    name: '5.8G 图传天线',
    category: 'video',
    width: 150,
    height: 100,
    description: 'IPEX 接口天线，接图传射频输出。',
    requiredPads: ['ipex'],
    pads: [pad('ipex', 'IPEX', 50, 50, 'RF')],
  },
];

export const PART_MAP: Record<string, WiringPartSpec> = Object.fromEntries(
  WIRING_PARTS.map((part) => [part.id, part]),
);

export const getPad = (partId: string, padId: string): WiringPad | undefined =>
  PART_MAP[partId]?.pads.find((item) => item.id === padId);

/** 飞控端口资源：把焊盘按真实端口分组，用于端口占用表与冲突提示 */
export type FcPortType = 'UART' | 'VIDEO' | 'LED' | 'BUZZER' | 'ADC';

export interface FcPortSpec {
  id: string;
  label: string;
  type: FcPortType;
  /** 该端口占用的飞控焊盘 ID */
  pads: string[];
  note: string;
}

export const FC_PORTS: FcPortSpec[] = [
  { id: 'uart1', label: 'UART1', type: 'UART', pads: ['s1', 'r1'], note: '遥控接收 / 数传' },
  { id: 'uart2', label: 'UART2', type: 'UART', pads: ['s2', 'r2'], note: 'GPS / 罗盘' },
  { id: 'cam', label: 'CAM IN', type: 'VIDEO', pads: ['cam'], note: '摄像头视频输入' },
  { id: 'vtx', label: 'VTX OUT', type: 'VIDEO', pads: ['vtx'], note: '图传视频输出' },
  { id: 'led', label: 'LED', type: 'LED', pads: ['led'], note: '可编程灯条' },
  { id: 'buzzer', label: 'BUZZER', type: 'BUZZER', pads: ['buz+', 'buz-'], note: '有源蜂鸣器' },
  { id: 'adc', label: 'BAT / CUR', type: 'ADC', pads: ['bat', 'cur'], note: '电压与电流检测' },
];

/** 航电功耗画像：用于电池负载与 BEC 余量计算，不含动力电机推力电流 */
export type PowerRail = '5V' | 'VBAT';

export interface PowerProfile {
  rail: PowerRail;
  typicalA: number;
  peakA: number;
  /** 非标准供电焊盘，例如蜂鸣器由 BUZ+ 开关供电 */
  powerNets?: PadNet[];
}

export const POWER_PROFILES: Record<string, PowerProfile> = {
  fc: { rail: '5V', typicalA: 0.12, peakA: 0.22 },
  rx: { rail: '5V', typicalA: 0.06, peakA: 0.12 },
  gps: { rail: '5V', typicalA: 0.05, peakA: 0.08 },
  led: { rail: '5V', typicalA: 0.18, peakA: 0.35 },
  camera: { rail: '5V', typicalA: 0.2, peakA: 0.3 },
  buzzer: { rail: '5V', typicalA: 0.03, peakA: 0.03, powerNets: ['BUZZ_P'] },
  vtx: { rail: 'VBAT', typicalA: 0.35, peakA: 0.8 },
  esc: { rail: 'VBAT', typicalA: 0.12, peakA: 0.25 },
};

/** 6S 1300mAh 100C 电池参数 */
export const BATTERY_PACK = {
  cells: 6,
  nominalV: 22.2,
  capacityAh: 1.3,
  maxCRate: 100,
  maxDischargeA: 130,
};

/** 飞控 5V BEC 输出能力 */
export const FC_BEC = { voltageV: 5, maxA: 3 };

/** 完整示例的摆位：按真实整机装配关系排布，焊盘朝向相邻配件 */
interface PresetPlacement {
  partId: string;
  x: number;
  y: number;
  /** 水平镜像：焊盘改到另一侧，用于放在电源/信号源右边的配件 */
  mirror?: boolean;
}

const PRESET_LAYOUT: Record<string, PresetPlacement> = {
  // 电源：电池 → XT60 → 电容/电调，贴着飞控左侧与电调上方
  battery: { partId: 'battery', x: 80, y: 420 },
  xt60: { partId: 'xt60', x: 260, y: 400 },
  capacitor: { partId: 'capacitor', x: 470, y: 370 },
  // 飞控在上、电调在下，飞控底部电机信号直落电调顶部
  fc: { partId: 'fc', x: 600, y: 110 },
  esc: { partId: 'esc', x: 520, y: 470 },
  // 电机贴着电调左右两侧，三相线不再横穿画布
  motor1: { partId: 'motor', x: 320, y: 520 },
  motor2: { partId: 'motor', x: 320, y: 650 },
  motor3: { partId: 'motor', x: 860, y: 520, mirror: true },
  motor4: { partId: 'motor', x: 860, y: 650, mirror: true },
  // 外设全部对齐飞控右列焊盘，自上而下与焊盘顺序一致
  rx: { partId: 'rx', x: 930, y: 110 },
  gps: { partId: 'gps', x: 930, y: 250 },
  camera: { partId: 'camera', x: 930, y: 390 },
  vtx: { partId: 'vtx', x: 930, y: 545 },
  antenna: { partId: 'antenna', x: 1195, y: 570 },
  led: { partId: 'led', x: 930, y: 720 },
  buzzer: { partId: 'buzzer', x: 1160, y: 720 },
};

/** 全部可选连接；机型方案按实例清单过滤。电机按 M1–M4 各自成对 */
const EXAMPLE_PAIRS: [string, string, string, string][] = [
  ['battery', 'pos', 'xt60', 'pos'],
  ['battery', 'neg', 'xt60', 'neg'],
  ['xt60', 'pos', 'esc', 'bat+'],
  ['xt60', 'neg', 'esc', 'bat-'],
  ['xt60', 'pos', 'fc', 'bat'],
  ['xt60', 'neg', 'fc', 'gnd'],
  ['capacitor', 'pos', 'esc', 'bat+'],
  ['capacitor', 'neg', 'esc', 'bat-'],
  ['fc', 'm1', 'esc', 'm1'],
  ['fc', 'm2', 'esc', 'm2'],
  ['fc', 'm3', 'esc', 'm3'],
  ['fc', 'm4', 'esc', 'm4'],
  ['esc', 'm1a', 'motor1', 'a'],
  ['esc', 'm1b', 'motor1', 'b'],
  ['esc', 'm1c', 'motor1', 'c'],
  ['esc', 'm2a', 'motor2', 'a'],
  ['esc', 'm2b', 'motor2', 'b'],
  ['esc', 'm2c', 'motor2', 'c'],
  ['esc', 'm3a', 'motor3', 'a'],
  ['esc', 'm3b', 'motor3', 'b'],
  ['esc', 'm3c', 'motor3', 'c'],
  ['esc', 'm4a', 'motor4', 'a'],
  ['esc', 'm4b', 'motor4', 'b'],
  ['esc', 'm4c', 'motor4', 'c'],
  ['fc', '5v', 'rx', '5v'],
  ['fc', 'pgnd', 'rx', 'gnd'],
  ['fc', 's1', 'rx', 'rx'],
  ['fc', 'r1', 'rx', 'tx'],
  ['fc', '5v', 'gps', 'vcc'],
  ['fc', 'pgnd', 'gps', 'gnd'],
  ['fc', 's2', 'gps', 'rx'],
  ['fc', 'r2', 'gps', 'tx'],
  ['xt60', 'pos', 'vtx', 'vin'],
  ['xt60', 'neg', 'vtx', 'gnd'],
  ['vtx', '5vout', 'camera', '5v'],
  ['vtx', 'gnd', 'camera', 'gnd'],
  ['vtx', 'video', 'camera', 'vid'],
  ['fc', '5v', 'led', '5v'],
  ['fc', 'pgnd', 'led', 'gnd'],
  ['fc', 'led', 'led', 'din'],
  ['fc', 'buz+', 'buzzer', 'pos'],
  ['fc', 'buz-', 'buzzer', 'neg'],
  ['vtx', 'ipex', 'antenna', 'ipex'],
];

function buildPreset(instanceIds: string[]): { parts: PlacedPart[]; wires: Wire[] } {
  const included = new Set(instanceIds);
  const parts: PlacedPart[] = instanceIds
    .filter((instanceId) => PRESET_LAYOUT[instanceId])
    .map((instanceId) => ({
      instanceId,
      partId: PRESET_LAYOUT[instanceId].partId,
      x: PRESET_LAYOUT[instanceId].x,
      y: PRESET_LAYOUT[instanceId].y,
      ...(PRESET_LAYOUT[instanceId].mirror ? { mirror: true } : {}),
    }));
  const pairs = EXAMPLE_PAIRS.filter(
    ([fromPart, , toPart]) => included.has(fromPart) && included.has(toPart),
  );
  const wires: Wire[] = pairs.map(([fromPart, fromPad, toPart, toPad], index) => ({
    id: `w_${instanceIds.length}_${index}`,
    from: { instanceId: fromPart, padId: fromPad },
    to: { instanceId: toPart, padId: toPad },
  }));
  return { parts, wires };
}

export interface WiringPreset {
  id: string;
  name: string;
  description: string;
  partIds: string[];
}

/** 三种典型机型：穿越机、教学四旋翼、带图传的巡检四旋翼 */
export const WIRING_PRESETS: WiringPreset[] = [
  {
    id: 'fpv5',
    name: '5 寸穿越机',
    description: '6S 供电、ELRS 接收、模拟图传，无 GPS 与灯条',
    partIds: [
      'fc',
      'esc',
      'battery',
      'xt60',
      'capacitor',
      'motor1',
      'motor2',
      'motor3',
      'motor4',
      'rx',
      'vtx',
      'camera',
      'antenna',
      'buzzer',
    ],
  },
  {
    id: 'teaching',
    name: '教学四旋翼 F450',
    description: 'GPS 定位 + 蜂鸣器与灯条，适合课堂装调练习',
    partIds: [
      'fc',
      'esc',
      'battery',
      'xt60',
      'capacitor',
      'motor1',
      'motor2',
      'motor3',
      'motor4',
      'rx',
      'gps',
      'led',
      'buzzer',
    ],
  },
  {
    id: 'inspection',
    name: '巡检四旋翼 650',
    description: '全配置：GPS、图传相机、灯条与蜂鸣器一应俱全',
    partIds: [
      'fc',
      'esc',
      'battery',
      'xt60',
      'capacitor',
      'motor1',
      'motor2',
      'motor3',
      'motor4',
      'rx',
      'gps',
      'vtx',
      'camera',
      'led',
      'buzzer',
      'antenna',
    ],
  },
];

export const presetById = (presetId: string): WiringPreset | undefined =>
  WIRING_PRESETS.find((preset) => preset.id === presetId);

export function buildWiringExample(presetId: string): { parts: PlacedPart[]; wires: Wire[] } {
  const preset = presetById(presetId) ?? WIRING_PRESETS[WIRING_PRESETS.length - 1];
  return buildPreset(preset.partIds);
}

/** 兼容旧调用：默认加载配置最全的巡检四旋翼 */
export function buildCompleteExample(): { parts: PlacedPart[]; wires: Wire[] } {
  return buildWiringExample('inspection');
}

export const WIRE_COLORS: Record<string, string> = {
  GND: '#94a3b8',
  VBAT: '#f87171',
  '5V': '#fb923c',
  '3V3': '#fdba74',
  UART_TX: '#22d3ee',
  UART_RX: '#22d3ee',
  VIDEO: '#a78bfa',
  RF: '#c084fc',
  LED: '#facc15',
  BUZZ_P: '#f472b6',
  BUZZ_N: '#f472b6',
  CURRENT: '#60a5fa',
  MOTOR_A: '#34d399',
  MOTOR_B: '#a3e635',
  MOTOR_C: '#2dd4bf',
};

export const wireColor = (net: PadNet): string => WIRE_COLORS[net] ?? '#34d399';
