import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchKnowledgeLinks, type KnowledgeLinks } from '../../api/knowledge';
import { useAppStore } from '../../store/useAppStore';
import type { KnowledgeNode } from '../../types';
import { InfoDrawer } from './InfoDrawer';

vi.mock('../../api/knowledge', () => ({
  fetchKnowledgeLinks: vi.fn(),
}));

// 抽屉同时渲染随堂练习，这里只关心排查链，练习题直接给空列表
vi.mock('../../api/quiz', () => ({
  fetchNodeQuizzes: vi.fn().mockResolvedValue([]),
  submitQuizAttempt: vi.fn(),
}));

vi.mock('../../api/user', () => ({
  fetchUser: vi.fn().mockResolvedValue(null),
}));

const node = (id: string, title: string): KnowledgeNode => ({
  id,
  title,
  category: 'PROTOCOL',
  difficulty: 2,
  content: `${title}的讲解正文。`,
});

const links = (overrides: Partial<KnowledgeLinks> = {}): KnowledgeLinks => ({
  nodeId: 'sym_1',
  roles: ['SYMPTOM'],
  symptoms: [],
  causes: [
    {
      nodeId: 'cause_1',
      title: '原因：TX/RX 未交叉',
      category: 'PROTOCOL',
      difficulty: 2,
      hops: 1,
    },
  ],
  actions: [
    {
      nodeId: 'act_1',
      title: '处置：对调 TX/RX',
      category: 'PROTOCOL',
      difficulty: 2,
      hops: 2,
    },
  ],
  ...overrides,
});

beforeEach(() => {
  vi.mocked(fetchKnowledgeLinks).mockReset().mockResolvedValue(links());
  useAppStore.setState({
    userId: 'u_test',
    knowledgeSource: 'api',
    knowledgeNodes: [
      node('sym_1', '现象：串口能打开但收不到数据'),
      node('cause_1', '原因：TX/RX 未交叉'),
      node('act_1', '处置：对调 TX/RX'),
    ],
    activePartId: 'sym_1',
  });
});

describe('知识点抽屉的故障排查链', () => {
  it('按现象 / 原因 / 处置分组展示，并标注当前角色', async () => {
    render(<InfoDrawer />);

    await waitFor(() => expect(fetchKnowledgeLinks).toHaveBeenCalledWith('sym_1'));

    expect(await screen.findByText('故障排查链')).toBeInTheDocument();
    expect(screen.getByText('当前：现象')).toBeInTheDocument();
    expect(screen.getByText('原因：TX/RX 未交叉')).toBeInTheDocument();
    expect(screen.getByText('处置：对调 TX/RX')).toBeInTheDocument();
    // 两跳关系额外打「间接」标记，学员能区分直接原因与推导出的处置
    expect(screen.getByText('间接')).toBeInTheDocument();
  });

  it('点击相邻节点会切换当前知识点并重新拉取排查链', async () => {
    render(<InfoDrawer />);

    fireEvent.click(await screen.findByText('原因：TX/RX 未交叉'));

    expect(useAppStore.getState().activePartId).toBe('cause_1');
    await waitFor(() => expect(fetchKnowledgeLinks).toHaveBeenCalledWith('cause_1'));
  });

  it('没有排查关系时不渲染该区块', async () => {
    vi.mocked(fetchKnowledgeLinks).mockResolvedValue({
      nodeId: 'sym_1',
      roles: [],
      symptoms: [],
      causes: [],
      actions: [],
    });

    render(<InfoDrawer />);

    await waitFor(() => expect(fetchKnowledgeLinks).toHaveBeenCalled());
    expect(screen.queryByText('故障排查链')).not.toBeInTheDocument();
  });

  it('接口失败时静默隐藏，不影响讲解正文', async () => {
    vi.mocked(fetchKnowledgeLinks).mockRejectedValue(new Error('boom'));

    render(<InfoDrawer />);

    await waitFor(() => expect(fetchKnowledgeLinks).toHaveBeenCalled());
    expect(await screen.findByText('现象：串口能打开但收不到数据的讲解正文。')).toBeInTheDocument();
    expect(screen.queryByText('故障排查链')).not.toBeInTheDocument();
  });
});
