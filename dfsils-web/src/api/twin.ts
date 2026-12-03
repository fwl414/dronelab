/**
 * 真机孪生数据流：订阅后端 ``/api/twin/ws``，逐帧接收 ``aeromind.twin.pose/1``。
 *
 * 后端按日志时间轴循环广播，这里只做解析与断线重连，
 * 位姿与四路油门直接交给数据流视图渲染，和数据格式与回放完全一致。
 */

import type { TwinFrame, TwinReplay } from '../lib/twinReplay';
import { API_BASE } from './base';
import { requestJson } from './http';

export type TwinStreamState = 'connecting' | 'open' | 'closed';

export interface TwinPoseFrame extends TwinFrame {
  schema: string;
  source: string;
  index: number;
  /** 后端发出这一帧的墙钟时间（秒） */
  ts: number;
}

export interface TwinLogInfo {
  name: string;
  frames: number;
  hz: number;
  durationS: number;
}

export interface TwinStatus {
  enabled: boolean;
  running: boolean;
  schema: string;
  /** 后端扫描的日志目录 */
  dir: string;
  file: string | null;
  frames: number;
  hz: number;
  durationS: number;
  index: number;
  error: string | null;
  /** 目录里所有可播放的日志 */
  logs: TwinLogInfo[];
}

interface ApiTwinFrame {
  schema?: string;
  source?: string;
  index?: number;
  ts?: number;
  t?: number;
  pos_ned?: number[];
  quat_wxyz?: number[];
  motors?: number[];
}

export interface ApiTwinLogInfo {
  name?: string;
  frames?: number;
  hz?: number;
  duration_s?: number;
}

export function normalizeTwinLog(item: ApiTwinLogInfo): TwinLogInfo {
  return {
    name: item.name ?? '',
    frames: typeof item.frames === 'number' ? item.frames : 0,
    hz: typeof item.hz === 'number' ? item.hz : 0,
    durationS: typeof item.duration_s === 'number' ? item.duration_s : 0,
  };
}

interface ApiTwinStatus {
  enabled?: boolean;
  running?: boolean;
  schema?: string;
  dir?: string;
  file?: string | null;
  frames?: number;
  hz?: number;
  duration_s?: number;
  index?: number;
  error?: string | null;
  logs?: ApiTwinLogInfo[];
}

const isNumbers = (value: unknown, length: number): value is number[] =>
  Array.isArray(value) &&
  value.length === length &&
  value.every((item) => typeof item === 'number' && Number.isFinite(item));

export function parseTwinFrame(raw: unknown): TwinPoseFrame | null {
  const data = (raw ?? {}) as ApiTwinFrame;
  if (
    typeof data.t !== 'number' ||
    !Number.isFinite(data.t) ||
    !isNumbers(data.pos_ned, 3) ||
    !isNumbers(data.quat_wxyz, 4) ||
    !isNumbers(data.motors, 4)
  ) {
    return null;
  }
  return {
    schema: data.schema ?? 'aeromind.twin.pose/1',
    source: data.source ?? '--',
    index: typeof data.index === 'number' ? data.index : 0,
    ts: typeof data.ts === 'number' ? data.ts : 0,
    t: data.t,
    p: data.pos_ned as [number, number, number],
    q: data.quat_wxyz as [number, number, number, number],
    m: data.motors as [number, number, number, number],
  };
}

export function parseTwinStatus(raw: unknown): TwinStatus {
  const data = (raw ?? {}) as ApiTwinStatus;
  return {
    enabled: Boolean(data.enabled),
    running: Boolean(data.running),
    schema: data.schema ?? 'aeromind.twin.pose/1',
    dir: data.dir ?? '',
    file: data.file ?? null,
    frames: typeof data.frames === 'number' ? data.frames : 0,
    hz: typeof data.hz === 'number' ? data.hz : 0,
    durationS: typeof data.duration_s === 'number' ? data.duration_s : 0,
    index: typeof data.index === 'number' ? data.index : 0,
    error: data.error ?? null,
    logs: (data.logs ?? []).map(normalizeTwinLog),
  };
}

export interface TwinLogsPayload {
  dir: string;
  active: string | null;
  files: TwinLogInfo[];
}

/** 拉取日志目录列表：回放与双机对比用它填充下拉框 */
export async function fetchTwinLogs(): Promise<TwinLogsPayload> {
  const data = await requestJson<{
    dir?: string;
    active?: string | null;
    files?: ApiTwinLogInfo[];
  }>(`${API_BASE}/api/twin/logs`);
  return {
    dir: data.dir ?? '',
    active: data.active ?? null,
    files: (data.files ?? []).map(normalizeTwinLog),
  };
}

interface ApiTwinLogDetail {
  name?: string;
  frames?: {
    t?: number;
    pos_ned?: number[];
    quat_wxyz?: number[];
    motors?: number[];
  }[];
  duration_s?: number;
  hz?: number;
}

/** 按文件名拉取整份日志，转成与内置回放一致的 TwinReplay */
export async function fetchTwinLog(
  name: string,
  vehicle: TwinReplay['vehicle'] = 'high',
): Promise<TwinReplay> {
  const data = await requestJson<ApiTwinLogDetail>(
    `${API_BASE}/api/twin/log?name=${encodeURIComponent(name)}`,
  );

  const frames: TwinFrame[] = [];
  (data.frames ?? []).forEach((row) => {
    if (
      typeof row.t !== 'number' ||
      !isNumbers(row.pos_ned, 3) ||
      !isNumbers(row.quat_wxyz, 4) ||
      !isNumbers(row.motors, 4)
    ) {
      return;
    }
    frames.push({
      t: row.t,
      p: row.pos_ned as [number, number, number],
      q: row.quat_wxyz as [number, number, number, number],
      m: row.motors as [number, number, number, number],
    });
  });

  if (frames.length < 2) {
    throw new Error('该日志没有可用帧');
  }

  let maxAltitudeM = 0;
  let maxSpeedMs = 0;
  frames.forEach((frame, index) => {
    maxAltitudeM = Math.max(maxAltitudeM, -frame.p[2]);
    if (index === 0) return;
    const dt = frame.t - frames[index - 1].t;
    if (dt <= 0) return;
    const north = frame.p[0] - frames[index - 1].p[0];
    const east = frame.p[1] - frames[index - 1].p[1];
    maxSpeedMs = Math.max(maxSpeedMs, Math.hypot(north, east) / dt);
  });

  return {
    schema: 'aeromind.replay/1',
    source: data.name ?? name,
    vehicle,
    durationS: Math.max(0, frames[frames.length - 1].t - frames[0].t),
    maxAltitudeM,
    maxSpeedMs,
    frames,
  };
}

/** 可指定日志文件名，后端会切换到对应文件后再推流 */
export const twinSocketUrl = (log?: string | null): string => {
  const base = `${API_BASE.replace(/^http/, 'ws')}/api/twin/ws`;
  return log ? `${base}?log=${encodeURIComponent(log)}` : base;
};

export interface TwinStreamHandlers {
  onFrame: (frame: TwinPoseFrame) => void;
  onStatus?: (status: TwinStatus) => void;
  onState?: (state: TwinStreamState) => void;
}

/** 建立孪生流并在断线后自动重连（1s 起，最多 5s）；返回清理函数 */
export function openTwinStream(handlers: TwinStreamHandlers, log?: string | null): () => void {
  let socket: WebSocket | null = null;
  let disposed = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryDelay = 1000;

  const connect = () => {
    if (disposed) return;
    handlers.onState?.('connecting');
    socket = new WebSocket(twinSocketUrl(log));

    socket.onopen = () => {
      retryDelay = 1000;
      handlers.onState?.('open');
    };

    socket.onmessage = (event: MessageEvent<string>) => {
      try {
        const message = JSON.parse(event.data) as { type?: string; data?: unknown };
        if (message.type === 'frame') {
          const frame = parseTwinFrame(message.data);
          if (frame) handlers.onFrame(frame);
        } else if (message.type === 'hello' || message.type === 'status') {
          handlers.onStatus?.(parseTwinStatus(message.data));
        }
      } catch {
        // 忽略非 JSON 或结构异常的推送，保持流继续
      }
    };

    socket.onclose = () => {
      socket = null;
      handlers.onState?.('closed');
      if (!disposed) {
        retryTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 5000);
      }
    };

    socket.onerror = () => socket?.close();
  };

  connect();

  return () => {
    disposed = true;
    if (retryTimer) clearTimeout(retryTimer);
    socket?.close();
    socket = null;
  };
}
