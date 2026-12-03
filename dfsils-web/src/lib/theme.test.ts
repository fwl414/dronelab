import { afterEach, describe, expect, it } from 'vitest';
import { useAppStore } from '../store/useAppStore';
import { applyTheme, loadTheme, saveTheme } from './theme';

describe('深浅主题', () => {
  afterEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    useAppStore.setState({ theme: 'dark' });
  });

  it('默认深色，保存浅色后能读回', () => {
    expect(loadTheme()).toBe('dark');

    saveTheme('light');

    expect(loadTheme()).toBe('light');
    expect(window.localStorage.getItem('dfsils.theme.v1')).toBe('light');
  });

  it('applyTheme 写入 html 的 data-theme，CSS 变量据此切换', () => {
    applyTheme('light');
    expect(document.documentElement.dataset.theme).toBe('light');

    applyTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('toggleTheme 在深浅之间切换，并把选择落到本地与 html 属性', () => {
    useAppStore.setState({ theme: 'dark' });

    useAppStore.getState().toggleTheme();
    expect(useAppStore.getState().theme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem('dfsils.theme.v1')).toBe('light');

    useAppStore.getState().toggleTheme();
    expect(useAppStore.getState().theme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
