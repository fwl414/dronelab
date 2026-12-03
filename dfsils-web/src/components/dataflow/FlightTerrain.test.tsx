import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchTwinLog, fetchTwinLogs } from '../../api/twin';
import type { TwinReplay } from '../../lib/twinReplay';
import FlightTerrain from './FlightTerrain';

vi.mock('../../api/twin', () => ({
  fetchTwinLogs: vi.fn(),
  fetchTwinLog: vi.fn(),
}));

// Canvas 里的三维对象在 jsdom 中没有 WebGL 上下文，只验证 Canvas 之外的统计面板
vi.mock('@react-three/fiber', () => ({
  Canvas: () => null,
  useFrame: () => undefined,
}));

vi.mock('@react-three/drei', () => ({
  Line: () => null,
  OrbitControls: () => null,
}));

const LOG = {
  name: 'twin_log_10_terrain_20261106-221639.jsonl',
  frames: 6,
  hz: 1,
  durationS: 5,
};

function makeReplay(): TwinReplay {
  return {
    schema: 'aeromind.replay/1',
    source: 'terrain_test.jsonl',
    vehicle: 'high',
    durationS: 5,
    maxAltitudeM: 10,
    maxSpeedMs: 2,
    frames: Array.from({ length: 6 }, (_, index) => ({
      t: index,
      p: [index * 2, 0, -10] as [number, number, number],
      q: [1, 0, 0, 0] as [number, number, number, number],
      m: [0.5132, 0.5132, 0.5132, 0.5132] as [number, number, number, number],
    })),
  };
}

beforeEach(() => {
  vi.mocked(fetchTwinLogs).mockReset().mockResolvedValue({
    dir: '',
    active: null,
    files: [LOG],
  });
  vi.mocked(fetchTwinLog).mockReset().mockResolvedValue(makeReplay());
});

describe('三维地形与航线简报', () => {
  it('载入日志后展示航迹采样、峰值速度、高度与时长', async () => {
    render(<FlightTerrain />);

    expect(await screen.findByText('航迹采样')).toBeInTheDocument();
    expect(screen.getByText('6 点')).toBeInTheDocument();
    expect(screen.getByText('峰值水平速度')).toBeInTheDocument();
    expect(screen.getByText('2.0 m/s')).toBeInTheDocument();
    expect(screen.getByText('最大高度')).toBeInTheDocument();
    expect(screen.getByText('10.0 m')).toBeInTheDocument();
    expect(screen.getByText('日志时长')).toBeInTheDocument();
    expect(screen.getByText('5 s')).toBeInTheDocument();
    expect(fetchTwinLog).toHaveBeenCalledWith(LOG.name);
  });

  it('没有日志时降级为提示，不请求单份日志', async () => {
    vi.mocked(fetchTwinLogs).mockResolvedValueOnce({ dir: '', active: null, files: [] });
    render(<FlightTerrain />);

    expect(
      await screen.findByText('后端未启动，或日志目录里没有可复用的架次'),
    ).toBeInTheDocument();
    expect(fetchTwinLog).not.toHaveBeenCalled();
  });
});
