import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

function Broken(): never {
  throw new Error('组件崩溃');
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
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );

    expect(screen.getByText('页面渲染出错')).toBeInTheDocument();
    expect(screen.getByText('组件崩溃')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /重新加载/ })).toBeInTheDocument();
    spy.mockRestore();
  });
});
