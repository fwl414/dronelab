import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import FlightHud from './FlightHud';

const BASE = {
  roll: 12,
  pitch: -4,
  yaw: 0,
  altitudeM: 12.3,
  speedMs: 4.5,
  verticalMs: 1.2,
};

describe('飞行 HUD', () => {
  it('按当前位姿渲染姿态仪、罗盘、高度带与速度条读数', () => {
    render(<FlightHud {...BASE} />);

    expect(
      screen.getByRole('img', { name: '飞行 HUD：姿态仪、罗盘、高度带与速度条' }),
    ).toBeInTheDocument();
    // 航向 0° 补足三位，罗盘带中心是正北
    expect(screen.getByText('000°')).toBeInTheDocument();
    expect(screen.getByText('N')).toBeInTheDocument();
    // 高度与水平速度各有一处主读数
    expect(screen.getByText('12.3')).toBeInTheDocument();
    expect(screen.getByText('4.5')).toBeInTheDocument();
    expect(screen.getByText('R 12° P -4°')).toBeInTheDocument();
    expect(screen.getByText('VS +1.2')).toBeInTheDocument();
  });

  it('负航向归一化到 0–360 度', () => {
    render(<FlightHud {...BASE} yaw={-30} />);
    expect(screen.getByText('330°')).toBeInTheDocument();
  });

  it('负值高度夹到 0，下降速度保留负号', () => {
    render(<FlightHud {...BASE} altitudeM={-2} verticalMs={-1.25} />);
    expect(screen.getByText('0.0')).toBeInTheDocument();
    expect(screen.getByText('VS -1.3')).toBeInTheDocument();
  });
});
