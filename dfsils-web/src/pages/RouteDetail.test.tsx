import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import type { KnowledgeNode } from '../types';
import { useAppStore } from '../store/useAppStore';
import RouteDetail from './RouteDetail';

const nodes: KnowledgeNode[] = [
  {
    id: 'hardware/motor/brushless',
    title: '无刷电机',
    category: 'HARDWARE',
    difficulty: 3,
    content: '电调把直流逆变成三相交流电。',
  },
  {
    id: 'hardware/flight-controller/cuav-pixhawk',
    title: '飞控（CUAV / Pixhawk）',
    category: 'HARDWARE',
    difficulty: 1,
    content: '飞控是整机的大脑。',
  },
  {
    id: 'protocol/gps/rtk',
    title: 'GPS / RTK 天线',
    category: 'PROTOCOL',
    difficulty: 2,
    content: 'RTK 通过基站差分提升精度。',
  },
];

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/route/:routeId" element={<RouteDetail />} />
        <Route path="/" element={<div>星图首页</div>} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  useAppStore.setState({
    knowledgeNodes: nodes,
    knowledgeSource: 'api',
    activePartId: null,
    // 默认没有进度数据：关卡全部可进入，保持与后端不可用时的降级行为一致
    progressNodes: [],
  });
});

describe('关卡导航', () => {
  it('按分类列出真实关卡，并按难度升序排列', () => {
    renderAt('/route/hardware');

    expect(screen.getAllByText('硬件装配路线')).toHaveLength(2);
    expect(screen.getByText(/2 个关卡/)).toBeInTheDocument();
    expect(screen.getByText(/内容已同步/)).toBeInTheDocument();

    const titles = screen.getAllByRole('button').map((button) => button.textContent ?? '');
    expect(titles[0]).toContain('飞控（CUAV / Pixhawk）');
    expect(titles[1]).toContain('无刷电机');
  });

  it('采集页与排查节点不计入学习关卡', () => {
    useAppStore.setState({
      knowledgeNodes: [
        ...nodes,
        {
          id: 'kn_p_abc',
          nodeKey: 'abc123',
          title: 'See Also',
          category: 'HARDWARE',
          difficulty: 1,
          content: '采集页正文',
        },
        {
          id: 'cause_demo',
          title: '原因：示例',
          category: 'HARDWARE',
          difficulty: 1,
          content: '排查节点正文',
        },
      ],
    });

    renderAt('/route/hardware');

    expect(screen.getByText(/2 个关卡/)).toBeInTheDocument();
    expect(screen.queryByText('See Also')).not.toBeInTheDocument();
    expect(screen.getByText(/另有 1 个排查节点/)).toBeInTheDocument();
  });

  it('点击关卡把知识点交给详情抽屉', () => {
    renderAt('/route/hardware');

    fireEvent.click(screen.getByRole('button', { name: /无刷电机/ }));

    expect(useAppStore.getState().activePartId).toBe('hardware/motor/brushless');
  });

  it('分类下没有知识点时展示空态，而不是编造关卡', () => {
    renderAt('/route/software');

    expect(screen.getByText('该路线暂无已发布知识点')).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('未知路线展示提示并能回到星图', () => {
    renderAt('/route/unknown');

    expect(screen.getByText('没有找到这条路线')).toBeInTheDocument();
    fireEvent.click(screen.getByText('返回星图'));

    expect(screen.getByText('星图首页')).toBeInTheDocument();
  });

  it('按后端进度展示通关与锁定状态，锁定关卡不可进入', () => {
    useAppStore.setState({
      progressNodes: [
        {
          nodeId: 'hardware/flight-controller/cuav-pixhawk',
          title: '飞控（CUAV / Pixhawk）',
          category: 'HARDWARE',
          difficulty: 1,
          unlocked: true,
          completed: true,
          quizTotal: 3,
          quizCorrect: 3,
          weak: false,
        },
        {
          nodeId: 'hardware/motor/brushless',
          title: '无刷电机',
          category: 'HARDWARE',
          difficulty: 3,
          unlocked: false,
          completed: false,
          quizTotal: 3,
          quizCorrect: 0,
          weak: false,
        },
      ],
    });
    renderAt('/route/hardware');

    expect(screen.getByText('已通关')).toBeInTheDocument();
    expect(screen.getByText(/已通关 1\/2/)).toBeInTheDocument();
    expect(screen.getByText('未解锁')).toBeInTheDocument();

    const lockedButton = screen.getByRole('button', { name: /无刷电机/ });
    expect(lockedButton).toBeDisabled();
    fireEvent.click(lockedButton);
    expect(useAppStore.getState().activePartId).toBeNull();
  });

  it('无题节点标为阅读章节，且不阻塞后续关卡', () => {
    useAppStore.setState({
      progressNodes: [
        {
          nodeId: 'hardware/flight-controller/cuav-pixhawk',
          title: '飞控（CUAV / Pixhawk）',
          category: 'HARDWARE',
          difficulty: 1,
          unlocked: true,
          completed: false,
          quizTotal: 0,
          quizCorrect: 0,
          weak: false,
        },
        {
          nodeId: 'hardware/motor/brushless',
          title: '无刷电机',
          category: 'HARDWARE',
          difficulty: 3,
          unlocked: true,
          completed: false,
          quizTotal: 2,
          quizCorrect: 0,
          weak: false,
        },
      ],
    });
    renderAt('/route/hardware');

    expect(screen.getByText('阅读章节')).toBeInTheDocument();
    // 通关统计只算练习关卡，阅读章节单独计数
    expect(screen.getByText(/已通关 0\/1 个练习关卡/)).toBeInTheDocument();
    expect(screen.getByText(/1 个阅读章节/)).toBeInTheDocument();
    // 阅读节点没有锁住下一关
    expect(screen.getByRole('button', { name: /无刷电机/ })).not.toBeDisabled();
  });
});
