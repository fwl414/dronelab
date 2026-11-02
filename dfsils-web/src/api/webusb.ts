import { API_BASE } from './base';
import { apiFetch } from './http';

/** 与后端 app/schemas/webusb_lab.py 保持同构；webserial 为 WebUSB 不可用时的兜底通道 */
export type WebusbMode = 'simulated' | 'webusb' | 'webserial';

export interface WebusbStep {
  id: string;
  title: string;
  detail: string;
  snippet: string;
}

export interface WebusbPreflightItem {
  id: string;
  label: string;
  detail: string;
}

export interface WebusbTelemetryField {
  label: string;
  value: string;
  unit: string;
}

export interface WebusbLab {
  steps: WebusbStep[];
  preflight: WebusbPreflightItem[];
  telemetry: WebusbTelemetryField[];
  notes: string[];
  passLine: number;
  xpPerDrill: number;
  solved: boolean;
  bestScore: number;
  attempts: number;
}

export interface WebusbValidateResult {
  score: number;
  passed: boolean;
  firstPass: boolean;
  xpAwarded: number;
  bestScore: number;
  attempts: number;
  mode: WebusbMode;
  deviceLabel: string | null;
  heartbeat: boolean;
  missingSteps: string[];
  outOfOrder: string[];
  missingPreflight: string[];
  invalidSteps: string[];
  invalidPreflight: string[];
  suggestions: string[];
  feedback: string;
}

export interface WebusbValidateInput {
  mode: WebusbMode;
  steps: string[];
  preflight: string[];
  heartbeat: boolean;
  deviceLabel?: string | null;
  userId?: string | null;
}

interface ApiWebusbLab {
  steps: WebusbStep[];
  preflight: WebusbPreflightItem[];
  telemetry: WebusbTelemetryField[];
  notes: string[];
  pass_line: number;
  xp_per_drill: number;
  solved: boolean;
  best_score: number;
  attempts: number;
}

interface ApiWebusbValidateResult {
  score: number;
  passed: boolean;
  first_pass: boolean;
  xp_awarded: number;
  best_score: number;
  attempts: number;
  mode: WebusbMode;
  device_label: string | null;
  heartbeat: boolean;
  missing_steps: string[];
  out_of_order: string[];
  missing_preflight: string[];
  invalid_steps: string[];
  invalid_preflight: string[];
  suggestions: string[];
  feedback: string;
}

export async function fetchWebusb(userId?: string | null): Promise<WebusbLab> {
  const query = userId ? `?user_id=${encodeURIComponent(userId)}` : '';
  const response = await apiFetch(`${API_BASE}/api/game/webusb${query}`);
  if (!response.ok) {
    throw new Error(`GET /api/game/webusb failed: ${response.status}`);
  }
  const data = (await response.json()) as ApiWebusbLab;
  return {
    steps: data.steps,
    preflight: data.preflight,
    telemetry: data.telemetry,
    notes: data.notes,
    passLine: data.pass_line,
    xpPerDrill: data.xp_per_drill,
    solved: data.solved,
    bestScore: data.best_score,
    attempts: data.attempts,
  };
}

export async function validateWebusb(
  input: WebusbValidateInput,
): Promise<WebusbValidateResult> {
  const response = await apiFetch(`${API_BASE}/api/game/webusb/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: input.mode,
      steps: input.steps,
      preflight: input.preflight,
      heartbeat: input.heartbeat,
      device_label: input.deviceLabel ?? null,
      user_id: input.userId ?? null,
    }),
  });
  if (!response.ok) {
    throw new Error(`POST /api/game/webusb/validate failed: ${response.status}`);
  }
  const data = (await response.json()) as ApiWebusbValidateResult;
  return {
    score: data.score,
    passed: data.passed,
    firstPass: data.first_pass,
    xpAwarded: data.xp_awarded,
    bestScore: data.best_score,
    attempts: data.attempts,
    mode: data.mode,
    deviceLabel: data.device_label,
    heartbeat: data.heartbeat,
    missingSteps: data.missing_steps,
    outOfOrder: data.out_of_order,
    missingPreflight: data.missing_preflight,
    invalidSteps: data.invalid_steps,
    invalidPreflight: data.invalid_preflight,
    suggestions: data.suggestions,
    feedback: data.feedback,
  };
}

/* ---------------- 真实 WebUSB：只做通用握手，不发送飞控指令 ---------------- */

interface UsbEndpoint {
  endpointNumber: number;
  direction: 'in' | 'out';
}

interface UsbAlternate {
  endpoints: UsbEndpoint[];
}

interface UsbInterface {
  interfaceNumber: number;
  alternates: UsbAlternate[];
}

interface UsbConfiguration {
  configurationValue: number;
  interfaces: UsbInterface[];
}

interface UsbDevice {
  productName?: string;
  manufacturerName?: string;
  opened: boolean;
  configuration: UsbConfiguration | null;
  configurations?: UsbConfiguration[];
  open: () => Promise<void>;
  close: () => Promise<void>;
  selectConfiguration: (value: number) => Promise<void>;
  claimInterface: (interfaceNumber: number) => Promise<void>;
  transferIn: (
    endpointNumber: number,
    length: number,
  ) => Promise<{ status: string; data?: DataView }>;
}

interface UsbManager {
  requestDevice: (options: { filters: unknown[] }) => Promise<UsbDevice>;
}

const getUsbManager = (): UsbManager | undefined =>
  (navigator as Navigator & { usb?: UsbManager }).usb;

/** 浏览器是否提供 WebUSB（Chrome / Edge 且处于 HTTPS 或 localhost） */
export const isWebusbSupported = (): boolean => Boolean(getUsbManager());

export interface RealDeviceInfo {
  label: string;
  heartbeat: boolean;
  message: string;
}

/**
 * 真实设备通用握手：请求 → 打开 → 选配置 → 声明接口 → 读一帧 IN 数据。
 * 不解析飞控协议，也不下发任何指令；失败由调用方提示。
 */
export async function connectRealDevice(): Promise<RealDeviceInfo> {
  const manager = getUsbManager();
  if (!manager) {
    throw new Error(
      '当前浏览器不支持 WebUSB，请改用 Chrome / Edge，并通过 HTTPS 或 localhost 访问。',
    );
  }

  const device = await manager.requestDevice({ filters: [] });
  const label = device.productName || device.manufacturerName || '未命名 USB 设备';
  let heartbeat = false;

  try {
    await device.open();
    const configValue = device.configurations?.[0]?.configurationValue ?? 1;
    await device.selectConfiguration(configValue);

    const usbInterface = device.configuration?.interfaces[0];
    const interfaceNumber = usbInterface?.interfaceNumber ?? 0;
    await device.claimInterface(interfaceNumber);

    const endpoint = usbInterface?.alternates
      .flatMap((alternate) => alternate.endpoints)
      .find((candidate) => candidate.direction === 'in');
    if (endpoint) {
      const frame = await device.transferIn(endpoint.endpointNumber, 64);
      heartbeat = frame.status === 'ok' && (frame.data?.byteLength ?? 0) > 0;
    }
  } finally {
    if (device.opened) {
      await device.close().catch(() => undefined);
    }
  }

  return {
    label,
    heartbeat,
    message: heartbeat
      ? `已连接 ${label}，并读到非空心跳帧。`
      : `已连接 ${label}，但没有读到非空心跳帧。`,
  };
}
