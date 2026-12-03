import { fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary, RouteErrorBoundary } from './ErrorBoundary';

function Broken(): never {
  throw new Error('组件崩溃');
}

function RouteShell({ broken }: { broken: boolean }) {
  return (
    <>
      <nav aria-label="侧栏">
        <Link to="/healthy">切换页面</Link>
        <Link to="/broken">重新导航当前路径</Link>
      </nav>
      <header>顶栏</header>
      <RouteErrorBoundary>
        <Routes>
          <Route path="/broken" element={broken ? <Broken /> : <p>故障页已恢复</p>} />
          <Route path="/healthy" element={<p>正常页面</p>} />
        </Routes>
      </RouteErrorBoundary>
    </>
  );
}

describe('ErrorBoundary', () => {
  it('正常渲染子内容', () => {
    render(
      <ErrorBoundary>
        <p>正常内容</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('正常内容')).toBeInTheDocument();
  });

  it('捕获异常后展示错误信息与恢复入口', () => {
    // 错误边界会打印日志，测试里静默掉避免噪音
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(
        <ErrorBoundary>
          <Broken />
        </ErrorBoundary>,
      );

      expect(screen.getByText('页面渲染出错')).toBeInTheDocument();
      expect(screen.getByText('组件崩溃')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /重新加载/ })).toBeInTheDocument();
      expect(spy).toHaveBeenCalledWith('页面渲染失败', expect.any(Error), expect.any(String));
    } finally {
      spy.mockRestore();
    }
  });
});

describe('RouteErrorBoundary', () => {
  it('路由崩溃保留侧栏与顶栏，切换路由后恢复内容', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(
        <MemoryRouter initialEntries={['/broken']}>
          <RouteShell broken />
        </MemoryRouter>,
      );

      const sidebar = screen.getByRole('navigation', { name: '侧栏' });
      const topBar = screen.getByRole('banner');
      expect(topBar).toHaveTextContent('顶栏');
      expect(screen.getByText('页面渲染出错')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('link', { name: '切换页面' }));

      expect(screen.getByText('正常页面')).toBeInTheDocument();
      expect(screen.queryByText('页面渲染出错')).not.toBeInTheDocument();
      expect(screen.getByRole('navigation', { name: '侧栏' })).toBe(sidebar);
      expect(screen.getByRole('banner')).toBe(topBar);
    } finally {
      spy.mockRestore();
    }
  });

  it('同一路由重渲染仍保留错误，重新导航相同路径后才恢复', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { rerender } = render(
        <MemoryRouter initialEntries={['/broken']}>
          <RouteShell broken />
        </MemoryRouter>,
      );
      expect(screen.getByText('页面渲染出错')).toBeInTheDocument();

      rerender(
        <MemoryRouter initialEntries={['/broken']}>
          <RouteShell broken={false} />
        </MemoryRouter>,
      );

      expect(screen.getByText('页面渲染出错')).toBeInTheDocument();
      expect(screen.queryByText('故障页已恢复')).not.toBeInTheDocument();

      // pathname 未变，但导航生成新 location.key，必须重建边界。
      fireEvent.click(screen.getByRole('link', { name: '重新导航当前路径' }));

      expect(screen.getByText('故障页已恢复')).toBeInTheDocument();
      expect(screen.queryByText('页面渲染出错')).not.toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });
});
