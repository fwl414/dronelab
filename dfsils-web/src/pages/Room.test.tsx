import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureAuth } from '../api/auth';
import { fetchRoom, startRoom } from '../api/rooms';
import { useAppStore } from '../store/useAppStore';
import Room from './Room';

vi.mock('../api/auth', () => ({
  ensureAuth: vi.fn(),
  authJson: vi.fn(),
  authRequest: vi.fn(),
}));

vi.mock('../api/rooms', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/rooms')>();
  return { ...actual, fetchRoom: vi.fn(), startRoom: vi.fn() };
});

const roomSnapshot = (overrides: Record<string, unknown> = {}) => ({
  id: 'r_1',
  hostId: 'u_test',
  status: 'WAITING',
  questionSource: 'MIXED',
  questionCount: 5,
  secondsPerQuestion: 20,
  currentIndex: 0,
  remainingMs: 0,
  participants: [
    { userId: 'u_test', username: 'learner_abc', score: 0, correctCount: 0, totalMs: 0, connected: true },
    { userId: 'u_peer', username: 'learner_def', score: 0, correctCount: 0, totalMs: 0, connected: true },
  ],
  ranking: [],
  createdAt: '2026-10-26T08:00:00Z',
  startedAt: null,
  finishedAt: null,
  ...overrides,
});

const questionMessage = {
  type: 'question',
  index: 0,
  total: 5,
  seconds: 20,
  remaining_ms: 20_000,
  question: {
    ref: 'community:e_1',
    prompt: '电调信号线接到飞控的哪类输出？',
    options: ['PWM 输出', '电源输入', 'GPS 接口'],
    category: 'HARDWARE',
    difficulty: 2,
    source: 'community',
  },
};

class FakeSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static instances: FakeSocket[] = [];

  url: string;
  readyState = 0;
  sent: string[] = [];
  closeCalls: { code?: number; reason?: string }[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: { code: number; wasClean: boolean }) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close(code?: number, reason?: string) {
    this.closeCalls.push({ code, reason });
    this.readyState = FakeSocket.CLOSED;
  }

  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }

  push(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  serverClose(code: number, wasClean = false) {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.({ code, wasClean });
  }
}

const renderRoom = (strictMode = false) =>
  render(
    <MemoryRouter initialEntries={['/rooms/r_1']}>
      <Routes>
        <Route path="/rooms/:roomId" element={<Room />} />
      </Routes>
    </MemoryRouter>,
    strictMode ? { wrapper: StrictMode } : undefined,
  );

const socketOf = async (): Promise<FakeSocket> => {
  await waitFor(() => expect(FakeSocket.instances.length).toBeGreaterThan(0));
  return FakeSocket.instances[FakeSocket.instances.length - 1];
};

beforeEach(() => {
  FakeSocket.instances = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  useAppStore.setState({ userId: 'u_test', xp: 0, playerLevel: 1 });
  vi.mocked(ensureAuth).mockReset().mockResolvedValue({
    token: 'tok_1',
    deviceKey: 'dev_1',
    expiresAt: Date.now() + 3600_000,
    user: { id: 'u_test', username: 'learner_abc', email: null, role: 'LEARNER', xp: 0, level: 1 },
  });
  vi.mocked(fetchRoom).mockReset().mockResolvedValue(roomSnapshot());
  vi.mocked(startRoom).mockReset().mockResolvedValue(roomSnapshot({ status: 'PLAYING' }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('实时对战房间', () => {
  it('首次邀请访问等待账号就绪后自动入房，StrictMode 下不重复连接', async () => {
    useAppStore.setState({ userId: null });
    renderRoom(true);

    expect(screen.getByText('正在初始化学习者账号…')).toBeInTheDocument();
    expect(ensureAuth).not.toHaveBeenCalled();
    expect(fetchRoom).not.toHaveBeenCalled();
    expect(FakeSocket.instances).toHaveLength(0);
    expect(screen.queryByText('无法进入房间')).not.toBeInTheDocument();

    act(() => useAppStore.getState().setUser({ id: 'u_test', xp: 0, level: 1 }));
    const socket = await socketOf();
    act(() => socket.open());

    expect(await screen.findByText('实时通道已连接')).toBeInTheDocument();
    expect(ensureAuth).toHaveBeenCalledTimes(1);
    expect(fetchRoom).toHaveBeenCalledTimes(1);
    expect(fetchRoom).toHaveBeenCalledWith('r_1');
    expect(FakeSocket.instances).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument();

    act(() => useAppStore.getState().setUser({ id: 'u_test', xp: 20, level: 1 }));
    expect(ensureAuth).toHaveBeenCalledTimes(1);
    expect(FakeSocket.instances).toHaveLength(1);
    expect(socket.readyState).toBe(FakeSocket.OPEN);
  });

  it('账号就绪前离开页面不会在初始化完成后入房', async () => {
    useAppStore.setState({ userId: null });
    const { unmount } = renderRoom();
    unmount();

    await act(async () => {
      useAppStore.getState().setUser({ id: 'u_test', xp: 0, level: 1 });
    });

    expect(ensureAuth).not.toHaveBeenCalled();
    expect(fetchRoom).not.toHaveBeenCalled();
    expect(FakeSocket.instances).toHaveLength(0);
  });

  it('读取房间期间离开页面会忽略迟到的响应', async () => {
    let resolveRoom!: (snapshot: Awaited<ReturnType<typeof fetchRoom>>) => void;
    vi.mocked(fetchRoom).mockImplementationOnce(() => new Promise((resolve) => {
      resolveRoom = resolve;
    }));
    const { unmount } = renderRoom();
    expect(fetchRoom).toHaveBeenCalledTimes(1);
    unmount();

    await act(async () => resolveRoom(roomSnapshot()));

    expect(FakeSocket.instances).toHaveLength(0);
  });

  it('鉴权真实失败时展示错误，手动重试后正常入房', async () => {
    vi.mocked(ensureAuth).mockRejectedValueOnce(new Error('鉴权服务暂不可用'));
    renderRoom();

    expect(await screen.findByText('鉴权服务暂不可用')).toBeInTheDocument();
    expect(FakeSocket.instances).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    const socket = await socketOf();
    act(() => socket.open());

    expect(await screen.findByText('实时通道已连接')).toBeInTheDocument();
    expect(screen.queryByText('无法进入房间')).not.toBeInTheDocument();
    expect(ensureAuth).toHaveBeenCalledTimes(2);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it('已结束邀请在账号就绪后显示结算，不创建实时连接', async () => {
    useAppStore.setState({ userId: null });
    vi.mocked(fetchRoom).mockResolvedValueOnce(roomSnapshot({ status: 'FINISHED' }));
    renderRoom();
    expect(fetchRoom).not.toHaveBeenCalled();

    act(() => useAppStore.getState().setUser({ id: 'u_test', xp: 0, level: 1 }));

    expect(await screen.findByText('对局结束')).toBeInTheDocument();
    expect(FakeSocket.instances).toHaveLength(0);
  });

  it('房主在等待页可以开局', async () => {
    renderRoom();

    await screen.findByText('人齐后点击开始，题目会按顺序实时推送。');
    const socket = await socketOf();
    act(() => socket.open());

    await waitFor(() => expect(screen.getByText('实时通道已连接')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: '开始对局' }));

    await waitFor(() => expect(startRoom).toHaveBeenCalledWith('r_1'));
    expect(screen.getByText('learner_def')).toBeInTheDocument();
  });

  it('开局 REST 响应晚于 WS 结算时不能覆盖终态和排名', async () => {
    let resolveStart!: (snapshot: Awaited<ReturnType<typeof startRoom>>) => void;
    vi.mocked(startRoom).mockImplementationOnce(() => new Promise((resolve) => {
      resolveStart = resolve;
    }));
    renderRoom();
    const socket = await socketOf();
    act(() => socket.open());
    fireEvent.click(screen.getByRole('button', { name: '开始对局' }));
    expect(startRoom).toHaveBeenCalledWith('r_1');
    act(() => socket.push(questionMessage));

    act(() => socket.push({
      type: 'finished',
      room: {
        id: 'r_1',
        host_id: 'u_test',
        status: 'FINISHED',
        question_count: 5,
        current_index: 4,
        participants: [
          { user_id: 'u_test', username: 'learner_abc', score: 260, correct_count: 2, total_ms: 9000 },
        ],
      },
      ranking: [
        { rank: 1, user_id: 'u_test', username: 'learner_abc', score: 260, correct_count: 2, total_ms: 9000 },
      ],
    }));
    expect(screen.getByText('对局结束')).toBeInTheDocument();

    await act(async () => resolveStart(roomSnapshot({ status: 'PLAYING' })));

    expect(screen.getByText('对局结束')).toBeInTheDocument();
    expect(screen.getByText('你的名次：第 1 名 · 260 分')).toBeInTheDocument();
    expect(screen.queryByText('正在同步题目…')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '重新连接' })).not.toBeInTheDocument();
    expect(socket.closeCalls).toEqual([{ code: 1000, reason: 'finished' }]);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it('重连到已作答的当前题时恢复选择与反馈，不再允许重复作答', async () => {
    renderRoom();
    const socket = await socketOf();
    act(() => socket.open());
    act(() =>
      socket.push({
        ...questionMessage,
        your_answer: {
          index: 0,
          selected_index: 0,
          answer_index: 0,
          correct: true,
          gain: 100,
          score: 100,
        },
      }),
    );

    expect((await screen.findAllByText('回答正确 +100 分，当前 100 分')).length).toBeGreaterThan(0);
    const option = screen.getByRole('button', { name: /PWM 输出/ });
    expect(option).toBeDisabled();
    fireEvent.click(option);
    expect(socket.sent).toEqual([]);
  });

  it('收到题目后可作答并看到正确反馈', async () => {
    renderRoom();
    const socket = await socketOf();
    act(() => socket.open());
    act(() => socket.push(questionMessage));

    expect(await screen.findByText('电调信号线接到飞控的哪类输出？')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /PWM 输出/ })).toBeInTheDocument();

    // 倒计时来自服务端 remaining_ms
    await waitFor(() => expect(screen.getByText('20s')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /PWM 输出/ }));
    expect(JSON.parse(socket.sent[socket.sent.length - 1])).toEqual({
      type: 'answer',
      question_index: 0,
      selected_index: 0,
    });

    act(() =>
      socket.push({
        type: 'answer_result',
        index: 0,
        selected_index: 0,
        answer_index: 0,
        correct: true,
        gain: 140,
        score: 140,
      }),
    );

    expect(await screen.findByText('回答正确 +140 分，当前 140 分')).toBeInTheDocument();
  });

  it('答错时指出正确答案字母', async () => {
    renderRoom();
    const socket = await socketOf();
    act(() => socket.open());
    act(() => socket.push(questionMessage));

    await screen.findByText('电调信号线接到飞控的哪类输出？');
    fireEvent.click(screen.getByRole('button', { name: /GPS 接口/ }));

    act(() =>
      socket.push({
        type: 'answer_result',
        index: 0,
        selected_index: 2,
        answer_index: 0,
        correct: false,
        gain: 0,
        score: 0,
      }),
    );

    expect(
      await screen.findByText('回答错误，正确答案是 A，当前 0 分'),
    ).toBeInTheDocument();
  });

  it('作答反馈在切到下一题后仍保留，直到下次作答', async () => {
    renderRoom();
    const socket = await socketOf();
    act(() => socket.open());
    act(() => socket.push(questionMessage));

    await screen.findByText('电调信号线接到飞控的哪类输出？');
    fireEvent.click(screen.getByRole('button', { name: /PWM 输出/ }));

    act(() =>
      socket.push({
        type: 'answer_result',
        index: 0,
        selected_index: 0,
        answer_index: 0,
        correct: true,
        gain: 140,
        score: 140,
      }),
    );

    expect(await screen.findByText('回答正确 +140 分，当前 140 分')).toBeInTheDocument();

    // 单人房间答完服务端立刻推下一题：题目即时切换，但反馈不能被覆盖掉
    act(() =>
      socket.push({
        ...questionMessage,
        index: 1,
        question: {
          ...questionMessage.question,
          ref: 'community:e_2',
          prompt: '第二题：姿态解算的频率是多少？',
        },
      }),
    );

    expect(screen.getByText('第二题：姿态解算的频率是多少？')).toBeInTheDocument();
    expect(screen.getByText('上次作答')).toBeInTheDocument();
    expect(screen.getByText('回答正确 +140 分，当前 140 分')).toBeInTheDocument();

    // 答新题后换成本题结果，「上次作答」标记同时消失
    fireEvent.click(screen.getByRole('button', { name: /PWM 输出/ }));
    expect(JSON.parse(socket.sent[socket.sent.length - 1])).toEqual({
      type: 'answer',
      question_index: 1,
      selected_index: 0,
    });
    act(() =>
      socket.push({
        type: 'answer_result',
        index: 1,
        selected_index: 0,
        answer_index: 2,
        correct: false,
        gain: 0,
        score: 140,
      }),
    );

    expect(screen.getByText('回答错误，正确答案是 C，当前 140 分')).toBeInTheDocument();
    expect(screen.queryByText('上次作答')).toBeNull();
  });

  it.each([1000, 1006, 4401])('结算后主动关闭连接并保留排名，不误报迟到的关闭码 %i', async (closeCode) => {
    renderRoom();
    const socket = await socketOf();
    act(() => socket.open());

    act(() =>
      socket.push({
        type: 'finished',
        room: {
          id: 'r_1',
          host_id: 'u_test',
          status: 'FINISHED',
          question_source: 'MIXED',
          question_count: 5,
          seconds_per_question: 20,
          current_index: 4,
          remaining_ms: 0,
          participants: [],
          ranking: [],
          created_at: '2026-10-26T08:00:00Z',
          started_at: '2026-10-26T08:01:00Z',
          finished_at: '2026-10-26T08:10:00Z',
        },
        ranking: [
          { rank: 1, user_id: 'u_test', username: 'learner_abc', score: 260, correct_count: 2, total_ms: 9000 },
          { rank: 2, user_id: 'u_peer', username: 'learner_def', score: 120, correct_count: 1, total_ms: 12_000 },
        ],
      }),
    );

    expect(await screen.findByText('对局结束')).toBeInTheDocument();
    expect(screen.getByText('你的名次：第 1 名 · 260 分')).toBeInTheDocument();
    expect(screen.getByText('答对 2 题 · 累计 9.0s')).toBeInTheDocument();
    expect(socket.closeCalls).toEqual([{ code: 1000, reason: 'finished' }]);
    expect(socket.readyState).toBe(FakeSocket.CLOSED);

    act(() => {
      socket.onerror?.();
      socket.serverClose(closeCode, closeCode === 1000);
    });

    expect(screen.queryByRole('button', { name: '重新连接' })).not.toBeInTheDocument();
    expect(screen.queryByText(/连接异常|网络连接已断开|访问令牌无效/)).not.toBeInTheDocument();
    expect(screen.getByText('你的名次：第 1 名 · 260 分')).toBeInTheDocument();
  });

  it('对局期间的真实断线仍提示重新连接', async () => {
    renderRoom();
    const socket = await socketOf();
    act(() => socket.open());
    act(() => socket.push(questionMessage));
    act(() => socket.serverClose(1006));

    expect(await screen.findByText('网络连接已断开，请检查后端服务后重新连接')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重新连接' })).toBeInTheDocument();
  });

  it('令牌失效的关闭码给出可重连提示', async () => {
    renderRoom();
    const socket = await socketOf();
    act(() => socket.open());

    act(() => socket.serverClose(4401));

    expect(
      await screen.findByText('访问令牌无效或已过期，请刷新页面重新登录'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重新连接' })).toBeInTheDocument();
  });

  it('房间读取失败时展示后端原因', async () => {
    vi.mocked(fetchRoom).mockRejectedValueOnce(new Error('房间不存在或已失效'));

    renderRoom();

    expect(await screen.findByText('无法进入房间')).toBeInTheDocument();
    expect(screen.getByText('房间不存在或已失效')).toBeInTheDocument();
    expect(FakeSocket.instances).toHaveLength(0);
  });
});
