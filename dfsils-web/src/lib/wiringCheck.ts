import {
  FC_PORTS,
  PART_MAP,
  POWER_PROFILES,
  type PadNet,
  type PlacedPart,
  type Wire,
  type WireEnd,
} from '../data/wiringParts';
import { buildPowerTopology } from './powerTopology';

// 本地教学接线规则，不进行实机电气仿真。

export interface WiringCheckItem {
  id: string;
  label: string;
  pass: boolean;
  detail: string;
}

export interface WiringCheckReport {
  checks: WiringCheckItem[];
  passed: boolean;
  wireCount: number;
  missing: string[];
}

const POWER_NETS: PadNet[] = ['VBAT', '5V', '3V3'];

const isUart = (net: PadNet): boolean => net === 'UART_TX' || net === 'UART_RX';

const isEscPhase = (net: PadNet): boolean => /^M[1-4][ABC]$/.test(net);

const isMotorPhase = (net: PadNet): boolean => net.startsWith('MOTOR_');

export const isCompatible = (first: PadNet, second: PadNet): boolean => {
  // 串口必须交叉：TX 只能接 RX，TX 接 TX 属于无效连接
  if (isUart(first) && isUart(second)) return first !== second;
  // 电机三相是可以任意对接的功率线，相序与分组由电机检查单独判定
  if (
    (isEscPhase(first) && isMotorPhase(second)) ||
    (isMotorPhase(first) && isEscPhase(second))
  ) {
    return true;
  }
  return first === second;
};

const endKey = (end: WireEnd): string => `${end.instanceId}:${end.padId}`;

interface PadInfo {
  partId: string;
  padId: string;
  specName: string;
  padLabel: string;
  net: PadNet;
  source: boolean;
}

const resolvePad = (
  parts: PlacedPart[],
  end: WireEnd,
): PadInfo | null => {
  const placed = parts.find((part) => part.instanceId === end.instanceId);
  if (!placed) return null;
  const spec = PART_MAP[placed.partId];
  const pad = spec?.pads.find((item) => item.id === end.padId);
  if (!spec || !pad) return null;
  return {
    partId: placed.partId,
    padId: end.padId,
    specName: spec.name,
    padLabel: pad.label,
    net: pad.net,
    source: Boolean(pad.source),
  };
};

const reachable = (graph: Map<string, string[]>, start: string, target: string): boolean => {
  const queue = [start];
  const seen = new Set<string>([start]);
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === target) return true;
    for (const next of graph.get(current) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return false;
};

/** 电源与地允许一分多，信号类焊盘只能一对一 */
const SHAREABLE_NETS: PadNet[] = ['VBAT', 'GND', '5V', '3V3'];

interface WiringIssue {
  wireIds: string[];
  detail: string;
}

const fcUartPort = (pad: PadInfo): string | null =>
  FC_PORTS.find((port) => port.type === 'UART' && port.pads.includes(pad.padId))?.id ?? null;

/** UART 收发必须落在同一台设备的同一个串口上，不能拆到两个端口 */
const uartIssues = (parts: PlacedPart[], wires: Wire[]): WiringIssue[] => {
  const portPeers = new Map<string, { label: string; peers: Set<string>; wireIds: string[] }>();
  const devicePorts = new Map<string, { label: string; ports: Set<string>; wireIds: string[] }>();

  wires.forEach((wire) => {
    const from = resolvePad(parts, wire.from);
    const to = resolvePad(parts, wire.to);
    if (!from || !to || !isUart(from.net) || !isUart(to.net)) return;
    const [fcEnd, deviceEnd] =
      from.partId === 'fc' && to.partId !== 'fc'
        ? [{ pad: from, instance: wire.from.instanceId }, { pad: to, instance: wire.to.instanceId }]
        : to.partId === 'fc' && from.partId !== 'fc'
          ? [{ pad: to, instance: wire.to.instanceId }, { pad: from, instance: wire.from.instanceId }]
          : [null, null];
    if (!fcEnd || !deviceEnd) return;
    const port = fcUartPort(fcEnd.pad);
    if (!port) return;

    const portEntry = portPeers.get(port) ?? {
      label: `${fcEnd.pad.specName} ${port.toUpperCase()}`,
      peers: new Set<string>(),
      wireIds: [],
    };
    portEntry.peers.add(deviceEnd.instance);
    portEntry.wireIds.push(wire.id);
    portPeers.set(port, portEntry);

    const deviceEntry = devicePorts.get(deviceEnd.instance) ?? {
      label: `${deviceEnd.pad.specName}`,
      ports: new Set<string>(),
      wireIds: [],
    };
    deviceEntry.ports.add(port);
    deviceEntry.wireIds.push(wire.id);
    devicePorts.set(deviceEnd.instance, deviceEntry);
  });

  const issues: WiringIssue[] = [];
  portPeers.forEach((entry) => {
    if (entry.peers.size > 1) {
      issues.push({ wireIds: entry.wireIds, detail: `${entry.label} 同时接了多个设备` });
    }
  });
  devicePorts.forEach((entry) => {
    if (entry.ports.size > 1) {
      issues.push({
        wireIds: entry.wireIds,
        detail: `${entry.label} 的 TX/RX 被拆到 ${[...entry.ports].map((port) => port.toUpperCase()).join(' / ')} 两个串口`,
      });
    }
  });
  return issues;
};

/** 在导线图中找到两个端点的路径，返回沿途导线 */
const pathWires = (graph: Map<string, { next: string; wireId: string }[]>, start: string, target: string): string[] => {
  const queue = [start];
  const via = new Map<string, { prev: string; wireId: string } | null>([[start, null]]);
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === target) {
      const ids: string[] = [];
      let node = target;
      while (via.get(node)) {
        const step = via.get(node)!;
        ids.push(step.wireId);
        node = step.prev;
      }
      return ids;
    }
    for (const next of graph.get(current) ?? []) {
      if (via.has(next.next)) continue;
      via.set(next.next, { prev: current, wireId: next.wireId });
      queue.push(next.next);
    }
  }
  return [];
};

/**
 * 每个用电配件都必须能到达有效电源：电池正极 → 飞控 BAT，再经飞控/图传 5V 输出。
 * 同时要求 GND 能回到电池负极，避免“供电成立但地回路悬空”。
 */
const powerIssues = (parts: PlacedPart[], wires: Wire[]): WiringIssue[] => {
  const topology = buildPowerTopology(parts, wires);
  const { wiredPadKeys, vbatKeys, gndKeys, threeKeys, buzKeys, fcFiveKeys, vtxFiveKeys } = topology;
  const fiveKeys = new Set([...fcFiveKeys, ...vtxFiveKeys]);
  const keyOf = (placed: PlacedPart, padId: string) => `${placed.instanceId}:${padId}`;

  const issues: WiringIssue[] = [];
  parts.forEach((placed) => {
    const profile = POWER_PROFILES[placed.partId];
    const spec = PART_MAP[placed.partId];
    if (!profile || !spec || placed.partId === 'battery') return;
    const nets =
      placed.partId === 'fc'
        ? ['VBAT']
        : profile.rail === 'VBAT'
          ? ['VBAT']
          : profile.powerNets ?? ['5V'];
    const pads = spec.pads.filter((pad) => nets.includes(pad.net));
    const connected = pads.filter((pad) => wiredPadKeys.has(keyOf(placed, pad.id)));
    // 完全没接线的必需焊盘由「必需连接完整」报告，这里只判断“接了但没电源/地”。
    if (connected.length === 0) return;
    const sourceKeys = new Set<string>();
    nets.forEach((net) => {
      const keys = net === 'VBAT' ? vbatKeys : net === '3V3' ? threeKeys : net === 'BUZZ_P' ? buzKeys : fiveKeys;
      keys.forEach((key) => sourceKeys.add(key));
    });
    const powered = connected.some((pad) => sourceKeys.has(keyOf(placed, pad.id)));
    const grounds = spec.pads.filter((pad) => pad.net === 'GND');
    const grounded =
      grounds.length === 0 || grounds.some((pad) => gndKeys.has(keyOf(placed, pad.id)));
    if (powered && grounded) return;
    const connectedKeys = new Set(connected.map((pad) => keyOf(placed, pad.id)));
    issues.push({
      wireIds: wires
        .filter(
          (wire) => connectedKeys.has(endKey(wire.from)) || connectedKeys.has(endKey(wire.to)),
        )
        .map((wire) => wire.id),
      detail: powered
        ? `${spec.name} 电源已接通，但 GND 没有回到电池负极`
        : `${spec.name} 的 ${connected.map((pad) => pad.label).join(' / ')} 已连线，但没有接到有效电源`,
    });
  });
  return issues;
};

const sourceIssues = (parts: PlacedPart[], wires: Wire[]): WiringIssue[] => {
  const graph = new Map<string, { next: string; wireId: string }[]>();
  wires.forEach((wire) => {
    const from = resolvePad(parts, wire.from);
    const to = resolvePad(parts, wire.to);
    if (!from || !to) return;
    const a = endKey(wire.from);
    const b = endKey(wire.to);
    if (!graph.has(a)) graph.set(a, []);
    if (!graph.has(b)) graph.set(b, []);
    graph.get(a)!.push({ next: b, wireId: wire.id });
    graph.get(b)!.push({ next: a, wireId: wire.id });
  });
  const sources = parts.flatMap((placed) => {
    const spec = PART_MAP[placed.partId];
    return (spec?.pads ?? []).filter((pad) => pad.source).map((pad) => ({
      key: `${placed.instanceId}:${pad.id}`,
      net: pad.net,
      label: `${spec.name} ${pad.label}`,
    }));
  });
  const issues: WiringIssue[] = [];
  for (let i = 0; i < sources.length; i += 1) {
    for (let j = i + 1; j < sources.length; j += 1) {
      if (sources[i].net !== sources[j].net) continue;
      const ids = pathWires(graph, sources[i].key, sources[j].key);
      if (ids.length > 0) {
        issues.push({ wireIds: ids, detail: `${sources[i].label} ↔ ${sources[j].label}` });
      }
    }
  }
  return issues;
};

/** 统计每个焊盘被多少根线占用，返回非电源焊盘被复用的问题 */
const fanoutIssues = (parts: PlacedPart[], wires: Wire[]): WiringIssue[] => {
  const usage = new Map<string, { net: PadNet; label: string; wireIds: string[] }>();
  wires.forEach((wire) => {
    [wire.from, wire.to].forEach((end) => {
      const pad = resolvePad(parts, end);
      if (!pad) return;
      const key = endKey(end);
      const entry = usage.get(key) ?? {
        net: pad.net,
        label: `${pad.specName} ${pad.padLabel}`,
        wireIds: [],
      };
      entry.wireIds.push(wire.id);
      usage.set(key, entry);
    });
  });

  return [...usage.values()]
    .filter((entry) => entry.wireIds.length > 1 && !SHAREABLE_NETS.includes(entry.net))
    .map((entry) => ({
      wireIds: entry.wireIds,
      detail: `${entry.label} 被 ${entry.wireIds.length} 根线共用`,
    }));
};

/** 电机三相必须来自同一组电调，且 A/B/C 与电调输出相序一致 */
const motorIssues = (parts: PlacedPart[], wires: Wire[]): WiringIssue[] => {
  const issues: WiringIssue[] = [];
  const expectedPhase: Record<string, string> = { a: 'A', b: 'B', c: 'C' };

  parts
    .filter((part) => part.partId === 'motor')
    .forEach((motor) => {
      const links = wires.flatMap((wire) => {
        if (wire.from.instanceId === motor.instanceId) {
          return [{ wire, padId: wire.from.padId, other: wire.to }];
        }
        if (wire.to.instanceId === motor.instanceId) {
          return [{ wire, padId: wire.to.padId, other: wire.from }];
        }
        return [];
      });

      const phases = links
        .filter((link) => expectedPhase[link.padId])
        .map((link) => {
          const other = resolvePad(parts, link.other);
          const match = other ? /^M([1-4])([ABC])$/.exec(other.net) : null;
          return {
            ...link,
            group: match ? `${link.other.instanceId}/M${match[1]}` : null,
            phase: match ? match[2] : null,
          };
        });

      if (phases.length === 0) return;
      const groups = new Set(phases.map((item) => item.group));
      const wrongPhase = phases.some(
        (item) => item.phase !== expectedPhase[item.padId] || item.group === null,
      );
      if (groups.size > 1 || wrongPhase) {
        issues.push({
          wireIds: phases.map((item) => item.wire.id),
          detail: `电机三相未接同一组或相序错误：${phases
            .map((item) => `${item.padId.toUpperCase()}→${item.group ?? '?'}${item.phase ?? '?'}`)
            .join('、')}`,
        });
      }
    });

  return issues;
};

/** 飞控 M1–M4 必须一一对应电调 M1–M4，交叉会打乱电机序号 */
const motorSignalIssues = (parts: PlacedPart[], wires: Wire[]): WiringIssue[] => {
  const issues: WiringIssue[] = [];
  wires.forEach((wire) => {
    const from = resolvePad(parts, wire.from);
    const to = resolvePad(parts, wire.to);
    if (!from || !to) return;
    const ordered =
      from.partId === 'fc' && to.partId === 'esc'
        ? [from, to]
        : to.partId === 'fc' && from.partId === 'esc'
          ? [to, from]
          : null;
    if (!ordered) return;
    const [fcPad, escPad] = ordered;
    if (!/^m[1-4]$/.test(fcPad.padId) || !/^m[1-4]$/.test(escPad.padId)) return;
    if (fcPad.padId !== escPad.padId) {
      issues.push({
        wireIds: [wire.id],
        detail: `飞控 ${fcPad.padId.toUpperCase()} 接到了电调 ${escPad.padId.toUpperCase()}，序号未对齐`,
      });
    }
  });
  return issues;
};

/** LED 数据有方向：飞控 LED → 灯条 DIN，多级灯条 DOUT → 下一级 DIN */
const ledIssues = (parts: PlacedPart[], wires: Wire[]): WiringIssue[] => {
  const seen = new Map<string, string>();
  wires.forEach((wire) => {
    const from = resolvePad(parts, wire.from);
    const to = resolvePad(parts, wire.to);
    if (!from || !to) return;
    const ends = [
      { self: from, other: to },
      { self: to, other: from },
    ];
    ends.forEach(({ self, other }) => {
      if (self.partId !== 'led') return;
      if (self.padId === 'din' && other.partId === 'led' && other.padId === 'din') {
        seen.set(wire.id, '灯条 DIN ↔ DIN：数据方向反了，应为上一级 DOUT → 下一级 DIN');
      }
      if (self.padId === 'dout' && other.partId === 'fc') {
        seen.set(wire.id, '灯条 DOUT 接回飞控：数据方向反了，应由飞控 LED 输出到 DIN');
      }
    });
  });
  return [...seen.entries()].map(([wireId, detail]) => ({ wireIds: [wireId], detail }));
};

type VideoRole = 'camera-out' | 'fc-cam-in' | 'fc-vtx-out' | 'vtx-video-in';

const videoRole = (pad: PadInfo): VideoRole | null => {
  if (pad.partId === 'camera' && pad.padId === 'vid') return 'camera-out';
  if (pad.partId === 'fc' && pad.padId === 'cam') return 'fc-cam-in';
  if (pad.partId === 'fc' && pad.padId === 'vtx') return 'fc-vtx-out';
  if (pad.partId === 'vtx' && pad.padId === 'video') return 'vtx-video-in';
  return null;
};

const videoDirection = (first: VideoRole, second: VideoRole): [VideoRole, VideoRole] | null => {
  const pairs: [VideoRole, VideoRole][] = [
    ['camera-out', 'fc-cam-in'],
    ['camera-out', 'vtx-video-in'],
    ['fc-vtx-out', 'vtx-video-in'],
    ['fc-cam-in', 'fc-vtx-out'],
  ];
  return pairs.find(
    ([source, sink]) =>
      (source === first && sink === second) || (source === second && sink === first),
  ) ?? null;
};

/** 视频方向固定为 摄像头 → 飞控 CAM → 飞控 VTX → 图传，不能反向或输入对输入 */
const videoIssues = (parts: PlacedPart[], wires: Wire[]): WiringIssue[] => {
  const cameras = parts.filter((part) => part.partId === 'camera');
  const transmitters = parts.filter((part) => part.partId === 'vtx');
  if (cameras.length === 0 || transmitters.length === 0) return [];

  const graph = new Map<string, string[]>();
  const addEdge = (a: string, b: string) => {
    if (!graph.has(a)) graph.set(a, []);
    graph.get(a)!.push(b);
  };
  const issues: WiringIssue[] = [];
  const reversed = new Set<string>();
  wires.forEach((wire) => {
    const from = resolvePad(parts, wire.from);
    const to = resolvePad(parts, wire.to);
    if (!from || !to) return;
    if (from.net !== 'VIDEO' || to.net !== 'VIDEO') return;
    const first = videoRole(from);
    const second = videoRole(to);
    const directed = first && second ? videoDirection(first, second) : null;
    if (!directed) {
      reversed.add(wire.id);
      issues.push({
        wireIds: [wire.id],
        detail: '视频线方向反了：应为 摄像头 → 飞控 CAM / 图传 IN，飞控 VTX → 图传 IN',
      });
      return;
    }
    const [source, sink] = directed;
    addEdge(
      source === first ? endKey(wire.from) : endKey(wire.to),
      sink === second ? endKey(wire.to) : endKey(wire.from),
    );
  });
  // 飞控内部把摄像头输入与图传输出桥接起来
  parts
    .filter((part) => part.partId === 'fc')
    .forEach((fc) => addEdge(`${fc.instanceId}:cam`, `${fc.instanceId}:vtx`));

  cameras.forEach((camera) => {
    const camKey = `${camera.instanceId}:vid`;
    const linked = transmitters.some((vtx) =>
      reachable(graph, camKey, `${vtx.instanceId}:video`),
    );
    if (linked) return;
    const wireIds = wires
      .filter(
        (wire) =>
          (wire.from.instanceId === camera.instanceId && wire.from.padId === 'vid') ||
          (wire.to.instanceId === camera.instanceId && wire.to.padId === 'vid'),
      )
      .map((wire) => wire.id);
    if (wireIds.some((id) => reversed.has(id))) return;
    issues.push({
      wireIds,
      detail: '摄像头 VIDEO 没有连到图传 VIDEO，画面无法发射',
    });
  });
  return issues;
};

/**
 * 画布上需要标红的导线集合：短路、电平不匹配、信号焊盘复用、电机相序 / 序号错误。
 * 供 UI 在建线过程中即时提示，不必等到点「检查接线」。
 */
export function findProblemWires(parts: PlacedPart[], wires: Wire[]): Set<string> {
  const problems = new Set<string>();

  const usage = new Map<string, { net: PadNet; wireIds: string[] }>();
  wires.forEach((wire) => {
    const from = resolvePad(parts, wire.from);
    const to = resolvePad(parts, wire.to);
    if (!from || !to) return;

    const short =
      (POWER_NETS.includes(from.net) && to.net === 'GND') ||
      (POWER_NETS.includes(to.net) && from.net === 'GND');
    if (short || !isCompatible(from.net, to.net)) problems.add(wire.id);

    [
      { end: wire.from, net: from.net },
      { end: wire.to, net: to.net },
    ].forEach(({ end, net }) => {
      const key = endKey(end);
      const entry = usage.get(key) ?? { net, wireIds: [] };
      entry.wireIds.push(wire.id);
      usage.set(key, entry);
    });
  });

  usage.forEach((entry) => {
    if (entry.wireIds.length > 1 && !SHAREABLE_NETS.includes(entry.net)) {
      entry.wireIds.forEach((id) => problems.add(id));
    }
  });

  [...motorIssues(parts, wires), ...motorSignalIssues(parts, wires)].forEach((issue) => {
    issue.wireIds.forEach((id) => problems.add(id));
  });

  [...ledIssues(parts, wires), ...videoIssues(parts, wires)].forEach((issue) => {
    issue.wireIds.forEach((id) => problems.add(id));
  });

  // 串口拆端口与电源并联共用同一套判定，避免报告失败却淡化危险线。
  // 电源来源缺失只影响“能否工作”，不把搭建中的 5V 连线本身标成错线。
  [...uartIssues(parts, wires), ...sourceIssues(parts, wires)].forEach((issue) => {
    issue.wireIds.forEach((id) => problems.add(id));
  });

  return problems;
}

export function checkWiring(parts: PlacedPart[], wires: Wire[]): WiringCheckReport {
  const checks: WiringCheckItem[] = [];

  if (parts.length === 0) {
    return {
      checks: [
        {
          id: 'empty',
          label: '画布内容',
          pass: false,
          detail: '先从左侧添加配件，再连接焊盘。',
        },
      ],
      passed: false,
      wireCount: wires.length,
      missing: [],
    };
  }

  // 1. 电源对地短路：只要有导线把电源 net 直接接到 GND 就判失败
  const shorts: string[] = [];
  wires.forEach((wire) => {
    const from = resolvePad(parts, wire.from);
    const to = resolvePad(parts, wire.to);
    if (!from || !to) return;
    const isShort =
      (POWER_NETS.includes(from.net) && to.net === 'GND') ||
      (POWER_NETS.includes(to.net) && from.net === 'GND');
    if (isShort) {
      shorts.push(`${from.specName} ${from.padLabel} ↔ ${to.specName} ${to.padLabel}`);
    }
  });
  checks.push({
    id: 'short',
    label: '电源正负极',
    pass: shorts.length === 0,
    detail:
      shorts.length === 0
        ? '未发现电源对地短路。'
        : `发现短路：${shorts.slice(0, 3).join('、')}`,
  });

  // 2. 电平与信号匹配：TX↔RX 交叉允许，其余必须同 net
  const mismatches: string[] = [];
  wires.forEach((wire) => {
    const from = resolvePad(parts, wire.from);
    const to = resolvePad(parts, wire.to);
    if (!from || !to) return;
    if (!isCompatible(from.net, to.net)) {
      mismatches.push(
        `${from.specName} ${from.padLabel} ↔ ${to.specName} ${to.padLabel}`,
      );
    }
  });
  checks.push({
    id: 'signal',
    label: '电平与信号匹配',
    pass: mismatches.length === 0,
    detail:
      mismatches.length === 0
        ? '所有导线电平一致，串口已正确交叉。'
        : `${mismatches.length} 根线不匹配：${mismatches.slice(0, 3).join('、')}`,
  });

  // 3. 信号焊盘独占：UART TX/RX、视频、LED 等不能被多根线共用，也不能拆到两个串口
  const fanouts = [...fanoutIssues(parts, wires), ...uartIssues(parts, wires)];
  checks.push({
    id: 'fanout',
    label: '信号焊盘独占',
    pass: fanouts.length === 0,
    detail:
      fanouts.length === 0
        ? '信号焊盘均为一对一连接。'
        : `${fanouts.length} 处复用：${fanouts.slice(0, 3).map((item) => item.detail).join('、')}`,
  });

  // 4. 电机相序与序号：三相同组、相序对齐，飞控 M1–M4 对电调 M1–M4
  const motors = [...motorIssues(parts, wires), ...motorSignalIssues(parts, wires)];
  checks.push({
    id: 'motor',
    label: '电机相序与序号',
    pass: motors.length === 0,
    detail:
      motors.length === 0
        ? '电机三相同组，飞控与电调序号一一对应。'
        : `${motors.length} 处问题：${motors.slice(0, 2).map((item) => item.detail).join('；')}`,
  });

  // 5. LED 数据方向：飞控 LED → 灯条 DIN，多级灯条按 DOUT → DIN 串接
  const leds = ledIssues(parts, wires);
  checks.push({
    id: 'led',
    label: 'LED 数据方向',
    pass: leds.length === 0,
    detail:
      leds.length === 0
        ? '灯条由飞控 LED 焊盘驱动，串接方向正确。'
        : `${leds.length} 处方向问题：${leds.slice(0, 2).map((item) => item.detail).join('；')}`,
  });

  // 6. 图传视频链路：摄像头 VID 必须能到达图传 VIDEO
  const videos = videoIssues(parts, wires);
  const hasVideoChain =
    parts.some((part) => part.partId === 'camera') && parts.some((part) => part.partId === 'vtx');
  checks.push({
    id: 'video',
    label: '图传视频链路',
    pass: videos.length === 0,
    detail: !hasVideoChain
      ? '未同时安装摄像头与图传，跳过视频链路检查。'
      : videos.length === 0
        ? '摄像头视频已接入图传 VIDEO，图传可正常发射。'
        : `${videos.length} 路视频未接通：${videos.map((item) => item.detail).join('；')}`,
  });

  // 7. 必需焊盘完整性：按配件清单逐个核对
  const connected = new Set<string>();
  wires.forEach((wire) => {
    connected.add(endKey(wire.from));
    connected.add(endKey(wire.to));
  });
  const missing: string[] = [];
  parts.forEach((placed) => {
    const spec = PART_MAP[placed.partId];
    if (!spec) return;
    spec.requiredPads.forEach((padId) => {
      if (!connected.has(`${placed.instanceId}:${padId}`)) {
        const label = spec.pads.find((item) => item.id === padId)?.label ?? padId;
        missing.push(`${spec.name} ${label}`);
      }
    });
  });
  checks.push({
    id: 'required',
    label: '必需连接完整',
    pass: missing.length === 0,
    detail:
      missing.length === 0
        ? '所有配件的必需焊盘都已连接。'
        : `还有 ${missing.length} 个焊盘未连接：${missing.slice(0, 4).join('、')}`,
  });

  // 8. 同类电源并联：两个 5V/3V3 输出被导线连通会互相倒灌
  const conflicts = sourceIssues(parts, wires);
  checks.push({
    id: 'source',
    label: '电源输出并联',
    pass: conflicts.length === 0,
    detail:
      conflicts.length === 0
        ? '没有把两个稳压输出接在一起。'
        : `检测到电源并联：${conflicts.slice(0, 2).map((item) => item.detail).join('、')}`,
  });

  // 9. 电源来源：用电配件必须真正接到电池/飞控/图传的有效电源
  const powers = powerIssues(parts, wires);
  checks.push({
    id: 'power',
    label: '电源来源',
    pass: powers.length === 0,
    detail:
      powers.length === 0
        ? '用电配件均已接到有效电源。'
        : `${powers.length} 个配件没有有效供电：${powers.slice(0, 2).map((item) => item.detail).join('；')}`,
  });

  return {
    checks,
    passed: checks.every((item) => item.pass),
    wireCount: wires.length,
    missing,
  };
}
