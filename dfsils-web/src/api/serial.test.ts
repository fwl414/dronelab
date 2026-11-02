import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectSerialDevice, hasMavlinkHeartbeat, isWebSerialSupported } from './serial';

/** 伪造一个只用 read 的串口读取器 */
const readerOf = (chunks: Uint8Array[]) => {
  let index = 0;
  return {
    read: async () =>
      index < chunks.length ? { done: false, value: chunks[index++] } : { done: true },
    cancel: async () => undefined,
    releaseLock: () => undefined,
  };
};

const v1Heartbeat = (): Uint8Array => {
  const bytes = new Uint8Array(16);
  bytes[0] = 0xfe; // v1 magic
  bytes[1] = 9; // payload 长度
  bytes[2] = 0; // seq
  bytes[3] = 1; // sysid
  bytes[4] = 1; // compid
  bytes[5] = 0; // HEARTBEAT
  return bytes;
};

const v2Attitude = (): Uint8Array => {
  const bytes = new Uint8Array(20);
  bytes[0] = 0xfd; // v2 magic
  bytes[1] = 28; // payload 长度
  bytes[4] = 0; // seq
  bytes[7] = 30; // ATTITUDE
  return bytes;
};

const installSerial = (requestPort: (options?: unknown) => Promise<unknown>) => {
  Object.defineProperty(navigator, 'serial', {
    value: { requestPort },
    configurable: true,
  });
};

afterEach(() => {
  Reflect.deleteProperty(navigator, 'serial');
});

describe('hasMavlinkHeartbeat', () => {
  it('识别 v1 与 v2 心跳帧', () => {
    expect(hasMavlinkHeartbeat(v1Heartbeat())).toBe(true);
    expect(hasMavlinkHeartbeat(new Uint8Array([0xfd, 9, 0, 0, 0, 1, 1, 0, 0, 0, 0]))).toBe(true);
  });

  it('忽略噪声与非心跳帧', () => {
    expect(hasMavlinkHeartbeat(new Uint8Array([1, 2, 3, 4, 5]))).toBe(false);
    expect(hasMavlinkHeartbeat(v2Attitude())).toBe(false);
    const v1Other = v1Heartbeat();
    v1Other[5] = 1; // SYS_STATUS
    expect(hasMavlinkHeartbeat(v1Other)).toBe(false);
  });

  it('能在噪声前缀后定位心跳', () => {
    const noise = new Uint8Array([0x00, 0xff, 0xaa]);
    expect(hasMavlinkHeartbeat(new Uint8Array([...noise, ...v1Heartbeat()]))).toBe(true);
  });
});

describe('isWebSerialSupported', () => {
  it('存在 navigator.serial 时为 true', () => {
    installSerial(async () => ({}) as never);
    expect(isWebSerialSupported()).toBe(true);
  });

  it('浏览器未提供 Web Serial 时为 false', () => {
    expect(isWebSerialSupported()).toBe(false);
  });
});

describe('connectSerialDevice', () => {
  it('打开串口读到心跳后关闭，返回设备信息', async () => {
    const open = vi.fn(async () => undefined);
    const close = vi.fn(async () => undefined);
    installSerial(async () => ({
      readable: { getReader: () => readerOf([new Uint8Array([1, 2]), v1Heartbeat()]) },
      open,
      close,
      getInfo: () => ({ usbVendorId: 0x26ac, usbProductId: 0x0011 }),
    }));

    const info = await connectSerialDevice({ listenMs: 100 });

    expect(open).toHaveBeenCalledWith({ baudRate: 115200 });
    expect(close).toHaveBeenCalledTimes(1);
    expect(info.heartbeat).toBe(true);
    expect(info.bytesRead).toBe(18);
    expect(info.label).toBe('串口设备（VID 0x26AC / PID 0x0011）');
    expect(info.message).toContain('读到 MAVLink 心跳');
  });

  it('没有心跳时按超时返回并说明收到的字节数', async () => {
    const close = vi.fn(async () => undefined);
    installSerial(async () => ({
      readable: { getReader: () => readerOf([v2Attitude()]) },
      open: async () => undefined,
      close,
    }));

    const info = await connectSerialDevice({ listenMs: 50, baudRate: 57600 });

    expect(close).toHaveBeenCalledTimes(1);
    expect(info.heartbeat).toBe(false);
    expect(info.bytesRead).toBe(20);
    expect(info.label).toBe('串口设备');
    expect(info.message).toContain('没有读到 MAVLink 心跳');
  });

  it('浏览器不支持时抛出可展示的错误', async () => {
    await expect(connectSerialDevice()).rejects.toThrow('当前浏览器不支持 Web Serial');
  });

  it('用户取消选择时向上抛错，交给页面处理', async () => {
    installSerial(async () => {
      throw new DOMException('用户取消', 'NotFoundError');
    });

    await expect(connectSerialDevice()).rejects.toMatchObject({ name: 'NotFoundError' });
  });
});
