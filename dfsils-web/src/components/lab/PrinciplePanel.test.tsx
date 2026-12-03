import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PRINCIPLES,
  defaultPrincipleViewId,
  principleAnimScene,
  principleSceneAt,
} from '../../data/labPrinciples';
import PrinciplePanel from './PrinciplePanel';

const lift = PRINCIPLES.find((item) => item.id === 'lift')!;
const commutation = PRINCIPLES.find((item) => item.id === 'commutation')!;
const pwm = PRINCIPLES.find((item) => item.id === 'pwm')!;
const power = PRINCIPLES.find((item) => item.id === 'power')!;
const attitude = PRINCIPLES.find((item) => item.id === 'attitude')!;
const gnss = PRINCIPLES.find((item) => item.id === 'gnss')!;
const link = PRINCIPLES.find((item) => item.id === 'link')!;
const gimbal = PRINCIPLES.find((item) => item.id === 'gimbal')!;
const frame = PRINCIPLES.find((item) => item.id === 'frame')!;

const renderPanel = (principle = lift, props: Partial<Parameters<typeof PrinciplePanel>[0]> = {}) =>
  render(<PrinciplePanel principle={principle} onSelect={vi.fn()} onClose={vi.fn()} {...props} />);

afterEach(() => {
  vi.useRealTimers();
});

describe('PrinciplePanel 课程骨架', () => {
  it('课内给出课号、系统标签、子视图与步骤', () => {
    renderPanel();

    expect(screen.getByRole('dialog', { name: '桨叶 · 升力原理 原理页' })).toBeTruthy();
    expect(screen.getByText(/原理 · 1\/9/)).toBeTruthy();
    expect(screen.getByText('动力系统')).toBeTruthy();
    expect(screen.getByText('桨叶把空气往下推')).toBeTruthy();

    const tabs = within(screen.getByRole('tablist', { name: '课内子视图' })).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['翼型', '升力']);
    // 升力视图是默认视图
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
  });

  it('分节讲解可以前后翻页，首节禁用上一节', () => {
    renderPanel();

    expect((screen.getByLabelText('上一节') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('下一节'));
    expect(screen.getByText('升力来自动量变化')).toBeTruthy();
  });

  it('分节进度条按讲解节数铺开，点某一节直接跳过去', () => {
    renderPanel();

    const group = screen.getByRole('group', { name: '分节讲解' });
    const segments = within(group).getAllByRole('button') as HTMLButtonElement[];
    expect(segments).toHaveLength(lift.steps.length);
    expect(segments[0].getAttribute('aria-current')).toBe('true');

    fireEvent.click(segments[3]);
    expect(screen.getByText('反扭矩要靠反桨抵消')).toBeTruthy();
    expect((screen.getByLabelText('下一节') as HTMLButtonElement).disabled).toBe(true);
  });

  it('自动讲解按节推进，到最后一节自动停下', () => {
    vi.useFakeTimers();
    renderPanel();

    const play = screen.getByLabelText('自动讲解');
    fireEvent.click(play);
    expect(play.getAttribute('aria-pressed')).toBe('true');

    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByText('升力来自动量变化')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(18000);
    });
    // 走到第 4 节后停止，按钮回到未按下状态
    expect(screen.getByText('反扭矩要靠反桨抵消')).toBeTruthy();
    expect(screen.getByLabelText('自动讲解').getAttribute('aria-pressed')).toBe('false');
  });

  it('全部原理页可用，点击页码回调对应 id', () => {
    const onSelect = vi.fn();
    renderPanel(lift, { onSelect });

    const nav = screen.getByRole('navigation', { name: '原理页切换' });
    const buttons = within(nav).getAllByRole('button') as HTMLButtonElement[];
    expect(buttons).toHaveLength(PRINCIPLES.length);
    expect(buttons.every((button) => !button.disabled)).toBe(true);

    fireEvent.click(screen.getByTitle('电调 · PWM 调速'));
    expect(onSelect).toHaveBeenCalledWith('pwm');
  });

  it('切子视图沿用当前参数，不回到默认值', () => {
    renderPanel();

    fireEvent.change(screen.getByLabelText('电机转速'), { target: { value: '9000' } });
    fireEvent.click(screen.getByRole('tab', { name: '翼型' }));
    expect(screen.getByRole('img', { name: '桨叶剖面与压差示意' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: '升力' }));
    expect((screen.getByLabelText('电机转速') as HTMLInputElement).value).toBe('9000');
    expect(screen.getByText('2252 g')).toBeTruthy();
  });

  it('底部「显示文字说明」开关默认打开，点击后回调 false', () => {
    const onToggleText = vi.fn();
    renderPanel(lift, { onToggleText });

    const toggle = screen.getByRole('switch', { name: '显示文字说明' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(onToggleText).toHaveBeenCalledWith(false);
  });

  it('3D 演示动画开关默认打开，点击后交给页面关掉', () => {
    const onToggleAnimate3d = vi.fn();
    renderPanel(lift, { onToggleAnimate3d });

    const toggle = screen.getByRole('switch', { name: '3D 演示动画' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(toggle);

    expect(onToggleAnimate3d).toHaveBeenCalledWith(false);
  });
});

describe('F08 升力课', () => {
  it('默认 4200 rpm 给出单桨升力、四桨总升力与悬停转速', () => {
    renderPanel(lift);

    expect(screen.getByText('490 g')).toBeTruthy();
    expect(screen.getByText('1.96 kg')).toBeTruthy();
    expect(screen.getByText('5018')).toBeTruthy();
  });

  it('拖动转速后读数随转速平方变化', () => {
    const onValueChange = vi.fn();
    renderPanel(lift, { onValueChange });

    fireEvent.change(screen.getByLabelText('电机转速'), { target: { value: '9000' } });

    expect(screen.getByText('2252 g')).toBeTruthy();
    expect(screen.getByText('9.01 kg')).toBeTruthy();
    expect(onValueChange).toHaveBeenCalledWith(9000);
  });

  it('三档对照转速一键到位，0 rpm 升力为 0', () => {
    renderPanel(lift);

    fireEvent.click(screen.getByRole('button', { name: '8400 rpm' }));
    expect(screen.getByText('1962 g')).toBeTruthy();
    expect(screen.getByText('7.85 kg')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '0 rpm' }));
    expect(screen.getByText('0 g')).toBeTruthy();
    expect(screen.getByText('0.00 kg')).toBeTruthy();
  });

  it('翼型子视图给出剖面图、图例与口径说明', () => {
    renderPanel(lift);

    fireEvent.click(screen.getByRole('tab', { name: '翼型' }));

    expect(screen.getByRole('img', { name: '桨叶剖面与压差示意' })).toBeTruthy();
    expect(screen.getByText('低压（上表面）')).toBeTruthy();
    expect(screen.getByText('高压（下表面）')).toBeTruthy();
    expect(screen.queryByText('单桨升力')).toBeNull();
  });
});

describe('F09 换相课', () => {
  it('把电角度折算成换相步与进出相', () => {
    renderPanel(commutation);

    // 初始 30° 落在第 1 步：A 进、B 出
    expect(screen.getByText('A 进')).toBeTruthy();
    expect(screen.getByText('B 出')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('电角度'), { target: { value: '150' } });

    // 150° 落在第 3 步：B 进、C 出
    expect(screen.getByText('B 进')).toBeTruthy();
    expect(screen.getByText('C 出')).toBeTruthy();
  });

  it('0 / 59 / 60 / 359 / 360 五个边界角度各自落在正确步位', () => {
    renderPanel(commutation);

    fireEvent.click(screen.getByRole('button', { name: '59°' }));
    expect(screen.getByText('A 进')).toBeTruthy();
    expect(screen.getByText('B 出')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '60°' }));
    expect(screen.getByText('A 进')).toBeTruthy();
    expect(screen.getByText('C 出')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '359°' }));
    expect(screen.getByText('C 进')).toBeTruthy();
    expect(screen.getByText('B 出')).toBeTruthy();

    // 360° 与 0° 等价，归一化后回到第 1 步
    fireEvent.click(screen.getByRole('button', { name: '360°' }));
    expect(screen.getByText('A 进')).toBeTruthy();
    expect(screen.getByText('B 出')).toBeTruthy();
    expect((screen.getByLabelText('电角度') as HTMLInputElement).value).toBe('360');
  });

  it('慢播只推进演示角度，不改变六步顺序', () => {
    vi.useFakeTimers();
    renderPanel(commutation);

    expect(screen.getByText('30°')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '慢播' }));
    expect(screen.getByRole('button', { name: '暂停慢播' }).getAttribute('aria-pressed')).toBe('true');

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByText('45°')).toBeTruthy();

    // 45° 仍在第 1 步：A 进 B 出
    expect(screen.getByText('A 进')).toBeTruthy();
    expect(screen.getByText('B 出')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '暂停慢播' }));
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.getByText('45°')).toBeTruthy();
  });

  it('结构子视图给出定子分布与图例', () => {
    renderPanel(commutation);

    fireEvent.click(screen.getByRole('tab', { name: '结构' }));

    expect(screen.getByRole('img', { name: '定子三相分布示意' })).toBeTruthy();
    expect(screen.getAllByText('转子').length).toBeGreaterThan(0);
  });
});

describe('F10 电调课', () => {
  it('调压视图把占空比换算成等效相电压与近似转速', () => {
    renderPanel(pwm);

    // 50% × 22.2 V ≈ 11.1 V；50% × 9000 rpm = 4500
    expect(screen.getByText('11.1 V')).toBeTruthy();
    expect(screen.getByText('4500')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('油门占空比'), { target: { value: '100' } });

    expect(screen.getByText('22.2 V')).toBeTruthy();
    expect(screen.getByText('9000')).toBeTruthy();
  });

  it('信号视图区分指令脉宽与占空比', () => {
    renderPanel(pwm);

    fireEvent.click(screen.getByRole('tab', { name: '信号' }));

    // 50% 油门 → 1500 µs 指令脉宽
    expect(screen.getAllByText('1500 µs').length).toBeGreaterThan(0);
    expect(screen.getByRole('img', { name: '电调指令脉宽波形' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('油门占空比'), { target: { value: '100' } });
    expect(screen.getAllByText('2000 µs').length).toBeGreaterThan(0);
  });

  it('换相视图让六桥臂、实际步位与导通相跟着占空比走', () => {
    renderPanel(pwm);

    fireEvent.click(screen.getByRole('tab', { name: '换相' }));

    // 50% → 180° 电角度 → 第 4 步 B+ → A−
    expect(screen.getByRole('img', { name: '三相半桥换相示意' })).toBeTruthy();
    expect(screen.getByText('4/6')).toBeTruthy();
    expect(screen.getByText('B+ → A−')).toBeTruthy();

    // 25% → 90° → 第 2 步 A+ → C−；同时给出 25% / 75% 的对照口径
    fireEvent.click(screen.getByRole('button', { name: '25%' }));
    expect(screen.getByText('2/6')).toBeTruthy();
    expect(screen.getByText('A+ → C−')).toBeTruthy();
    expect(screen.getByText('等效 5.5 V')).toBeTruthy();
    expect(screen.getByText(/75% → 第 5 步 · 脉宽 1750 µs/)).toBeTruthy();
  });
});

describe('F11 电池课', () => {
  it('压降视图给出内阻压降、续航与放电倍率', () => {
    renderPanel(power);

    // 30 A：25.2 V − 30 × 0.048 V ≈ 23.8 V；1.3 Ah / 30 A ≈ 2.6 min；30 A / 1.3 Ah ≈ 23C
    expect(screen.getByText('23.8 V')).toBeTruthy();
    expect(screen.getByText('2.6 min')).toBeTruthy();
    expect(screen.getByText('23C')).toBeTruthy();
    expect(screen.getByText(/正常 · 单芯 3.96 V/)).toBeTruthy();
  });

  it('0 A 空载时端电压为满电，续航无可读值并给出说明', () => {
    renderPanel(power);

    fireEvent.click(screen.getByRole('button', { name: '0 A' }));

    expect(screen.getByText('25.2 V')).toBeTruthy();
    expect(screen.getByText('0C')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.getByText(/0 A 是空载/)).toBeTruthy();
  });

  it('大电流触发低压告警，口径与读数一致', () => {
    renderPanel(power);

    fireEvent.click(screen.getByRole('button', { name: '90 A' }));

    expect(screen.getByText('20.9 V')).toBeTruthy();
    expect(screen.getByText(/注意 · 单芯 3.48 V/)).toBeTruthy();
    expect(screen.getByText('69C')).toBeTruthy();
  });

  it('串联与分电子视图分别讲电芯与主插头 / 平衡头', () => {
    renderPanel(power);

    fireEvent.click(screen.getByRole('tab', { name: '串联' }));
    expect(screen.getByRole('img', { name: '6S 电芯串联与 XT90 示意' })).toBeTruthy();
    expect(screen.getByText('6S')).toBeTruthy();
    expect(screen.getByText('25.2 V')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: '分电' }));
    expect(screen.getByRole('img', { name: '电池分电与平衡头示意' })).toBeTruthy();
    expect(screen.getByText(/主插头 XT90/)).toBeTruthy();
    expect(screen.getAllByText(/平衡头/).length).toBeGreaterThan(0);
  });
});

describe('F12 飞控课', () => {
  it('感知视图给出目标、实际与负号误差', () => {
    renderPanel(attitude);

    fireEvent.click(screen.getByRole('tab', { name: '感知' }));

    expect(screen.getAllByText('0°').length).toBeGreaterThan(0);
    expect(screen.getByText('+10°')).toBeTruthy();
    // 目标 0°、实际 +10° → 误差 −10°
    expect(screen.getByText('−10°')).toBeTruthy();
    expect(screen.getByRole('img', { name: '目标姿态与实际姿态夹角' })).toBeTruthy();
  });

  it('比较视图的四路修正符号与误差方向一致', () => {
    renderPanel(attitude);

    fireEvent.click(screen.getByRole('tab', { name: '比较' }));

    // 误差 −10° → 右侧两桨 +14%，左侧两桨 −14%
    expect(screen.getAllByText('+14%').length).toBeGreaterThan(0);
    expect(screen.getAllByText('−14%').length).toBeGreaterThan(0);

    // 初始角推到 25°：单路修正进入 ±30% 限幅
    fireEvent.change(screen.getByLabelText('初始滚转角'), { target: { value: '25' } });
    expect(screen.getAllByText('+30%').length).toBeGreaterThan(0);
    expect(screen.getByText(/已到 ±30% 限幅/)).toBeTruthy();
  });

  it('修正视图按 PID 预设给曲线、调节时间与稳态偏差', () => {
    renderPanel(attitude);

    // 默认 P+D、10°：τ≈0.41 s，1.93 s 进入 ±5% 误差带，稳态偏差 0.4°
    expect(screen.getByText('1.93 s')).toBeTruthy();
    expect(screen.getByText('0.5°')).toBeTruthy();
    expect(screen.getByText('0.4°')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'P' }));
    // 只有比例项时稳态偏差超出误差带，不给调节时间
    expect(screen.getByText('0.8°')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'P+I+D' }));
    expect(screen.getByText('1.22 s')).toBeTruthy();
    expect(screen.getByText('0.0°')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('初始滚转角'), { target: { value: '25' } });
    expect(screen.getByText('1.3°')).toBeTruthy();
    expect(screen.getByText('初始 25°')).toBeTruthy();
  });

  it('同一输入重复渲染得到同样的读数', () => {
    const first = renderPanel(attitude);
    const settle = first.getByText('1.93 s').textContent;
    first.unmount();

    renderPanel(attitude);
    expect(screen.getByText('1.93 s').textContent).toBe(settle);
  });
});

describe('F13 GPS / 罗盘课', () => {
  it('卫星视图按可见颗数给出定位解与 HDOP', () => {
    renderPanel(gnss);

    // 10 颗：HDOP = 5 / √7 ≈ 1.9，定位解为 3D
    expect(screen.getByText('3D 定位 · 精度良好')).toBeTruthy();
    expect(screen.getByText('1.9')).toBeTruthy();
    expect(screen.getByText('3D')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('可见卫星'), { target: { value: '3' } });

    expect(screen.getByText('无法定位')).toBeTruthy();
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.getByText(/少于 4 颗卫星/)).toBeTruthy();
  });

  it('罗盘视图给出磁航向、真航向与地面航迹', () => {
    renderPanel(gnss);

    fireEvent.click(screen.getByRole('tab', { name: '罗盘' }));

    // 磁航向 270°，磁偏角 −6.2° → 真航向 263.8°，航迹 282.0°
    expect(screen.getAllByText('270°').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('263.8°')).toBeTruthy();
    expect(screen.getByText('282.0°')).toBeTruthy();
  });

  it('干扰 +18° 只改模拟读数，真航向与航迹不动', () => {
    renderPanel(gnss);

    fireEvent.click(screen.getByRole('tab', { name: '罗盘' }));
    fireEvent.click(screen.getByRole('switch', { name: '罗盘干扰' }));

    expect(screen.getByText('288°')).toBeTruthy();
    expect(screen.getByText('263.8°')).toBeTruthy();
    expect(screen.getByText('282.0°')).toBeTruthy();
  });

  it('角度归一化：磁航向 0° 时真航向回绕到 353.8°', () => {
    renderPanel(gnss);

    fireEvent.click(screen.getByRole('tab', { name: '罗盘' }));
    fireEvent.click(screen.getByRole('button', { name: '0°' }));

    expect(screen.getByText('353.8°')).toBeTruthy();
    expect(screen.getByText('12.0°')).toBeTruthy();
  });
});

describe('F06–F13 3D 模型视图配置', () => {
  /** 每门课主讲部件：和部件卡入口、3D 标注锚点保持一致 */
  const EXPECTED_PART: Record<string, string> = {
    lift: 'prop_fr',
    commutation: 'motor_01',
    pwm: 'esc_01',
    power: 'battery_01',
    attitude: 'fc_01',
    gnss: 'gps_01',
    link: 'vtx_01',
    gimbal: 'gimbal_01',
    frame: 'frame_01',
  };

  it('每门课的每个子视图都有机位、主讲部件与视角说明', () => {
    PRINCIPLES.forEach((principle) => {
      expect(defaultPrincipleViewId(principle), principle.id).toBeTruthy();

      principle.views.forEach((view) => {
        const scene = principleSceneAt(principle, view.id);
        expect(scene, `${principle.id}/${view.id}`).toBeTruthy();
        expect(scene!.part).toBe(EXPECTED_PART[principle.id]);
        expect(scene!.hint.length).toBeGreaterThan(0);

        // 机位必须落在 OrbitControls 的 2.4–14 距离区间内，否则进课会被拉近/推远到极限
        const distance = Math.hypot(
          scene!.camera[0] - scene!.target[0],
          scene!.camera[1] - scene!.target[1],
          scene!.camera[2] - scene!.target[2],
        );
        expect(distance).toBeGreaterThanOrEqual(2.4);
        expect(distance).toBeLessThanOrEqual(14);
      });
    });
  });

  it('同课各子视图机位互不相同，未知视图退回默认子视图', () => {
    PRINCIPLES.forEach((principle) => {
      const cameras = principle.views.map((view) =>
        principleSceneAt(principle, view.id)!.camera.join(','),
      );
      expect(new Set(cameras).size).toBe(principle.views.length);

      const fallback = principleSceneAt(principle, defaultPrincipleViewId(principle))!;
      expect(principleSceneAt(principle, null)).toEqual(fallback);
      expect(principleSceneAt(principle, 'not-exist')).toEqual(fallback);
    });
  });

  it('切换子视图时把视图 id 报给页面，供 3D 相机换机位', () => {
    const onViewChange = vi.fn();
    renderPanel(attitude, { onViewChange });

    // 默认停在「修正」
    expect(onViewChange).toHaveBeenLastCalledWith('correct');

    fireEvent.click(screen.getByRole('tab', { name: '感知' }));
    expect(onViewChange).toHaveBeenLastCalledWith('sense');

    fireEvent.click(screen.getByRole('tab', { name: '比较' }));
    expect(onViewChange).toHaveBeenLastCalledWith('compare');
  });

  it('每门课都配了动画机位，取景独立于子视图且距离在可控区间内', () => {
    PRINCIPLES.forEach((principle) => {
      const anim = principle.scene?.anim;
      expect(anim, principle.id).toBeTruthy();
      expect(anim!.part).toBe(EXPECTED_PART[principle.id]);
      expect(anim!.hint.length).toBeGreaterThan(0);

      const distance = Math.hypot(
        anim!.camera[0] - anim!.target[0],
        anim!.camera[1] - anim!.target[1],
        anim!.camera[2] - anim!.target[2],
      );
      expect(distance, principle.id).toBeGreaterThanOrEqual(2.4);
      expect(distance, principle.id).toBeLessThanOrEqual(14);

      // 动画机位要和每个子视图机位都不同，否则开关动画时镜头看不出变化
      const viewCameras = principle.views.map((view) =>
        principleSceneAt(principle, view.id)!.camera.join(','),
      );
      expect(viewCameras, principle.id).not.toContain(anim!.camera.join(','));

      // 无论当前停在哪个子视图，取动画机位都返回同一份配置
      principle.views.forEach((view) => {
        expect(principleAnimScene(principle, view.id)).toBe(anim);
      });
    });
  });

  it('没配动画机位的课退回当前子视图机位', () => {
    const bare = { ...lift, scene: { views: lift.scene!.views } };

    expect(principleAnimScene(bare, 'airfoil')).toEqual(principleSceneAt(bare, 'airfoil'));
  });
});

describe('F07 放大弹卡', () => {
  it('放大后继续改参数，关闭后回写面板与 3D', () => {
    const onValueChange = vi.fn();
    renderPanel(attitude, { onValueChange });

    fireEvent.click(screen.getByLabelText('放大修正示意'));
    const dialog = screen.getByRole('dialog', { name: '飞控 · 姿态闭环 · 修正放大示意' });

    fireEvent.change(within(dialog).getByLabelText('初始滚转角'), { target: { value: '22' } });
    expect(within(dialog).getByText('初始 22°')).toBeTruthy();
    expect(onValueChange).toHaveBeenCalledWith(22);

    fireEvent.click(within(dialog).getByLabelText('关闭放大示意'));

    // 关闭后读数停在 22°，焦点回到触发按钮
    expect((screen.getByLabelText('初始滚转角') as HTMLInputElement).value).toBe('22');
    expect(screen.getByText('初始 22°')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('放大修正示意'));
  });

  it('Esc 与点背景都能收起，同样保留更改', () => {
    renderPanel(lift);

    fireEvent.change(screen.getByLabelText('电机转速'), { target: { value: '9000' } });

    fireEvent.click(screen.getByLabelText('放大升力示意'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /放大示意/ })).toBeNull();

    fireEvent.click(screen.getByLabelText('放大升力示意'));
    const dialog = screen.getByRole('dialog', { name: '桨叶 · 升力原理 · 升力放大示意' });
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(screen.queryByRole('dialog', { name: /放大示意/ })).toBeNull();

    expect((screen.getByLabelText('电机转速') as HTMLInputElement).value).toBe('9000');
  });

  it('换相课放大后仍是六步半桥，可随滑条切步', () => {
    renderPanel(commutation);

    fireEvent.click(screen.getByLabelText('放大换相示意'));
    const dialog = screen.getByRole('dialog', { name: '电机 · 三相换相 · 换相放大示意' });
    expect(within(dialog).getByRole('img', { name: '三相电流阶梯波形' })).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText('电角度'), { target: { value: '150' } });
    expect(within(dialog).getByText('B 进')).toBeTruthy();
    expect(within(dialog).getByText('C 出')).toBeTruthy();
  });
});

describe('F14 图传课', () => {
  it('默认 500 m 给出路径损耗、接收电平与链路余量', () => {
    renderPanel(link);

    expect(screen.getByText('101.7 dB')).toBeTruthy();
    expect(screen.getByText('-69.9 dBm')).toBeTruthy();
    expect(screen.getByText('20.1 dB')).toBeTruthy();
    expect(screen.getByText(/稳定 · 余量 20.1 dB/)).toBeTruthy();
  });

  it('拉到 2000 m 掉进临界区', () => {
    renderPanel(link);

    fireEvent.click(screen.getByRole('button', { name: '2000 m' }));

    expect(screen.getByText('8.1 dB')).toBeTruthy();
    expect(screen.getByText(/临界 · 余量 8.1 dB/)).toBeTruthy();
  });

  it('天线子视图给出频段、发射功率与极化说明', () => {
    renderPanel(link);

    fireEvent.click(screen.getByRole('tab', { name: '天线' }));

    expect(screen.getByRole('img', { name: '图传模块与天线极化示意' })).toBeTruthy();
    expect(screen.getByText('5.8 GHz')).toBeTruthy();
    expect(screen.getByText('27.8 dBm')).toBeTruthy();
    expect(screen.getByText(/极化错开 45°/)).toBeTruthy();
  });
});

describe('F15 云台课', () => {
  it('默认机体 +12° 时云台反向补偿，画面只剩一点残余', () => {
    renderPanel(gimbal);

    expect(screen.getByText('+12°')).toBeTruthy();
    expect(screen.getByText('-11.0°')).toBeTruthy();
    expect(screen.getByText('1.0°')).toBeTruthy();
  });

  it('机体回平时云台不再补偿', () => {
    renderPanel(gimbal);

    fireEvent.click(screen.getByRole('button', { name: '0°' }));

    expect(screen.getAllByText('0.0°')).toHaveLength(2);
  });

  it('抬头 20° 时补偿到 -18.4°', () => {
    renderPanel(gimbal);

    fireEvent.click(screen.getByRole('button', { name: '20°' }));

    expect(screen.getByText('+20°')).toBeTruthy();
    expect(screen.getByText('-18.4°')).toBeTruthy();
    expect(screen.getByText('1.6°')).toBeTruthy();
  });

  it('三轴子视图给出结构图与俯仰行程', () => {
    renderPanel(gimbal);

    fireEvent.click(screen.getByRole('tab', { name: '三轴' }));

    expect(screen.getByRole('img', { name: '三轴云台结构示意' })).toBeTruthy();
    expect(screen.getByText('3 轴')).toBeTruthy();
    expect(screen.getByText('±45°')).toBeTruthy();
  });
});

describe('F16 机架课', () => {
  it('默认 325 mm 臂长给出一阶弯曲与频率比', () => {
    renderPanel(frame);

    expect(screen.getByText('62 Hz')).toBeTruthy();
    expect(screen.getByText('167 Hz')).toBeTruthy();
    expect(screen.getByText('2.70')).toBeTruthy();
  });

  it('缩到 240 mm 时机臂更硬', () => {
    renderPanel(frame);

    fireEvent.click(screen.getByRole('button', { name: '240 mm' }));

    expect(screen.getByText('114 Hz')).toBeTruthy();
    expect(screen.getByText('1.47')).toBeTruthy();
  });

  it('结构子视图给出轴距与碳管口径', () => {
    renderPanel(frame);

    fireEvent.click(screen.getByRole('tab', { name: '结构' }));

    expect(screen.getByRole('img', { name: '机架碳板与碳管机臂示意' })).toBeTruthy();
    expect(screen.getByText('650 mm')).toBeTruthy();
    expect(screen.getByText('φ25 mm')).toBeTruthy();
  });
});
