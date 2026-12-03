import { Bot, Minus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useAppStore } from '../../store/useAppStore';
import Mentor from '../../pages/Mentor';
import { ErrorBoundary } from '../ui/ErrorBoundary';

/** 面板尺寸与位置：整块落 localStorage，刷新后保持上次的摆放 */
interface PanelLayout {
  width: number;
  height: number;
  x: number;
  y: number;
}

const LAYOUT_KEY = 'dfsils.mentorPanel.v1';
const MIN_WIDTH = 320;
const MIN_HEIGHT = 360;
const EDGE_GAP = 16;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max));

const defaultLayout = (): PanelLayout => {
  const width = 420;
  const height = 540;
  return {
    width,
    height,
    x: Math.max(EDGE_GAP, window.innerWidth - width - 24),
    y: Math.max(EDGE_GAP, window.innerHeight - height - 24),
  };
};

const loadLayout = (): PanelLayout => {
  try {
    const raw = window.localStorage.getItem(LAYOUT_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<PanelLayout>) : null;
    if (
      parsed &&
      typeof parsed.width === 'number' &&
      typeof parsed.height === 'number' &&
      typeof parsed.x === 'number' &&
      typeof parsed.y === 'number'
    ) {
      return { width: parsed.width, height: parsed.height, x: parsed.x, y: parsed.y };
    }
  } catch {
    // 存储不可用时用默认位置
  }
  return defaultLayout();
};

const saveLayout = (layout: PanelLayout) => {
  try {
    window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // 无痕模式下忽略，缩放仍在当前会话生效
  }
};

/** 把面板限制在视口内，避免拖到屏幕外找不回来 */
const clampLayout = (layout: PanelLayout): PanelLayout => {
  const maxWidth = Math.max(MIN_WIDTH, window.innerWidth - EDGE_GAP * 2);
  const maxHeight = Math.max(MIN_HEIGHT, window.innerHeight - EDGE_GAP * 2);
  const width = clamp(layout.width, MIN_WIDTH, maxWidth);
  const height = clamp(layout.height, MIN_HEIGHT, maxHeight);
  return {
    width,
    height,
    x: clamp(layout.x, EDGE_GAP, window.innerWidth - width - EDGE_GAP),
    y: clamp(layout.y, EDGE_GAP, window.innerHeight - height - EDGE_GAP),
  };
};

type DragMode = 'move' | 'resize';

/**
 * AI 导师悬浮窗：右下角常驻入口，展开后可拖动位置、从右下角自由缩放，
 * 也可最小化为胶囊按钮；窗口关闭后由侧栏入口重新打开。
 */
export function FloatingMentor() {
  const open = useAppStore((s) => s.mentorOpen);
  const setMentorOpen = useAppStore((s) => s.setMentorOpen);
  const mentorPrefill = useAppStore((s) => s.mentorPrefill);

  const [layout, setLayout] = useState<PanelLayout>(() => clampLayout(loadLayout()));
  const [minimized, setMinimized] = useState(false);
  const [dragging, setDragging] = useState<DragMode | null>(null);
  const dragRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    origin: PanelLayout;
  } | null>(null);

  const beginDrag =
    (mode: DragMode) =>
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (event.button !== 0) return;
      event.preventDefault();
      dragRef.current = { mode, startX: event.clientX, startY: event.clientY, origin: layout };
      setDragging(mode);
    };

  // 指针事件统一挂在 window 上，拖出面板边界也不会丢帧
  useEffect(() => {
    if (!dragging) return;
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      setLayout(
        clampLayout(
          drag.mode === 'move'
            ? { ...drag.origin, x: drag.origin.x + dx, y: drag.origin.y + dy }
            : { ...drag.origin, width: drag.origin.width + dx, height: drag.origin.height + dy },
        ),
      );
    };
    const onUp = () => {
      dragRef.current = null;
      setDragging(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging]);

  // 只在拖动结束后落盘，避免每一帧都写 localStorage
  useEffect(() => {
    if (dragging) return;
    saveLayout(layout);
  }, [dragging, layout]);

  // 正文只创建一次：拖动时布局变化不会连带重渲染提问记录
  const mentorContent = useMemo(() => <Mentor />, []);

  // 教程页带着问题打开时，如果面板正处于最小化，先自动展开
  useEffect(() => {
    if (mentorPrefill) setMinimized(false);
  }, [mentorPrefill]);

  if (!open) return null;

  return (
    <>
      {/* 最小化时用 hidden 而不是卸载，保住当前问答记录 */}
      <div
        role="dialog"
        aria-label="AI 导师"
        aria-hidden={minimized || undefined}
        style={{
          width: layout.width,
          height: layout.height,
          transform: `translate3d(${layout.x}px, ${layout.y}px, 0)`,
        }}
        className={[
          // 位移走 translate3d 合成层，避免每帧重排重绘导致背后页面闪烁
          'fixed left-0 top-0 z-40 flex-col overflow-hidden rounded-2xl border border-line shadow-2xl',
          minimized ? 'hidden' : 'flex',
          // 拖动时毛玻璃每帧都要重算背景，Chrome 下会闪；改为不透明纯色
          dragging ? 'bg-panel will-change-transform' : 'bg-panel/95 backdrop-blur',
        ].join(' ')}
      >
        {/* 标题栏兼拖动手柄 */}
        <div
          onPointerDown={beginDrag('move')}
          className="flex shrink-0 touch-none select-none items-center justify-between gap-2 border-b border-line bg-slate-900/60 px-3 py-2"
          style={{ cursor: dragging === 'move' ? 'grabbing' : 'grab' }}
        >
          <span className="flex items-center gap-2 text-xs font-medium text-slate-200">
            <Bot size={14} className="text-accent" />
            AI 导师
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              title="最小化"
              aria-label="最小化 AI 导师"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => setMinimized(true)}
              className="rounded p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-200"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              title="关闭"
              aria-label="关闭 AI 导师"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => setMentorOpen(false)}
              className="rounded p-1 text-slate-400 transition-colors hover:bg-rose-500/20 hover:text-rose-300"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1">
          <ErrorBoundary>{mentorContent}</ErrorBoundary>
        </div>

        {/* 右下角缩放手柄 */}
        <div
          role="separator"
          aria-label="调整窗口大小"
          title="拖动调整大小"
          onPointerDown={beginDrag('resize')}
          className="absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize touch-none"
        >
          <div className="absolute bottom-[3px] right-[3px] h-2 w-2 border-b-2 border-r-2 border-slate-500/70" />
        </div>
      </div>

      {minimized && (
        <button
          type="button"
          onClick={() => setMinimized(false)}
          aria-label="展开 AI 导师"
          className="fixed bottom-6 right-6 z-40 flex items-center gap-2 rounded-full border border-accent/40 bg-panel/95 px-4 py-2.5 text-xs text-accent shadow-lg backdrop-blur transition-colors hover:bg-accent/15"
        >
          <Bot size={15} />
          AI 导师
        </button>
      )}
    </>
  );
}
