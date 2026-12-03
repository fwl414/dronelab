import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FlightEvent } from '../../lib/flightEvents';
import type { TwinFlightSummary, TwinReplay } from '../../lib/twinReplay';
import type { VibrationAnalysis } from '../../lib/vibration';
import FlightDiagnostics from './FlightDiagnostics';

function replay(source = 'main.jsonl'): TwinReplay {
  return {
    schema: 'aeromind.replay/1',
    source,
    vehicle: 'high',
    durationS: 20,
    maxAltitudeM: 12,
    maxSpeedMs: 4,
    frames: [
      { t: 0, p: [0, 0, -2], q: [1, 0, 0, 0], m: [0.5, 0.5, 0.5, 0.5] },
      { t: 20, p: [20, 0, -12], q: [1, 0, 0, 0], m: [0.5, 0.5, 0.5, 0.5] },
    ],
  };
}

function summary(patch: Partial<TwinFlightSummary> = {}): TwinFlightSummary {
  return {
    frames: 200,
    durationS: 20,
    maxAltitudeM: 12,
    maxSpeedMs: 4,
    avgThrottle: 0.52,
    hoverRatio: 0.3,
    saturationS: 0,
    maxTiltDeg: 15,
    attitudeBreachS: 0,
    usedAh: 3,
    peakCurrentA: 42,
    minVoltageV: 23.4,
    alerts: [],
    ...patch,
  };
}

const VIBRATION: VibrationAnalysis = {
  sampleHz: 20,
  peakDps: 86,
  rmsDps: 31,
  dominantHz: 4,
  freqs: [0.5, 1, 1.5, 2],
  magnitudes: [0.1, 0.2, 0.4, 1],
};

const EVENTS: FlightEvent[] = [
  { t: 1.2, kind: 'takeoff', title: '起飞离地', detail: '高度 0.6 m', level: 'info' },
  { t: 8.4, kind: 'voltage', title: '电压偏低', detail: '22.1 V', level: 'warn' },
];

describe('深度诊断面板', () => {
  it('展示体检结论、振动主频与事件流', () => {
    const onJump = vi.fn();
    render(
      <FlightDiagnostics
        replay={replay()}
        review={summary()}
        vibration={VIBRATION}
        events={EVENTS}
        compare={null}
        onJump={onJump}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole('region', { name: '飞行深度诊断' })).toBeInTheDocument();
    expect(screen.getByText('体检清单')).toBeInTheDocument();
    expect(screen.getByText('电机饱和')).toBeInTheDocument();
    expect(screen.getByText('振动频谱')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: '振动频谱：主频 4.0 Hz' }),
    ).toBeInTheDocument();
    expect(screen.getByText('事件流')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '跳到 8.4 秒：电压偏低' }));
    expect(onJump).toHaveBeenCalledWith(8.4);
  });

  it('有对比日志时给出参数 diff，没有时提示去选择', () => {
    const { rerender } = render(
      <FlightDiagnostics
        replay={replay()}
        review={summary()}
        vibration={VIBRATION}
        events={EVENTS}
        compare={null}
        onJump={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(
      screen.getByText('在回放面板选择一份对比日志，即可逐项比较两段飞行参数。'),
    ).toBeInTheDocument();

    rerender(
      <FlightDiagnostics
        replay={replay()}
        review={summary()}
        vibration={VIBRATION}
        events={EVENTS}
        compare={{ replay: replay('compare.jsonl'), review: summary({ durationS: 24.5 }) }}
        onJump={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText('参数 diff')).toBeInTheDocument();
    expect(screen.getByText('24.5')).toBeInTheDocument();
    expect(screen.getByText('+4.5')).toBeInTheDocument();
  });

  it('关闭按钮回传关闭事件', () => {
    const onClose = vi.fn();
    render(
      <FlightDiagnostics
        replay={replay()}
        review={summary()}
        vibration={null}
        events={[]}
        compare={null}
        onJump={vi.fn()}
        onClose={onClose}
      />,
    );
    expect(screen.getByText('日志帧数不足，暂不能做频谱。')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '收起深度诊断面板' }));
    expect(onClose).toHaveBeenCalled();
  });
});
