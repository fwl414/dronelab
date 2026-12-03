import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * 页面级错误边界：单个路由崩溃时保留外壳（侧栏 / 顶栏）可用，
 * 并给出可恢复入口，而不是整站白屏。
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('页面渲染失败', error, info.componentStack);
  }

  private reload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex h-full items-center justify-center px-6">
        <div className="w-full max-w-lg rounded-xl border border-rose-500/30 bg-rose-500/5 p-6 text-center">
          <div className="flex items-center justify-center gap-2 text-rose-300">
            <AlertTriangle size={18} />
            <p className="text-sm font-medium">页面渲染出错</p>
          </div>
          <p className="mx-auto mt-3 max-w-md text-xs leading-5 text-slate-400">
            该模块遇到未处理异常，其余页面仍可正常使用。可尝试重新加载恢复。
          </p>
          <p className="mx-auto mt-3 max-w-md break-all rounded-lg border border-line bg-slate-900/50 px-3 py-2 font-mono text-[11px] text-slate-500">
            {error.message}
          </p>
          <button
            type="button"
            onClick={this.reload}
            className="mt-5 inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-xs text-accent transition-colors hover:bg-accent/20"
          >
            <RotateCcw size={12} />
            重新加载
          </button>
        </div>
      </div>
    );
  }
}

/** 每次导航重建错误边界，避免旧页面的错误阻塞新页面。 */
export function RouteErrorBoundary({ children }: ErrorBoundaryProps) {
  const { key } = useLocation();
  return <ErrorBoundary key={key}>{children}</ErrorBoundary>;
}
