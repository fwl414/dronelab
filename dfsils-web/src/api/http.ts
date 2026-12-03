/**
 * 统一的后端请求工具：把 FastAPI 的 detail 解析成可直接展示的中文提示。
 * 社区与联机的错误文案（频控 429、权限 403、业务 409）都依赖这里透出。
 *
 * 连接被拒、网关 502/503/504 这类瞬时故障会按指数退避重试：
 * 幂等请求（GET/HEAD/OPTIONS）最多 3 次，写请求最多 2 次，避免重复提交。
 */

import { demoResponse, isRuntimeFallback, markRuntimeFallback } from './demo';

export class ApiError extends Error {
  readonly status: number;

  constructor(detail: string, status: number) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
  }
}

export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError;

const messageFromDetailItem = (item: unknown): string => {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object' && 'msg' in item) {
    return String((item as { msg: unknown }).msg);
  }
  return '';
};

/** 读取失败响应体；FastAPI 校验错误是数组，业务错误是字符串 */
export async function readErrorDetail(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { detail?: unknown };
    const detail = data?.detail;
    if (typeof detail === 'string' && detail.trim()) return detail;
    if (Array.isArray(detail)) {
      const messages = detail.map(messageFromDetailItem).filter(Boolean);
      if (messages.length) return messages.join('；');
    }
  } catch {
    // 响应体不是 JSON（网关错误等），退回状态码文案
  }
  return `请求失败（HTTP ${response.status}）`;
}

export interface RetryOptions {
  /** 最多尝试次数（含首次），默认按请求方法决定 */
  maxAttempts?: number;
  /** 首轮退避基准毫秒数，默认 400 */
  baseDelayMs?: number;
}

const RETRYABLE_STATUS = new Set([502, 503, 504]);
const BASE_DELAY_MS = 400;
const MAX_BACKOFF_MS = 3000;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const isIdempotentMethod = (method: string): boolean =>
  ['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());

/** 只重试网络层错误（fetch reject），业务 4xx 与主动取消不重试 */
const isAbortError = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { name?: string }).name === 'AbortError';

/**
 * 带指数退避的 fetch 封装，签名与 fetch 保持一致，便于各 API 模块直接替换。
 * 重试条件：网络层失败（连接被拒、断网）或网关 502/503/504。
 */
export async function apiFetch(
  input: string,
  init?: RequestInit,
  options: RetryOptions = {},
): Promise<Response> {
  // 演示模式：静态托管没有后端时直接返回本地数据
  const demo = demoResponse(input, init);
  if (demo) return demo;

  // 已确认后端不可达时熔断，避免每个调用再重试两三次拖慢离线体验
  if (isRuntimeFallback()) {
    const local = demoResponse(input, init, true);
    if (local) return local;
  }

  /**
   * 运行时兜底：全栈构建（VITE_API_BASE 指向公网后端）在后端不可达时，
   * 用同一份本地演示数据顶上，保证公开链接永远可点、可演示。
   * 只在重试全部失败后调用，不会掩盖正常的 4xx 业务错误。
   */
  const runtimeFallback = (): Response | null => {
    const local = demoResponse(input, init, true);
    if (local) markRuntimeFallback();
    return local;
  };

  const method = (init?.method ?? 'GET').toUpperCase();
  const maxAttempts = options.maxAttempts ?? (isIdempotentMethod(method) ? 3 : 2);
  const baseDelay = options.baseDelayMs ?? BASE_DELAY_MS;
  // init 未传时保持与 fetch(url) 一致的调用形态，方便既有调用方与用例断言
  const send = (): Promise<Response> => (init === undefined ? fetch(input) : fetch(input, init));

  let attempt = 1;
  for (;;) {
    try {
      const response = await send();
      if (!RETRYABLE_STATUS.has(response.status) || attempt >= maxAttempts) {
        // 网关类错误在重试耗尽后同样降级，而不是把 502/503/504 抛给页面
        if (RETRYABLE_STATUS.has(response.status)) {
          const local = runtimeFallback();
          if (local) return local;
        }
        return response;
      }
    } catch (error) {
      if (isAbortError(error)) throw error;
      if (attempt >= maxAttempts) {
        // 网络层彻底失败（断网、DNS 失败、连接被拒）→ 降级到本地演示数据
        const local = runtimeFallback();
        if (local) return local;
        throw error;
      }
    }

    const backoff = Math.min(baseDelay * 2 ** (attempt - 1), MAX_BACKOFF_MS);
    // 加一点抖动，避免多个页面同时重试压垮刚恢复的后端
    await sleep(backoff + Math.random() * baseDelay * 0.5);
    attempt += 1;
  }
}

export async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await apiFetch(url, init);
  if (!response.ok) throw new ApiError(await readErrorDetail(response), response.status);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const jsonInit = (method: 'POST' | 'PUT' | 'DELETE', body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
