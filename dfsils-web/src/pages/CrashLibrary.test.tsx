import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createCrashRecord,
  fetchCrashRecords,
  type CrashRecord,
} from '../api/showcase';
import { useAppStore } from '../store/useAppStore';
import CrashLibrary from './CrashLibrary';

vi.mock('../api/showcase', () => ({
  CRASH_CAUSES: [
    { value: 'POWER', label: '动力电池' },
    { value: 'ATTITUDE', label: '姿态控制' },
  ],
  CRASH_CAUSE_LABELS: { POWER: '动力电池', ATTITUDE: '姿态控制' },
  DAMAGE_LEVELS: [
    { value: 1, label: '轻微', hint: '可现场修复' },
    { value: 2, label: '中度', hint: '需要更换零件' },
    { value: 3, label: '严重', hint: '机体结构受损' },
    { value: 4, label: '报废', hint: '整机不可修复' },
  ],
  DAMAGE_LABELS: { 1: '轻微', 2: '中度', 3: '严重', 4: '报废' },
  fetchCrashRecords: vi.fn(),
  createCrashRecord: vi.fn(),
}));

const record = (overrides: Partial<CrashRecord> = {}): CrashRecord => ({
  id: 'crash_1',
  authorId: 'u_official',
  authorName: 'DFSILS 教研组',
  title: '起飞 8 秒横滚失控，机臂断裂',
  aircraft: 'F450 训练机',
  causeTag: 'ATTITUDE',
  damageLevel: 3,
  lossAmount: 860,
  description: '换桨后未检查电机转向，起飞后横滚角迅速增大。',
  lesson: '换桨后必须做电机顺序与转向检查。',
  logName: '2026-10-18_f450_roll.jsonl',
  logRef: null,
  createdAt: '2026-10-18T08:00:00Z',
  ...overrides,
});

beforeEach(() => {
  useAppStore.setState({ userId: 'u_test' });
  vi.mocked(fetchCrashRecords).mockReset().mockResolvedValue([record()]);
  vi.mocked(createCrashRecord).mockReset();
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <CrashLibrary />
    </MemoryRouter>,
  );

describe('事故复盘库', () => {
  it('展示统计、列表与详情，并提供复盘与成果入口', async () => {
    renderPage();

    expect((await screen.findAllByText('起飞 8 秒横滚失控，机臂断裂')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('¥860').length).toBeGreaterThan(0);
    expect(screen.getAllByText('姿态控制').length).toBeGreaterThan(0);
    expect(screen.getByText(/换桨后必须做电机顺序与转向检查/)).toBeInTheDocument();
    expect(screen.getByText('2026-10-18_f450_roll.jsonl')).toBeInTheDocument();
    expect(screen.getByText('打开飞行复盘')).toBeInTheDocument();
    expect(screen.getByText('查看学习成果')).toBeInTheDocument();
  });

  it('按原因筛选时带上 causeTag 重新请求', async () => {
    renderPage();
    await screen.findAllByText('起飞 8 秒横滚失控，机臂断裂');

    fireEvent.click(screen.getByRole('button', { name: '动力电池' }));

    await waitFor(() =>
      expect(fetchCrashRecords).toHaveBeenLastCalledWith({
        causeTag: 'POWER',
        damageLevel: undefined,
        limit: 50,
      }),
    );
  });

  it('发布事故记录时提交规范化后的字段', async () => {
    vi.mocked(createCrashRecord).mockResolvedValueOnce(
      record({ id: 'crash_2', title: '电池掉压迫降' }),
    );

    renderPage();
    await screen.findAllByText('起飞 8 秒横滚失控，机臂断裂');

    fireEvent.click(screen.getByRole('button', { name: '记录一次事故' }));
    fireEvent.change(screen.getByLabelText(/标题/), { target: { value: '电池掉压迫降' } });
    fireEvent.change(screen.getByLabelText(/^机型/), { target: { value: '650mm 巡检机' } });
    fireEvent.change(screen.getByLabelText(/过程描述/), {
      target: { value: '满油爬升时单体电压快速下降，触发低压保护。' },
    });
    fireEvent.change(screen.getByLabelText(/损失金额/), { target: { value: '180' } });
    fireEvent.click(screen.getByRole('button', { name: '发布记录' }));

    await waitFor(() =>
      expect(createCrashRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          title: '电池掉压迫降',
          aircraft: '650mm 巡检机',
          causeTag: 'POWER',
          damageLevel: 2,
          lossAmount: 180,
        }),
      ),
    );
    expect(await screen.findByText(/事故记录已发布/)).toBeInTheDocument();
  });
});
