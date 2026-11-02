import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AIRCRAFT_PARTS, PART_CATEGORIES, countParts } from '../data/aircraftParts';
import { useAppStore } from '../store/useAppStore';
import PartsLibrary from './PartsLibrary';

// jsdom 没有 WebGL：Canvas 渲染空节点，装配台逻辑仍按真实状态走
vi.mock('@react-three/fiber', () => ({ Canvas: () => null }));
vi.mock('@react-three/drei', () => ({
  ContactShadows: () => null,
  OrbitControls: () => null,
  RoundedBox: () => null,
}));

beforeEach(() => {
  useAppStore.setState({ activePartId: null, installedPartIds: [] });
});

const findCard = (name: string): HTMLElement => {
  const card = screen.getByText(name).closest<HTMLElement>('[role="button"]');
  if (!card) throw new Error(`未找到配件卡片：${name}`);
  return card;
};

describe('配件库', () => {
  it('按分类分组展示全部装机部件', () => {
    render(<PartsLibrary />);

    expect(screen.getByText('配件库')).toBeInTheDocument();
    AIRCRAFT_PARTS.forEach((part) => {
      expect(screen.getByText(part.name)).toBeInTheDocument();
    });
    PART_CATEGORIES.forEach((category) => {
      expect(screen.getAllByText(new RegExp(category.label)).length).toBeGreaterThan(0);
    });
  });

  it('切换分类后只保留该分类部件', () => {
    render(<PartsLibrary />);

    fireEvent.click(screen.getByRole('button', { name: `动力系统 ${countParts('propulsion')}` }));

    expect(screen.getByText('无刷电机')).toBeInTheDocument();
    expect(screen.queryByText('飞控')).not.toBeInTheDocument();
    expect(screen.queryByText('动力电池')).not.toBeInTheDocument();
  });

  it('点击配件卡片打开对应知识点抽屉', () => {
    render(<PartsLibrary />);

    fireEvent.click(screen.getByText('无刷电机'));

    expect(useAppStore.getState().activePartId).toBe('motor_01');
  });

  it('点击「安装」把部件装到装配台，再点「移除」可以拆下', () => {
    render(<PartsLibrary />);
    const card = findCard('机架与机臂');

    fireEvent.click(within(card).getByRole('button', { name: '安装' }));
    expect(useAppStore.getState().installedPartIds).toEqual(['frame_01']);
    expect(screen.getByText('已安装')).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: '移除' }));
    expect(useAppStore.getState().installedPartIds).toEqual([]);
  });

  it('把卡片拖到装配台松手即安装', () => {
    render(<PartsLibrary />);
    const stage = screen.getByText('装配台').closest('aside');
    if (!stage) throw new Error('未找到装配台');

    fireEvent.drop(stage, {
      dataTransfer: { getData: () => 'motor_01', dropEffect: 'copy' },
    });

    expect(useAppStore.getState().installedPartIds).toEqual(['motor_01']);
    expect(screen.getByText('已安装 · 无刷电机')).toBeInTheDocument();
  });
});
