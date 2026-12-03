import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WiringSimulator from './WiringSimulator';

/** 打开「文件」菜单并加载机型方案 */
const loadPreset = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: '文件' }));
  fireEvent.click(screen.getByRole('menuitem', { name: `加载 ${name} 示例` }));
};

const openMenuItem = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: '文件' }));
  fireEvent.click(screen.getByRole('menuitem', { name }));
};

const checkReport = () => screen.getByRole('dialog', { name: '接线检查结果' });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('接线模拟器', () => {
  it('点两个焊盘生成导线', () => {
    render(<WiringSimulator />);

    fireEvent.click(screen.getByRole('button', { name: 'F722 飞控 5V' }));
    fireEvent.click(screen.getByRole('button', { name: 'ELRS 接收机 5V' }));

    expect(screen.getAllByTestId('sim-wire')).toHaveLength(1);
    expect(screen.getByRole('button', { name: '检查接线' })).toHaveTextContent('1 根线');
  });

  it('初始画布自带飞控与接收机', () => {
    render(<WiringSimulator />);

    expect(screen.getByTestId('part-fc')).toBeInTheDocument();
    expect(screen.getByTestId('part-rx')).toBeInTheDocument();
    expect(screen.queryAllByTestId('sim-wire')).toHaveLength(0);
  });

  it('巡检四旋翼示例可通过检查', () => {
    render(<WiringSimulator />);

    loadPreset('巡检四旋翼 650');
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(43);

    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));

    expect(checkReport()).toBeInTheDocument();
    expect(screen.getByText('已通过所列检查')).toBeInTheDocument();
  });

  it('切换穿越机方案后只保留图传相关连接', () => {
    render(<WiringSimulator />);

    loadPreset('5 寸穿越机');

    expect(screen.getAllByTestId('sim-wire')).toHaveLength(36);
    expect(screen.getByTestId('part-vtx')).toBeInTheDocument();
    expect(screen.queryByTestId('part-gps')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));
    expect(screen.getByText('已通过所列检查')).toBeInTheDocument();
  });

  it('电压接错时不通过并给出原因', () => {
    render(<WiringSimulator />);

    fireEvent.click(screen.getByRole('button', { name: 'F722 飞控 3V3' }));
    fireEvent.click(screen.getByRole('button', { name: 'ELRS 接收机 5V' }));

    // 错误导线在建线时就标红，不必等判卷
    expect(screen.getByTestId('sim-wire')).toHaveAttribute('data-problem', 'true');

    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));

    expect(screen.getByText(/发现 \d+ 项问题/)).toBeInTheDocument();
    expect(screen.getByText(/不匹配/)).toBeInTheDocument();
  });

  it('教学四旋翼方案包含 GPS 与灯条并通过检查', () => {
    render(<WiringSimulator />);

    loadPreset('教学四旋翼 F450');

    expect(screen.getAllByTestId('sim-wire')).toHaveLength(37);
    expect(screen.getByTestId('part-gps')).toBeInTheDocument();
    expect(screen.getByTestId('part-led')).toBeInTheDocument();
    expect(screen.queryByTestId('part-vtx')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));
    expect(screen.getByText('已通过所列检查')).toBeInTheDocument();
  });

  it('只看错线保留教学示例中的错线并淡化正常线，关闭后恢复', () => {
    render(<WiringSimulator />);
    loadPreset('教学四旋翼 F450');
    fireEvent.click(screen.getByRole('button', { name: 'F722 飞控 3V3' }));
    fireEvent.click(screen.getByRole('button', { name: 'ELRS 接收机 5V' }));

    const toggle = screen.getByRole('switch', { name: '只看错线' });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();

    const wires = screen.getAllByTestId('sim-wire');
    const problems = wires.filter((wire) => wire.getAttribute('data-problem') === 'true');
    const normal = wires.filter((wire) => !wire.hasAttribute('data-problem'));
    expect(wires).toHaveLength(38);
    expect(problems).toHaveLength(1);
    expect(normal).toHaveLength(37);
    problems.forEach((wire) => {
      expect(wire).toBeInTheDocument();
      expect(wire.parentElement).toHaveAttribute('opacity', '1');
    });
    normal.forEach((wire) => expect(wire.parentElement).toHaveAttribute('opacity', '0.12'));

    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(38);
    screen.getAllByTestId('sim-wire').forEach((wire) => {
      expect(wire.parentElement).toHaveAttribute('opacity', '1');
    });
  });

  it('只看错线支持空画布和全正确示例且不影响检查结果', () => {
    const { unmount } = render(<WiringSimulator />);
    fireEvent.click(screen.getByRole('switch', { name: '只看错线' }));
    expect(screen.queryAllByTestId('sim-wire')).toHaveLength(0);

    loadPreset('教学四旋翼 F450');
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(37);
    screen.getAllByTestId('sim-wire').forEach((wire) => {
      expect(wire).not.toHaveAttribute('data-problem');
      expect(wire.parentElement).toHaveAttribute('opacity', '0.12');
    });
    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));
    expect(screen.getByText('已通过所列检查')).toBeInTheDocument();

    unmount();
    render(<WiringSimulator />);
    expect(screen.getByRole('switch', { name: '只看错线' })).not.toBeChecked();
  });

  it('只看错线开启时新增、删除和撤销错线会实时更新显示', () => {
    render(<WiringSimulator />);
    fireEvent.click(screen.getByRole('switch', { name: '只看错线' }));
    fireEvent.click(screen.getByRole('button', { name: 'F722 飞控 5V' }));
    fireEvent.click(screen.getByRole('button', { name: 'ELRS 接收机 5V' }));
    expect(screen.getByTestId('sim-wire').parentElement).toHaveAttribute('opacity', '0.12');

    fireEvent.click(screen.getByRole('button', { name: 'F722 飞控 3V3' }));
    fireEvent.click(screen.getByRole('button', { name: 'ELRS 接收机 5V' }));
    const problem = screen.getAllByTestId('sim-wire').find(
      (wire) => wire.getAttribute('data-problem') === 'true',
    )!;
    expect(problem.parentElement).toHaveAttribute('opacity', '1');
    fireEvent.click(problem);
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(1);
    expect(screen.getByTestId('sim-wire').parentElement).toHaveAttribute('opacity', '0.12');

    fireEvent.click(screen.getByRole('button', { name: '撤销上一步' }));
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(2);
    expect(screen.getAllByTestId('sim-wire').find(
      (wire) => wire.getAttribute('data-problem') === 'true',
    )?.parentElement).toHaveAttribute('opacity', '1');
    expect(screen.getByRole('switch', { name: '只看错线' })).toBeChecked();
  });

  it('切换机型会替换画布并让旧检查结果失效，撤销可回到上一方案', () => {
    render(<WiringSimulator />);

    loadPreset('巡检四旋翼 650');
    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));
    expect(checkReport()).toBeInTheDocument();

    loadPreset('5 寸穿越机');
    expect(screen.queryByRole('dialog', { name: '接线检查结果' })).not.toBeInTheDocument();
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(36);

    fireEvent.click(screen.getByRole('button', { name: '撤销上一步' }));
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(43);
    expect(screen.getByTestId('part-gps')).toBeInTheDocument();
  });

  it('点击导线可删除，撤销后恢复', () => {
    render(<WiringSimulator />);

    loadPreset('教学四旋翼 F450');
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(37);

    fireEvent.click(screen.getAllByTestId('sim-wire')[0]);
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(36);
    expect(screen.getByRole('button', { name: '检查接线' })).toHaveTextContent('36 根线');

    fireEvent.click(screen.getByRole('button', { name: '撤销上一步' }));
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(37);
  });

  it('重复连接同一对焊盘不会新增导线', () => {
    render(<WiringSimulator />);

    loadPreset('教学四旋翼 F450');
    fireEvent.click(screen.getByRole('button', { name: 'F722 飞控 5V' }));
    fireEvent.click(screen.getByRole('button', { name: 'ELRS 接收机 5V' }));

    expect(screen.getAllByTestId('sim-wire')).toHaveLength(37);
    expect(screen.getByText('这两个焊盘已经连接过了')).toBeInTheDocument();
  });

  it('加载示例后已接电源的配件点亮指示灯', () => {
    render(<WiringSimulator />);

    loadPreset('教学四旋翼 F450');

    expect(screen.getAllByLabelText('已供电').length).toBeGreaterThan(0);
  });

  it('删除配件会同时移除相关导线，且删除按钮仍可用', () => {
    render(<WiringSimulator />);

    fireEvent.click(screen.getByRole('button', { name: 'F722 飞控 5V' }));
    fireEvent.click(screen.getByRole('button', { name: 'ELRS 接收机 5V' }));
    fireEvent.click(screen.getByRole('button', { name: '删除 F722 飞控' }));

    expect(screen.queryByTestId('part-fc')).not.toBeInTheDocument();
    expect(screen.queryAllByTestId('sim-wire')).toHaveLength(0);
  });

  it('只有焊盘互相连通、没有电源时不点亮供电指示', () => {
    render(<WiringSimulator />);

    fireEvent.click(screen.getByRole('button', { name: 'F722 飞控 5V' }));
    fireEvent.click(screen.getByRole('button', { name: 'ELRS 接收机 5V' }));

    expect(screen.queryAllByLabelText('已供电')).toHaveLength(0);
  });

  it('缺少必需焊盘时检查结果列出未连接项', () => {
    render(<WiringSimulator />);

    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));

    expect(screen.getByText(/个焊盘未连接/)).toBeInTheDocument();
  });

  it('把电源正极直接接到地会触发短路告警', () => {
    render(<WiringSimulator />);

    fireEvent.click(screen.getByRole('button', { name: 'F722 飞控 BAT' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'F722 飞控 GND' })[0]);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('电源短路');
    expect(alert).toHaveTextContent('请立即断电');
    expect(screen.getByTestId('sim-wire')).toHaveAttribute('data-problem', 'true');
  });

  it('撤销短路线后立即移除危险告警，不等待定时器', () => {
    render(<WiringSimulator />);

    fireEvent.click(screen.getByRole('button', { name: 'F722 飞控 BAT' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'F722 飞控 GND' })[0]);
    expect(screen.getByRole('alert')).toHaveTextContent('电源短路');

    fireEvent.click(screen.getByRole('button', { name: '撤销上一步' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryAllByTestId('sim-wire')).toHaveLength(0);
  });

  it('滚轮可以在画布上缩放', () => {
    render(<WiringSimulator />);

    const canvas = screen.getByTestId('part-fc').parentElement?.parentElement
      ?.parentElement as HTMLElement;
    fireEvent.wheel(canvas, { deltaY: -240 });

    expect(screen.getByText(/^\d+%$/)).not.toHaveTextContent('100%');
  });

  it('清空后可以撤销恢复', () => {
    render(<WiringSimulator />);

    loadPreset('巡检四旋翼 650');
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(43);

    fireEvent.click(screen.getByRole('button', { name: '清空画布' }));
    expect(screen.queryAllByTestId('sim-wire')).toHaveLength(0);
    expect(screen.getByRole('button', { name: '检查接线' })).toHaveTextContent('0 根线');

    fireEvent.click(screen.getByRole('button', { name: '撤销上一步' }));
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(43);
  });

  it('端口资源表列出接收机与 GPS 的 UART 占用', () => {
    render(<WiringSimulator />);

    loadPreset('教学四旋翼 F450');
    openMenuItem('端口资源');

    const region = screen.getByRole('dialog', { name: '飞控端口资源' });
    expect(within(region).getByText('UART1')).toBeInTheDocument();
    expect(within(region).getByText('UART2')).toBeInTheDocument();
    expect(within(region).getByText(/ELRS 接收机/)).toBeInTheDocument();
    expect(within(region).getByText(/通用 GPS/)).toBeInTheDocument();
  });

  it('答对只完成练习，未改线重查仍失败，删除错线后才真正通过', () => {
    render(<WiringSimulator />);
    loadPreset('教学四旋翼 F450');
    fireEvent.click(screen.getByTestId('pad-fc-bat'));
    fireEvent.click(screen.getByTestId('pad-fc-gnd'));
    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));
    fireEvent.click(screen.getByRole('button', { name: '学习与练习：电源正负极' }));
    fireEvent.click(screen.getByRole('button', { name: '先断电，再拆除短路线并核对极性' }));
    expect(screen.getByRole('status')).toHaveTextContent('回答正确。');
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(38);
    expect(checkReport()).toHaveTextContent('发现 2 项问题');

    fireEvent.click(screen.getByRole('button', { name: '重新检查' }));
    expect(checkReport()).toHaveTextContent('发现 2 项问题');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '先断电，再拆除短路线并核对极性' }));
    const badWire = screen.getAllByTestId('sim-wire').find((wire) => wire.hasAttribute('data-problem'))!;
    fireEvent.click(badWire);
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(37);
    expect(checkReport()).toHaveTextContent('接线已更改，请重新检查');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText('已通过所列检查')).not.toBeInTheDocument();
    expect(screen.getByText(/画布修改后的结果以重新检查为准/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重新检查' }));
    expect(checkReport()).toHaveTextContent('已通过所列检查');
    expect(screen.queryByText('接线已更改，请重新检查')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '学习与练习：电源正负极' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '撤销上一步' }));
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(38);
    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));
    expect(checkReport()).toHaveTextContent('发现 2 项问题');
  });

  it('切换问题或报告快照会清空练习反馈，返回画布不重置作品', () => {
    render(<WiringSimulator />);
    fireEvent.click(screen.getByTestId('pad-fc-3v3'));
    fireEvent.click(screen.getByTestId('pad-rx-5v'));
    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));
    fireEvent.click(screen.getByRole('button', { name: '学习与练习：电平与信号匹配' }));
    fireEvent.click(screen.getByRole('button', { name: 'TX 接 TX，RX 接 RX' }));
    expect(screen.getByRole('status')).toHaveTextContent('还不正确');
    fireEvent.click(screen.getByRole('button', { name: '查看全部问题' }));
    fireEvent.click(screen.getByRole('button', { name: '学习与练习：必需连接完整' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '按缺线清单补齐对应连接，再重新检查' }));
    expect(screen.getByRole('status')).toHaveTextContent('回答正确');
    fireEvent.click(screen.getByRole('button', { name: '重新检查' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: '学习与练习：必需连接完整' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '返回画布修改' }));
    expect(screen.queryByRole('dialog', { name: '接线检查结果' })).not.toBeInTheDocument();
    expect(screen.getAllByTestId('sim-wire')).toHaveLength(1);
    expect(screen.getByTestId('part-fc')).toBeInTheDocument();
    expect(screen.getByTestId('part-rx')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));
    expect(screen.getByRole('button', { name: '学习与练习：电平与信号匹配' })).toBeInTheDocument();
  });

  it('已通过的报告在修改后不再声称当前接线已通过', () => {
    render(<WiringSimulator />);
    loadPreset('教学四旋翼 F450');
    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));
    expect(checkReport()).toHaveTextContent('已通过所列检查');
    fireEvent.click(screen.getAllByTestId('sim-wire')[0]);
    expect(checkReport()).toHaveTextContent('上次检查结果（已过期）');
    expect(checkReport()).toHaveTextContent('当前接线尚未验证');
    expect(screen.queryByText('已通过所列检查')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新检查' }));
    // 删除的是电池正极线：既缺必需焊盘，也让 5V 网络失去电源来源
    expect(checkReport()).toHaveTextContent('发现 2 项问题');
    expect(checkReport()).toHaveTextContent('电源来源');
  });

  it('空画布问题归入准备并提供开始步骤', () => {
    render(<WiringSimulator />);
    fireEvent.click(screen.getByRole('button', { name: '清空画布' }));
    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));
    expect(checkReport()).toHaveTextContent('准备 / 缺线（1）');
    expect(checkReport()).toHaveTextContent('先从左侧添加配件，再连接焊盘。');
    fireEvent.click(screen.getByRole('button', { name: '学习与练习：画布内容' }));
    expect(checkReport()).toHaveTextContent('打开顶部「配件」');
    fireEvent.click(screen.getByRole('button', { name: '重新检查' }));
    expect(checkReport()).toHaveTextContent('发现 1 项问题');
    expect(screen.queryAllByTestId('sim-wire')).toHaveLength(0);
  });

  it('电源输出冲突归入危险而不是遗漏或放在普通错接', () => {
    render(<WiringSimulator />);
    fireEvent.click(screen.getByRole('button', { name: '添加 F722 飞控' }));
    fireEvent.click(screen.getByTestId('pad-fc-5v'));
    fireEvent.click(screen.getByTestId('pad-fc_1-5v'));
    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));
    const danger = within(checkReport()).getByText('危险（1）').parentElement!;
    expect(within(danger).getByRole('button', { name: '学习与练习：电源输出并联' })).toBeInTheDocument();
    expect(checkReport()).not.toHaveTextContent('错接');
  });

  it.each([320, 390])('按容器 %ipx 折叠配件库，工具栏包含检查按钮和完整菜单', (width) => {
    let resize: ResizeObserverCallback = () => undefined;
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { resize = callback; }
      observe = vi.fn();
      disconnect = disconnect;
    });
    const { unmount } = render(<WiringSimulator />);
    act(() => resize([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver));
    expect(window.innerWidth).toBeGreaterThan(width);
    expect(screen.queryByRole('complementary', { name: '配件库' })).not.toBeInTheDocument();
    const toolbar = screen.getByRole('group', { name: '接线工具栏' });
    expect(toolbar).toHaveClass('flex-wrap');
    expect(toolbar.parentElement).toHaveClass('isolate');
    expect(toolbar).not.toHaveClass('absolute');
    expect(within(toolbar).getByRole('button', { name: '检查接线' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '显示配件库' }));
    expect(screen.getByRole('complementary', { name: '配件库' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '隐藏配件库' }));
    const canvas = screen.getByTestId('part-fc').parentElement!.parentElement!.parentElement!;
    expect(canvas).toHaveStyle({ paddingLeft: '8px', paddingTop: '8px' });
    fireEvent.click(screen.getByRole('button', { name: '文件' }));
    expect(screen.getAllByRole('menuitem')).toHaveLength(8);
    expect(screen.getByRole('menu')).toHaveClass('right-3', 'overflow-y-auto');
    fireEvent.click(screen.getByRole('button', { name: '检查接线' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(checkReport()).toHaveClass('max-w-[calc(100%-24px)]', 'max-h-[calc(100%-64px)]');
    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('配件库默认响应容器变化而不是窗口宽度', () => {
    let resize: ResizeObserverCallback = () => undefined;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { resize = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
    });
    render(<WiringSimulator />);
    act(() => resize([{ contentRect: { width: 900 } } as ResizeObserverEntry], {} as ResizeObserver));
    expect(screen.getByRole('complementary', { name: '配件库' })).toBeInTheDocument();
    act(() => resize([{ contentRect: { width: 390 } } as ResizeObserverEntry], {} as ResizeObserver));
    expect(screen.queryByRole('complementary', { name: '配件库' })).not.toBeInTheDocument();
    act(() => resize([{ contentRect: { width: 900 } } as ResizeObserverEntry], {} as ResizeObserver));
    expect(screen.getByRole('complementary', { name: '配件库' })).toBeInTheDocument();
  });

  it('工具栏位于画布外后，拖动坐标仍计入画布边界、内边距与缩放', () => {
    vi.stubGlobal('PointerEvent', MouseEvent);
    render(<WiringSimulator />);
    fireEvent.click(screen.getByRole('button', { name: '隐藏配件库' }));
    fireEvent.click(screen.getByRole('button', { name: '缩小画布' }));
    const part = screen.getByTestId('part-fc');
    const plane = part.parentElement!;
    const canvas = plane.parentElement!.parentElement!;
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 180 } as DOMRect);
    const board = part.querySelector('.cursor-grab')!;
    fireEvent.pointerDown(board, { clientX: 558, clientY: 341 });
    fireEvent.pointerMove(plane, { clientX: 603, clientY: 386 });
    fireEvent.pointerUp(plane);
    expect(part).toHaveStyle({ left: '550px', top: '220px' });
  });

  it('电源负载浮层显示 5V 电流与航电续航', () => {
    render(<WiringSimulator />);

    loadPreset('巡检四旋翼 650');
    openMenuItem('电源负载');

    const region = screen.getByRole('dialog', { name: '电池负载计算' });
    // 电池端与 5V 轨折算后都约为 0.64A
    expect(within(region).getAllByText('0.64 A').length).toBeGreaterThanOrEqual(2);
    expect(within(region).getByText('98 min')).toBeInTheDocument();
    expect(within(region).getByText('安全范围', { exact: false })).toBeInTheDocument();
  });
});
