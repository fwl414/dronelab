import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchArenas,
  fetchShowcasePosts,
  toggleShowcaseLike,
  voteArena,
  type ArenaMatch,
  type ShowcasePost,
} from '../api/showcase';
import { useAppStore } from '../store/useAppStore';
import Showcase from './Showcase';

vi.mock('../api/showcase', () => ({
  SHOWCASE_CATEGORIES: [
    { value: 'GENERAL', label: '综合方案' },
    { value: 'HARDWARE', label: '硬件动力' },
  ],
  SHOWCASE_CATEGORY_LABELS: { GENERAL: '综合方案', HARDWARE: '硬件动力' },
  fetchShowcasePosts: vi.fn(),
  fetchArenas: vi.fn(),
  createShowcasePost: vi.fn(),
  toggleShowcaseLike: vi.fn(),
  voteArena: vi.fn(),
}));

const post = (overrides: Partial<ShowcasePost> = {}): ShowcasePost => ({
  id: 'sp_1',
  authorId: 'u_official',
  authorName: 'DFSILS 教研组',
  title: '室内巡检机配置',
  summary: '无 GPS 环境下用光流与激光定高。',
  content: '第一段：整机 650mm 轴距。\n\n第二段：参数上限压到 1 m/s。',
  category: 'HARDWARE',
  tags: ['巡检', 'PX4'],
  likeCount: 2,
  liked: false,
  createdAt: '2026-11-17T08:00:00Z',
  ...overrides,
});

const arena = (overrides: Partial<ArenaMatch> = {}): ArenaMatch => ({
  id: 'ar_1',
  title: '动力方案对比',
  description: '6S 还是 4S？',
  category: 'HARDWARE',
  optionATitle: '6S 5000mAh',
  optionADetail: '电流低、温升小',
  optionBTitle: '4S 8000mAh',
  optionBDetail: '容量大、采购方便',
  voteA: 3,
  voteB: 1,
  votedSide: null,
  status: 'OPEN',
  createdAt: '2026-11-17T08:00:00Z',
  ...overrides,
});

beforeEach(() => {
  useAppStore.setState({ userId: 'u_test' });
  vi.mocked(fetchShowcasePosts).mockReset().mockResolvedValue([post()]);
  vi.mocked(fetchArenas).mockReset().mockResolvedValue([arena()]);
  vi.mocked(toggleShowcaseLike).mockReset();
  vi.mocked(voteArena).mockReset();
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <Showcase />
    </MemoryRouter>,
  );

describe('方案广场', () => {
  it('加载方案列表并默认展示第一条详情', async () => {
    renderPage();

    expect((await screen.findAllByText('室内巡检机配置')).length).toBeGreaterThan(0);
    expect(screen.getByText('第一段：整机 650mm 轴距。')).toBeInTheDocument();
    expect(screen.getByText('第二段：参数上限压到 1 m/s。')).toBeInTheDocument();
    expect(fetchShowcasePosts).toHaveBeenCalledWith({ category: undefined, limit: 50 });
  });

  it('切换分类时按分类重新请求', async () => {
    renderPage();
    await screen.findAllByText('室内巡检机配置');

    fireEvent.click(screen.getByRole('button', { name: '硬件动力' }));

    await waitFor(() =>
      expect(fetchShowcasePosts).toHaveBeenLastCalledWith({ category: 'HARDWARE', limit: 50 }),
    );
  });

  it('点赞后更新计数', async () => {
    vi.mocked(toggleShowcaseLike).mockResolvedValueOnce({
      postId: 'sp_1',
      liked: true,
      likeCount: 3,
    });

    renderPage();
    await screen.findAllByText('室内巡检机配置');

    fireEvent.click(screen.getByRole('button', { name: '点赞方案' }));

    await waitFor(() => expect(toggleShowcaseLike).toHaveBeenCalledWith('sp_1'));
    expect(await screen.findByRole('button', { name: '取消点赞' })).toHaveTextContent('3');
  });

  it('对决页投票后展示已投状态与新票数', async () => {
    vi.mocked(voteArena).mockResolvedValueOnce({
      matchId: 'ar_1',
      side: 'A',
      voteA: 4,
      voteB: 1,
    });

    renderPage();
    await screen.findAllByText('室内巡检机配置');
    fireEvent.click(screen.getByRole('button', { name: '方案对决' }));

    const voteButton = await screen.findByRole('button', { name: '投票给 6S 5000mAh' });
    fireEvent.click(voteButton);

    await waitFor(() => expect(voteArena).toHaveBeenCalledWith('ar_1', 'A'));
    expect(await screen.findByText('你投了这一侧')).toBeInTheDocument();
    expect(screen.getByText('投票已记录')).toBeInTheDocument();
  });
});
