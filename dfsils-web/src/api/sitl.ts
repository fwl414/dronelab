/**
 * SITL 遥测接口：REST 查桥接状态，WebSocket 订阅遥测快照。
 * 后端只读 MAVLink，不向飞控下发任何指令，这里也不做上传。
 */

import { API_BASE } from './base';
import { requestJson } from './http';

export type SitlMode = 'live' | 'replay' | 'idle';
export type SitlStreamState = 'connecting' | 'open' | 'closed';

export interface SitlFlight {
  armed: boolean;
  mode: string;
  customMode: number;
  autopilot: string;
  systemStatus: number;
}

export interface SitlAttitude {
  roll: number;
  pitch: number;
  yaw: number;
  rollRate: number;
  pitchRate: number;
  yawRate: number;
}

export interface SitlPosition {
  lat: number;
  lon: number;
  alt: number;
  relativeAlt: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number | null;
}

export interface SitlGps {
  fix: number;
  fixLabel: string;
  satellites: number;
  eph: number | null;
  epv: number | null;
}

export interface SitlVelocity {
  airspeed: number;
  groundspeed: number;
  heading: number;
  throttle: number;
  climb: number;
}

export interface SitlBattery {
  voltage: number;
  current: number;
  remaining: number | null;
}

export interface SitlLink {
  packets: number;
  frames: number;
  rate: number;
  dropped: number;
  crcErrors: number;
  lastPacketAgeMs: number | null;
}

export interface SitlEvent {
  ts: number;
  severity: string;
  text: string;
}

export interface SitlSnapshot {
  ts: number;
  mode: SitlMode;
  source: string;
  flight: SitlFlight | null;
  attitude: SitlAttitude | null;
  position: SitlPosition | null;
  gps: SitlGps | null;
  velocity: SitlVelocity | null;
  battery: SitlBattery | null;
  link: SitlLink;
  events: SitlEvent[];
}

export interface SitlReplayStatus {
  file: string | null;
  frames: number;
  hz: number;
  durationMs: number | null;
}

export interface SitlStatus {
  enabled: boolean;
  running: boolean;
  mode: SitlMode;
  bind: string;
  source: string | null;
  packets: number;
  frames: number;
  rate: number;
  dropped: number;
  crcErrors: number;
  lastPacketAgeMs: number | null;
  error: string | null;
  replay: SitlReplayStatus;
  recordFile: string | null;
}

interface ApiSitlSnapshot {
  ts?: number;
  mode?: string;
  source?: string;
  flight?: {
    armed?: boolean;
    mode?: string;
    custom_mode?: number;
    autopilot?: string;
    system_status?: number;
  } | null;
  attitude?: {
    roll?: number;
    pitch?: number;
    yaw?: number;
    roll_rate?: number;
    pitch_rate?: number;
    yaw_rate?: number;
  } | null;
  position?: {
    lat?: number;
    lon?: number;
    alt?: number;
    relative_alt?: number;
    vx?: number;
    vy?: number;
    vz?: number;
    heading?: number | null;
  } | null;
  gps?: {
    fix?: number;
    fix_label?: string;
    satellites?: number;
    eph?: number | null;
    epv?: number | null;
  } | null;
  velocity?: {
    airspeed?: number;
    groundspeed?: number;
    heading?: number;
    throttle?: number;
    climb?: number;
  } | null;
  battery?: { voltage?: number; current?: number; remaining?: number | null } | null;
  link?: {
    packets?: number;
    frames?: number;
    rate?: number;
    dropped?: number;
    crc_errors?: number;
    last_packet_age_ms?: number | null;
  } | null;
  events?: { ts?: number; severity?: string; text?: string }[];
}

interface ApiSitlStatus {
  enabled?: boolean;
  running?: boolean;
  mode?: string;
  bind?: string;
  source?: string | null;
  packets?: number;
  frames?: number;
  rate?: number;
  dropped?: number;
  crc_errors?: number;
  last_packet_age_ms?: number | null;
  error?: string | null;
  replay?: { file?: string | null; frames?: number; hz?: number; duration_ms?: number | null };
  record_file?: string | null;
}

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const asNullableNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const asMode = (value: unknown): SitlMode =>
  value === 'live' || value === 'replay' ? value : 'idle';

export function parseSitlSnapshot(raw: unknown): SitlSnapshot {
  const data = (raw ?? {}) as ApiSitlSnapshot;
  const flight = data.flight
    ? {
        armed: Boolean(data.flight.armed),
        mode: data.flight.mode ?? '--',
        customMode: asNumber(data.flight.custom_mode),
        autopilot: data.flight.autopilot ?? '--',
        systemStatus: asNumber(data.flight.system_status),
      }
    : null;

  const attitude = data.attitude
    ? {
        roll: asNumber(data.attitude.roll),
        pitch: asNumber(data.attitude.pitch),
        yaw: asNumber(data.attitude.yaw),
        rollRate: asNumber(data.attitude.roll_rate),
        pitchRate: asNumber(data.attitude.pitch_rate),
        yawRate: asNumber(data.attitude.yaw_rate),
      }
    : null;

  const position = data.position
    ? {
        lat: asNumber(data.position.lat),
        lon: asNumber(data.position.lon),
        alt: asNumber(data.position.alt),
        relativeAlt: asNumber(data.position.relative_alt),
        vx: asNumber(data.position.vx),
        vy: asNumber(data.position.vy),
        vz: asNumber(data.position.vz),
        heading: asNullableNumber(data.position.heading),
      }
    : null;

  const gps = data.gps
    ? {
        fix: asNumber(data.gps.fix),
        fixLabel: data.gps.fix_label ?? '--',
        satellites: asNumber(data.gps.satellites),
        eph: asNullableNumber(data.gps.eph),
        epv: asNullableNumber(data.gps.epv),
      }
    : null;

  const velocity = data.velocity
    ? {
        airspeed: asNumber(data.velocity.airspeed),
        groundspeed: asNumber(data.velocity.groundspeed),
        heading: asNumber(data.velocity.heading),
        throttle: asNumber(data.velocity.throttle),
        climb: asNumber(data.velocity.climb),
      }
    : null;

  const battery = data.battery
    ? {
        voltage: asNumber(data.battery.voltage),
        current: asNumber(data.battery.current),
        remaining: asNullableNumber(data.battery.remaining),
      }
    : null;

  return {
    ts: asNumber(data.ts),
    mode: asMode(data.mode),
    source: data.source ?? '--',
    flight,
    attitude,
    position,
    gps,
    velocity,
    battery,
    link: {
      packets: asNumber(data.link?.packets),
      frames: asNumber(data.link?.frames),
      rate: asNumber(data.link?.rate),
      dropped: asNumber(data.link?.dropped),
      crcErrors: asNumber(data.link?.crc_errors),
      lastPacketAgeMs: asNullableNumber(data.link?.last_packet_age_ms),
    },
    events: (data.events ?? []).map((event) => ({
      ts: asNumber(event.ts),
      severity: event.severity ?? 'INFO',
      text: event.text ?? '',
    })),
  };
}

export function parseSitlStatus(raw: unknown): SitlStatus {
  const data = (raw ?? {}) as ApiSitlStatus;
  return {
    enabled: Boolean(data.enabled),
    running: Boolean(data.running),
    mode: asMode(data.mode),
    bind: data.bind ?? '--',
    source: data.source ?? null,
    packets: asNumber(data.packets),
    frames: asNumber(data.frames),
    rate: asNumber(data.rate),
    dropped: asNumber(data.dropped),
    crcErrors: asNumber(data.crc_errors),
    lastPacketAgeMs: asNullableNumber(data.last_packet_age_ms),
    error: data.error ?? null,
    replay: {
      file: data.replay?.file ?? null,
      frames: asNumber(data.replay?.frames),
      hz: asNumber(data.replay?.hz),
      durationMs: asNullableNumber(data.replay?.duration_ms),
    },
    recordFile: data.record_file ?? null,
  };
}

export async function fetchSitlStatus(): Promise<SitlStatus> {
  const data = await requestJson<ApiSitlStatus>(`${API_BASE}/api/sitl/status`);
  return parseSitlStatus(data);
}

export const sitlSocketUrl = (): string => `${API_BASE.replace(/^http/, 'ws')}/api/sitl/ws`;

export interface SitlStreamHandlers {
  onSnapshot: (snapshot: SitlSnapshot) => void;
  onStatus?: (status: SitlStatus) => void;
  onState?: (state: SitlStreamState) => void;
}

/**
 * 建立遥测流并在断线后自动重连（1s 起，最多 5s）。
 * 返回的清理函数会停止重连并关闭连接。
 */
export function openSitlStream(handlers: SitlStreamHandlers): () => void {
  let socket: WebSocket | null = null;
  let disposed = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryDelay = 1000;

  const connect = () => {
    if (disposed) return;
    handlers.onState?.('connecting');
    socket = new WebSocket(sitlSocketUrl());

    socket.onopen = () => {
      retryDelay = 1000;
      handlers.onState?.('open');
    };

    socket.onmessage = (event: MessageEvent<string>) => {
      try {
        const message = JSON.parse(event.data) as { type?: string; data?: unknown };
        if (message.type === 'telemetry') {
          handlers.onSnapshot(parseSitlSnapshot(message.data));
        } else if (message.type === 'hello' || message.type === 'status') {
          handlers.onStatus?.(parseSitlStatus(message.data));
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
