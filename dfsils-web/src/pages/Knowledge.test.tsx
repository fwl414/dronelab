import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchKnowledgeChains, type KnowledgeChain } from '../api/knowledge';
import { useAppStore } from '../store/useAppStore';
import type { KnowledgeNode } from '../types';
import Knowledge from './Knowledge';

vi.mock('../api/knowledge', () => ({
  fetchKnowledgeChains: vi.fn(),
  searchKnowledge: vi.fn(),
}));

const node = (id: string, title: string): KnowledgeNode => ({
  id,
  title,
  category: 'PROTOCOL',
  difficulty: 2,
  content: `${title}的讲解正文。`,
});

const chains = (): KnowledgeChain[] => [
  {
    id: 'chain_sym_1',
    symptom: {
      id: 'sym_1',
      title: '现象：串口能打开但收不到数据',
      category: 'PROTOCOL',
      difficulty: 2,
    },
    causes: [
      {
        id: 'cause_1',
        title: '原因：TX/RX 未交叉',
        category: 'PROTOCOL',
        difficulty: 2,
        actions: [
          {
            id: 'act_1',
            title: '处置：对调 TX/RX',
            category: 'PROTOCOL',
            difficulty: 2,
          },
        ],
      },
    ],
  },
];

beforeEach(() => {
  vi.mocked(fetchKnowledgeChains).mockReset().mockResolvedValue(chains());
  useAppStore.setState({
    knowledgeSource: 'api',
    knowledgeNodes: [
      node('sym_1', '现象：串口能打开但收不到数据'),
      node('cause_1', '原因：TX/RX 未交叉'),
    ],
    activePartId: null,
  });
});

describe('知识库', () => {
  it('默认展示知识点，切到排查链后按现象 → 原因 → 处置 展示', async () => {
    render(<Knowledge />);

    expect(screen.getByText('现象：串口能打开但收不到数据')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /排查链/ }));

    await waitFor(() => expect(fetchKnowledgeChains).toHaveBeenCalled());
    expect(await screen.findByText(/共 1 条排查链/)).toBeInTheDocument();
    expect(screen.getByText('原因：TX/RX 未交叉')).toBeInTheDocument();
    expect(screen.getByText('处置：对调 TX/RX')).toBeInTheDocument();
  });

  it('点击链路节点会打开对应知识点', async () => {
    render(<Knowledge />);

    fireEvent.click(screen.getByRole('button', { name: /排查链/ }));
    fireEvent.click(await screen.findByText('原因：TX/RX 未交叉'));

    expect(useAppStore.getState().activePartId).toBe('cause_1');
  });

  it('排查链接口失败时提示，仍可切回知识点', async () => {
    vi.mocked(fetchKnowledgeChains).mockRejectedValue(new Error('boom'));

    render(<Knowledge />);
    fireEvent.click(screen.getByRole('button', { name: /排查链/ }));

    expect(
      await screen.findByText('排查链加载失败，请确认后端已启动。'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /知识点/ }));
    expect(screen.getByText('现象：串口能打开但收不到数据')).toBeInTheDocument();
  });
});
