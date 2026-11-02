/**
 * Web Serial 兜底：当 WebUSB 被驱动占用或浏览器不提供 navigator.usb 时，
 * 通过串口读取一帧 MAVLink 心跳。只读，不向飞控发送任何指令。
 */

interface SerialPortInfo {
  usbVendorId?: number;
  usbProductId?: number;
}

interface SerialReader {
  read: () => Promise<{ done: boolean; value?: Uint8Array }>;
  cancel: () => Promise<void>;
  releaseLock?: () => void;
}

interface SerialPort {
  readable: { getReader: () => SerialReader } | null;
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  getInfo?: () => SerialPortInfo;
}

interface SerialManager {
  requestPort: (options?: { filters?: unknown[] }) => Promise<SerialPort>;
}

const getSerialManager = (): SerialManager | undefined =>
  (navigator as Navigator & { serial?: SerialManager }).serial;

/** 浏览器是否提供 Web Serial（Chrome / Edge 且处于 HTTPS 或 localhost） */
export const isWebSerialSupported = (): boolean => Boolean(getSerialManager());

const hex = (value: number): string => `0x${value.toString(16).toUpperCase().padStart(4, '0')}`;

/**
 * 在字节流里查找 MAVLink 心跳帧（消息 ID 0）。
 * v1：magic 0xFE，长度在 +1，消息 ID 在 +5；v2：magic 0xFD，消息 ID 占 +7..+9 三字节。
 */
export function hasMavlinkHeartbeat(bytes: Uint8Array): boolean {
  for (let index = 0; index < bytes.length; index += 1) {
    const magic = bytes[index];
    if (magic === 0xfe) {
      if (index + 6 <= bytes.length && bytes[index + 1] >= 9 && bytes[index + 5] === 0) {
        return true;
      }
    } else if (magic === 0xfd) {
      if (index + 10 <= bytes.length) {
        const messageId = bytes[index + 7] | (bytes[index + 8] << 8) | (bytes[index + 9] << 16);
        if (messageId === 0) return true;
      }
    }
  }
  return false;
}

export interface SerialConnectOptions {
  /** 默认 115200，与 ArduPilot / PX4 的 USB 串口一致 */
  baudRate?: number;
  /** 等待心跳的最长时间，默认 2500ms */
  listenMs?: number;
}

export interface SerialDeviceInfo {
  label: string;
  heartbeat: boolean;
  bytesRead: number;
  message: string;
}

const TIMEOUT = Symbol('serial-timeout');

const readWithTimeout = async (
  reader: SerialReader,
  timeoutMs: number,
): Promise<{ done: boolean; value?: Uint8Array } | typeof TIMEOUT> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<typeof TIMEOUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMEOUT), Math.max(0, timeoutMs));
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/**
 * 选择串口 → 打开 → 在限定时间内读数据并查找心跳 → 关闭。
 * 全程只调用 read，不写任何字节。
 */
export async function connectSerialDevice(
  options: SerialConnectOptions = {},
): Promise<SerialDeviceInfo> {
  const manager = getSerialManager();
  if (!manager) {
    throw new Error(
      '当前浏览器不支持 Web Serial，请改用 Chrome / Edge，并通过 HTTPS 或 localhost 访问。',
    );
  }

  const baudRate = options.baudRate ?? 115200;
  const listenMs = options.listenMs ?? 2500;

  const port = await manager.requestPort();
  const info = port.getInfo?.();
  const label =
    info?.usbVendorId === undefined
      ? '串口设备'
      : `串口设备（VID ${hex(info.usbVendorId)}${info.usbProductId === undefined ? '' : ` / PID ${hex(info.usbProductId)}`}）`;

  let heartbeat = false;
  let bytesRead = 0;

  try {
    await port.open({ baudRate });
    const reader = port.readable?.getReader();
    if (!reader) throw new Error('串口没有暴露可读数据流，请确认驱动与线序正常。');

    const deadline = Date.now() + listenMs;
    while (!heartbeat) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const chunk = await readWithTimeout(reader, remaining);
      if (chunk === TIMEOUT || chunk.done || !chunk.value) break;
      bytesRead += chunk.value.byteLength;
      if (hasMavlinkHeartbeat(chunk.value)) heartbeat = true;
    }

    await reader.cancel().catch(() => undefined);
    reader.releaseLock?.();
  } finally {
    await port.close().catch(() => undefined);
  }

  return {
    label,
    heartbeat,
    bytesRead,
    message: heartbeat
      ? `已连接 ${label}，并在 ${baudRate} 波特率下读到 MAVLink 心跳。`
      : `已连接 ${label}，${listenMs}ms 内没有读到 MAVLink 心跳（收到 ${bytesRead} 字节）。`,
  };
}
