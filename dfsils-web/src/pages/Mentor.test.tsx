import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import {
  askMentorStream,
  fetchMentorInfo,
  type MentorAnswer,
  type MentorStreamHandlers,
} from '../api/mentor';
import { useAppStore } from '../store/useAppStore';
import Mentor from './Mentor';

vi.mock('../api/mentor', () => ({
  fetchMentorInfo: vi.fn(),
  askMentorStream: vi.fn(),
}));

const retrievalAnswer = (overrides: Partial<MentorAnswer> = {}): MentorAnswer => ({
  question: '串口 UART 接线为什么要交叉',
  answer: '当前未接入大模型，先给出知识库中的原文依据：\n- 《串口与 FT232RL 转接》：UART 需要交叉接线。',
  mode: 'retrieval',
  citations: [
    {
      nodeId: 'kn_1',
      title: '串口与 FT232RL 转接',
      category: 'PROTOCOL',
      snippet: 'UART 需要交叉接线。',
      sourceUrl: 'https://example.com/uart',
      score: 0.95,
    },
  ],
  lowEvidence: false,
  suggestions: ['《串口与 FT232RL 转接》讲的是什么？'],
  llmEnabled: false,
  ...overrides,
});

/** 页面里用到 useNavigate 跳到知识库，测试需要路由上下文 */
const renderMentor = () =>
  render(
    <MemoryRouter>
      <Mentor />
    </MemoryRouter>,
  );

/** 把一次性答案包装成 meta → delta → done 的流式调用 */
const mockStream = (answer: MentorAnswer, degraded = false) => {
  vi.mocked(askMentorStream).mockImplementationOnce(
    async (_question, _userId, handlers) => {
      const done = { ...answer, degraded };
      handlers?.onMeta?.({
        question: answer.question,
        mode: answer.mode,
        citations: answer.citations,
        lowEvidence: answer.lowEvidence,
        suggestions: answer.suggestions,
        llmEnabled: answer.llmEnabled,
        troubleshooting: answer.troubleshooting,
      });
      handlers?.onDelta?.(answer.answer);
      handlers?.onDone?.(done);
      return done;
    },
  );
};

beforeEach(() => {
  useAppStore.setState({
    userId: 'u_test',
    xp: 0,
    playerLevel: 1,
    mentorOpen: false,
    mentorPrefill: null,
  });
  vi.mocked(fetchMentorInfo).mockReset().mockResolvedValue({
    suggestions: ['《串口与 FT232RL 转接》讲的是什么？', 'MAVLink 心跳包有什么用？'],
    llmEnabled: false,
  });
  vi.mocked(askMentorStream).mockReset();
});

describe('AI 导师', () => {
  it('教程带入的问题会预填到输入框，消费后清空', async () => {
    useAppStore
      .getState()
      .openMentorWithQuestion('我在学《PX4 飞控固件》的「SITL 仿真」，请讲解这一节的关键步骤和常见误区。');

    renderMentor();

    const input = screen.getByLabelText('向导师提问') as HTMLTextAreaElement;
    await waitFor(() =>
      expect(input.value).toBe(
        '我在学《PX4 飞控固件》的「SITL 仿真」，请讲解这一节的关键步骤和常见误区。',
      ),
    );
    expect(useAppStore.getState().mentorPrefill).toBeNull();
  });

  it('加载模式标识与示例问题，点击示例会填入输入框', async () => {
    renderMentor();

    await waitFor(() => expect(fetchMentorInfo).toHaveBeenCalled());
    expect(screen.getByText('本地检索模式')).toBeInTheDocument();
    expect(screen.getByText('还没有提问记录')).toBeInTheDocument();

    const textarea = screen.getByLabelText('向导师提问') as HTMLTextAreaElement;
    expect(screen.getByRole('button', { name: '提问' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'MAVLink 心跳包有什么用？' }));
    expect(textarea.value).toBe('MAVLink 心跳包有什么用？');
  });

  it('提问后展示答案、模式标签与引用来源', async () => {
    mockStream(retrievalAnswer());

    renderMentor();
    await waitFor(() => expect(fetchMentorInfo).toHaveBeenCalled());

    const textarea = screen.getByLabelText('向导师提问');
    fireEvent.change(textarea, { target: { value: '串口 UART 接线为什么要交叉' } });
    fireEvent.click(screen.getByRole('button', { name: '提问' }));

    await waitFor(() =>
      expect(askMentorStream).toHaveBeenCalledWith(
        '串口 UART 接线为什么要交叉',
        'u_test',
        expect.any(Object),
      ),
    );
    expect(await screen.findByText('串口 UART 接线为什么要交叉')).toBeInTheDocument();
    expect(screen.getByText('知识库原文摘录')).toBeInTheDocument();
    // 答案与引用片段都会出现原文，因此断言出现两处
    expect(screen.getAllByText(/UART 需要交叉接线/)).toHaveLength(2);
    expect(screen.getByText('串口与 FT232RL 转接')).toBeInTheDocument();
    expect(screen.getByText('0.95')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看原文' })).toHaveAttribute(
      'href',
      'https://example.com/uart',
    );
    // 提交后清空输入框
    expect((textarea as HTMLTextAreaElement).value).toBe('');
  });

  it('依据不足时给出明确警告并隐藏来源列表', async () => {
    mockStream(
      retrievalAnswer({
        question: 'zzzzz qqqqq',
        answer: '知识库里暂时没有能支撑这个问题的已发布内容。',
        citations: [],
        lowEvidence: true,
      }),
    );

    renderMentor();
    await waitFor(() => expect(fetchMentorInfo).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText('向导师提问'), {
      target: { value: 'zzzzz qqqqq' },
    });
    fireEvent.click(screen.getByRole('button', { name: '提问' }));

    expect(await screen.findByText('依据不足')).toBeInTheDocument();
    expect(screen.getByText(/知识库里没有足够匹配的已发布内容/)).toBeInTheDocument();
    expect(screen.queryByText(/引用来源/)).not.toBeInTheDocument();
  });

  it('接入大模型时标注模型作答', async () => {
    vi.mocked(fetchMentorInfo).mockResolvedValue({
      suggestions: [],
      llmEnabled: true,
    });
    mockStream(
      retrievalAnswer({
        answer: 'UART 必须交叉：一端 TX 接另一端 RX [1]。',
        mode: 'llm',
        llmEnabled: true,
      }),
    );

    renderMentor();
    await waitFor(() => expect(screen.getByText('大模型已接入')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('向导师提问'), {
      target: { value: '串口为什么要交叉' },
    });
    fireEvent.click(screen.getByRole('button', { name: '提问' }));

    expect(await screen.findByText('模型作答（基于知识库片段）')).toBeInTheDocument();
    expect(screen.getByText(/一端 TX 接另一端 RX/)).toBeInTheDocument();
  });

  it('提问失败时提示重试', async () => {
    vi.mocked(askMentorStream).mockRejectedValueOnce(new Error('boom'));

    renderMentor();
    await waitFor(() => expect(fetchMentorInfo).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText('向导师提问'), {
      target: { value: '串口为什么不收数据' },
    });
    fireEvent.click(screen.getByRole('button', { name: '提问' }));

    expect(
      await screen.findByText('导师暂时无法作答，请确认后端已启动。'),
    ).toBeInTheDocument();
    // 失败时保留问题，方便重试
    expect((screen.getByLabelText('向导师提问') as HTMLTextAreaElement).value).toBe(
      '串口为什么不收数据',
    );
  });

  it('导师信息加载失败时提示，但仍可正常提问', async () => {
    vi.mocked(fetchMentorInfo).mockRejectedValueOnce(new Error('boom'));
    mockStream(retrievalAnswer());

    renderMentor();

    expect(
      await screen.findByText('导师信息加载失败，请确认后端已启动。'),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('向导师提问'), {
      target: { value: '串口为什么要交叉' },
    });
    fireEvent.click(screen.getByRole('button', { name: '提问' }));

    expect(await screen.findByText('知识库原文摘录')).toBeInTheDocument();
    expect(screen.queryByText('导师信息加载失败，请确认后端已启动。')).not.toBeInTheDocument();
  });

  it('空白问题不会发起提问', async () => {
    renderMentor();
    await waitFor(() => expect(fetchMentorInfo).toHaveBeenCalled());

    const textarea = screen.getByLabelText('向导师提问');
    fireEvent.change(textarea, { target: { value: '    ' } });
    expect(screen.getByRole('button', { name: '提问' })).toBeDisabled();

    // 即使绕过按钮直接提交表单，也不应发出请求
    fireEvent.submit(textarea.closest('form') as HTMLFormElement);
    expect(askMentorStream).not.toHaveBeenCalled();
  });

  it('连续提问按时间倒序展示，并用最新示例刷新推荐', async () => {
    mockStream(retrievalAnswer({ question: '第一个问题', suggestions: ['新示例 A'] }));
    mockStream(retrievalAnswer({ question: '第二个问题', suggestions: ['新示例 B'] }));

    renderMentor();
    await waitFor(() => expect(fetchMentorInfo).toHaveBeenCalled());

    const textarea = screen.getByLabelText('向导师提问');
    fireEvent.change(textarea, { target: { value: '第一个问题' } });
    fireEvent.click(screen.getByRole('button', { name: '提问' }));
    expect(await screen.findByRole('button', { name: '新示例 A' })).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: '第二个问题' } });
    fireEvent.click(screen.getByRole('button', { name: '提问' }));
    expect(await screen.findByRole('button', { name: '新示例 B' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '新示例 A' })).not.toBeInTheDocument();

    const articles = screen.getAllByRole('article');
    expect(articles).toHaveLength(2);
    expect(articles[0]).toHaveTextContent('第二个问题');
    expect(articles[1]).toHaveTextContent('第一个问题');
  });

  it('引用展示章节与字符定位', async () => {
    mockStream(
      retrievalAnswer({
        citations: [
          {
            nodeId: 'kn_3',
            title: '电机换相笔记',
            category: 'HARDWARE',
            snippet: '电调按顺序切换三相电流完成换相。',
            sourceUrl: null,
            chunkId: 'ck_motor',
            section: '换相',
            offsetStart: 120,
            offsetEnd: 350,
            score: 0.72,
          },
        ],
      }),
    );

    renderMentor();
    await waitFor(() => expect(fetchMentorInfo).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText('向导师提问'), {
      target: { value: '电机换相是怎么完成的' },
    });
    fireEvent.click(screen.getByRole('button', { name: '提问' }));

    expect(await screen.findByText('§ 换相')).toBeInTheDocument();
    expect(screen.getByText(/字符 120/)).toBeInTheDocument();
  });

  it('引用没有原文链接时只展示标题与分数', async () => {
    mockStream(
      retrievalAnswer({
        citations: [
          {
            nodeId: 'kn_2',
            title: '本地笔记',
            category: 'CODE',
            snippet: '来自本地整理的片段。',
            sourceUrl: null,
            score: 0.6,
          },
        ],
      }),
    );

    renderMentor();
    await waitFor(() => expect(fetchMentorInfo).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText('向导师提问'), {
      target: { value: '本地笔记讲了什么' },
    });
    fireEvent.click(screen.getByRole('button', { name: '提问' }));

    expect(await screen.findByText('本地笔记')).toBeInTheDocument();
    expect(screen.getByText('0.60')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '查看原文' })).not.toBeInTheDocument();
  });

  it('流式作答先显示首段，后续增量追加', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const answer = retrievalAnswer({ answer: '串口必须交叉接线。' });

    vi.mocked(askMentorStream).mockImplementationOnce(
      async (_question, _userId, handlers: MentorStreamHandlers = {}) => {
        handlers.onMeta?.({
          question: answer.question,
          mode: answer.mode,
          citations: answer.citations,
          lowEvidence: answer.lowEvidence,
          suggestions: answer.suggestions,
          llmEnabled: answer.llmEnabled,
        });
        handlers.onDelta?.('串口必须');
        await gate;
        handlers.onDelta?.('交叉接线。');
        const done = { ...answer, degraded: false };
        handlers.onDone?.(done);
        return done;
      },
    );

    renderMentor();
    await waitFor(() => expect(fetchMentorInfo).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText('向导师提问'), {
      target: { value: '串口为什么要交叉' },
    });
    fireEvent.click(screen.getByRole('button', { name: '提问' }));

    // 第一个 delta 已经渲染，但最终整句还不能出现
    expect(await screen.findByText('串口必须')).toBeInTheDocument();
    expect(screen.queryByText('串口必须交叉接线。')).not.toBeInTheDocument();

    await act(async () => {
      release();
      await Promise.resolve();
    });

    expect(await screen.findByText('串口必须交叉接线。')).toBeInTheDocument();
    expect(screen.queryByText('正在输出')).not.toBeInTheDocument();
  });

  it('模型中途降级时标注降级状态', async () => {
    mockStream(
      retrievalAnswer({
        answer: '当前未接入大模型，先给出知识库中的原文依据：…',
      }),
      true,
    );

    renderMentor();
    await waitFor(() => expect(fetchMentorInfo).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText('向导师提问'), {
      target: { value: '串口为什么要交叉' },
    });
    fireEvent.click(screen.getByRole('button', { name: '提问' }));

    expect(await screen.findByText('模型已降级')).toBeInTheDocument();
  });

  it('回答带排查线索，点击后打开对应知识库节点', async () => {
    mockStream(
      retrievalAnswer({
        troubleshooting: {
          nodeId: 'kn_1',
          roles: ['CAUSE'],
          symptoms: [
            {
              id: 'sym_1',
              title: '现象：串口能打开但收不到数据',
              category: 'PROTOCOL',
              difficulty: 2,
              hops: 1,
            },
          ],
          causes: [],
          actions: [
            {
              id: 'act_1',
              title: '处置：对调 TX/RX',
              category: 'PROTOCOL',
              difficulty: 2,
              hops: 1,
            },
          ],
        },
      }),
    );

    renderMentor();
    await waitFor(() => expect(fetchMentorInfo).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText('向导师提问'), {
      target: { value: '串口为什么要交叉' },
    });
    fireEvent.click(screen.getByRole('button', { name: '提问' }));

    expect(await screen.findByText('排查线索')).toBeInTheDocument();
    expect(screen.getByText('现象：串口能打开但收不到数据')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /处置：对调 TX\/RX/ }));

    expect(useAppStore.getState().activePartId).toBe('act_1');
  });
});
