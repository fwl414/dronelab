import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockKnowledge } from '../data/mockKnowledge';
import { useAppStore } from '../store/useAppStore';
import Tutorials, { TutorialDetail } from './Tutorials';

const renderIndex = () =>
  render(
    <MemoryRouter initialEntries={['/tutorials']}>
      <Routes>
        <Route path="/tutorials" element={<Tutorials />} />
      </Routes>
    </MemoryRouter>,
  );

const renderDetail = (id: string) =>
  render(
    <MemoryRouter initialEntries={[`/tutorials/${id}`]}>
      <Routes>
        <Route path="/tutorials/:tutorialId" element={<TutorialDetail />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  useAppStore.setState({
    mentorOpen: false,
    mentorPrefill: null,
    activePartId: null,
    knowledgeNodes: mockKnowledge,
  });
});

describe('教程中心', () => {
  it('列出三篇教程并链接到各自详情页', () => {
    renderIndex();

    expect(screen.getByRole('heading', { name: /教程中心/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /QGroundControl 地面站/ })).toHaveAttribute(
      'href',
      '/tutorials/qgc',
    );
    expect(screen.getByRole('link', { name: /PX4 飞控固件/ })).toHaveAttribute(
      'href',
      '/tutorials/px4',
    );
    expect(screen.getByRole('link', { name: /ROS 与 PX4 联调/ })).toHaveAttribute(
      'href',
      '/tutorials/ros',
    );
    // 每篇教程都标注了已入库的知识节点
    expect(screen.getByText(/每篇教程对应一个已发布知识节点/)).toBeInTheDocument();
  });
});

describe('教程详情', () => {
  it('展示主准备项、小节、代码与上一课 / 下一课', () => {
    renderDetail('px4');

    expect(screen.getByRole('heading', { name: 'PX4 飞控固件' })).toBeInTheDocument();
    expect(screen.getByText(/熟悉 Git 与命令行/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /架构总览/ })).toBeInTheDocument();
    expect(screen.getByText(/git clone https:\/\/github.com\/PX4\/PX4-Autopilot.git --recursive/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /上一课：QGroundControl 地面站/ })).toHaveAttribute(
      'href',
      '/tutorials/qgc',
    );
    expect(screen.getByRole('link', { name: /下一课：ROS 与 PX4 联调/ })).toHaveAttribute(
      'href',
      '/tutorials/ros',
    );
    expect(screen.getByText('tutorial/px4')).toBeInTheDocument();
  });

  it('点击“问 AI 导师”打开悬浮窗并带入整篇教程的问题', () => {
    renderDetail('qgc');

    fireEvent.click(screen.getByRole('button', { name: /问 AI 导师/ }));

    const state = useAppStore.getState();
    expect(state.mentorOpen).toBe(true);
    expect(state.mentorPrefill).toContain('QGroundControl 地面站');
    expect(state.mentorPrefill).toContain('最容易出错');
  });

  it('每个小节可以单独问导师，问题里包含章节名', () => {
    renderDetail('ros');

    fireEvent.click(screen.getByRole('button', { name: '问导师：Offboard 控制流程' }));

    const state = useAppStore.getState();
    expect(state.mentorOpen).toBe(true);
    expect(state.mentorPrefill).toContain('ROS 与 PX4 联调');
    expect(state.mentorPrefill).toContain('Offboard 控制流程');
  });

  it('学完教程可以直接进入对应关卡的练习', () => {
    useAppStore.setState({
      activePartId: null,
      knowledgeNodes: [
        { id: 'ekf_01', title: '状态估计 EKF2', category: 'CODE', difficulty: 3, content: '' },
      ],
    });

    renderDetail('px4');
    fireEvent.click(screen.getByRole('button', { name: /状态估计 EKF2/ }));

    expect(useAppStore.getState().activePartId).toBe('ekf_01');
  });

  it('未知教程给出回退入口', () => {
    renderDetail('unknown');

    expect(screen.getByText('没有找到这篇教程。')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '返回教程中心' })).toHaveAttribute(
      'href',
      '/tutorials',
    );
  });
});
