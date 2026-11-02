import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchBugScenarios,
  runBugCheck,
  submitBugDiagnosis,
  type BugcatcherOverview,
} from '../api/game';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';
import BugCatcher from './BugCatcher';

vi.mock('../api/game', () => ({
  fetchBugScenarios: vi.fn(),
  runBugCheck: vi.fn(),
  submitBugDiagnosis: vi.fn(),
}));
vi.mock('../api/user', () => ({ fetchUser: vi.fn() }));

const overview = (overrides: Partial<BugcatcherOverview> = {}): BugcatcherOverview => ({
  scenarios: [
    {
      id: 'bug_uart_swap',
      title: '串口链路一条报文都没有',
      category: 'WIRING',
      categoryLabel: '线序',
      difficulty: 1,
      symptom: 'mavlink-router 打开了串口，但没有任何报文。',
      hint: '先确认设备与进程正常。',
      checks: [
        { id: 'check_device', label: '检查串口设备是否被识别', output: null, clue: false },
        { id: 'check_wiring', label: '逐根核对接线顺序', output: null, clue: true },
      ],
      causes: [
        { id: 'uart_not_crossed', label: 'TX/RX 没有交叉' },
        { id: 'baud_mismatch', label: '两端波特率不一致' },
      ],
      solved: false,
    },
    {
      id: 'bug_baud_mismatch',
      title: '链路时通时断，日志全是 frame error',
      category: 'PARAM',
      categoryLabel: '参数',
      difficulty: 2,
      symptom: '偶发心跳，多数报文校验失败。',
      hint: '乱码常见于波特率不一致。',
      checks: [{ id: 'check_param', label: '读取飞控串口参数', output: null, clue: false }],
      causes: [{ id: 'baud_mismatch', label: '飞控与地面站波特率不一致' }],
      solved: true,
    },
  ],
  solvedCount: 1,
  total: 2,
  xpPerScenario: 25,
  ...overrides,
});

beforeEach(() => {
  useAppStore.setState({ userId: 'u_test', xp: 0, playerLevel: 1 });
  vi.mocked(fetchBugScenarios).mockReset().mockResolvedValue(overview());
  vi.mocked(runBugCheck).mockReset();
  vi.mocked(submitBugDiagnosis).mockReset();
  vi.mocked(fetchUser).mockReset().mockResolvedValue({
    id: 'u_test',
    username: 'learner_test',
    xp: 25,
    level: 1,
  });
});

const renderPage = () => render(<BugCatcher />);

describe('疑难解析', () => {
  it('加载故障机队列并默认展开第一台，未执行检查不显示回显', async () => {
    renderPage();

    await waitFor(() => expect(fetchBugScenarios).toHaveBeenCalledWith('u_test'));

    expect(
      screen.getByRole('heading', { name: '串口链路一条报文都没有' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('串口链路一条报文都没有')).toHaveLength(2);
    expect(screen.getByText('链路时通时断，日志全是 frame error')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getByText(/mavlink-router 打开了串口/)).toBeInTheDocument();
    expect(screen.getByText('判断根因')).toBeInTheDocument();
    // 未点检查前没有任何脚本回显
    expect(screen.queryByText(/TELEM2 Pin2/)).not.toBeInTheDocument();
  });

  it('执行检查后展示脚本化回显，并标记关键线索', async () => {
    vi.mocked(runBugCheck).mockResolvedValueOnce({
      scenarioId: 'bug_uart_swap',
      checkId: 'check_wiring',
      label: '逐根核对接线顺序',
      output: 'TELEM2 Pin2 (TX) → FT232RL TX\nTELEM2 Pin3 (RX) → FT232RL RX',
      clue: true,
    });

    renderPage();
    // 等场景真正渲染出来再操作：只断言接口被调用会与 React 状态更新产生竞态
    await screen.findByRole('heading', { name: '串口链路一条报文都没有' });

    fireEvent.click(screen.getAllByRole('button', { name: '执行检查' })[1]);

    await waitFor(() =>
      expect(runBugCheck).toHaveBeenCalledWith('bug_uart_swap', 'check_wiring', 'u_test'),
    );
    expect(await screen.findByText(/TELEM2 Pin2 \(TX\)/)).toBeInTheDocument();
    expect(screen.getByText('关键线索')).toBeInTheDocument();
  });

  it('根因判断错误时提示重试，不下发解析也不刷新用户', async () => {
    vi.mocked(submitBugDiagnosis).mockResolvedValueOnce({
      scenarioId: 'bug_uart_swap',
      causeId: 'baud_mismatch',
      correct: false,
      answerCauseId: 'uart_not_crossed',
      answerLabel: 'TX/RX 没有交叉',
      explanation: '',
      fix: '',
      xpAwarded: 0,
      firstSolved: false,
      solved: false,
      attempts: 1,
    });

    renderPage();
    await screen.findByRole('heading', { name: '串口链路一条报文都没有' });

    fireEvent.click(screen.getByRole('button', { name: '两端波特率不一致' }));
    fireEvent.click(screen.getByRole('button', { name: '提交诊断' }));

    await waitFor(() =>
      expect(submitBugDiagnosis).toHaveBeenCalledWith(
        'bug_uart_swap',
        'baud_mismatch',
        'u_test',
      ),
    );
    expect(
      await screen.findByText('根因判断不对（第 1 次尝试），结合线索再排查一次'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/修复方案/)).not.toBeInTheDocument();
    expect(fetchUser).not.toHaveBeenCalled();
  });

  it('判断正确时展示解析与修复方案，刷新 XP 并把故障机标为已修复', async () => {
    vi.mocked(submitBugDiagnosis).mockResolvedValueOnce({
      scenarioId: 'bug_uart_swap',
      causeId: 'uart_not_crossed',
      correct: true,
      answerCauseId: 'uart_not_crossed',
      answerLabel: 'TX/RX 没有交叉',
      explanation: 'UART 的方向是固定的：一端的 TX 只能接另一端的 RX。',
      fix: '把 TELEM2 Pin2 (TX) 改接 FT232RL RX。',
      xpAwarded: 25,
      firstSolved: true,
      solved: true,
      attempts: 1,
    });

    renderPage();
    await screen.findByRole('heading', { name: '串口链路一条报文都没有' });

    fireEvent.click(screen.getByRole('button', { name: 'TX/RX 没有交叉' }));
    fireEvent.click(screen.getByRole('button', { name: '提交诊断' }));

    expect(await screen.findByText('根因判断正确：TX/RX 没有交叉')).toBeInTheDocument();
    expect(screen.getByText(/UART 的方向是固定的/)).toBeInTheDocument();
    expect(screen.getByText(/修复方案：把 TELEM2 Pin2/)).toBeInTheDocument();
    expect(screen.getByText('+25 XP（已写入黑匣子）')).toBeInTheDocument();
    expect(screen.getByText('已修复')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '该故障已修复' })).toBeDisabled();
    await waitFor(() => expect(fetchUser).toHaveBeenCalledWith('u_test'));
  });

  it('场景加载失败时给出后端提示', async () => {
    vi.mocked(fetchBugScenarios).mockRejectedValueOnce(new Error('boom'));

    renderPage();

    expect(
      await screen.findByText('故障场景加载失败，请确认后端已启动。'),
    ).toBeInTheDocument();
  });
});
