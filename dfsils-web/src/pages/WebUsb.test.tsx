import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { connectSerialDevice, isWebSerialSupported } from '../api/serial';
import { fetchUser } from '../api/user';
import {
  connectRealDevice,
  fetchWebusb,
  isWebusbSupported,
  validateWebusb,
  type WebusbLab,
  type WebusbValidateResult,
} from '../api/webusb';
import { useAppStore } from '../store/useAppStore';
import WebUsb from './WebUsb';

vi.mock('../api/webusb', () => ({
  fetchWebusb: vi.fn(),
  validateWebusb: vi.fn(),
  isWebusbSupported: vi.fn(() => false),
  connectRealDevice: vi.fn(),
}));
vi.mock('../api/serial', () => ({
  isWebSerialSupported: vi.fn(() => false),
  connectSerialDevice: vi.fn(),
}));
vi.mock('../api/user', () => ({ fetchUser: vi.fn() }));

const STEP_IDS = ['request', 'open', 'configure', 'claim', 'handshake', 'telemetry'];
const PREFLIGHT_IDS = ['props_removed', 'usb_direct', 'power_stable', 'firmware_match'];

const lab = (overrides: Partial<WebusbLab> = {}): WebusbLab => ({
  steps: [
    {
      id: 'request',
      title: '请求设备',
      detail: '在用户点击的回调里调用 requestDevice，浏览器会弹出设备选择框。',
      snippet: 'navigator.usb.requestDevice({ filters })',
    },
    {
      id: 'open',
      title: '打开设备',
      detail: '拿到 USBDevice 后先 open，失败通常意味着驱动被系统串口占用。',
      snippet: 'await device.open()',
    },
    {
      id: 'configure',
      title: '选择配置',
      detail: '飞控一般只有一个配置，选中后接口才会出现在 configuration 里。',
      snippet: 'await device.selectConfiguration(1)',
    },
    {
      id: 'claim',
      title: '声明接口',
      detail: '声明要通信的接口；被地面站占用时 claimInterface 会直接报错。',
      snippet: 'await device.claimInterface(0)',
    },
    {
      id: 'handshake',
      title: '读取心跳',
      detail: '从 IN 端点读一帧数据，收到非空字节才说明链路真正打通。',
      snippet: 'await device.transferIn(endpoint, 64)',
    },
    {
      id: 'telemetry',
      title: '解析遥测',
      detail: '按飞控协议解析电压、姿态、模式与卫星数，再决定是否允许解锁。',
      snippet: 'parse(heartbeat / telemetry frame)',
    },
  ],
  preflight: [
    {
      id: 'props_removed',
      label: '拆除桨叶',
      detail: '桌面连接与参数读取阶段必须拆桨，避免误解锁伤人。',
    },
    {
      id: 'usb_direct',
      label: 'USB 数据线直连',
      detail: '使用数据线直连飞控，避开劣质 Hub 与仅充电线。',
    },
    {
      id: 'power_stable',
      label: '供电与电池正常',
      detail: '确认电池电压在安全范围，USB 供电不足以驱动舵机。',
    },
    {
      id: 'firmware_match',
      label: '固件与地面站版本匹配',
      detail: '协议版本不一致时会出现心跳超时或参数读取失败。',
    },
  ],
  telemetry: [
    { label: '电池电压', value: '12.4', unit: 'V' },
    { label: '机体姿态', value: '0.3', unit: '°' },
    { label: '可见卫星', value: '12', unit: '颗' },
    { label: '飞行模式', value: 'STABILIZE', unit: '' },
    { label: '心跳频率', value: '1', unit: 'Hz' },
  ],
  notes: [
    'WebUSB 需要 HTTPS 或 localhost，并且 requestDevice 必须由用户手势触发。',
    '页面里的模拟设备只用于练习连接顺序，不会向真实飞控发送任何指令。',
  ],
  passLine: 85,
  xpPerDrill: 35,
  solved: false,
  bestScore: 0,
  attempts: 0,
  ...overrides,
});

const passedResult = (
  overrides: Partial<WebusbValidateResult> = {},
): WebusbValidateResult => ({
  score: 100,
  passed: true,
  firstPass: true,
  xpAwarded: 35,
  bestScore: 100,
  attempts: 1,
  mode: 'simulated',
  deviceLabel: null,
  heartbeat: true,
  missingSteps: [],
  outOfOrder: [],
  missingPreflight: [],
  invalidSteps: [],
  invalidPreflight: [],
  suggestions: ['连接流程与安全预检全部完成，可以继续读取遥测并做参数备份。'],
  feedback: '模拟设备连接流程通过，得分 100 分。',
  ...overrides,
});

const failedResult = (
  overrides: Partial<WebusbValidateResult> = {},
): WebusbValidateResult => ({
  ...passedResult(),
  score: 55,
  passed: false,
  firstPass: false,
  xpAwarded: 0,
  bestScore: 55,
  mode: 'simulated',
  heartbeat: false,
  missingSteps: ['open', 'configure', 'claim', 'handshake', 'telemetry'],
  outOfOrder: [],
  missingPreflight: ['power_stable', 'firmware_match'],
  suggestions: [
    '还缺少连接步骤：打开设备、选择配置、声明接口、读取心跳、解析遥测。按步骤列表从上到下依次执行。',
    '安全预检未完成：供电与电池正常、固件与地面站版本匹配。',
  ],
  feedback: '连接流程未通过，得分 55 分：没有收到非空心跳帧。',
  ...overrides,
});

beforeEach(() => {
  useAppStore.setState({ userId: 'u_test', xp: 0, playerLevel: 1 });
  vi.mocked(fetchWebusb).mockReset().mockResolvedValue(lab());
  vi.mocked(validateWebusb).mockReset();
  vi.mocked(isWebusbSupported).mockReset().mockReturnValue(false);
  vi.mocked(connectRealDevice).mockReset();
  vi.mocked(isWebSerialSupported).mockReset().mockReturnValue(false);
  vi.mocked(connectSerialDevice).mockReset();
  vi.mocked(fetchUser).mockReset().mockResolvedValue({
    id: 'u_test',
    username: 'learner_test',
    xp: 35,
    level: 1,
  });
});

const renderPage = () => render(<WebUsb />);

/** 等待流程配置渲染完成，避免在全量测试时抢跑 */
const awaitLoaded = async () => {
  await screen.findByRole('button', { name: '执行步骤：请求设备' });
};

const clickAllSteps = () => {
  STEP_IDS.forEach((_, index) => {
    const labels = [
      '请求设备',
      '打开设备',
      '选择配置',
      '声明接口',
      '读取心跳',
      '解析遥测',
    ];
    fireEvent.click(screen.getByRole('button', { name: `执行步骤：${labels[index]}` }));
  });
};

const checkAllPreflight = () => {
  fireEvent.click(screen.getByLabelText(/拆除桨叶/));
  fireEvent.click(screen.getByLabelText(/USB 数据线直连/));
  fireEvent.click(screen.getByLabelText(/供电与电池正常/));
  fireEvent.click(screen.getByLabelText(/固件与地面站版本匹配/));
};

describe('WebUSB 连接台', () => {
  it('加载连接流程、安全预检与模拟遥测', async () => {
    renderPage();

    await waitFor(() => expect(fetchWebusb).toHaveBeenCalledWith('u_test'));
    await awaitLoaded();

    expect(
      await screen.findByRole('heading', { name: 'WebUSB 连接台' }),
    ).toBeInTheDocument();
    expect(screen.getByText('已执行 0/6')).toBeInTheDocument();
    expect(screen.getByText('已确认 0/4')).toBeInTheDocument();
    expect(screen.getByText('请求设备')).toBeInTheDocument();
    expect(screen.getByText('解析遥测')).toBeInTheDocument();
    expect(screen.getByText('拆除桨叶')).toBeInTheDocument();
    expect(screen.getByText('电池电压')).toBeInTheDocument();
    expect(screen.getByText('STABILIZE')).toBeInTheDocument();
    expect(screen.getByText('模拟设备（练习模式）')).toBeInTheDocument();
    expect(screen.getByText(/教学用模拟遥测/)).toBeInTheDocument();
    // 未提交前不展示判卷结果
    expect(screen.queryByText(/连接演练通过/)).not.toBeInTheDocument();
  });

  it('按序执行六步、勾选预检并读取心跳，提交后展示达标与奖励', async () => {
    vi.mocked(validateWebusb).mockResolvedValueOnce(passedResult());

    renderPage();
    await waitFor(() => expect(fetchWebusb).toHaveBeenCalled());
    await awaitLoaded();

    clickAllSteps();
    expect(screen.getByText('已执行 6/6')).toBeInTheDocument();

    checkAllPreflight();
    expect(screen.getByText('已确认 4/4')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '模拟读取心跳帧' }));
    expect(screen.getByText('已收到非空心跳帧')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '提交连接演练' }));

    await waitFor(() =>
      expect(validateWebusb).toHaveBeenCalledWith({
        mode: 'simulated',
        steps: STEP_IDS,
        preflight: PREFLIGHT_IDS,
        heartbeat: true,
        deviceLabel: null,
        userId: 'u_test',
      }),
    );

    expect(await screen.findByText('连接演练通过 · 100 / 100 分')).toBeInTheDocument();
    expect(screen.getByText('+35 XP（首次达标，已写入黑匣子）')).toBeInTheDocument();
    expect(screen.getByText(/连接流程与安全预检全部完成/)).toBeInTheDocument();
    await waitFor(() => expect(fetchUser).toHaveBeenCalledWith('u_test'));
  });

  it('未通过时列出待修正项与建议，且不发奖励', async () => {
    vi.mocked(validateWebusb).mockResolvedValueOnce(failedResult());

    renderPage();
    await waitFor(() => expect(fetchWebusb).toHaveBeenCalled());
    await awaitLoaded();
    fireEvent.click(screen.getByRole('button', { name: '提交连接演练' }));

    expect(await screen.findByText('连接演练未通过 · 55 / 100 分')).toBeInTheDocument();
    expect(screen.getByText('待修正项')).toBeInTheDocument();
    expect(screen.getByText('缺少步骤：')).toBeInTheDocument();
    expect(
      screen.getByText('打开设备、选择配置、声明接口、读取心跳、解析遥测'),
    ).toBeInTheDocument();
    expect(screen.getByText('未完成预检：')).toBeInTheDocument();
    expect(screen.getByText('供电与电池正常、固件与地面站版本匹配')).toBeInTheDocument();
    expect(screen.getByText(/还缺少连接步骤：/)).toBeInTheDocument();
    expect(screen.queryByText(/\+35 XP（首次达标/)).not.toBeInTheDocument();
    await waitFor(() => expect(fetchUser).not.toHaveBeenCalled());
  });

  it('支持撤销上一步与重置流程', async () => {
    renderPage();
    await waitFor(() => expect(fetchWebusb).toHaveBeenCalled());
    await awaitLoaded();

    fireEvent.click(screen.getByRole('button', { name: '执行步骤：请求设备' }));
    fireEvent.click(screen.getByRole('button', { name: '执行步骤：打开设备' }));
    expect(screen.getByText('已执行 2/6')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '撤销上一步' }));
    expect(screen.getByText('已执行 1/6')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '模拟读取心跳帧' }));
    fireEvent.click(screen.getByRole('button', { name: '重置流程' }));
    expect(screen.getByText('已执行 0/6')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '撤销上一步' })).toBeDisabled();
    expect(screen.queryByText('已收到非空心跳帧')).not.toBeInTheDocument();
  });

  it('真实模式：浏览器不支持时禁用握手并提示', async () => {
    renderPage();
    await waitFor(() => expect(fetchWebusb).toHaveBeenCalled());
    await awaitLoaded();

    fireEvent.click(screen.getByRole('button', { name: '真实 WebUSB' }));

    expect(screen.getByText('真实设备握手（可选）')).toBeInTheDocument();
    expect(
      screen.getByText('当前浏览器未提供 navigator.usb，可改用 Web Serial 兜底或模拟设备演练。'),
    ).toBeInTheDocument();
    const connectButton = screen.getByRole('button', { name: '选择设备并握手' });
    expect(connectButton).toBeDisabled();
    fireEvent.click(connectButton);
    expect(connectRealDevice).not.toHaveBeenCalled();
  });

  it('真实模式：握手成功后自动完成步骤并按真实模式提交', async () => {
    vi.mocked(isWebusbSupported).mockReturnValue(true);
    vi.mocked(connectRealDevice).mockResolvedValueOnce({
      label: 'PX4 FMU',
      heartbeat: true,
      message: '已连接 PX4 FMU，并读到非空心跳帧。',
    });
    vi.mocked(validateWebusb).mockResolvedValueOnce(
      passedResult({ mode: 'webusb', deviceLabel: 'PX4 FMU' }),
    );

    renderPage();
    await waitFor(() => expect(fetchWebusb).toHaveBeenCalled());
    await awaitLoaded();

    fireEvent.click(screen.getByRole('button', { name: '真实 WebUSB' }));
    fireEvent.click(screen.getByRole('button', { name: '选择设备并握手' }));

    expect(await screen.findByText('已连接 PX4 FMU，并读到非空心跳帧。')).toBeInTheDocument();
    expect(screen.getByText('已执行 6/6')).toBeInTheDocument();
    expect(screen.getByText('已收到非空心跳帧')).toBeInTheDocument();
    expect(screen.getByText('设备：PX4 FMU')).toBeInTheDocument();

    checkAllPreflight();
    fireEvent.click(screen.getByRole('button', { name: '提交连接演练' }));

    await waitFor(() =>
      expect(validateWebusb).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'webusb',
          deviceLabel: 'PX4 FMU',
          heartbeat: true,
          steps: STEP_IDS,
        }),
      ),
    );
    expect(await screen.findByText('连接演练通过 · 100 / 100 分')).toBeInTheDocument();
  });

  it('Web Serial 兜底：不支持时禁用串口读取并提示', async () => {
    renderPage();
    await waitFor(() => expect(fetchWebusb).toHaveBeenCalled());
    await awaitLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Web Serial 兜底' }));

    expect(screen.getByText('Web Serial 兜底连接（可选）')).toBeInTheDocument();
    expect(
      screen.getByText(
        '当前浏览器未提供 navigator.serial，请改用 Chrome / Edge 并通过 HTTPS 或 localhost 访问。',
      ),
    ).toBeInTheDocument();
    const connectButton = screen.getByRole('button', { name: '选择串口并读心跳' });
    expect(connectButton).toBeDisabled();
    fireEvent.click(connectButton);
    expect(connectSerialDevice).not.toHaveBeenCalled();
  });

  it('Web Serial 兜底：读到心跳后自动完成步骤并按串口模式提交', async () => {
    vi.mocked(isWebSerialSupported).mockReturnValue(true);
    vi.mocked(connectSerialDevice).mockResolvedValueOnce({
      label: '串口设备（VID 0x26AC / PID 0x0011）',
      heartbeat: true,
      bytesRead: 42,
      message: '已连接 串口设备（VID 0x26AC / PID 0x0011），并在 115200 波特率下读到 MAVLink 心跳。',
    });
    vi.mocked(validateWebusb).mockResolvedValueOnce(
      passedResult({ mode: 'webserial', deviceLabel: '串口设备（VID 0x26AC / PID 0x0011）' }),
    );

    renderPage();
    await waitFor(() => expect(fetchWebusb).toHaveBeenCalled());
    await awaitLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Web Serial 兜底' }));
    fireEvent.click(screen.getByRole('button', { name: '选择串口并读心跳' }));

    expect(
      await screen.findByText(
        '已连接 串口设备（VID 0x26AC / PID 0x0011），并在 115200 波特率下读到 MAVLink 心跳。',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('已执行 6/6')).toBeInTheDocument();
    expect(screen.getByText('已收到非空心跳帧')).toBeInTheDocument();
    expect(
      screen.getByText('设备：串口设备（VID 0x26AC / PID 0x0011）'),
    ).toBeInTheDocument();

    checkAllPreflight();
    fireEvent.click(screen.getByRole('button', { name: '提交连接演练' }));

    await waitFor(() =>
      expect(validateWebusb).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'webserial',
          heartbeat: true,
          steps: STEP_IDS,
        }),
      ),
    );
    expect(await screen.findByText('连接演练通过 · 100 / 100 分')).toBeInTheDocument();
    expect(screen.getByText('Web Serial')).toBeInTheDocument();
  });

  it('配置加载失败时给出后端提示', async () => {
    vi.mocked(fetchWebusb).mockRejectedValueOnce(new Error('boom'));

    renderPage();

    expect(
      await screen.findByText('WebUSB 连接配置加载失败，请确认后端已启动。'),
    ).toBeInTheDocument();
  });
});
