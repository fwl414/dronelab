import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../store/useAppStore';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

const demo = vi.hoisted(() => ({ enabled: false }));
vi.mock('../../api/demo', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/demo')>(),
  get DEMO_MODE() { return demo.enabled; },
}));

const dialogPrototype = HTMLDialogElement.prototype;
const originalShowModal = Object.getOwnPropertyDescriptor(dialogPrototype, 'showModal');
const originalClose = Object.getOwnPropertyDescriptor(dialogPrototype, 'close');

beforeAll(() => {
  // jsdom lacks modal dialog behavior; native focus containment and Escape need browser coverage.
  Object.defineProperties(dialogPrototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) { this.setAttribute('open', ''); },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
      },
    },
  });
});

afterAll(() => {
  for (const [name, descriptor] of [['showModal', originalShowModal], ['close', originalClose]] as const) {
    if (descriptor) Object.defineProperty(dialogPrototype, name, descriptor);
    else Reflect.deleteProperty(dialogPrototype, name);
  }
});

let media: MediaQueryList;
let mediaEvents: EventTarget;

beforeEach(() => {
  demo.enabled = false;
  mediaEvents = new EventTarget();
  media = {
    matches: false,
    media: '(min-width: 768px)',
    onchange: null,
    addEventListener: vi.fn(mediaEvents.addEventListener.bind(mediaEvents)),
    removeEventListener: vi.fn(mediaEvents.removeEventListener.bind(mediaEvents)),
    dispatchEvent: mediaEvents.dispatchEvent.bind(mediaEvents),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  };
  vi.stubGlobal('matchMedia', vi.fn(() => media));
  useAppStore.setState({
    mentorOpen: false,
    xp: 250,
    playerLevel: 3,
    backendOnline: null,
    syncStatus: 'idle',
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function resize(desktop: boolean) {
  act(() => {
    Object.defineProperty(media, 'matches', { configurable: true, value: desktop });
    mediaEvents.dispatchEvent(new Event('change'));
  });
}

function renderNavigation(path = '/') {
  const pageAction = vi.fn();
  const router = createMemoryRouter([
    {
      path: '*',
      element: (
        <>
          <Sidebar />
          <TopBar />
          <main><button onClick={pageAction}>页面操作</button></main>
        </>
      ),
    },
  ], { initialEntries: [path] });
  const result = render(<RouterProvider router={router} />);
  return { ...result, router, pageAction };
}

function openDrawer() {
  const trigger = screen.getByRole('button', { name: '打开导航菜单' });
  fireEvent.click(trigger);
  return { trigger, dialog: screen.getByRole('dialog', { name: '导航菜单' }) };
}

function expectClosed(trigger: HTMLElement) {
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(trigger).toHaveFocus();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryAllByRole('link')).toHaveLength(0);
}

const corePaths = ['/', '/sandbox', '/dataflow', '/pidlab', '/lab', '/knowledge', '/review'];
const morePaths = [
  '/plan', '/tutorials', '/parts', '/resources',
  '/boss', '/bugcatcher', '/mission', '/crash', '/report', '/workshop',
  '/community', '/showcase', '/interview',
  '/terminal', '/sitl', '/webusb', '/pipeline', '/mapping',
];
const paths = [...corePaths, ...morePaths];

const groupLabels = ['学习与资源', '挑战与排故', '社区与成长', '开发与连接'];

function expandGroup(dialog: HTMLElement, label: string) {
  fireEvent.click(within(dialog).getByRole('button', { name: label }));
}

function expandAllGroups(dialog: HTMLElement) {
  groupLabels.forEach((label) => {
    const button = within(dialog).getByRole('button', { name: label });
    if (button.getAttribute('aria-expanded') === 'false') expandGroup(dialog, label);
  });
}

describe('responsive sidebar', () => {
  it('starts collapsed on mobile without accessible links or an open overlay', () => {
    const { pageAction } = renderNavigation();
    const trigger = screen.getByRole('button', { name: '打开导航菜单' });
    const dialog = document.getElementById(trigger.getAttribute('aria-controls')!);

    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(dialog?.tagName).toBe('DIALOG');
    expect(dialog).not.toHaveAttribute('open');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '页面操作' }));
    expect(pageAction).toHaveBeenCalledOnce();
  });

  it('首屏只展示核心入口，更多功能按分类下拉', () => {
    renderNavigation();
    const { dialog } = openDrawer();

    expect(within(dialog).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(corePaths);
    expect(within(dialog).queryByRole('link', { name: '资源下载' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: '方案广场' })).not.toBeInTheDocument();
    groupLabels.forEach((label) => {
      expect(within(dialog).getByRole('button', { name: label })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
    });

    expandGroup(dialog, '学习与资源');
    expect(within(dialog).getByRole('button', { name: '学习与资源' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(within(dialog).getByRole('link', { name: '资源下载' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: '方案广场' })).not.toBeInTheDocument();
  });

  it('opens all navigation and XP, focuses close, and returns focus after closing', () => {
    renderNavigation();
    const { trigger, dialog } = openDrawer();
    const close = within(dialog).getByRole('button', { name: '关闭导航菜单' });

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(close).toHaveFocus();
    expandAllGroups(dialog);
    expect(within(dialog).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(paths);
    expect(within(dialog).getByText('250 XP')).toBeInTheDocument();
    expect(within(dialog).getByText('Lv.3')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByText('DroneLab'));
    expect(dialog).toHaveAttribute('open');

    fireEvent.click(close);
    expectClosed(trigger);
  });

  it('cycles Tab and Shift+Tab between the first and last drawer controls', () => {
    renderNavigation();
    const { dialog } = openDrawer();
    expandAllGroups(dialog);
    const first = within(dialog).getByRole('button', { name: '关闭导航菜单' });
    const links = within(dialog).getAllByRole('link');
    const last = links[links.length - 1];
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(first).toHaveFocus();
  });

  it('closes on link selection and preserves active-route navigation', () => {
    const { router } = renderNavigation();
    const { trigger, dialog } = openDrawer();
    expandGroup(dialog, '学习与资源');
    fireEvent.click(within(dialog).getByRole('link', { name: '资源下载' }));

    expect(router.state.location.pathname).toBe('/resources');
    expectClosed(trigger);
    openDrawer();
    expect(screen.getByRole('link', { name: '资源下载' })).toHaveAttribute('aria-current', 'page');
  });

  it('closes even when selecting the current route', () => {
    renderNavigation('/sandbox');
    const { trigger, dialog } = openDrawer();
    fireEvent.click(within(dialog).getByRole('link', { name: '接线模拟器' }));
    expectClosed(trigger);
  });

  it('closes after navigation outside the sidebar', async () => {
    const { router } = renderNavigation();
    const { trigger } = openDrawer();
    await act(async () => { await router.navigate('/parts'); });
    expectClosed(trigger);
  });

  it('closes on backdrop click', () => {
    renderNavigation();
    const { trigger, dialog } = openDrawer();
    fireEvent.click(dialog);
    expectClosed(trigger);
  });

  it('handles the native Escape cancel event and restores focus', () => {
    renderNavigation();
    const { trigger, dialog } = openDrawer();
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(dialog, cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expectClosed(trigger);
  });

  it('retains mentor toggle behavior and closes after either action', () => {
    renderNavigation();
    const { trigger, dialog } = openDrawer();
    fireEvent.click(within(dialog).getByRole('button', { name: 'AI 导师' }));
    expect(useAppStore.getState().mentorOpen).toBe(true);
    expectClosed(trigger);

    openDrawer();
    const mentor = screen.getByRole('button', { name: 'AI 导师' });
    expect(mentor).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(mentor);
    expect(useAppStore.getState().mentorOpen).toBe(false);
    expectClosed(trigger);
  });

  it('keeps desktop navigation and XP permanently available', () => {
    resize(true);
    renderNavigation('/plan');
    const sidebar = screen.getByRole('complementary');
    expect(sidebar).toHaveClass('w-64', 'h-full', 'shrink-0');
    expect(screen.queryByRole('button', { name: '打开导航菜单' })).not.toBeInTheDocument();
    // 当前路由所在分类已自动展开，其余分类需要用户按需打开
    expect(screen.getByRole('button', { name: '学习与资源' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: '挑战与排故' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('link', { name: '学习计划' })).toHaveAttribute('aria-current', 'page');
    expandAllGroups(sidebar);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(paths);
    expect(within(sidebar).getByText('250 XP')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'AI 导师' }));
    expect(useAppStore.getState().mentorOpen).toBe(true);
    expect(screen.getByRole('navigation', { name: '主导航' })).toBeInTheDocument();
  });

  it('dismisses the modal when crossing md and returns to collapsed mobile navigation', () => {
    renderNavigation('/plan');
    openDrawer();
    resize(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '学习计划' })).toHaveFocus();
    resize(false);
    expect(screen.getByRole('button', { name: '打开导航菜单' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('removes the breakpoint listener on unmount', () => {
    const { unmount } = renderNavigation();
    unmount();
    expect(media.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
  });
});

describe('responsive top bar', () => {
  it('reserves the trigger space and keeps title/status while hiding the narrow-screen hint', () => {
    renderNavigation('/lab');
    expect(screen.getByRole('banner')).toHaveClass('pl-14', 'md:px-6');
    expect(screen.getByRole('heading', { name: '3D 实验室' })).toBeInTheDocument();
    expect(screen.getByText('点击部件查看知识点')).toHaveClass('hidden', 'lg:inline');
    expect(screen.getByText('正在连接')).toHaveClass('whitespace-nowrap');
  });

  it.each([
    [null, '正在连接'],
    [false, '离线浏览'],
    [true, '进度已同步'],
  ] as const)('preserves backend status %s as %s', (backendOnline, label) => {
    useAppStore.setState({ backendOnline });
    renderNavigation();
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('重新同步期间显示正在同步而不是已完成', () => {
    useAppStore.setState({ backendOnline: true, syncStatus: 'loading' });
    renderNavigation();
    expect(screen.getByText('正在同步')).toBeInTheDocument();
    expect(screen.queryByText('进度已同步')).not.toBeInTheDocument();
  });

  it('部分数据同步失败时不再显示进度已同步', () => {
    useAppStore.setState({ backendOnline: true, syncStatus: 'partial' });
    renderNavigation();
    expect(screen.getByText('部分数据未同步')).toBeInTheDocument();
    expect(screen.queryByText('进度已同步')).not.toBeInTheDocument();
  });

  it.each([null, false, true])('keeps demo status unsynced regardless of backend status %s', (backendOnline) => {
    demo.enabled = true;
    useAppStore.setState({ backendOnline });
    renderNavigation();
    expect(screen.getByText('静态演示 · 未同步')).toBeInTheDocument();
    expect(screen.queryByText('进度已同步')).not.toBeInTheDocument();
  });
});
