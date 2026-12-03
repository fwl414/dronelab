import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, requestJson } from './http';
import { isRuntimeFallback, runtimeFallback } from './demo';

const fetchMock = vi.fn();

const okResponse = (data: unknown) => ({ ok: true, status: 200, json: async () => data });
const errorResponse = (status: number) => ({
  ok: false,
  status,
  json: async () => ({ detail: '网关错误' }),
});

beforeEach(() => {
  fetchMock.mockReset();
  runtimeFallback.degraded = false;
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('apiFetch 退避重试', () => {
  it('GET 遇到网络失败后重试并成功', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(okResponse({ ok: 1 }));

    const response = await apiFetch('http://127.0.0.1:8000/api/knowledge', {}, { baseDelayMs: 1 });

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('网关 503 连续两次后第三次成功', async () => {
    fetchMock
      .mockResolvedValueOnce(errorResponse(503))
      .mockResolvedValueOnce(errorResponse(503))
      .mockResolvedValueOnce(okResponse({}));

    const response = await apiFetch('http://127.0.0.1:8000/api/knowledge', {}, { baseDelayMs: 1 });

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('业务 404 不做退避重试', async () => {
    fetchMock.mockResolvedValueOnce(errorResponse(404));

    const response = await apiFetch('http://127.0.0.1:8000/api/users/u_1', {}, { baseDelayMs: 1 });

    expect(response.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('GET 网络失败耗尽后降级为本地演示数据并标记降级', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const response = await apiFetch(
      'http://127.0.0.1:8000/api/progress?user_id=u_demo',
      {},
      { baseDelayMs: 1 },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
    expect(isRuntimeFallback()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('降级后直接使用本地数据，不再发起网络请求', async () => {
    runtimeFallback.degraded = true;

    const response = await apiFetch('http://127.0.0.1:8000/api/knowledge');

    expect(response.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('写请求最多尝试两次，之后返回本地兜底响应', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const response = await apiFetch(
      'http://127.0.0.1:8000/api/community/entries',
      { method: 'POST' },
      { baseDelayMs: 1 },
    );

    expect(response.status).toBe(501);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('主动取消（AbortError）不重试', async () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    fetchMock.mockRejectedValueOnce(abort);

    await expect(apiFetch('http://127.0.0.1:8000/api/knowledge')).rejects.toBe(abort);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('requestJson 复用重试，最终失败抛 ApiError', async () => {
    fetchMock
      .mockResolvedValueOnce(errorResponse(502))
      .mockResolvedValueOnce(okResponse({ ok: true }));

    const data = await requestJson<{ ok: boolean }>('http://127.0.0.1:8000/api/rooms/rm_1');

    expect(data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('requestJson 在重试耗尽后透出后端 detail', async () => {
    fetchMock.mockResolvedValue(errorResponse(503));

    await expect(requestJson('http://127.0.0.1:8000/api/rooms/rm_1')).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
