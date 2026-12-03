import { PART_MAP, type PlacedPart, type Wire } from '../data/wiringParts';

export interface PowerTopology {
  batteryPresent: boolean;
  /** 电池正负极都至少接了一根线 */
  batteryConnected: boolean;
  /** 有有效导线连接的焊盘 */
  wiredPadKeys: Set<string>;
  vbatKeys: Set<string>;
  /** 与电池负极连通的焊盘；同一配件的多个 GND 焊盘按内部共地处理 */
  gndKeys: Set<string>;
  threeKeys: Set<string>;
  buzKeys: Set<string>;
  fcFiveKeys: Set<string>;
  vtxFiveKeys: Set<string>;
  activeFc: PlacedPart[];
  activeVtx: PlacedPart[];
}

const keyOf = (instanceId: string, padId: string): string => `${instanceId}:${padId}`;

const reachable = (graph: Map<string, string[]>, starts: string[]): Set<string> => {
  const seen = new Set(starts);
  const queue = [...starts];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of graph.get(current) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
};

const graphLink = (graph: Map<string, string[]>, a: string, b: string) => {
  const from = graph.get(a) ?? [];
  from.push(b);
  graph.set(a, from);
  const to = graph.get(b) ?? [];
  to.push(a);
  graph.set(b, to);
};

/**
 * 接线检查与功耗预算共用的电源拓扑。
 * 电池正极提供 VBAT，飞控 BAT / 图传 IN 上电后才激活各自的 5V 输出；
 * GND 以电池负极为根，同一配件内部的多个 GND 焊盘视为共地。
 */
export function buildPowerTopology(parts: PlacedPart[], wires: Wire[]): PowerTopology {
  const partOf = (instanceId: string) => parts.find((part) => part.instanceId === instanceId);
  const hasPad = (instanceId: string, padId: string): boolean => {
    const placed = partOf(instanceId);
    const spec = placed ? PART_MAP[placed.partId] : undefined;
    return Boolean(spec?.pads.some((pad) => pad.id === padId));
  };
  const validWires = wires.filter(
    (wire) =>
      hasPad(wire.from.instanceId, wire.from.padId) &&
      hasPad(wire.to.instanceId, wire.to.padId),
  );

  const graph = new Map<string, string[]>();
  const wiredPadKeys = new Set<string>();
  validWires.forEach((wire) => {
    const a = keyOf(wire.from.instanceId, wire.from.padId);
    const b = keyOf(wire.to.instanceId, wire.to.padId);
    wiredPadKeys.add(a);
    wiredPadKeys.add(b);
    graphLink(graph, a, b);
  });
  parts.forEach((placed) => {
    const spec = PART_MAP[placed.partId];
    const grounds = (spec?.pads ?? []).filter((pad) => pad.net === 'GND');
    grounds.forEach((pad) => {
      if (!graph.has(keyOf(placed.instanceId, pad.id))) graph.set(keyOf(placed.instanceId, pad.id), []);
    });
    for (let index = 1; index < grounds.length; index += 1) {
      graphLink(
        graph,
        keyOf(placed.instanceId, grounds[0].id),
        keyOf(placed.instanceId, grounds[index].id),
      );
    }
  });

  const battery = parts.find((part) => part.partId === 'battery');
  const batteryPresent = Boolean(battery);
  const batteryConnected =
    battery !== undefined &&
    wiredPadKeys.has(keyOf(battery.instanceId, 'pos')) &&
    wiredPadKeys.has(keyOf(battery.instanceId, 'neg'));
  const vbatKeys = batteryConnected
    ? reachable(graph, [keyOf(battery!.instanceId, 'pos')])
    : new Set<string>();
  const gndKeys = batteryConnected
    ? reachable(graph, [keyOf(battery!.instanceId, 'neg')])
    : new Set<string>();

  const activeFc = parts.filter(
    (part) => part.partId === 'fc' && vbatKeys.has(keyOf(part.instanceId, 'bat')),
  );
  const activeVtx = parts.filter(
    (part) => part.partId === 'vtx' && vbatKeys.has(keyOf(part.instanceId, 'vin')),
  );

  return {
    batteryPresent,
    batteryConnected,
    wiredPadKeys,
    vbatKeys,
    gndKeys,
    threeKeys: reachable(graph, activeFc.map((part) => keyOf(part.instanceId, '3v3'))),
    buzKeys: reachable(graph, activeFc.map((part) => keyOf(part.instanceId, 'buz+'))),
    fcFiveKeys: reachable(graph, activeFc.map((part) => keyOf(part.instanceId, '5v'))),
    vtxFiveKeys: reachable(graph, activeVtx.map((part) => keyOf(part.instanceId, '5vout'))),
    activeFc,
    activeVtx,
  };
}
