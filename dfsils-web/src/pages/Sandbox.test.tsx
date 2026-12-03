import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchWiringTasks, validateWiring } from '../api/game';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';
import Sandbox from './Sandbox';

vi.mock('../api/game', () => ({ fetchWiringTasks: vi.fn(), validateWiring: vi.fn() }));
vi.mock('../api/user', () => ({ fetchUser: vi.fn() }));

const task = {
  id: 'telem2_ftdi',
  title: 'TELEM2 ↔ FT232RL 串口转接',
  scenario: 'CUAV 飞控的 TELEM2 实际是 7Pin，本关只接其中 4 根。',
  hint: '串口数据线必须 TX↔RX 交叉、GND 共地；Pin1 的 5V 一律悬空。',
  leftLabel: 'CUAV 飞控 · TELEM2',
  rightLabel: 'FT232RL 转接板',
  leftPorts: [
    { id: 'telem2_5v', label: 'Pin1 · 5V', x: 20, y: 30 },
    { id: 'telem2_tx', label: 'Pin2 · TX', x: 20, y: 48 },
    { id: 'telem2_rx', label: 'Pin3 · RX', x: 20, y: 66 },
    { id: 'telem2_gnd', label: 'Pin4 · GND', x: 20, y: 84 },
  ],
  rightPorts: [
    { id: 'ftdi_vcc', label: 'VCC · 3.3V', x: 80, y: 30 },
    { id: 'ftdi_tx', label: 'TXD', x: 80, y: 48 },
    { id: 'ftdi_rx', label: 'RXD', x: 80, y: 66 },
    { id: 'ftdi_gnd', label: 'GND', x: 80, y: 84 },
  ],
  floatingPorts: [
    { id: 'telem2_5v', label: 'Pin1 · 5V', x: 20, y: 30 },
    { id: 'ftdi_vcc', label: 'VCC · 3.3V', x: 80, y: 30 },
  ],
  connectedPairs: [] as string[][],
  completed: false,
  totalPairs: 3,
};

beforeEach(() => {
  useAppStore.setState({ userId: 'u_test', xp: 0, playerLevel: 1 });
  vi.mocked(fetchWiringTasks).mockReset().mockResolvedValue([task]);
  vi.mocked(validateWiring).mockReset();
  vi.mocked(fetchUser).mockReset().mockResolvedValue({
    id: 'u_test',
    username: 'learner_test',
    xp: 10,
    level: 1,
  });
});

/** 页面默认进入自由接线，闯关相关的断言先切到「闯关任务」 */
const renderPractice = () => {
  render(<Sandbox />);
  fireEvent.click(screen.getByRole('button', { name: '闯关任务' }));
};

describe('接线沙盘', () => {
  it('加载任务并展示两侧引脚与提示', async () => {
    renderPractice();

    await waitFor(() => expect(fetchWiringTasks).toHaveBeenCalledWith('u_test'));
    await screen.findByText('TELEM2 ↔ FT232RL 串口转接');

    expect(screen.getByText('TELEM2 ↔ FT232RL 串口转接')).toBeInTheDocument();
    expect(screen.getByText('CUAV 飞控 · TELEM2')).toBeInTheDocument();
    expect(screen.getByText('FT232RL 转接板')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Pin2 · TX/ })).toBeInTheDocument();
    expect(screen.getByText('已接对 0 / 3')).toBeInTheDocument();
    expect(screen.getByText(/Pin1 的 5V 一律悬空/)).toBeInTheDocument();
  });

  it('按坐标绘制引脚，并把已接好的线画到画布上', async () => {
    vi.mocked(fetchWiringTasks).mockResolvedValue([
      { ...task, connectedPairs: [['telem2_tx', 'ftdi_rx']] },
    ]);

    renderPractice();
    await waitFor(() => expect(screen.getByText('已接对 1 / 3')).toBeInTheDocument());

    expect(screen.getByRole('button', { name: /Pin2 · TX/ })).toHaveStyle({
      left: '20%',
      top: '48%',
    });
    const lines = screen.getAllByTestId('wire-line');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveAttribute('x1', '20');
    expect(lines[0]).toHaveAttribute('x2', '80');

    expect(screen.getByText(/需保持悬空/)).toBeInTheDocument();
    expect(screen.getByText(/Pin1 · 5V、VCC · 3\.3V/)).toBeInTheDocument();
  });

  it('跨侧选点后提交判卷，并把 XP 同步回 store', async () => {
    vi.mocked(validateWiring).mockResolvedValue({
      taskId: 'telem2_ftdi',
      correct: true,
      feedback: '接线正确，数据流已打通。',
      xpAwarded: 10,
      taskCompleted: false,
      connectedPairs: [['telem2_tx', 'ftdi_rx']],
      totalPairs: 3,
    });

    renderPractice();
    await waitFor(() => expect(fetchWiringTasks).toHaveBeenCalled());

    fireEvent.click(await screen.findByRole('button', { name: /Pin2 · TX/ }));
    fireEvent.click(screen.getByRole('button', { name: /RXD/ }));

    await waitFor(() =>
      expect(validateWiring).toHaveBeenCalledWith({
        taskId: 'telem2_ftdi',
        startPort: 'telem2_tx',
        endPort: 'ftdi_rx',
        userId: 'u_test',
      }),
    );

    expect(await screen.findByText('接线正确，数据流已打通。')).toBeInTheDocument();
    expect(screen.getByText('+10 XP')).toBeInTheDocument();
    expect(screen.getByText('还差 2 条线才完成本关。')).toBeInTheDocument();
    await waitFor(() => expect(useAppStore.getState().xp).toBe(10));
    expect(screen.getByText('已接对 1 / 3')).toBeInTheDocument();
  });

  it('接错时展示针对性反馈，不增加 XP', async () => {
    vi.mocked(validateWiring).mockResolvedValue({
      taskId: 'telem2_ftdi',
      correct: false,
      feedback: 'Pin1 是 5V，接到 3.3V 逻辑的 VCC 会烧毁模块，这一根必须悬空。',
      xpAwarded: 0,
      taskCompleted: false,
      connectedPairs: [],
      totalPairs: 3,
    });

    renderPractice();
    await waitFor(() => expect(fetchWiringTasks).toHaveBeenCalled());

    fireEvent.click(await screen.findByRole('button', { name: /Pin1 · 5V/ }));
    fireEvent.click(screen.getByRole('button', { name: /VCC · 3.3V/ }));

    expect(await screen.findByText(/这一根必须悬空/)).toBeInTheDocument();
    expect(screen.queryByText('+10 XP')).not.toBeInTheDocument();
    expect(screen.getByText('已接对 0 / 3')).toBeInTheDocument();
  });

  it('已完成任务的引脚被锁定并标注进度', async () => {
    vi.mocked(fetchWiringTasks).mockResolvedValue([
      {
        ...task,
        connectedPairs: [
          ['telem2_tx', 'ftdi_rx'],
          ['telem2_rx', 'ftdi_tx'],
          ['telem2_gnd', 'ftdi_gnd'],
        ],
        completed: true,
      },
    ]);

    renderPractice();
    await waitFor(() => expect(screen.getByText('已接对 3 / 3')).toBeInTheDocument());

    expect(screen.getByRole('button', { name: /Pin2 · TX/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Pin2 · TX/ })).toHaveClass('bg-emerald-500/10');
  });
});
