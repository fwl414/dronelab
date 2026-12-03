import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runtimeFallback } from './demo';
import { askMentorStream } from './mentor';

const API = 'http://127.0.0.1:8000';

/** 构造只含一段 SSE 文本的流式响应 */
const sseResponse = (frames: string, status = 200): Response => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(frames));
      controller.close();
    },
  });
  return { ok: status >= 200 && status < 300, status, body } as unknown as Response;
};

const jsonResponse = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

const metaFrame = JSON.stringify({
  question: '串口 UART 接线为什么要交叉',
  mode: 'retrieval',
  citations: [
    {
      node_id: 'kn_1',
      title: '串口与 FT232RL 转接',
      category: 'PROTOCOL',
      snippet: 'UART 需要交叉接线。',
      source_url: 'https://example.com/uart',
      chunk_id: 'ck_uart',
      section: '接线',
      offset_start: 12,
      offset_end: 30,
      score: 0.95,
    },
  ],
  low_evidence: false,
  suggestions: ['《串口与 FT232RL 转接》讲的是什么？'],
  llm_enabled: false,
});

const doneFrame = JSON.stringify({
  question: '串口 UART 接线为什么要交叉',
  answer: '当前未接入大模型，先给出知识库中的原文依据：UART 需要交叉接线。',
  mode: 'retrieval',
  citations: [],
  low_evidence: false,
  suggestions: [],
  llm_enabled: false,
  degraded: false,
});

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  runtimeFallback.degraded = false;
  vi.stubGlobal('fetch', fetchMock);
});

describe('askMentorStream', () => {
  it('按 meta / delta / done 事件分发并返回完整答案', async () => {
    const frames =
      `event: meta\ndata: ${metaFrame}\n\n` +
      'event: delta\ndata: {"text":"当前未接入大模型，"}\n\n' +
      'event: delta\ndata: {"text":"UART 需要交叉接线。"}\n\n' +
      `event: done\ndata: ${doneFrame}\n\n`;
    fetchMock.mockResolvedValueOnce(sseResponse(frames));

    const onMeta = vi.fn();
    const onDelta = vi.fn();
    const onDone = vi.fn();
    const result = await askMentorStream('串口 UART 接线为什么要交叉', 'u_1', {
      onMeta,
      onDelta,
      onDone,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/ai/mentor/ask/stream`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      question: '串口 UART 接线为什么要交叉',
      user_id: 'u_1',
    });
    expect(onMeta).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'retrieval',
        lowEvidence: false,
        llmEnabled: false,
      }),
    );
    // 引用字段从蛇形转换为驼峰，片段定位信息不能丢
    expect(onMeta.mock.calls[0][0].citations[0]).toMatchObject({
      nodeId: 'kn_1',
      chunkId: 'ck_uart',
      section: '接线',
      offsetStart: 12,
      offsetEnd: 30,
    });
    expect(onDelta.mock.calls.map((call) => call[0])).toEqual([
      '当前未接入大模型，',
      'UART 需要交叉接线。',
    ]);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(result?.answer).toContain('UART 需要交叉接线');
    expect(result?.degraded).toBe(false);
  });

  it('分块传输时跨块拼帧', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('event: meta\ndata: {"question":"q",'));
        controller.enqueue(
          new TextEncoder().encode(
            '"mode":"retrieval","citations":[],"low_evidence":false,"suggestions":[],"llm_enabled":false}\n\nevent: done\ndata: {"answer":"答","ok":true}\n\n',
          ),
        );
        controller.close();
      },
    });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body,
    } as unknown as Response);

    const onDelta = vi.fn();
    const result = await askMentorStream('q', null, { onDelta });

    expect(result?.answer).toBe('答');
    expect(onDelta).not.toHaveBeenCalled();
  });

  it('error 事件在流结束后抛出后端 detail', async () => {
    const frames =
      'event: error\ndata: {"detail":"导师暂时无法作答，请稍后重试"}\n\n' +
      'event: done\ndata: {"ok":false}\n\n';
    fetchMock.mockResolvedValueOnce(sseResponse(frames));

    await expect(askMentorStream('串口为什么不收数据', 'u_1')).rejects.toThrow(
      '导师暂时无法作答，请稍后重试',
    );
  });

  it('HTTP 非 2xx 时直接抛错', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: '问题至少需要 2 个字符' }, 422));

    await expect(askMentorStream('串', 'u_1')).rejects.toThrow(
      'POST /api/ai/mentor/ask/stream failed: 422',
    );
  });

  it('运行时降级后改用本地检索，不再发起流式请求', async () => {
    runtimeFallback.degraded = true;
    const onDone = vi.fn();

    const result = await askMentorStream('UART 接线为什么要交叉', 'u_1', { onDone });

    expect(result?.mode).toBe('retrieval');
    expect(result?.answer).toContain('本地知识库');
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
