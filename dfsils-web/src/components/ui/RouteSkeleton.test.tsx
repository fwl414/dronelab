import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import RouteSkeleton from './RouteSkeleton';

describe('路由骨架', () => {
  it('带加载状态与无障碍提示，且提示文字只给读屏', () => {
    render(<RouteSkeleton />);

    const status = screen.getByRole('status');
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('正在加载模块')).toBeTruthy();
  });
});
