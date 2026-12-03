import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchPidLab,
  simulatePid,
  type PidLabOverview,
  type PidSimulateResult,
} from '../api/pidLab';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';
import PidLab from './PidLab';

vi.mock('../api/pidLab', () => ({
  fetchPidLab: vi.fn(),
  simulatePid: vi.fn(),
}));
vi.mock('../api/user', () => ({ fetchUser: vi.fn() }));

const overview = (overrides: Partial<PidLabOverview> = {}): PidLabOverview => ({
  scenarios: [
    {
      id: 'pid_attitude',
      title: '姿态角环：让机身稳稳转到 1.0 rad',
      subtitle: '二阶角度对象 · 无重力偏置',
      description: "被控对象近似为 J·θ'' = u - b·θ''。",
      difficulty: 2,
      unit: 'rad',
      target: 1,
      targetLabel: '目标角度 1.0 rad（约 57°）',
      duration: 6,
      actuatorLimit: 2,
      kp: { minimum: 0, maximum: 6, step: 0.05, default: 0.25 },
      ki: { minimum: 0, maximum: 6, step: 0.05, default: 0 },
      kd: { minimum: 0, maximum: 2, step: 0.01, default: 0.05 },
      thresholds: {
        passLine: 75,
        maxOvershoot: 12,
        targetRise: 0.9,
        targetSettle: 2.2,
        maxSteadyError: 1.5,
      },
      solved: false,
      bestScore: 0,
      attempts: 0,
    },
    {
      id: 'pid_altitude',
      title: '高度保持环：带重力偏置爬升 2 m',
      subtitle: '二阶位置对象 · 需要积分消除静差',
      description: '高度对象受重力偏置影响。',
      difficulty: 3,
      unit: 'm',
      target: 2,
      targetLabel: '目标高度 2.0 m',
      duration: 8,
      actuatorLimit: 12,
      kp: { minimum: 0, maximum: 12, step: 0.1, default: 4 },
      ki: { minimum: 0, maximum: 6, step: 0.05, default: 0.5 },
      kd: { minimum: 0, maximum: 6, step: 0.1, default: 2 },
      thresholds: {
        passLine: 75,
        maxOvershoot: 10,
        targetRise: 1.6,
        targetSettle: 4,
        maxSteadyError: 1,
      },
      solved: true,
      bestScore: 100,
      attempts: 3,
    },
  ],
  solvedCount: 1,
  total: 2,
  xpPerScenario: 30,
  ...overrides,
});

const passedResult = (overrides: Partial<PidSimulateResult> = {}): PidSimulateResult => ({
  scenarioId: 'pid_attitude',
  unit: 'rad',
  target: 1,
  targetLabel: '目标角度 1.0 rad（约 57°）',
  gains: { kp: 0.7, ki: 0, kd: 0.2 },
  metrics: {
    overshoot: 2.9,
    riseTime: 0.76,
    settlingTime: 1.93,
    steadyStateError: 0,
    saturation: 0,
    finalValue: 1,
    peak: 1.03,
    stable: true,
  },
  samples: [
    { t: 0, output: 0, control: 0.5 },
    { t: 0.5, output: 0.8, control: 0.2 },
    { t: 1, output: 1.01, control: 0 },
  ],
  score: 100,
  passed: true,
  firstPass: true,
  xpAwarded: 30,
  bestScore: 100,
  attempts: 1,
  suggestions: ['参数达标：超调、响应速度与稳态误差都在目标范围内，可以进入下一场景。'],
  feedback: '调参达标，综合得分 100 分。',
  ...overrides,
});

beforeEach(() => {
  useAppStore.setState({ userId: 'u_test', xp: 0, playerLevel: 1 });
  vi.mocked(fetchPidLab).mockReset().mockResolvedValue(overview());
  vi.mocked(simulatePid).mockReset();
  vi.mocked(fetchUser).mockReset().mockResolvedValue({
    id: 'u_test',
    username: 'learner_test',
    xp: 30,
    level: 1,
  });
});

const renderPage = (url = '/pidlab') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <PidLab />
    </MemoryRouter>,
  );

describe('PID 调参台', () => {
  it('加载调参对象并默认展开第一个场景，初始滑杆值来自后端', async () => {
    renderPage();

    await waitFor(() => expect(fetchPidLab).toHaveBeenCalledWith('u_test'));

    expect(
      await screen.findByRole('heading', { name: '姿态角环：让机身稳稳转到 1.0 rad' }),
    ).toBeInTheDocument();
    expect(screen.getByText('高度保持环：带重力偏置爬升 2 m')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getByLabelText('Kp')).toHaveValue('0.25');
    expect(screen.getByLabelText('Ki')).toHaveValue('0');
    expect(screen.getByLabelText('Kd')).toHaveValue('0.05');
    // 未运行前不展示曲线与指标
    expect(screen.queryByRole('img', { name: '阶跃响应曲线' })).not.toBeInTheDocument();
    expect(screen.queryByText('超调')).not.toBeInTheDocument();
  });

  it('调整 Kp 后运行仿真，展示曲线、指标与首次达标奖励', async () => {
    vi.mocked(simulatePid).mockResolvedValueOnce(passedResult());

    renderPage();
    await waitFor(() => expect(fetchPidLab).toHaveBeenCalled());
    await screen.findByLabelText('Kp');

    fireEvent.change(screen.getByLabelText('Kp'), { target: { value: '0.7' } });
    fireEvent.click(screen.getByRole('button', { name: '运行仿真' }));

    await waitFor(() =>
      expect(simulatePid).toHaveBeenCalledWith(
        'pid_attitude',
        { kp: 0.7, ki: 0, kd: 0.05 },
        'u_test',
        null,
      ),
    );

    expect(await screen.findByRole('img', { name: '阶跃响应曲线' })).toBeInTheDocument();
    expect(screen.getByText('2.9%')).toBeInTheDocument();
    expect(screen.getByText('0.76 s')).toBeInTheDocument();
    expect(screen.getByText('1.93 s')).toBeInTheDocument();
    expect(screen.getByText('调参达标 · 100 / 100 分')).toBeInTheDocument();
    expect(screen.getByText('+30 XP（首次达标，已写入黑匣子）')).toBeInTheDocument();
    expect(screen.getByText(/参数达标：超调/)).toBeInTheDocument();
    expect(screen.getAllByText('已达标').length).toBeGreaterThan(0);
    await waitFor(() => expect(fetchUser).toHaveBeenCalledWith('u_test'));
  });

  it('未达标时展示建议且不刷新用户 XP', async () => {
    vi.mocked(simulatePid).mockResolvedValueOnce(
      passedResult({
        score: 52,
        passed: false,
        firstPass: false,
        xpAwarded: 0,
        bestScore: 52,
        metrics: {
          overshoot: 4.2,
          riseTime: 1.22,
          settlingTime: 3.34,
          steadyStateError: 0.1,
          saturation: 0,
          finalValue: 0.999,
          peak: 1.042,
          stable: true,
        },
        suggestions: [
          '上升时间 1.22s 偏慢（目标 ≤0.9s）：增大 Kp。',
          '收敛时间 3.34s 偏长（目标 ≤2.2s）：增大 Kd 抑制振荡。',
        ],
      }),
    );

    renderPage();
    await waitFor(() => expect(fetchPidLab).toHaveBeenCalled());
    await screen.findByLabelText('Kp');

    fireEvent.click(screen.getByRole('button', { name: '运行仿真' }));

    expect(await screen.findByText('尚未达标 · 52 / 100 分')).toBeInTheDocument();
    expect(screen.getByText(/上升时间 1.22s 偏慢/)).toBeInTheDocument();
    expect(screen.queryByText(/\+30 XP（首次达标/)).not.toBeInTheDocument();
    expect(screen.queryByText('已达标')).not.toBeInTheDocument();
    await waitFor(() => expect(fetchUser).not.toHaveBeenCalled());
  });

  it('切换场景时重置滑杆与上一次的仿真结果', async () => {
    vi.mocked(simulatePid).mockResolvedValueOnce(passedResult());

    renderPage();
    await waitFor(() => expect(fetchPidLab).toHaveBeenCalled());
    await screen.findByLabelText('Kp');
    fireEvent.click(screen.getByRole('button', { name: '运行仿真' }));
    expect(await screen.findByRole('img', { name: '阶跃响应曲线' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /高度保持环/ }));

    expect(screen.getByLabelText('Kp')).toHaveValue('4');
    expect(screen.getByLabelText('Ki')).toHaveValue('0.5');
    expect(screen.queryByRole('img', { name: '阶跃响应曲线' })).not.toBeInTheDocument();
    expect(screen.getByText(/目标线：2\.00 m/)).toBeInTheDocument();
  });

  it('注入扰动后一并提交，并可切换到实时滚动与控制量图', async () => {
    vi.mocked(simulatePid).mockResolvedValueOnce(passedResult());

    renderPage();
    await waitFor(() => expect(fetchPidLab).toHaveBeenCalled());
    await screen.findByLabelText('Kp');

    fireEvent.change(screen.getByLabelText('扰动时刻'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('扰动强度'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: '运行仿真' }));

    await waitFor(() =>
      expect(simulatePid).toHaveBeenCalledWith(
        'pid_attitude',
        { kp: 0.25, ki: 0, kd: 0.05 },
        'u_test',
        { time: 2, magnitude: 1 },
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: '实时滚动' }));

    expect(
      await screen.findByRole('img', { name: '实时滚动响应曲线' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '控制量与饱和区间' })).toBeInTheDocument();
    expect(screen.getByText(/饱和采样/)).toBeInTheDocument();
  });

  it('修改扰动滑杆但未重新运行时，旧曲线的扰动标注保持不变', async () => {
    vi.mocked(simulatePid).mockResolvedValueOnce(passedResult());

    renderPage();
    await waitFor(() => expect(fetchPidLab).toHaveBeenCalled());
    await screen.findByLabelText('Kp');

    fireEvent.change(screen.getByLabelText('扰动时刻'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('扰动强度'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: '运行仿真' }));
    expect((await screen.findAllByText('扰动 2.0s')).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('扰动时刻'), { target: { value: '5' } });
    expect(screen.queryByText('扰动 5.0s')).not.toBeInTheDocument();
    expect(screen.getAllByText('扰动 2.0s').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('扰动强度'), { target: { value: '0' } });
    expect(screen.getAllByText('扰动 2.0s').length).toBeGreaterThan(0);
  });

  it('场景加载失败时给出后端提示', async () => {
    vi.mocked(fetchPidLab).mockRejectedValueOnce(new Error('boom'));

    renderPage();

    expect(
      await screen.findByText('调参场景加载失败，请确认后端已启动。'),
    ).toBeInTheDocument();
  });
});

describe('PID 深链与返回 3D 实验室', () => {
  it('按 scenario 选中姿态角环，并显示返回实验室入口', async () => {
    renderPage('/pidlab?scenario=pid_attitude&from=lab');

    expect(
      await screen.findByRole('heading', { name: '姿态角环：让机身稳稳转到 1.0 rad' }),
    ).toBeInTheDocument();
    const back = screen.getByRole('link', { name: /返回 3D 实验室/ });
    expect(back).toHaveAttribute('href', '/lab');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('无效场景 ID 给出提示并落到可用场景', async () => {
    renderPage('/pidlab?scenario=pid_nope');

    expect(await screen.findByRole('status')).toHaveTextContent('没有找到场景「pid_nope」');
    expect(
      await screen.findByRole('heading', { name: '姿态角环：让机身稳稳转到 1.0 rad' }),
    ).toBeInTheDocument();
  });
});
