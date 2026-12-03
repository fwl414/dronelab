import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchStudyPlan,
  toggleStudyTask,
  type StudyPlan,
  type StudyTaskToggleResult,
} from '../api/studyPlan';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';
import StudyPlanPage from './StudyPlan';

const renderPlan = () =>
  render(
    <MemoryRouter>
      <StudyPlanPage />
    </MemoryRouter>,
  );

vi.mock('../api/studyPlan', () => ({
  fetchStudyPlan: vi.fn(),
  toggleStudyTask: vi.fn(),
}));

vi.mock('../api/user', () => ({
  fetchUser: vi.fn(),
}));

const plan = (overrides: Partial<StudyPlan> = {}): StudyPlan => ({
  title: 'AeroMind 学习安排计划',
  subtitle: '从“能把 AeroMind 跑起来”，逐步走到“能解释为什么运行”。',
  totalWeeks: 10,
  xpPerTask: 2,
  completed: 1,
  total: 8,
  percent: 12.5,
  weeks: [
    {
      week: 1,
      title: '系统全景——先知道每一层在做什么',
      deliverable: '一页系统图、一次口述记录',
      note: null,
      tasks: [
        { id: 'w1-goal-1', kind: 'GOAL', text: '认识七个盒子', done: true },
        { id: 'w1-goal-2', kind: 'GOAL', text: '区分飞控与机载计算', done: false },
        { id: 'w1-practice-1', kind: 'PRACTICE', text: '画一页系统图', done: false },
        { id: 'w1-accept-1', kind: 'ACCEPTANCE', text: '脱稿口述一条指令', done: false },
      ],
      completed: 1,
      total: 4,
      done: false,
    },
    {
      week: 2,
      title: 'Python 与工程——读懂数据和小段代码',
      deliverable: '离线日志分析小脚本',
      note: null,
      tasks: [
        { id: 'w2-goal-1', kind: 'GOAL', text: '掌握字典与异常', done: false },
        { id: 'w2-practice-1', kind: 'PRACTICE', text: '读取一份任务记录', done: false },
      ],
      completed: 0,
      total: 2,
      done: false,
    },
  ],
  daily: [
    {
      id: 'day-1',
      day: 'D1',
      concept: '认识七层职责',
      practice: '画七盒图',
      review: '解释每个盒子的输入输出',
      done: false,
    },
  ],
  dailyTerms: ['无人机', '飞控'],
  basics: [{ id: 'basic-1', text: '单位、向量与时间戳', done: false }],
  materials: [
    {
      topic: 'Python',
      name: 'Python 中文教程',
      url: 'https://docs.python.org/zh-cn/3/tutorial/',
      usage: '第 2 周阅读',
    },
  ],
  boundaries: ['所有练习使用离线数据或隔离仿真。'],
  deferred: ['四元数与卡尔曼滤波：先理解输入输出。'],
  ...overrides,
});

const toggleResult = (overrides: Partial<StudyTaskToggleResult> = {}): StudyTaskToggleResult => ({
  taskId: 'w1-goal-2',
  completed: true,
  completedCount: 2,
  total: 8,
  percent: 25,
  xpAwarded: 2,
  userXp: 12,
  ...overrides,
});

beforeEach(() => {
  useAppStore.setState({ userId: 'u_test', xp: 10, playerLevel: 1 });
  vi.mocked(fetchStudyPlan).mockReset().mockResolvedValue(plan());
  vi.mocked(toggleStudyTask).mockReset().mockResolvedValue(toggleResult());
  vi.mocked(fetchUser)
    .mockReset()
    .mockResolvedValue({ id: 'u_test', username: 'tester', xp: 12, level: 1 });
});

describe('学习计划', () => {
  it('加载计划并展示总进度与第一周任务', async () => {
    renderPlan();

    expect(await screen.findByText('AeroMind 学习安排计划')).toBeInTheDocument();
    expect(fetchStudyPlan).toHaveBeenCalledWith('u_test');
    expect(screen.getByText('12.5%')).toBeInTheDocument();
    expect(screen.getByText('1 / 8 项')).toBeInTheDocument();
    // 第一周默认展开，任务可见
    expect(screen.getByText('认识七个盒子')).toBeInTheDocument();
    expect(screen.getByText('画一页系统图')).toBeInTheDocument();
    // 第二周默认折叠
    expect(screen.queryByText('掌握字典与异常')).not.toBeInTheDocument();
  });

  it('展开折叠周后能看到该周任务与交付物', async () => {
    renderPlan();
    await screen.findByText('AeroMind 学习安排计划');

    fireEvent.click(screen.getByRole('button', { name: /Python 与工程/ }));

    expect(screen.getByText('掌握字典与异常')).toBeInTheDocument();
    expect(screen.getByText('离线日志分析小脚本')).toBeInTheDocument();
  });

  it('勾选任务后立即更新，并校准服务端 XP', async () => {
    renderPlan();
    await screen.findByText('AeroMind 学习安排计划');

    const checkbox = screen.getByRole('checkbox', { name: '目标：区分飞控与机载计算' });
    expect(checkbox).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(checkbox);

    await waitFor(() =>
      expect(toggleStudyTask).toHaveBeenCalledWith('u_test', 'w1-goal-2', true),
    );
    expect(await screen.findByText('25%')).toBeInTheDocument();
    expect(screen.getByText('2 / 8 项')).toBeInTheDocument();
    expect(fetchUser).toHaveBeenCalledWith('u_test');
    await waitFor(() => expect(useAppStore.getState().xp).toBe(12));
  });

  it('保存失败时回滚勾选并给出提示', async () => {
    vi.mocked(toggleStudyTask).mockRejectedValueOnce(new Error('boom'));

    renderPlan();
    await screen.findByText('AeroMind 学习安排计划');

    fireEvent.click(screen.getByRole('checkbox', { name: '目标：区分飞控与机载计算' }));

    expect(
      await screen.findByText('进度保存失败，请确认后端已启动。'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: '目标：区分飞控与机载计算' }),
    ).toHaveAttribute('aria-checked', 'false');
  });

  it('没有登录用户时只读浏览，勾选被禁用', async () => {
    useAppStore.setState({ userId: null });

    renderPlan();
    await screen.findByText('AeroMind 学习安排计划');

    expect(fetchStudyPlan).toHaveBeenCalledWith(null);
    expect(screen.getByText(/勾选进度不会保存/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '目标：区分飞控与机载计算' })).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox', { name: '目标：区分飞控与机载计算' }));
    expect(toggleStudyTask).not.toHaveBeenCalled();
  });

  it('逐日安排、基础与资料可展开查看', async () => {
    renderPlan();
    await screen.findByText('AeroMind 学习安排计划');

    fireEvent.click(screen.getByRole('button', { name: /第一周逐日安排/ }));
    expect(screen.getByText('认识七层职责')).toBeInTheDocument();
    expect(screen.getByText(/解释每个盒子的输入输出/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /穿插补齐的基础/ }));
    expect(screen.getByText('单位、向量与时间戳')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /精选学习资料/ }));
    expect(screen.getByRole('link', { name: /Python 中文教程/ })).toHaveAttribute(
      'href',
      'https://docs.python.org/zh-cn/3/tutorial/',
    );
  });

  it('接口失败时提示，不阻塞页面', async () => {
    vi.mocked(fetchStudyPlan).mockRejectedValueOnce(new Error('boom'));

    renderPlan();

    expect(
      await screen.findByText('学习计划加载失败，请确认后端已启动。'),
    ).toBeInTheDocument();
  });

  it('关联知识点的计划任务可直接跳到对应关卡', async () => {
    useAppStore.setState({
      activePartId: null,
      knowledgeNodes: [
        {
          id: 'fc_01',
          title: '飞控（FC）与任务调度',
          category: 'HARDWARE',
          difficulty: 2,
          content: '',
          nodeKey: 'hardware/fc',
        },
      ],
    });
    const base = plan();
    vi.mocked(fetchStudyPlan).mockResolvedValueOnce({
      ...base,
      weeks: [
        {
          ...base.weeks[0],
          tasks: base.weeks[0].tasks.map((task) =>
            task.id === 'w1-goal-2' ? { ...task, nodeId: 'fc_01' } : task,
          ),
        },
        ...base.weeks.slice(1),
      ],
    });

    renderPlan();

    fireEvent.click(
      await screen.findByRole('button', { name: /去学习：飞控（FC）与任务调度/ }),
    );

    expect(useAppStore.getState().activePartId).toBe('fc_01');
  });
});
