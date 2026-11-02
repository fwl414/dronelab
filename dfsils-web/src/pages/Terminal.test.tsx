import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchTerminalStatus, runTerminalCommand } from '../api/game';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';
import Terminal from './Terminal';

vi.mock('../api/game', () => ({
  fetchTerminalStatus: vi.fn(),
  runTerminalCommand: vi.fn(),
}));
vi.mock('../api/user', () => ({ fetchUser: vi.fn() }));

const status = () => ({
  hostname: 'dfsils-sim',
  user: 'dfsils',
  cwd: '/home/dfsils',
  intro: '已连接 dfsils-sim（脚本化机载环境）。',
  tasks: [
    { id: 'serial_device', title: '确认串口设备已枚举', hint: '查看 /dev/tty*', solved: false },
    { id: 'service_state', title: '确认链路服务运行中', hint: '查看 systemctl 状态', solved: true },
    { id: 'udp_listen', title: '确认 UDP 端口监听', hint: 'ss -lunp', solved: false },
    { id: 'log_review', title: '检查链路日志', hint: 'tail 日志', solved: false },
  ],
  completed: 1,
  totalTasks: 4,
});

const runResult = () => ({
  command: 'ls /dev/tty*',
  stdout: '/dev/ttyUSB0\n/dev/ttyACM0',
  stderr: '',
  exitCode: 0,
  cwd: '/home/dfsils',
  solvedTaskIds: ['serial_device', 'service_state'],
  newlySolvedTaskIds: ['serial_device'],
  xpAwarded: 15,
  bonusAwarded: false,
  completed: 2,
  totalTasks: 4,
});

beforeEach(() => {
  useAppStore.setState({ userId: 'u_test', xp: 0, playerLevel: 1 });
  vi.mocked(fetchTerminalStatus).mockReset().mockResolvedValue(status());
  vi.mocked(runTerminalCommand).mockReset().mockResolvedValue(runResult());
  vi.mocked(fetchUser).mockReset().mockResolvedValue({
    id: 'u_test',
    username: 'learner_test',
    xp: 15,
    level: 1,
  });
});

const renderPage = () => render(<Terminal />);
const input = () => screen.getByLabelText('终端命令输入');

describe('Mock 终端', () => {
  it('加载终端状态并展示任务单与进度', async () => {
    renderPage();

    await waitFor(() => expect(fetchTerminalStatus).toHaveBeenCalledWith('u_test'));
    // 等状态真正渲染后再断言：只等接口调用会与 Promise 解析后的渲染产生竞态
    await screen.findByText('确认串口设备已枚举');

    expect(screen.getByText('1/4')).toBeInTheDocument();
    expect(screen.getByText('确认串口设备已枚举')).toBeInTheDocument();
    expect(screen.getByText('检查链路日志')).toBeInTheDocument();
    expect(screen.getByText(/脚本化机载 Linux 环境/)).toBeInTheDocument();
    expect(screen.getByText('dfsils@dfsils-sim:/home/dfsils$')).toBeInTheDocument();
  });

  it('提交命令后回显输出、写入 XP 并同步任务状态', async () => {
    renderPage();
    await waitFor(() => expect(fetchTerminalStatus).toHaveBeenCalled());
    await screen.findByText('确认串口设备已枚举');

    fireEvent.change(input(), { target: { value: 'ls /dev/tty*' } });
    fireEvent.submit(input().closest('form')!);

    await waitFor(() => expect(runTerminalCommand).toHaveBeenCalledWith('ls /dev/tty*', 'u_test'));

    expect(await screen.findByText(/ttyUSB0/)).toBeInTheDocument();
    expect(screen.getByText(/任务达成：确认串口设备已枚举/)).toBeInTheDocument();
    expect(screen.getByText(/\+15 XP（已写入黑匣子）/)).toBeInTheDocument();
    expect(screen.getByText('2/4')).toBeInTheDocument();
    expect(input()).toHaveValue('');
  });

  it('clear 只在本地清屏，不请求后端', async () => {
    renderPage();
    await screen.findByText(/已连接 dfsils-sim/);

    fireEvent.change(input(), { target: { value: 'clear' } });
    fireEvent.submit(input().closest('form')!);

    await waitFor(() => expect(screen.queryByText(/已连接 dfsils-sim/)).not.toBeInTheDocument());
    expect(runTerminalCommand).not.toHaveBeenCalled();
  });

  it('上下键可以回溯历史命令', async () => {
    renderPage();
    await screen.findByText('确认串口设备已枚举');

    fireEvent.change(input(), { target: { value: 'help' } });
    fireEvent.submit(input().closest('form')!);
    await waitFor(() => expect(runTerminalCommand).toHaveBeenCalledTimes(1));
    expect(input()).toHaveValue('');

    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    expect(input()).toHaveValue('help');

    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(input()).toHaveValue('');
  });

  it('终端状态加载失败时展示提示', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(fetchTerminalStatus).mockRejectedValueOnce(new Error('500'));

    renderPage();

    expect(await screen.findByText(/Mock 终端加载失败/)).toBeInTheDocument();
  });

  it('命令请求失败时在终端内给出错误提示', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(runTerminalCommand).mockRejectedValueOnce(new Error('500'));

    renderPage();
    await screen.findByText('确认串口设备已枚举');

    fireEvent.change(input(), { target: { value: 'help' } });
    fireEvent.submit(input().closest('form')!);

    expect(await screen.findByText('命令请求失败，请确认后端已启动。')).toBeInTheDocument();
    expect(fetchUser).not.toHaveBeenCalled();
  });

  it('完成最后一项任务时展示全部完成的额外奖励', async () => {
    vi.mocked(runTerminalCommand).mockResolvedValueOnce({
      ...runResult(),
      command: 'tail -n 20 /var/log/mavlink-router.log',
      stdout: '254 packets/s forwarded, link stable',
      solvedTaskIds: ['serial_device', 'service_state', 'udp_listen', 'log_review'],
      newlySolvedTaskIds: ['log_review'],
      xpAwarded: 15 + 25,
      bonusAwarded: true,
      completed: 4,
    });

    renderPage();
    await screen.findByText('确认串口设备已枚举');

    fireEvent.change(input(), {
      target: { value: 'tail -n 20 /var/log/mavlink-router.log' },
    });
    fireEvent.submit(input().closest('form')!);

    expect(
      await screen.findByText('全部排查任务完成，额外奖励 25 XP。'),
    ).toBeInTheDocument();
    expect(await screen.findByText('4/4')).toBeInTheDocument();
    expect(screen.getByText(/\+40 XP（已写入黑匣子）/)).toBeInTheDocument();
    await waitFor(() => expect(fetchUser).toHaveBeenCalledWith('u_test'));
  });
});
