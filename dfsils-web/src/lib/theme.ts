/**
 * 深浅主题：选择记在本地，刷新后保持。
 * 具体配色由 index.css 的 CSS 变量给出，这里只负责状态与 <html data-theme>。
 */

export type Theme = 'dark' | 'light';

const THEME_KEY = 'dfsils.theme.v1';

export function loadTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function saveTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // 无痕模式或配额不足时忽略，主题仍可在本次会话内切换
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}
