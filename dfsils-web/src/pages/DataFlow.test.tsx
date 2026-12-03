import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openSitlStream } from '../api/sitl';
import AircraftFlowView from '../components/dataflow/AircraftFlowView';
import { useAppStore } from '../store/useAppStore';
import DataFlow from './DataFlow';

vi.mock('../api/sitl', () => ({ openSitlStream: vi.fn(() => () => undefined) }));
// 孪生/回放接口在单测里不发起真实网络请求
vi.mock('../api/twin', () => ({
  openTwinStream: vi.fn(() => () => undefined),
  fetchTwinLogs: vi.fn(async () => ({ dir: '', active: null, files: [] })),
  fetchTwinLog: vi.fn(async () => {
    throw new Error('单测不加载真实日志');
  }),
}));
// jsdom 没有 WebGL：Canvas 渲染空节点，保留画布外的标题与链路图例交互
vi.mock('@react-three/fiber', () => ({ Canvas: () => null }));
vi.mock('@react-three/drei', () => ({
  ContactShadows: () => null,
  Html: () => null,
  OrbitControls: () => null,
  RoundedBox: () => null,
}));

const renderFlow = () =>
  render(
    <MemoryRouter initialEntries={['/dataflow']}>
      <Routes>
        <Route path="/dataflow" element={<DataFlow />} />
        <Route path="/knowledge" element={<div>知识库页</div>} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.mocked(openSitlStream).mockReset().mockImplementation(() => () => undefined);
  useAppStore.setState({ activePartId: null, backendOnline: null });
});

describe('数据流可视化', () => {
  it('渲染信号拓扑节点与模拟数据提示', () => {
    renderFlow();

    expect(screen.getByRole('heading', { name: /数据流可视化/ })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /信号流向与 MAVLink 消息拓扑/ })).toBeInTheDocument();
    expect(screen.getByText('模拟数据 · 未连接真实遥测')).toBeInTheDocument();
    // 拓扑上每个节点都可点选查看消息
    expect(screen.getByRole('button', { name: /查看飞控 PX4的消息/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /查看地面站 QGC的消息/ })).toBeInTheDocument();
  });

  it('默认展示飞控说明，点击其他节点后切换为对应消息', () => {
    renderFlow();

    expect(
      screen.getByText('运行 EKF2 状态估计与姿态/位置控制器，把控制量混控后输出给电调。'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /查看地面站 QGC的消息/ }));

    expect(
      screen.getByText('编辑航点、修改参数、查看实时状态。所有指令以 MAVLink 消息下发。'),
    ).toBeInTheDocument();
    expect(screen.getByText('COMMAND_LONG')).toBeInTheDocument();
  });

  it('选中节点后可跳到对应知识点', () => {
    renderFlow();

    fireEvent.click(screen.getByRole('button', { name: /查看电调 ESC的消息/ }));
    fireEvent.click(screen.getByRole('button', { name: /查看知识点/ }));

    expect(useAppStore.getState().activePartId).toBe('esc_01');
    expect(screen.getByText('知识库页')).toBeInTheDocument();
  });

  it('暂停后按钮切换为继续，重置可恢复播放', () => {
    renderFlow();

    fireEvent.click(screen.getByRole('button', { name: /暂停/ }));
    expect(screen.getByRole('button', { name: /继续/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /重置/ }));
    expect(screen.getByRole('button', { name: /暂停/ })).toBeInTheDocument();
  });

  it('3D 标签可整体隐藏，按钮状态跟着切换', () => {
    renderFlow();

    const toggle = screen.getByRole('button', { name: '隐藏 3D 标签' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(toggle);
    const off = screen.getByRole('button', { name: '显示 3D 标签' });
    expect(off).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(off);
    expect(screen.getByRole('button', { name: '隐藏 3D 标签' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('展示三类模拟曲线与消息流', () => {
    renderFlow();

    expect(screen.getByText('姿态角 Roll / Pitch')).toBeInTheDocument();
    expect(screen.getByText('电池电压')).toBeInTheDocument();
    expect(screen.getByText('链路质量')).toBeInTheDocument();
    expect(screen.getByText('Roll')).toBeInTheDocument();
    expect(screen.getByText('Pitch')).toBeInTheDocument();
    expect(screen.getByText('消息流')).toBeInTheDocument();
    expect(screen.getByText('HEARTBEAT')).toBeInTheDocument();
  });

  it('点击消息流中的消息会切换拓扑节点', () => {
    renderFlow();

    fireEvent.click(screen.getByRole('button', { name: /点击GPS_RAW_INT消息/ }));

    expect(
      screen.getByText('提供经纬度、星数与航向；安装朝向错误会导致航向 180° 偏差。'),
    ).toBeInTheDocument();
  });

  it('机体数据流的链路图例可点击并联动拓扑节点', () => {
    renderFlow();

    expect(screen.getByRole('heading', { name: '机体数据流' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /聚焦电池/ }));

    expect(
      screen.getByText('分压后接入飞控 ADC，BATTERY_STATUS 是低电量保护的判断依据。'),
    ).toBeInTheDocument();
  });

  it('遥测低于阈值时机体链路提示告警并减速', () => {
    const onSelect = vi.fn();
    render(
      <AircraftFlowView
        selectedId="fc"
        onSelect={onSelect}
        telemetry={{ voltage: 21.5, link: 55 }}
      />,
    );

    expect(screen.getByText(/21\.5 V/)).toBeInTheDocument();
    expect(screen.getByText(/55%/)).toBeInTheDocument();
    expect(screen.getByText(/电源 \/ 链路告警 · 报文减速/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /定位电源 \/ 链路告警链路/ }));
    expect(onSelect).toHaveBeenCalledWith('power');
  });

  it('遥测正常时不出现机体链路告警', () => {
    render(
      <AircraftFlowView
        selectedId="fc"
        onSelect={() => undefined}
        telemetry={{ voltage: 24.2, link: 92 }}
      />,
    );

    expect(screen.queryByText(/报文减速/)).not.toBeInTheDocument();
  });

  it('机体视图支持切换自动旋转', () => {
    render(<AircraftFlowView selectedId="fc" onSelect={() => undefined} />);

    const toggle = screen.getByRole('button', { name: '自动旋转机体视图' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
  });

  it('后端离线时禁用实时遥测与实时孪生入口', () => {
    useAppStore.setState({ backendOnline: false });
    renderFlow();

    expect(screen.getByRole('button', { name: '实时遥测' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '接入实时孪生数据流' })).toBeDisabled();
  });

  it('实时遥测告警可点击定位到对应机体链路', () => {
    vi.mocked(openSitlStream).mockImplementation((handlers) => {
      handlers.onState?.('open');
      handlers.onSnapshot?.({
        ts: 0,
        mode: 'live',
        source: 'test',
        flight: null,
        attitude: null,
        position: null,
        gps: null,
        velocity: null,
        battery: { voltage: 13.2, current: 10, remaining: 20 },
        link: {
          packets: 100,
          frames: 100,
          rate: 10,
          dropped: 0,
          crcErrors: 0,
          lastPacketAgeMs: 100,
        },
        events: [],
      });
      return () => undefined;
    });

    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: '实时遥测' }));

    expect(screen.getByText('电池电压低于告警线')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /定位电池电压低于告警线对应的机体链路/ }),
    );

    expect(
      screen.getByText('分压后接入飞控 ADC，BATTERY_STATUS 是低电量保护的判断依据。'),
    ).toBeInTheDocument();
  });

  it('选中与曲线相关的节点时高亮对应曲线', () => {
    renderFlow();

    fireEvent.click(screen.getByRole('button', { name: /查看电源模块的消息/ }));

    // 电源节点只影响电压曲线，因此只出现一次关联标记
    expect(screen.getAllByText('关联当前节点')).toHaveLength(1);
    expect(
      screen.getByText('分压后接入飞控 ADC，BATTERY_STATUS 是低电量保护的判断依据。'),
    ).toBeInTheDocument();
  });

  it('切换到实时遥测后读取 SITL 流并显示连接状态', () => {
    vi.mocked(openSitlStream).mockImplementation((handlers) => {
      handlers.onState?.('open');
      return () => undefined;
    });

    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: '实时遥测' }));

    expect(openSitlStream).toHaveBeenCalled();
    expect(screen.getByText(/已连接/)).toBeInTheDocument();
    // 实时模式不再展示模拟标识
    expect(screen.queryByText('模拟数据 · 未连接真实遥测')).not.toBeInTheDocument();
  });
});
