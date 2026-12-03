import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockKnowledge } from '../../data/mockKnowledge';
import { useAppStore } from '../../store/useAppStore';
import WiringLearningPanel from './WiringLearningPanel';

const item = (id: string) => ({ id, label: id, pass: false, detail: '本次检查发现的接线问题' });

beforeEach(() => {
  useAppStore.setState({ knowledgeNodes: mockKnowledge, activePartId: null });
});

afterEach(() => {
  useAppStore.setState({ knowledgeNodes: mockKnowledge, activePartId: null });
  vi.restoreAllMocks();
});

describe('接线本地学习', () => {
  it.each([
    ['short', 0],
    ['signal', 1],
    ['fanout', 2],
    ['motor', 0],
    ['led', 1],
    ['video', 2],
    ['required', 0],
    ['source', 1],
    ['power', 0],
  ] as const)('%s 有确定的练习、错误解释与重试，不把答对当作修复', (id, answer) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const previous = useAppStore.getState();
    render(<WiringLearningPanel item={item(id)} stale={false} />);

    expect(screen.getByText('本地练习，不计入云端成绩')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: id })).toHaveFocus();
    const options = within(screen.getByRole('group')).getAllByRole('button');
    expect(options).toHaveLength(3);
    fireEvent.click(options[(answer + 1) % 3]);
    const feedback = screen.getByRole('status');
    expect(feedback).toHaveTextContent('还不正确，请再试一次。');
    expect(feedback.querySelector('p')!.textContent!.length).toBeGreaterThan(20);
    fireEvent.click(screen.getByRole('button', { name: '再试一次' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    options.forEach((option) => expect(option).toHaveAttribute('aria-pressed', 'false'));

    fireEvent.click(options[answer]);
    expect(screen.getByRole('status')).toHaveTextContent('回答正确。');
    expect(screen.getByRole('status')).toHaveTextContent('练习作答不会修复接线');
    expect(screen.queryByText('已通过所列检查')).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(useAppStore.getState().xp).toBe(previous.xp);
    expect(useAppStore.getState().progressNodes).toBe(previous.progressNodes);
  });

  it.each([
    ['short', 'hardware/battery/lipo', 'battery_lipo_01'],
    ['signal', 'hardware/lab550/wiring', 'serial_01'],
    ['fanout', 'hardware/lab550/wiring', 'serial_01'],
    ['motor', 'hardware/esc/protocol', 'esc_01'],
    ['required', 'hardware/lab550/wiring', 'labwiring_01'],
    ['power', 'hardware/lab550/wiring', 'labwiring_01'],
  ])('%s 按 canonical nodeKey 优先打开后端真实 ID', (id, nodeKey, fallbackId) => {
    const actual = mockKnowledge.find((node) => node.nodeKey === nodeKey)!;
    const backendId = '86ec5bc0-ef7a-44e3-9c58-0eb663fb231e';
    useAppStore.setState({
      knowledgeNodes: [
        { ...mockKnowledge.find((node) => node.id === fallbackId)!, nodeKey: undefined },
        { ...actual, id: backendId },
      ],
    });
    const route = window.location.href;
    render(<WiringLearningPanel item={item(id)} stale={false} />);
    fireEvent.click(screen.getByRole('button', { name: '阅读相关知识' }));
    expect(useAppStore.getState().activePartId).toBe(backendId);
    expect(window.location.href).toBe(route);
  });

  it.each([
    ['signal', 'serial_01'],
    ['source', 'pm_01'],
    ['video', 'vtx_01'],
    ['motor', 'esc_01'],
    ['required', 'labwiring_01'],
  ])('%s 缺少后端节点时仅使用真实存在的本地节点', (id, fallbackId) => {
    useAppStore.setState({ knowledgeNodes: [] });
    render(<WiringLearningPanel item={item(id)} stale={false} />);
    fireEvent.click(screen.getByRole('button', { name: '阅读相关知识' }));
    expect(mockKnowledge.some((node) => node.id === fallbackId)).toBe(true);
    expect(useAppStore.getState().activePartId).toBe(fallbackId);
  });

  it('没有合适的 LED 方向知识时禁用链接，不按相似标题猜测', () => {
    useAppStore.setState({ knowledgeNodes: [{ id: 'unverified', title: 'LED', category: 'HARDWARE', content: '其他内容' }] });
    render(<WiringLearningPanel item={item('led')} stale={true} />);
    expect(screen.getByRole('button', { name: '阅读相关知识' })).toBeDisabled();
    expect(screen.getByText('暂无匹配的知识节点，请先参考上方原理。')).toBeInTheDocument();
    expect(screen.getByText(/画布修改后的结果以重新检查为准/)).toBeInTheDocument();
    expect(useAppStore.getState().activePartId).toBeNull();
  });

  it('空画布提供可执行的开始步骤而不是虚构测验', () => {
    render(<WiringLearningPanel item={item('empty')} stale={false} />);
    expect(screen.getByText(/打开顶部「配件」，添加飞控和接收机/)).toBeInTheDocument();
    expect(screen.getByText(/完整接线示例/)).toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '阅读相关知识' })).toBeEnabled();
  });
});
