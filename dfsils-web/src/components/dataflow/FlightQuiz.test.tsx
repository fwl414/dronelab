import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchTwinLog, fetchTwinLogs } from '../../api/twin';
import { quizStorageKey } from '../../lib/flightQuiz';
import type { TwinReplay } from '../../lib/twinReplay';
import FlightQuiz from './FlightQuiz';

vi.mock('../../api/twin', () => ({
  fetchTwinLogs: vi.fn(),
  fetchTwinLog: vi.fn(),
}));

const LOG = {
  name: 'twin_log_10_quiz_20261106-221639.jsonl',
  frames: 6,
  hz: 1,
  durationS: 5,
};

/** 悬停 5 秒、其中 1 秒电机饱和：三道题答案固定且可核对 */
function makeReplay(): TwinReplay {
  const hover = 0.5132;
  return {
    schema: 'aeromind.replay/1',
    source: 'quiz_test.jsonl',
    vehicle: 'high',
    durationS: 5,
    maxAltitudeM: 10,
    maxSpeedMs: 2,
    frames: Array.from({ length: 6 }, (_, index) => ({
      t: index,
      p: [index * 2, 0, -10] as [number, number, number],
      q: [1, 0, 0, 0] as [number, number, number, number],
      m:
        index === 2
          ? ([0.99, hover, hover, hover] as [number, number, number, number])
          : ([hover, hover, hover, hover] as [number, number, number, number]),
    })),
  };
}

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(fetchTwinLogs).mockReset().mockResolvedValue({
    dir: '',
    active: null,
    files: [LOG],
  });
  vi.mocked(fetchTwinLog).mockReset().mockResolvedValue(makeReplay());
});

describe('飞行判读关卡', () => {
  it('载入日志后展示三道题与可选的日志下拉', async () => {
    render(<FlightQuiz />);

    expect(await screen.findByText('这份日志里首次出现的告警是哪一类？')).toBeInTheDocument();
    expect(screen.getByText('本次飞行的最大水平速度落在哪个区间？')).toBeInTheDocument();
    expect(screen.getByText('油门处于悬停点 ±3% 的时间占比约为多少？')).toBeInTheDocument();
    expect(fetchTwinLog).toHaveBeenCalledWith(LOG.name);
    // 未作答时提交按钮不可用
    expect(screen.getByRole('button', { name: '提交判读答案' })).toBeDisabled();
  });

  it('全部答对后评三星并写入 localStorage，可再答一次', async () => {
    render(<FlightQuiz />);
    await screen.findByText('这份日志里首次出现的告警是哪一类？');

    fireEvent.click(screen.getByRole('button', { name: /第 1 题选项 A：电机饱和/ }));
    fireEvent.click(screen.getByRole('button', { name: /第 2 题选项 B：1\.5–3\.0 m\/s/ }));
    fireEvent.click(screen.getByRole('button', { name: /第 3 题选项 D：75–100%/ }));
    fireEvent.click(screen.getByRole('button', { name: '提交判读答案' }));

    expect(screen.getByText('3/3')).toBeInTheDocument();
    // 结果区与历史最佳各有一颗三星
    expect(screen.getAllByLabelText('3 星，共 3 星').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/答对/).length).toBeGreaterThanOrEqual(3);

    const raw = window.localStorage.getItem(quizStorageKey('quiz_test.jsonl'));
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw ?? '{}')).toMatchObject({
      bestStars: 3,
      lastStars: 3,
      attempts: 1,
    });

    fireEvent.click(screen.getByRole('button', { name: '再做一次判读题' }));
    expect(screen.getByRole('button', { name: '提交判读答案' })).toBeDisabled();
    // 重答不会清掉历史最佳
    expect(
      JSON.parse(window.localStorage.getItem(quizStorageKey('quiz_test.jsonl')) ?? '{}').bestStars,
    ).toBe(3);
  });

  it('没有日志时给出降级提示，不再请求单份日志', async () => {
    vi.mocked(fetchTwinLogs).mockResolvedValueOnce({ dir: '', active: null, files: [] });
    render(<FlightQuiz />);

    expect(
      await screen.findByText('后端未启动，或日志目录里没有可出题的架次'),
    ).toBeInTheDocument();
    expect(fetchTwinLog).not.toHaveBeenCalled();
  });
});
