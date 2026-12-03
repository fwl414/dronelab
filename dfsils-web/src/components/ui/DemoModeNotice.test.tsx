import { fireEvent, render, screen } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../store/useAppStore';
import { DemoModeNotice, DemoRouteGate } from './DemoModeNotice';

const demo = vi.hoisted(() => ({ DEMO_MODE: true }));
vi.mock('../../api/demo', () => demo);

const backendPaths = [
  '/plan', '/terminal', '/sitl', '/boss', '/bugcatcher',
  '/mission', '/webusb', '/pipeline', '/interview',
];
const roomPaths = ['/rooms/', '/rooms/demo-room', '/rooms/demo-room/members', '/ROOMS/demo-room'];
const routerFuture = { v7_startTransition: true, v7_relativeSplatPath: true };

function renderGate(path: string, children: ReactNode = <p>原页面内容</p>) {
  return render(
    <MemoryRouter initialEntries={[path]} future={routerFuture}>
      <DemoRouteGate>{children}</DemoRouteGate>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  demo.DEMO_MODE = true;
  useAppStore.setState({ backendOnline: null });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DemoModeNotice', () => {
  it('静态模式明确说明本机能力、无云端同步及后端限制', () => {
    render(<DemoModeNotice />);

    const notice = screen.getByRole('note', { name: '静态演示模式' });
    expect(notice).toHaveTextContent('接线练习、PID 调参与知识浏览仅为本机演示，无云端同步');
    expect(notice).toHaveTextContent('发布、多人协作、实机连接等功能需后端支持');
  });

  it('真实模式不渲染 banner', () => {
    demo.DEMO_MODE = false;
    const { container } = render(<DemoModeNotice />);

    expect(container).toBeEmptyDOMElement();
  });
});

describe('DemoRouteGate', () => {
  it.each([...backendPaths, ...roomPaths])('静态模式限制 %s，且不渲染子组件或执行其副作用', (path) => {
    const rendered = vi.fn();
    const effect = vi.fn();
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open');
    const socket = vi.spyOn(globalThis, 'WebSocket');

    function BackendPage() {
      rendered();
      useEffect(() => {
        effect();
        void globalThis.fetch('/api/backend-page');
      }, []);
      return <p>原页面内容</p>;
    }

    renderGate(path, <BackendPage />);

    expect(screen.getByRole('heading', { level: 1, name: '此功能需要后端支持' })).toBeInTheDocument();
    expect(screen.getByText(/这些页面依赖后端 API、数据存储/)).toHaveTextContent('当前站点仅提供静态前端，未接入这些服务');
    expect(screen.getByText(/本页仅说明能力限制/)).toHaveTextContent('不会启动相关任务或保存云端结果');
    expect(screen.queryByText('原页面内容')).not.toBeInTheDocument();
    expect(rendered).not.toHaveBeenCalled();
    expect(effect).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(xhr).not.toHaveBeenCalled();
    expect(socket).not.toHaveBeenCalled();
  });

  it.each(backendPaths.flatMap((path) => [path, `${path}/`, path.toUpperCase()]))('匹配路由 %s，不受尾斜线、大小写、查询参数和 hash 影响', (path) => {
    renderGate(`${path}?source=demo#details`);

    expect(screen.getByRole('heading', { name: '此功能需要后端支持' })).toBeInTheDocument();
    expect(screen.queryByText('原页面内容')).not.toBeInTheDocument();
  });

  it.each([
    ...backendPaths.flatMap((path) => [`${path}/details`, `${path}-extra`]),
    '/interview/history',
    '/interview/history?from=demo#recent',
    '/rooms',
    '/rooms-extra/demo-room',
    '/room/demo-room',
    '/sandbox',
    '/pidlab',
    '/knowledge',
    '/knowledge/demo-node',
    '/',
    '/unknown',
  ])('静态模式放行其他路径 %s，不做宽泛前缀匹配', (path) => {
    renderGate(path);

    expect(screen.getByText('原页面内容')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '此功能需要后端支持' })).not.toBeInTheDocument();
  });

  it.each([...backendPaths, ...roomPaths, '/interview/history', '/unknown'])('真实模式完全放行 %s', (path) => {
    demo.DEMO_MODE = false;
    renderGate(path);

    expect(screen.getByText('原页面内容')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '此功能需要后端支持' })).not.toBeInTheDocument();
  });

  it('真实模式后端离线时限制依赖后端的页面', () => {
    demo.DEMO_MODE = false;
    useAppStore.setState({ backendOnline: false });
    renderGate('/interview');

    expect(screen.getByText('后端未连接 · 能力限制')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '此功能需要后端支持' })).toBeInTheDocument();
    expect(screen.getByText(/当前无法连接后端服务/)).toHaveTextContent('实时对战、面试、仿真或设备操作');
    expect(screen.queryByText('原页面内容')).not.toBeInTheDocument();
  });

  it('真实模式后端离线时仍放行本地演示页面', () => {
    demo.DEMO_MODE = false;
    useAppStore.setState({ backendOnline: false });
    renderGate('/sandbox');

    expect(screen.getByText('原页面内容')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '此功能需要后端支持' })).not.toBeInTheDocument();
  });

  it('真实模式后端恢复后放行依赖后端的页面', () => {
    demo.DEMO_MODE = false;
    useAppStore.setState({ backendOnline: true });
    renderGate('/rooms/demo-room');

    expect(screen.getByText('原页面内容')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '此功能需要后端支持' })).not.toBeInTheDocument();
  });

  it('提供三个可用演示链接，导航后恢复子页面且保留外层布局', () => {
    const mounted = vi.fn();
    function KnowledgePage() {
      useEffect(() => { mounted(); }, []);
      return <p>知识页面内容</p>;
    }

    render(
      <MemoryRouter initialEntries={['/interview']} future={routerFuture}>
        <header>应用顶栏</header>
        <aside aria-label="应用侧栏">侧栏</aside>
        <DemoRouteGate>
          <Routes>
            <Route path="/knowledge" element={<KnowledgePage />} />
          </Routes>
        </DemoRouteGate>
      </MemoryRouter>,
    );

    const header = screen.getByRole('banner');
    const sidebar = screen.getByRole('complementary', { name: '应用侧栏' });
    expect(screen.getByRole('link', { name: '接线练习' })).toHaveAttribute('href', '/sandbox');
    expect(screen.getByRole('link', { name: 'PID 实验台' })).toHaveAttribute('href', '/pidlab');
    expect(screen.getByRole('link', { name: '知识浏览' })).toHaveAttribute('href', '/knowledge');
    expect(mounted).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('link', { name: '知识浏览' }));

    expect(screen.getByText('知识页面内容')).toBeInTheDocument();
    expect(mounted).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('heading', { name: '此功能需要后端支持' })).not.toBeInTheDocument();
    expect(screen.getByRole('banner')).toBe(header);
    expect(screen.getByRole('complementary', { name: '应用侧栏' })).toBe(sidebar);
  });
});
