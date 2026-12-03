import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchTwinLog, fetchTwinLogs } from '../../api/twin';
import type { TwinReplay } from '../../lib/twinReplay';
import AircraftFlowView from './AircraftFlowView';
import { airframePoint, airframeWorldPoint, explodeOffsetOf, smoothingAlpha } from './RealAirframe';

vi.mock('../../api/twin', () => ({
  fetchTwinLogs: vi.fn(),
  fetchTwinLog: vi.fn(),
  openTwinStream: vi.fn(() => () => undefined),
}));

/** 回放默认走内置样例，这里替换成固定日志，避免测试碰真实网络 */
vi.mock('../../lib/twinReplay', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/twinReplay')>();
  return {
    ...actual,
    loadTwinReplay: vi.fn(async () => makeReplay()),
  };
});

vi.mock('@react-three/fiber', () => ({
  Canvas: () => null,
  useFrame: () => undefined,
  useThree: () => ({ camera: {}, size: { width: 1280, height: 640 } }),
}));

// 画布内容不渲染，只验证 Canvas 外层的按钮、面板与 HUD
vi.mock('@react-three/drei', () => ({
  ContactShadows: () => null,
  Html: () => null,
  Line: () => null,
  OrbitControls: () => null,
  useGLTF: () => ({ scene: { traverse: () => undefined } }),
}));

function makeReplay(): TwinReplay {
  return {
    schema: 'aeromind.replay/1',
    source: 'airframe_test.jsonl',
    vehicle: 'high',
    durationS: 2,
    maxAltitudeM: 10,
    maxSpeedMs: 2,
    frames: [0, 1, 2].map((index) => ({
      t: index,
      p: [index * 2, 0, -10] as [number, number, number],
      q: [1, 0, 0, 0] as [number, number, number, number],
      m: [0.5132, 0.5132, 0.5132, 0.5132] as [number, number, number, number],
    })),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchTwinLogs).mockResolvedValue({ dir: '', active: null, files: [] });
  vi.mocked(fetchTwinLog).mockRejectedValue(new Error('测试不请求单份日志'));
});

describe('真机拆解位移', () => {
  it('电机沿所在机臂朝外拉开，四个方向左右对称', () => {
    const right = explodeOffsetOf('motor_01', [0.2263, 0.0442, -0.2263]);
    const left = explodeOffsetOf('motor_01', [-0.2263, 0.0442, -0.2263]);
    expect(right[0]).toBe(0.24);
    expect(right[2]).toBe(-0.24);
    expect(left[0]).toBe(-0.24);
    expect(left[2]).toBe(-0.24);
    expect(right[1]).toBe(left[1]);
  });

  it('电池向下拆、GPS 向上拆，机架保持原位', () => {
    expect(explodeOffsetOf('battery_01', [0, 0, 0])[1]).toBeLessThan(0);
    expect(explodeOffsetOf('gps_01', [0, 0, 0])[1]).toBeGreaterThan(0);
    expect(explodeOffsetOf('frame_01', [0, 0, 0])).toEqual([0, 0, 0]);
  });

  it('机体局部坐标换算到画布世界坐标时带上外层缩放与升降', () => {
    expect(airframeWorldPoint([1, 2, 3])).toEqual([1.35, 2 * 1.35 - 0.72, 3 * 1.35]);
    // airframePoint 只做模型米制到机体局部的换算
    const point = airframePoint([0.2263, 0.0442, -0.2263]);
    expect(point[0]).toBeCloseTo(0.2263 * 3.2 - 0.45, 6);
  });
});

describe('拆解视图与装配序列', () => {
  it('进入拆解后按 7 步装配推进、回退与重新拆解', () => {
    render(<AircraftFlowView selectedId="fc" onSelect={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: '打开拆解视图与装配序列' }));
    expect(screen.getByText('第 1 / 7 步 · 高亮部件正被装配')).toBeInTheDocument();
    expect(screen.getByText('机架与起落架')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '下一步装配' }));
    expect(screen.getByText('第 2 / 7 步 · 高亮部件正被装配')).toBeInTheDocument();
    expect(screen.getByText('动力组（电机 + 桨）')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '上一步装配' }));
    expect(screen.getByText('第 1 / 7 步 · 高亮部件正被装配')).toBeInTheDocument();

    // 连点 6 次到第 7 步，再点一次进入全部装配完成
    for (let index = 0; index < 7; index += 1) {
      fireEvent.click(screen.getByRole('button', { name: '下一步装配' }));
    }
    expect(screen.getByText('整机装配完成')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新拆解' }));
    expect(screen.getByText('第 1 / 7 步 · 高亮部件正被装配')).toBeInTheDocument();
  });

  it('退出拆解后回到链路总览文案', () => {
    render(<AircraftFlowView selectedId="fc" onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '打开拆解视图与装配序列' }));
    fireEvent.click(screen.getByRole('button', { name: '退出拆解视图' }));
    expect(
      screen.getByText('总览：全部链路待命，点击线路或右侧清单聚焦'),
    ).toBeInTheDocument();
  });

  it('真机回放打开后叠加 HUD 仪表', async () => {
    render(<AircraftFlowView selectedId="fc" onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '打开真机试飞回放' }));

    expect(
      await screen.findByRole('img', { name: '飞行 HUD：姿态仪、罗盘、高度带与速度条' }),
    ).toBeInTheDocument();
  });
});

describe('实时孪生平滑与相机跟随', () => {
  it('平滑系数随帧间隔增大，且对长帧间隔做上限保护', () => {
    expect(smoothingAlpha(0)).toBe(0);
    expect(smoothingAlpha(1 / 60)).toBeCloseTo(1 - Math.exp(-8 / 60), 6);
    expect(smoothingAlpha(0.05)).toBeGreaterThan(smoothingAlpha(0.01));
    // dt 超过 0.1 s 后按 0.1 s 计算，避免切后台回来一次跳太远
    expect(smoothingAlpha(1)).toBeCloseTo(1 - Math.exp(-0.8), 6);
    expect(smoothingAlpha(1)).toBeLessThanOrEqual(1);
  });

  it('回放时相机跟随按钮可用，点击后进入跟随态', async () => {
    render(<AircraftFlowView selectedId="fc" onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '打开真机试飞回放' }));
    await screen.findByRole('img', { name: /飞行 HUD/ });

    fireEvent.click(screen.getByRole('button', { name: '开启相机跟随' }));
    expect(screen.getByRole('button', { name: '关闭相机跟随' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

describe('通道着色、时间刷选与深度诊断', () => {
  it('切换航迹着色通道，并进入 / 退出时间刷选', async () => {
    render(<AircraftFlowView selectedId="fc" onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '打开真机试飞回放' }));
    await screen.findByRole('img', { name: /飞行 HUD/ });

    const speed = screen.getByRole('button', { name: '航迹按速度着色' });
    const altitude = screen.getByRole('button', { name: '航迹按高度着色' });
    expect(speed).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(altitude);
    expect(altitude).toHaveAttribute('aria-pressed', 'true');
    expect(speed).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: '开启时间刷选' }));
    expect(
      screen.getByText('在电流/电压曲线上拖动，框选要细看的时间段。'),
    ).toBeInTheDocument();
    const exit = screen.getByRole('button', { name: '退出时间刷选' });
    expect(exit).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(exit);
    expect(
      screen.queryByText('在电流/电压曲线上拖动，框选要细看的时间段。'),
    ).not.toBeInTheDocument();
  });

  it('在曲线上拖动刷出区间，显示窗口统计并可清除', async () => {
    render(<AircraftFlowView selectedId="fc" onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '打开真机试飞回放' }));
    await screen.findByRole('img', { name: /飞行 HUD/ });
    fireEvent.click(screen.getByRole('button', { name: '开启时间刷选' }));

    const chart = screen.getByRole('img', {
      name: '电流与电压曲线，拖动选择时间区间',
    });
    fireEvent.pointerDown(chart, { pointerId: 1, clientX: 0 });
    fireEvent.pointerMove(chart, { pointerId: 1, clientX: 120 });
    fireEvent.pointerUp(chart, { pointerId: 1, clientX: 120 });

    const clear = screen.getByRole('button', { name: '清除时间刷选' });
    expect(clear).toBeInTheDocument();
    expect(screen.getByText(/峰速/)).toBeInTheDocument();
    fireEvent.click(clear);
    expect(screen.queryByRole('button', { name: '清除时间刷选' })).not.toBeInTheDocument();
  });

  it('打开深度诊断后展示体检清单与事件流，可关闭', async () => {
    render(<AircraftFlowView selectedId="fc" onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '打开真机试飞回放' }));
    await screen.findByRole('img', { name: /飞行 HUD/ });

    fireEvent.click(screen.getByRole('button', { name: '打开深度诊断' }));
    expect(
      await screen.findByRole('region', { name: '飞行深度诊断' }),
    ).toBeInTheDocument();
    expect(screen.getByText('体检清单')).toBeInTheDocument();
    expect(screen.getByText('事件流')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '收起深度诊断面板' }));
    expect(
      screen.queryByRole('region', { name: '飞行深度诊断' }),
    ).not.toBeInTheDocument();
  });
});

describe('双日志幽灵对比', () => {
  const COMPARE_LOG = {
    name: 'twin_log_13_compare.jsonl',
    frames: 3,
    hz: 1,
    durationS: 2,
  };

  it('选择对比日志后按起飞点对齐并展示偏差统计', async () => {
    vi.mocked(fetchTwinLogs).mockResolvedValue({
      dir: '',
      active: null,
      files: [COMPARE_LOG],
    });
    vi.mocked(fetchTwinLog).mockResolvedValue({
      ...makeReplay(),
      source: 'compare.jsonl',
      // 相对主日志向东偏 0→2 m、起飞点低 2 m（按高度差累计到 2 m）
      frames: [0, 1, 2].map((index) => ({
        t: index,
        p: [index * 2, index, -8 - index] as [number, number, number],
        q: [1, 0, 0, 0] as [number, number, number, number],
        m: [0.5132, 0.5132, 0.5132, 0.5132] as [number, number, number, number],
      })),
    });

    render(<AircraftFlowView selectedId="fc" onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '打开真机试飞回放' }));

    const select = await screen.findByLabelText('选择对比日志');
    fireEvent.change(select, { target: { value: COMPARE_LOG.name } });

    expect(
      await screen.findByText('最大横向 2.0m · 平均 1.0m · 高度差 ≤2.0m'),
    ).toBeInTheDocument();
    expect(fetchTwinLog).toHaveBeenCalledWith(COMPARE_LOG.name);
  });
});
