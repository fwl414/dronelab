import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Mentor from '../../pages/Mentor';
import { useAppStore } from '../../store/useAppStore';
import { FloatingMentor } from './FloatingMentor';

// 悬浮窗只负责容器行为，正文内容用轻量替身，避免额外请求
vi.mock('../../pages/Mentor', () => ({ default: vi.fn() }));

// jsdom 未实现 PointerEvent，用 MouseEvent 代替以携带 clientX / clientY
if (typeof window.PointerEvent === 'undefined') {
  Object.defineProperty(window, 'PointerEvent', { writable: true, value: MouseEvent });
}

const LAYOUT_KEY = 'dfsils.mentorPanel.v1';

beforeEach(() => {
  vi.mocked(Mentor).mockReset().mockImplementation(() => <div>导师内容</div>);
  window.localStorage.clear();
  useAppStore.setState({ mentorOpen: true, mentorPrefill: null });
});

describe('AI 导师悬浮窗', () => {
  it('打开时渲染面板，关闭后从页面移除', () => {
    render(<FloatingMentor />);

    const dialog = screen.getByRole('dialog', { name: 'AI 导师' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText('导师内容')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '关闭 AI 导师' }));

    expect(useAppStore.getState().mentorOpen).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('最小化后收起面板，展开按钮可恢复且内容保持挂载', () => {
    render(<FloatingMentor />);
    const dialog = screen.getByRole('dialog', { name: 'AI 导师' });

    fireEvent.click(screen.getByRole('button', { name: '最小化 AI 导师' }));

    expect(dialog).toHaveClass('hidden');
    expect(dialog).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('button', { name: '展开 AI 导师' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '展开 AI 导师' }));

    expect(dialog).not.toHaveClass('hidden');
    expect(dialog).not.toHaveAttribute('aria-hidden');
    expect(screen.queryByRole('button', { name: '展开 AI 导师' })).not.toBeInTheDocument();
    expect(screen.getByText('导师内容')).toBeInTheDocument();
  });

  it('最小化时收到教程带入的问题会自动展开面板', () => {
    render(<FloatingMentor />);
    const dialog = screen.getByRole('dialog', { name: 'AI 导师' });

    fireEvent.click(screen.getByRole('button', { name: '最小化 AI 导师' }));
    expect(dialog).toHaveClass('hidden');

    act(() => {
      useAppStore.getState().openMentorWithQuestion('教程问题');
    });

    expect(dialog).not.toHaveClass('hidden');
    expect(screen.queryByRole('button', { name: '展开 AI 导师' })).not.toBeInTheDocument();
  });

  it('恢复上次保存的尺寸与位置', () => {
    window.localStorage.setItem(
      LAYOUT_KEY,
      JSON.stringify({ width: 500, height: 600, x: 100, y: 120 }),
    );

    render(<FloatingMentor />);

    const dialog = screen.getByRole('dialog', { name: 'AI 导师' });
    expect(dialog).toHaveStyle({ width: '500px', height: '600px' });
    expect(dialog.style.transform).toBe('translate3d(100px, 120px, 0)');
  });

  it('拖动标题栏可移动面板并落盘位置', () => {
    render(<FloatingMentor />);
    const dialog = screen.getByRole('dialog', { name: 'AI 导师' });
    const titleBar = screen.getByText('AI 导师').closest('div') as HTMLElement;

    fireEvent.pointerDown(titleBar, { clientX: 600, clientY: 300, button: 0 });

    // 拖动期间关闭毛玻璃并改用不透明底色，避免背景每帧重算而闪烁
    expect(dialog).toHaveClass('bg-panel');
    expect(dialog).not.toHaveClass('backdrop-blur');

    fireEvent.pointerMove(window, { clientX: 500, clientY: 250 });
    fireEvent.pointerUp(window);

    expect(dialog.style.transform).toBe('translate3d(480px, 154px, 0)');
    expect(dialog).toHaveClass('backdrop-blur');
    expect(JSON.parse(window.localStorage.getItem(LAYOUT_KEY) as string)).toMatchObject({
      x: 480,
      y: 154,
    });
  });

  it('右下角手柄可自由缩放面板，且不小于最小尺寸', () => {
    render(<FloatingMentor />);
    const dialog = screen.getByRole('dialog', { name: 'AI 导师' });
    const handle = screen.getByRole('separator', { name: '调整窗口大小' });

    fireEvent.pointerDown(handle, { clientX: 900, clientY: 700, button: 0 });
    fireEvent.pointerMove(window, { clientX: 950, clientY: 760 });
    fireEvent.pointerUp(window);

    expect(dialog).toHaveStyle({ width: '470px', height: '600px' });

    // 往回拖到小于最小尺寸时被 clamp 到 320×360
    fireEvent.pointerDown(handle, { clientX: 950, clientY: 760, button: 0 });
    fireEvent.pointerMove(window, { clientX: 200, clientY: 100 });
    fireEvent.pointerUp(window);

    expect(dialog).toHaveStyle({ width: '320px', height: '360px' });
  });

  it('导师正文崩溃不影响页面与标题栏，最小化和关闭仍可用', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      vi.mocked(Mentor).mockImplementation(() => {
        throw new Error('导师正文崩溃');
      });
      render(
        <>
          <main>当前页面</main>
          <FloatingMentor />
        </>,
      );

      const page = screen.getByRole('main');
      const dialog = screen.getByRole('dialog', { name: 'AI 导师' });
      expect(page).toHaveTextContent('当前页面');
      expect(within(dialog).getByText('AI 导师')).toBeInTheDocument();
      expect(within(dialog).getByText('页面渲染出错')).toBeInTheDocument();
      expect(within(dialog).getByText('导师正文崩溃')).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: '关闭 AI 导师' })).toBeEnabled();

      fireEvent.click(within(dialog).getByRole('button', { name: '最小化 AI 导师' }));
      expect(dialog).toHaveClass('hidden');
      fireEvent.click(screen.getByRole('button', { name: '展开 AI 导师' }));
      expect(dialog).not.toHaveClass('hidden');
      expect(within(dialog).getByText('页面渲染出错')).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: '关闭 AI 导师' }));
      expect(useAppStore.getState().mentorOpen).toBe(false);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('main')).toBe(page);
    } finally {
      spy.mockRestore();
    }
  });

  it('导师崩溃后关闭再打开可清除旧错误并恢复正文', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      vi.mocked(Mentor).mockImplementation(() => {
        throw new Error('导师正文崩溃');
      });
      render(<FloatingMentor />);
      expect(screen.getByText('页面渲染出错')).toBeInTheDocument();

      vi.mocked(Mentor).mockImplementation(() => <div>导师内容</div>);
      // 最小化只隐藏面板，不应清除已经捕获的错误。
      fireEvent.click(screen.getByRole('button', { name: '最小化 AI 导师' }));
      fireEvent.click(screen.getByRole('button', { name: '展开 AI 导师' }));
      expect(screen.getByText('页面渲染出错')).toBeInTheDocument();
      expect(screen.queryByText('导师内容')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: '关闭 AI 导师' }));
      expect(screen.queryByText('页面渲染出错')).not.toBeInTheDocument();
      act(() => {
        useAppStore.getState().setMentorOpen(true);
      });

      const dialog = screen.getByRole('dialog', { name: 'AI 导师' });
      expect(within(dialog).getByText('导师内容')).toBeInTheDocument();
      expect(screen.queryByText('页面渲染出错')).not.toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });
});
