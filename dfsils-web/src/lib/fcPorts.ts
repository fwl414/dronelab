import {
  FC_PORTS,
  PART_MAP,
  type FcPortSpec,
  type PlacedPart,
  type Wire,
} from '../data/wiringParts';

export type FcPortStatus = 'free' | 'used' | 'conflict';

export interface FcPortRow {
  port: FcPortSpec;
  /** 连接在该端口上的设备，如「ELRS 接收机 RX」 */
  devices: string[];
  wireCount: number;
  status: FcPortStatus;
  detail: string;
}

interface Connection {
  instanceId: string;
  label: string;
}

/**
 * 飞控端口占用表：按 UART / 视频 / LED / 蜂鸣器等真实端口分组统计。
 * 同一端口接了两个以上设备，或同一信号焊盘出现多根线，视为冲突。
 */
export function buildFcPortTable(parts: PlacedPart[], wires: Wire[]): FcPortRow[] {
  const fc = parts.find((part) => part.partId === 'fc');
  // 同一设备的 UART 收发必须留在同一组端口，拆开会得到两个“正常 used”的假象。
  const uartPortsByDevice = new Map<string, Set<string>>();
  if (fc) {
    wires.forEach((wire) => {
      const fromFc = wire.from.instanceId === fc.instanceId;
      const toFc = wire.to.instanceId === fc.instanceId;
      if (fromFc === toFc) return;
      const fcPad = fromFc ? wire.from.padId : wire.to.padId;
      const port = FC_PORTS.find((item) => item.type === 'UART' && item.pads.includes(fcPad));
      if (!port) return;
      const deviceId = fromFc ? wire.to.instanceId : wire.from.instanceId;
      const ports = uartPortsByDevice.get(deviceId) ?? new Set<string>();
      ports.add(port.id);
      uartPortsByDevice.set(deviceId, ports);
    });
  }

  return FC_PORTS.map((port) => {
    if (!fc) {
      return {
        port,
        devices: [],
        wireCount: 0,
        status: 'free',
        detail: '未放置飞控',
      };
    }

    const connections: Connection[] = [];
    const padCounts = new Map<string, number>();

    wires.forEach((wire) => {
      const fromFc = wire.from.instanceId === fc.instanceId && port.pads.includes(wire.from.padId);
      const toFc = wire.to.instanceId === fc.instanceId && port.pads.includes(wire.to.padId);
      if (!fromFc && !toFc) return;

      if (fromFc) padCounts.set(wire.from.padId, (padCounts.get(wire.from.padId) ?? 0) + 1);
      if (toFc) padCounts.set(wire.to.padId, (padCounts.get(wire.to.padId) ?? 0) + 1);

      const other = fromFc ? wire.to : wire.from;
      const placed = parts.find((part) => part.instanceId === other.instanceId);
      if (!placed) return;
      const spec = PART_MAP[placed.partId];
      const pad = spec?.pads.find((item) => item.id === other.padId);
      connections.push({
        instanceId: placed.instanceId,
        label: `${spec?.name ?? placed.partId} ${pad?.label ?? other.padId}`,
      });
    });

    // 同一设备接了两根线（例如 TX/RX）只算一个设备
    const uniqueDevices = [
      ...new Map(connections.map((item) => [item.instanceId, item.label])).values(),
    ];
    const sharedPad = [...padCounts.values()].some((count) => count > 1);
    const splitDevice = [...uartPortsByDevice.entries()].find(
      ([, ports]) => ports.size > 1 && ports.has(port.id),
    );
    const conflict = uniqueDevices.length > 1 || sharedPad || Boolean(splitDevice);

    let detail = '空闲';
    if (splitDevice) {
      detail = `同一设备拆到 ${[...splitDevice[1]].map((id) => id.toUpperCase()).join(' / ')}：TX/RX 必须接同一串口`;
    } else if (conflict) {
      detail = sharedPad ? '同一信号焊盘被多根线占用' : `多设备占用：${uniqueDevices.join(' / ')}`;
    } else if (uniqueDevices.length === 1) {
      detail = `已连接 ${uniqueDevices[0]}`;
    }

    return {
      port,
      devices: uniqueDevices,
      wireCount: connections.length,
      status: conflict ? 'conflict' : uniqueDevices.length > 0 ? 'used' : 'free',
      detail,
    };
  });
}
