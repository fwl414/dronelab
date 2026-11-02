import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchMission,
  validateMission,
  type MissionOverview,
  type MissionValidateResult,
} from '../api/mission';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';
import Mission from './Mission';

vi.mock('../api/mission', () => ({
  fetchMission: vi.fn(),
  validateMission: vi.fn(),
}));
vi.mock('../api/user', () => ({ fetchUser: vi.fn() }));

const overview = (overrides: Partial<MissionOverview> = {}): MissionOverview => ({
  scenarios: [
    {
      id: 'mission_substation',
      title: '变电站巡检：四个点位一次覆盖',
      subtitle: '100 × 100 平原场地 · 3 处禁飞区边界约束',
      description: '从西南角基地出发，依次检查主变、开关场、控制楼与北侧铁塔，再回到基地。',
      difficulty: 2,
      width: 100,
      height: 100,
      home: { x: 10, y: 90 },
      poiRadius: 5,
      returnRadius: 5,
      maxRange: 280,
      passLine: 75,
      pois: [
        { id: 'poi_transformer', name: '变电站主变', x: 30, y: 72, hint: '设备温度与油位' },
        { id: 'poi_switchyard', name: '开关场', x: 52, y: 82, hint: '刀闸与母线状态' },
        { id: 'poi_control', name: '控制楼', x: 78, y: 60, hint: '继保屏与通信柜' },
        { id: 'poi_tower', name: '北侧铁塔', x: 58, y: 28, hint: '绝缘子与接地线' },
      ],
      noFlyZones: [
        { id: 'nf_corridor', label: '高压电缆走廊', x: 38, y: 45, width: 20, height: 18 },
        { id: 'nf_maintenance', label: '东侧检修区', x: 68, y: 18, width: 16, height: 20 },
      ],
      solved: false,
      bestScore: 0,
      attempts: 0,
    },
    {
      id: 'mission_rescue',
      title: '山地搜救：五个信标全部确认',
      subtitle: '100 × 100 山地场地 · 雷暴区与管制区不可进入',
      description: '从南侧营地起飞，确认五个求救信标。',
      difficulty: 3,
      width: 100,
      height: 100,
      home: { x: 50, y: 92 },
      poiRadius: 5,
      returnRadius: 5,
      maxRange: 300,
      passLine: 75,
      pois: [
        { id: 'poi_ridge', name: '山脊信号点', x: 18, y: 68, hint: '失联登山队最后位置' },
        { id: 'poi_valley', name: '溪谷营地', x: 36, y: 42, hint: '被困人员临时避难点' },
        { id: 'poi_forest', name: '密林岔口', x: 58, y: 55, hint: '搜索队集合点' },
        { id: 'poi_cliff', name: '断崖信标', x: 78, y: 32, hint: '坠机信标信号' },
        { id: 'poi_east', name: '东坡补给点', x: 82, y: 72, hint: '补给与医疗物资' },
      ],
      noFlyZones: [
        { id: 'nf_storm', label: '雷暴云团', x: 28, y: 52, width: 18, height: 16 },
      ],
      solved: true,
      bestScore: 100,
      attempts: 3,
    },
  ],
  solvedCount: 1,
  total: 2,
  xpPerScenario: 40,
  maxWaypoints: 30,
  ...overrides,
});

const passedResult = (overrides: Partial<MissionValidateResult> = {}): MissionValidateResult => ({
  scenarioId: 'mission_substation',
  pathLength: 207.18,
  visitedPois: ['poi_transformer', 'poi_switchyard', 'poi_control', 'poi_tower'],
  missingPois: [],
  violations: [],
  score: 100,
  passed: true,
  firstPass: true,
  xpAwarded: 40,
  bestScore: 100,
  attempts: 1,
  suggestions: ['航线闭环、覆盖全部巡检点且避开禁飞区，可以交给飞控做仿真验证。'],
  feedback: '航线验证通过：闭环、覆盖全部巡检点且无禁飞区冲突，得分 100 分。',
  ...overrides,
});

const failedResult = (overrides: Partial<MissionValidateResult> = {}): MissionValidateResult => ({
  ...passedResult(),
  visitedPois: ['poi_transformer'],
  missingPois: ['poi_switchyard', 'poi_control', 'poi_tower'],
  violations: [
    {
      code: 'missing_poi',
      message: '还有 3 个必巡检点未覆盖：开关场、控制楼、北侧铁塔。',
      segmentIndex: null,
      poiId: null,
    },
  ],
  score: 62,
  passed: false,
  firstPass: false,
  xpAwarded: 0,
  bestScore: 62,
  suggestions: ['未覆盖 3 个巡检点：开关场、控制楼、北侧铁塔。航点与点位距离需 ≤5。'],
  feedback: '航线验证未通过，得分 62 分：还有 3 个巡检点没有覆盖。',
  ...overrides,
});

beforeEach(() => {
  useAppStore.setState({ userId: 'u_test', xp: 0, playerLevel: 1 });
  vi.mocked(fetchMission).mockReset().mockResolvedValue(overview());
  vi.mocked(validateMission).mockReset().mockResolvedValue(failedResult());
  vi.mocked(fetchUser).mockReset().mockResolvedValue({
    id: 'u_test',
    username: 'learner_test',
    xp: 40,
    level: 1,
  });
});

const renderPage = () => render(<Mission />);

describe('航线沙盘', () => {
  it('加载场景与巡检点，默认展开第一个场景', async () => {
    renderPage();

    await waitFor(() => expect(fetchMission).toHaveBeenCalledWith('u_test'));

    expect(
      await screen.findByRole('heading', { name: '变电站巡检：四个点位一次覆盖' }),
    ).toBeInTheDocument();
    expect(screen.getByText('山地搜救：五个信标全部确认')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getAllByText('变电站主变').length).toBeGreaterThan(0);
    expect(screen.getAllByText('北侧铁塔').length).toBeGreaterThan(0);
    expect(screen.getByTestId('mission-map')).toBeInTheDocument();
    expect(screen.getByText(/航点 0 \/ 30/)).toBeInTheDocument();
    // 未校验前不展示指标与判卷结果
    expect(screen.queryByText('总航程')).not.toBeInTheDocument();
    expect(screen.queryByText(/航线验证通过/)).not.toBeInTheDocument();
  });

  it('从巡检点列表加入航点，并支持撤销与清空', async () => {
    renderPage();
    await screen.findByText(/航点 0 \/ 30/);

    fireEvent.click(screen.getByLabelText('加入航线：变电站主变'));
    expect(screen.getByText(/航点 1 \/ 30/)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('加入航线：开关场'));
    expect(screen.getByText(/航点 2 \/ 30/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '撤销上一点' }));
    expect(screen.getByText(/航点 1 \/ 30/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '清空航线' }));
    expect(screen.getByText(/航点 0 \/ 30/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '撤销上一点' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '清空航线' })).toBeDisabled();
  });

  it('校验通过时展示指标、奖励并刷新用户经验', async () => {
    vi.mocked(validateMission).mockResolvedValueOnce(passedResult());

    renderPage();
    await screen.findByText(/航点 0 \/ 30/);
    fireEvent.click(screen.getByLabelText('加入航线：变电站主变'));
    fireEvent.click(screen.getByRole('button', { name: '验证航线' }));

    await waitFor(() =>
      expect(validateMission).toHaveBeenCalledWith(
        'mission_substation',
        [{ x: 30, y: 72 }],
        'u_test',
      ),
    );

    expect(await screen.findByText('航线验证通过 · 100 / 100 分')).toBeInTheDocument();
    expect(screen.getByText('4 / 4')).toBeInTheDocument();
    expect(screen.getByText('100 / 100')).toBeInTheDocument();
    expect(
      screen.getByText('+40 XP（首次达标，已写入黑匣子）'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('已达标').length).toBeGreaterThan(0);
    await waitFor(() => expect(fetchUser).toHaveBeenCalledWith('u_test'));
  });

  it('未通过时展示违规项与建议，且不刷新用户经验', async () => {
    vi.mocked(validateMission).mockResolvedValueOnce(failedResult());

    renderPage();
    await screen.findByText(/航点 0 \/ 30/);
    fireEvent.click(screen.getByLabelText('加入航线：变电站主变'));
    fireEvent.click(screen.getByRole('button', { name: '验证航线' }));

    expect(await screen.findByText('航线未通过 · 62 / 100 分')).toBeInTheDocument();
    expect(screen.getByText('missing_poi')).toBeInTheDocument();
    expect(
      screen.getByText('还有 3 个必巡检点未覆盖：开关场、控制楼、北侧铁塔。'),
    ).toBeInTheDocument();
    expect(screen.getByText(/未覆盖 3 个巡检点/)).toBeInTheDocument();
    expect(screen.queryByText(/\+40 XP（首次达标/)).not.toBeInTheDocument();
    await waitFor(() => expect(fetchUser).not.toHaveBeenCalled());
  });

  it('点击地图按比例换算坐标并追加航点', async () => {
    renderPage();
    await screen.findByText(/航点 0 \/ 30/);

    const map = screen.getByTestId('mission-map');
    vi.spyOn(map, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: 400,
      height: 400,
      right: 400,
      bottom: 400,
      toJSON: () => ({}),
    } as DOMRect);

    fireEvent.click(map, { clientX: 200, clientY: 100 });

    expect(screen.getByText(/航点 1 \/ 30/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '验证航线' }));
    await waitFor(() =>
      expect(validateMission).toHaveBeenCalledWith(
        'mission_substation',
        [{ x: 50, y: 25 }],
        'u_test',
      ),
    );
  });

  it('切换场景时清空草稿与上一次结果', async () => {
    vi.mocked(validateMission).mockResolvedValueOnce(passedResult());

    renderPage();
    await screen.findByText(/航点 0 \/ 30/);
    fireEvent.click(screen.getByLabelText('加入航线：变电站主变'));
    fireEvent.click(screen.getByRole('button', { name: '验证航线' }));
    expect(await screen.findByText('航线验证通过 · 100 / 100 分')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /山地搜救/ }));

    expect(
      await screen.findByRole('heading', { name: '山地搜救：五个信标全部确认' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/航点 0 \/ 30/)).toBeInTheDocument();
    expect(screen.queryByText(/航线验证通过/)).not.toBeInTheDocument();
    expect(screen.getAllByText('山脊信号点').length).toBeGreaterThan(0);
  });

  it('场景加载失败时给出后端提示', async () => {
    vi.mocked(fetchMission).mockRejectedValueOnce(new Error('boom'));

    renderPage();

    expect(
      await screen.findByText('航线场景加载失败，请确认后端已启动。'),
    ).toBeInTheDocument();
  });
});
