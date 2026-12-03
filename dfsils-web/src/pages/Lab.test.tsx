import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gainXp, recordDiscovery } from '../api/user';
import { useAppStore } from '../store/useAppStore';
import Lab from './Lab';

// jsdom 没有 WebGL：Canvas 渲染空节点，只保留右侧图例的真实交互
vi.mock('@react-three/fiber', () => ({ Canvas: () => null }));
vi.mock('@react-three/drei', () => ({
  ContactShadows: () => null,
  Environment: () => null,
  Lightformer: () => null,
  OrbitControls: () => null,
  RoundedBox: () => null,
}));
vi.mock('../api/user', () => ({
  gainXp: vi.fn(),
  recordDiscovery: vi.fn(),
}));

/** Lab 用 useNavigate 跳 PID 实验台，测试需要路由上下文 */
const renderLab = () =>
  render(
    <MemoryRouter initialEntries={['/lab']}>
      <Lab />
    </MemoryRouter>,
  );

const clickPart = async (title: string) => {
  // 详情卡里也有同名标题：只取包在按钮里的那一个
  const button = screen
    .getAllByText(title)
    .map((node) => node.closest('button'))
    .find((node): node is HTMLButtonElement => node !== null);
  if (!button) throw new Error(`未找到部件按钮：${title}`);
  await act(async () => {
    fireEvent.click(button);
  });
};

beforeEach(() => {
  // 引导会盖住标题行；除「新手引导」用例组自行清空外，默认标记为已看过
  window.localStorage.setItem('dfsils.lab-guide.v1', 'done');
  // 会话快照会在卸载时写入：逐条用例之间必须清掉，避免相互串状态
  window.sessionStorage.clear();
  useAppStore.setState({
    activePartId: null,
    userId: 'u_test',
    xp: 0,
    playerLevel: 1,
    discoveredPartIds: [],
  });
  vi.mocked(gainXp).mockReset().mockResolvedValue({
    id: 'u_test',
    username: 'learner_test',
    xp: 5,
    level: 1,
  });
  vi.mocked(recordDiscovery).mockReset().mockResolvedValue(undefined);
});

describe('Lab 首次发现奖励', () => {
  it('首次点击部件加 5 XP、写发现记录并选中该部件', async () => {
    renderLab();

    await clickPart('无刷电机');

    expect(useAppStore.getState().xp).toBe(5);
    expect(useAppStore.getState().discoveredPartIds).toEqual(['motor_01']);
    expect(useAppStore.getState().activePartId).toBe('motor_01');
    expect(gainXp).toHaveBeenCalledWith('u_test', 5);
    expect(recordDiscovery).toHaveBeenCalledWith('u_test', 'motor_01');
  });

  it('重复点击同一部件不再加分，也不重复写记录', async () => {
    renderLab();

    await clickPart('飞控');
    await clickPart('飞控');

    expect(useAppStore.getState().xp).toBe(5);
    expect(gainXp).toHaveBeenCalledTimes(1);
    expect(recordDiscovery).toHaveBeenCalledTimes(1);
  });

  it('已发现部件（服务端恢复的集合）点击后只选中不加分', async () => {
    useAppStore.setState({ discoveredPartIds: ['motor_01'] });
    renderLab();

    await clickPart('无刷电机');

    expect(useAppStore.getState().xp).toBe(0);
    expect(gainXp).not.toHaveBeenCalled();
    expect(recordDiscovery).not.toHaveBeenCalled();
    expect(useAppStore.getState().activePartId).toBe('motor_01');
  });

  it('未取得后端用户时只记本地 XP，不发请求', async () => {
    useAppStore.setState({ userId: null });
    renderLab();

    await clickPart('GPS 天线');

    expect(useAppStore.getState().xp).toBe(5);
    expect(useAppStore.getState().discoveredPartIds).toEqual(['gps_01']);
    expect(gainXp).not.toHaveBeenCalled();
    expect(recordDiscovery).not.toHaveBeenCalled();
  });

  it('四支螺旋桨各自独立发现，互不合并为电机', async () => {
    renderLab();

    await clickPart('前右桨');
    await clickPart('后左桨');

    expect(useAppStore.getState().discoveredPartIds).toEqual(['prop_fr', 'prop_bl']);
    expect(useAppStore.getState().activePartId).toBe('prop_bl');
    expect(gainXp).toHaveBeenCalledTimes(2);
    expect(recordDiscovery).toHaveBeenNthCalledWith(1, 'u_test', 'prop_fr');
    expect(recordDiscovery).toHaveBeenNthCalledWith(2, 'u_test', 'prop_bl');
  });

  it('XP 接口失败时保留本地加分，不抛到 UI', async () => {
    vi.mocked(gainXp).mockRejectedValueOnce(new Error('network down'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    renderLab();

    await clickPart('无刷电机');

    expect(useAppStore.getState().xp).toBe(5);
    expect(useAppStore.getState().discoveredPartIds).toEqual(['motor_01']);
  });
});

describe('Lab 部件清单与详情卡', () => {
  it('清单按系统分组，并给出编号与英文名', () => {
    renderLab();

    expect(screen.getByText('部件清单')).toBeTruthy();
    expect(screen.getByText('18 / 18')).toBeTruthy();
    expect(screen.getByText('机架结构')).toBeTruthy();
    expect(screen.getByText('动力系统')).toBeTruthy();
    expect(screen.getByText('Flight Controller')).toBeTruthy();
  });

  it('点击「关于」打开说明弹层，可关闭', () => {
    renderLab();

    fireEvent.click(screen.getByRole('button', { name: '关于' }));

    const dialog = screen.getByRole('dialog', { name: '关于 3D 实验室' });
    expect(within(dialog).getByText('个人学习整理 · 非官方')).toBeTruthy();
    expect(within(dialog).getByText('≈ 1.5 kg')).toBeTruthy();
    expect(within(dialog).getByText('≈ 2.8 kg（含 6S 电池）')).toBeTruthy();
    expect(within(dialog).getByText('650 mm 级 X 型四旋翼教学机')).toBeTruthy();
    expect(within(dialog).getByText('公开装配资料整理 · 教学示例口径')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('关闭关于'));
    expect(screen.queryByRole('dialog', { name: '关于 3D 实验室' })).toBeNull();
  });

  it('提供回到默认视角的按钮', () => {
    renderLab();

    expect(screen.getByLabelText('回到默认视角')).toBeTruthy();
  });

  it('视角预设补到六个方位，并带数字快捷键提示', () => {
    renderLab();

    expect(screen.getAllByTitle(/^切到.+视角（\d）$/)).toHaveLength(6);
    expect(screen.getByTitle('切到后视视角（5）')).toBeTruthy();
    expect(screen.getByTitle('切到斜俯视角（6）')).toBeTruthy();
    expect(screen.getByLabelText('回到默认视角').getAttribute('title')).toBe('回到默认视角（0）');
  });

  it('数字键命中预设视角就被消费，原理页里不抢键', () => {
    renderLab();

    // 1–6 与 0 都有对应预设：按键被消费（默认行为被阻止）
    expect(fireEvent.keyDown(window, { key: '2' })).toBe(false);
    expect(fireEvent.keyDown(window, { key: '6' })).toBe(false);
    expect(fireEvent.keyDown(window, { key: '0' })).toBe(false);
    // 没有对应预设的键原样放行
    expect(fireEvent.keyDown(window, { key: '9' })).toBe(true);

    // 原理页打开时舞台预设已收起，快捷键不再抢键
    fireEvent.click(screen.getByTitle('飞控 · 姿态闭环'));
    expect(fireEvent.keyDown(window, { key: '2' })).toBe(true);
  });

  it('点击部件打开详情卡，关闭后消失', async () => {
    renderLab();

    await clickPart('机载计算机');

    const dialog = screen.getByRole('dialog', { name: '机载计算机 部件详情' });
    expect(within(dialog).getByText('Companion Computer')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('关闭部件详情'));
    expect(screen.queryByRole('dialog', { name: '机载计算机 部件详情' })).toBeNull();
  });
});

describe('Lab 飞控部件卡直达姿态闭环', () => {
  it('从拆开的整机点飞控，可打开姿态闭环课，退出后回到原拆解与选件', async () => {
    renderLab();

    fireEvent.click(screen.getByLabelText('拆解视图'));
    await clickPart('飞控');

    const card = screen.getByRole('dialog', { name: '飞控 部件详情' });
    fireEvent.click(within(card).getByRole('button', { name: '打开姿态闭环课' }));

    expect(screen.getByRole('dialog', { name: /飞控 · 姿态闭环/ })).toBeTruthy();

    fireEvent.click(screen.getByLabelText('关闭原理页'));

    // 退出课程：拆解状态、选中的飞控与详情卡都还在
    expect(screen.getByRole('dialog', { name: '飞控 部件详情' })).toBeTruthy();
    expect(
      (screen.getByLabelText('拆解视图') as HTMLButtonElement).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(useAppStore.getState().activePartId).toBe('fc_01');
  });

  it('姿态课里拖动初始滚转角，读数与曲线同步', async () => {
    renderLab();

    await clickPart('飞控');
    fireEvent.click(
      within(screen.getByRole('dialog', { name: '飞控 部件详情' })).getByRole('button', {
        name: '打开姿态闭环课',
      }),
    );

    const panel = screen.getByRole('dialog', { name: /飞控 · 姿态闭环/ });
    fireEvent.change(within(panel).getByLabelText('初始滚转角'), { target: { value: '18' } });

    expect((within(panel).getByLabelText('初始滚转角') as HTMLInputElement).value).toBe('18');
    expect(within(panel).getByText('初始 18°')).toBeTruthy();
  });

  it('机载计算机部件卡不提供原理入口', async () => {
    renderLab();

    await clickPart('机载计算机');

    expect(screen.queryByRole('button', { name: /姿态闭环课/ })).toBeNull();
  });
});

describe('Lab 会话快照与 PID 实验入口', () => {
  const seed = {
    version: 1,
    explodeLevel: 12,
    partId: 'fc_01',
    position: [5.4, 3.7, 6.7],
    target: [0, -0.28, 0],
    view: '前视',
    folded: false,
    autoRotate: false,
    courseValues: { attitude: 20 },
  };

  it('从其它页面返回时恢复拆解、飞控详情与课程参数', () => {
    window.sessionStorage.setItem('dfsils.lab-view.v1', JSON.stringify(seed));

    renderLab();

    expect(screen.getByRole('dialog', { name: '飞控 部件详情' })).toBeTruthy();
    expect(
      (screen.getByLabelText('拆解视图') as HTMLButtonElement).getAttribute('aria-pressed'),
    ).toBe('true');

    fireEvent.click(
      within(screen.getByRole('dialog', { name: '飞控 部件详情' })).getByRole('button', {
        name: '打开姿态闭环课',
      }),
    );
    // 同一会话再次进课，沿用上次调到的 20°，不回到默认 10°
    expect(
      (
        within(screen.getByRole('dialog', { name: /飞控 · 姿态闭环/ })).getByLabelText(
          '初始滚转角',
        ) as HTMLInputElement
      ).value,
    ).toBe('20');
  });

  it('非法快照被丢弃，回到默认整机状态', () => {
    window.sessionStorage.setItem(
      'dfsils.lab-view.v1',
      JSON.stringify({ ...seed, partId: 'not_a_part', position: [1, 2] }),
    );

    renderLab();

    expect(screen.queryByRole('dialog', { name: '飞控 部件详情' })).toBeNull();
    expect(
      (screen.getByLabelText('拆解视图') as HTMLButtonElement).getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('点「去 PID 调参」先写快照，再跳到姿态角环', async () => {
    render(
      <MemoryRouter initialEntries={['/lab']}>
        <Routes>
          <Route path="/lab" element={<Lab />} />
          <Route path="/pidlab" element={<div>PID 实训台</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByLabelText('拆解视图'));
    await clickPart('飞控');
    fireEvent.click(
      within(screen.getByRole('dialog', { name: '飞控 部件详情' })).getByRole('button', {
        name: '打开姿态闭环课',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: /去 PID 调参/ }));

    expect(await screen.findByText('PID 实训台')).toBeTruthy();
    const saved = JSON.parse(window.sessionStorage.getItem('dfsils.lab-view.v1')!);
    expect(saved.partId).toBe('fc_01');
    expect(saved.explodeLevel).toBe(12);
  });
});

describe('Lab 原理模式', () => {
  it('打开原理页后展示升力页，并把拆解视图置为禁用', () => {
    renderLab();

    fireEvent.click(screen.getByLabelText('原理'));

    expect(screen.getByRole('dialog', { name: /桨叶 · 升力原理/ })).toBeTruthy();
    expect((screen.getByLabelText('拆解视图') as HTMLButtonElement).disabled).toBe(true);
  });

  it('关闭原理页后拆解视图恢复可用', () => {
    renderLab();

    fireEvent.click(screen.getByLabelText('原理'));
    fireEvent.click(screen.getByLabelText('关闭原理页'));

    expect(screen.queryByRole('dialog', { name: /桨叶 · 升力原理/ })).toBeNull();
    expect((screen.getByLabelText('拆解视图') as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('Lab 导览模式', () => {
  it('打开导览后停在第 1 站，并把拆解、自动旋转、原理置为禁用', () => {
    renderLab();

    fireEvent.click(screen.getByLabelText('导览'));

    expect(screen.getByRole('dialog', { name: '导览：整机与拆解概览' })).toBeTruthy();
    expect((screen.getByLabelText('拆解视图') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('自动旋转') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('原理') as HTMLButtonElement).disabled).toBe(true);
  });

  it('下一步推进到第 2 站，上一步退回第 1 站', () => {
    renderLab();
    fireEvent.click(screen.getByLabelText('导览'));

    expect((screen.getByLabelText('上一步') as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByLabelText('下一步'));
    expect(screen.getByRole('dialog', { name: '导览：机架与折叠机臂' })).toBeTruthy();

    fireEvent.click(screen.getByLabelText('上一步'));
    expect(screen.getByRole('dialog', { name: '导览：整机与拆解概览' })).toBeTruthy();
  });

  it('最后一站的按钮变为完成，点击后退出导览并恢复其它模式', () => {
    renderLab();
    fireEvent.click(screen.getByLabelText('导览'));

    for (let index = 0; index < 5; index += 1) {
      fireEvent.click(screen.getByLabelText('下一步'));
    }

    expect(screen.getByRole('dialog', { name: '导览：电池与起落架' })).toBeTruthy();
    fireEvent.click(screen.getByLabelText('完成导览'));

    expect(screen.queryByRole('dialog', { name: /导览：/ })).toBeNull();
    expect((screen.getByLabelText('拆解视图') as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByLabelText('原理') as HTMLButtonElement).disabled).toBe(false);
  });

  it('再次点击导览胶囊即可退出', () => {
    renderLab();

    fireEvent.click(screen.getByLabelText('导览'));
    fireEvent.click(screen.getByLabelText('导览'));

    expect(screen.queryByRole('dialog', { name: /导览：/ })).toBeNull();
    expect((screen.getByLabelText('导览') as HTMLButtonElement).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('暂停与继续切换播放状态，最后一站可重播回第一站', () => {
    renderLab();
    fireEvent.click(screen.getByLabelText('导览'));

    const play = screen.getByLabelText('暂停导览');
    expect(play.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(play);

    expect((screen.getByLabelText('播放导览') as HTMLButtonElement).getAttribute('aria-pressed')).toBe(
      'false',
    );

    for (let index = 0; index < 5; index += 1) {
      fireEvent.click(screen.getByLabelText('下一步'));
    }
    expect(screen.getByRole('dialog', { name: '导览：电池与起落架' })).toBeTruthy();

    fireEvent.click(screen.getByLabelText('从第一站重播'));
    expect(screen.getByRole('dialog', { name: '导览：整机与拆解概览' })).toBeTruthy();
  });

  it('动力组一站显示供电与信号图例，并常显站号与站名', () => {
    renderLab();
    fireEvent.click(screen.getByLabelText('导览'));
    fireEvent.click(screen.getByLabelText('下一步'));
    fireEvent.click(screen.getByLabelText('下一步'));

    const panel = screen.getByRole('dialog', { name: '导览：动力组：电机与桨' });
    expect(within(panel).getByText('供电连线')).toBeTruthy();
    expect(within(panel).getByText('信号连线')).toBeTruthy();
    expect(within(panel).getByText('装配虚线')).toBeTruthy();
    expect(screen.getByText('03 / 06')).toBeTruthy();
    expect(screen.getAllByText('动力组：电机与桨').length).toBeGreaterThan(1);
  });
});

describe('拆解层位控件', () => {
  it('拆解视图直接全开，再用滑轨键盘逐层回退', () => {
    renderLab();

    fireEvent.click(screen.getByLabelText('拆解视图'));
    const slider = screen.getByRole('slider', { name: '拆解层位' });
    expect(slider.getAttribute('aria-valuenow')).toBe('12');
    expect(slider.getAttribute('aria-valuetext')).toBe('第 12 层：起落架');

    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect(slider.getAttribute('aria-valuenow')).toBe('11');
    expect(slider.getAttribute('aria-valuetext')).toBe('第 11 层：电池与电池仓');

    fireEvent.keyDown(slider, { key: 'Home' });
    expect(slider.getAttribute('aria-valuenow')).toBe('0');
    expect(
      (screen.getByLabelText('拆解视图') as HTMLButtonElement).getAttribute('aria-pressed'),
    ).toBe('false');

    fireEvent.keyDown(slider, { key: 'End' });
    expect(slider.getAttribute('aria-valuenow')).toBe('12');
  });

  it('合拢与全开按钮把层位送到两端，去 PID 实验台时层位写进快照', async () => {
    render(
      <MemoryRouter initialEntries={['/lab']}>
        <Routes>
          <Route path="/lab" element={<Lab />} />
          <Route path="/pidlab" element={<div>PID 实训台</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByLabelText('全部拆开'));
    const slider = screen.getByRole('slider', { name: '拆解层位' });
    expect(slider.getAttribute('aria-valuenow')).toBe('12');

    fireEvent.click(screen.getByLabelText('降低拆解层位'));
    expect(slider.getAttribute('aria-valuenow')).toBe('11');

    await clickPart('飞控');
    fireEvent.click(
      within(screen.getByRole('dialog', { name: '飞控 部件详情' })).getByRole('button', {
        name: '打开姿态闭环课',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: /去 PID 调参/ }));

    expect(await screen.findByText('PID 实训台')).toBeTruthy();
    expect(JSON.parse(window.sessionStorage.getItem('dfsils.lab-view.v1')!).explodeLevel).toBe(11);
  });
});

describe('新手引导', () => {
  afterEach(() => window.localStorage.clear());

  it('首次进入自动打开，跳过会记下看过并停止自动弹出', () => {
    window.localStorage.clear();
    const first = renderLab();

    expect(screen.getByRole('dialog', { name: '3D 实验室新手引导' })).toBeTruthy();
    fireEvent.click(screen.getByText('跳过'));

    expect(screen.queryByRole('dialog', { name: '3D 实验室新手引导' })).toBeNull();
    expect(window.localStorage.getItem('dfsils.lab-guide.v1')).toBe('done');
    first.unmount();

    renderLab();
    expect(screen.queryByRole('dialog', { name: '3D 实验室新手引导' })).toBeNull();
  });

  it('第一步选中部件后自动推进到第二步，可从标题行「引导」重开', () => {
    window.localStorage.clear();
    renderLab();

    fireEvent.click(screen.getByText('无刷电机', { exact: true }));
    expect(screen.getByText('② 参数卡在左下角')).toBeTruthy();

    fireEvent.click(screen.getByText('跳过'));
    fireEvent.click(screen.getByRole('button', { name: '引导' }));
    expect(screen.getByText('① 先点一台电机')).toBeTruthy();
  });
});

describe('下一步与探索进度', () => {
  beforeEach(() => {
    window.localStorage.clear();
    // 引导会盖住主行动，这组用例先标记已看过
    window.localStorage.setItem('dfsils.lab-guide.v1', 'done');
  });

  afterEach(() => window.localStorage.clear());

  it('主行动随进度推进：点部件 → 看原理 → 导览', () => {
    renderLab();

    fireEvent.click(screen.getByRole('button', { name: /先点一台电机/ }));
    expect(screen.getByRole('button', { name: /看升力原理/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /看升力原理/ }));

    // 原理模式会收起主行动，退出后推荐下一步去看导览
    fireEvent.click(screen.getByLabelText('关闭原理页'));
    expect(screen.getByRole('button', { name: /跟着导览走一遍/ })).toBeTruthy();
  });

  it('打开原理后记入探索进度并标记已看', () => {
    renderLab();

    fireEvent.click(screen.getByLabelText('原理'));

    // 进度浮层默认收起：展开后才有逐项明细
    fireEvent.click(screen.getByRole('button', { name: /探索进度/ }));

    expect(screen.getAllByText('已看').length).toBeGreaterThan(0);
    // 部件 0 / 18、原理 1 / 9、导览 0 / 6
    expect(screen.getByText('1/33')).toBeTruthy();
  });

  it('导览走一站后记入探索进度', () => {
    renderLab();

    fireEvent.click(screen.getByLabelText('导览'));

    expect(screen.getByText('1/33')).toBeTruthy();
  });
});

describe('清单与 3D 双向联动', () => {
  it('选中部件后清单项保持分类并标出发现状态，卡片给出对应原理入口', async () => {
    renderLab();

    await clickPart('无刷电机');

    const listButton = screen
      .getAllByRole('button')
      .find(
        (node) =>
          node.getAttribute('aria-pressed') === 'true' &&
          node.textContent?.includes('无刷电机'),
      );
    expect(listButton).toBeTruthy();
    expect(within(listButton!).getByRole('img', { name: '已发现' })).toBeTruthy();
    // 分类标题仍在，清单项编号不变
    expect(screen.getAllByText('动力系统').length).toBeGreaterThan(0);
    expect(within(listButton!).getByText('08')).toBeTruthy();

    const card = screen.getByRole('dialog', { name: '无刷电机 部件详情' });
    expect(within(card).getByRole('button', { name: '打开电机换相课' })).toBeTruthy();
  });

  it('机架详情卡提供四个子项，点击子项在同卡内切换高亮', async () => {
    renderLab();

    await clickPart('机架与机臂');
    const card = screen.getByRole('dialog', { name: '机架与机臂 部件详情' });

    const arms = within(card).getByRole('button', { name: '机臂与电机座' });
    const bottom = within(card).getByRole('button', { name: '下中心板' });
    expect(arms.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(arms);
    expect(arms.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(bottom);
    expect(bottom.getAttribute('aria-pressed')).toBe('true');
    expect(arms.getAttribute('aria-pressed')).toBe('false');
    expect(useAppStore.getState().activePartId).toBe('frame_01');
  });

  it('关闭详情卡后清空选中，清单项恢复未选中', async () => {
    renderLab();

    await clickPart('GPS 天线');
    const card = screen.getByRole('dialog', { name: 'GPS 天线 部件详情' });
    fireEvent.click(within(card).getByRole('button', { name: '关闭部件详情' }));

    expect(screen.queryByRole('dialog', { name: /部件详情/ })).toBeNull();
    expect(useAppStore.getState().activePartId).toBeNull();
  });
});

describe('F06 三条课程入口', () => {
  beforeEach(() => {
    window.localStorage.setItem('dfsils.lab-guide.v1', 'done');
  });

  afterEach(() => window.localStorage.clear());

  it('右侧原理目录常显，直接点课程进入对应课', () => {
    renderLab();

    // 不展开「探索进度」也能看到目录
    expect(screen.getByText('原理目录')).toBeTruthy();
    expect(screen.queryByText('原理清单')).toBeNull();

    fireEvent.click(screen.getByTitle('GPS · 定位与罗盘'));

    expect(screen.getByRole('dialog', { name: /GPS · 定位与罗盘/ })).toBeTruthy();
  });

  it('导览最后一站直接打开对应原理课，并退出导览', () => {
    renderLab();

    fireEvent.click(screen.getByLabelText('导览'));
    for (let index = 0; index < 5; index += 1) {
      fireEvent.click(screen.getByLabelText('下一步'));
    }

    fireEvent.click(screen.getByLabelText('打开电池分电课'));

    expect(screen.getByRole('dialog', { name: /电池 · 分电与续航/ })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /导览：/ })).toBeNull();
    expect((screen.getByLabelText('拆解视图') as HTMLButtonElement).disabled).toBe(true);
  });

  it('部件详情卡的课程入口仍然可用', async () => {
    renderLab();

    await clickPart('无刷电机');
    const card = screen.getByRole('dialog', { name: '无刷电机 部件详情' });
    fireEvent.click(within(card).getByRole('button', { name: '打开电机换相课' }));

    expect(screen.getByRole('dialog', { name: /电机 · 三相换相/ })).toBeTruthy();
  });

  it('进课时 3D 视角按课程与子视图切换说明', () => {
    renderLab();

    fireEvent.click(screen.getByTitle('飞控 · 姿态闭环'));
    // 默认停在「修正」子视图
    expect(screen.getByText(/3D 视角 · 飞控 · 姿态收敛曲线/)).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: '感知' }));
    expect(screen.getByText(/3D 视角 · 飞控 · 目标与实际姿态/)).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: '比较' }));
    expect(screen.getByText(/3D 视角 · 飞控 · 四路差速修正/)).toBeTruthy();

    fireEvent.click(screen.getByLabelText('关闭原理页'));
    expect(screen.queryByText(/3D 视角 ·/)).toBeNull();
  });

  it('3D 演示动画开关在页面层保持，换课沿同一个值', () => {
    renderLab();

    fireEvent.click(screen.getByTitle('飞控 · 姿态闭环'));
    const toggle = screen.getByRole('switch', { name: '3D 演示动画' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(toggle);
    expect(screen.getByRole('switch', { name: '3D 演示动画' }).getAttribute('aria-checked')).toBe(
      'false',
    );

    // 换一门课：面板重挂，但动画开关沿用页面里的状态
    fireEvent.click(screen.getAllByTitle('电池 · 分电与续航')[0]);
    expect(screen.getByRole('switch', { name: '3D 演示动画' }).getAttribute('aria-checked')).toBe(
      'false',
    );
  });

  it('开动画时镜头切到该课动画机位，主动换子视图后回到视图机位', () => {
    renderLab();

    fireEvent.click(screen.getByTitle('飞控 · 姿态闭环'));
    // 进课先停在子视图机位
    expect(screen.getByText(/3D 视角 · 飞控 · 姿态收敛曲线/)).toBeTruthy();

    // 关掉再打开动画：镜头推到动画机位
    fireEvent.click(screen.getByRole('switch', { name: '3D 演示动画' }));
    fireEvent.click(screen.getByRole('switch', { name: '3D 演示动画' }));
    expect(screen.getByText(/3D 视角 · 四桨 · 差速修正脉冲/)).toBeTruthy();

    // 从动画机位直接关掉：镜头回到子视图机位
    fireEvent.click(screen.getByRole('switch', { name: '3D 演示动画' }));
    expect(screen.getByText(/3D 视角 · 飞控 · 姿态收敛曲线/)).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: '3D 演示动画' }));
    expect(screen.getByText(/3D 视角 · 四桨 · 差速修正脉冲/)).toBeTruthy();

    // 主动换子视图：镜头回到该子视图机位，动画开关仍然是打开的
    fireEvent.click(screen.getByRole('tab', { name: '感知' }));
    expect(screen.getByText(/3D 视角 · 飞控 · 目标与实际姿态/)).toBeTruthy();
    expect(screen.getByRole('switch', { name: '3D 演示动画' }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });
});
