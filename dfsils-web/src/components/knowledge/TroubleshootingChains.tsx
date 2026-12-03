import { ArrowRight, Loader2, Wrench } from 'lucide-react';
import type { KnowledgeChain, KnowledgeChainNode } from '../../api/knowledge';

/** 链路里的一个节点：点击后由外层打开知识点抽屉 */
function NodeChip({
  node,
  label,
  onOpen,
}: {
  node: KnowledgeChainNode;
  label: string;
  onOpen: (id: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(node.id)}
      className="group flex w-full items-start gap-2 rounded-lg border border-line bg-slate-900/40 px-3 py-2 text-left transition-colors hover:border-accent/40 hover:bg-slate-900"
    >
      <span className="mt-0.5 shrink-0 rounded border border-line px-1 py-0.5 text-[9px] text-slate-500">
        {label}
      </span>
      <span className="min-w-0 flex-1 text-[12px] leading-5 text-slate-200 group-hover:text-accent">
        {node.title}
      </span>
      <ArrowRight size={11} className="mt-1 shrink-0 text-slate-600 group-hover:text-accent" />
    </button>
  );
}

/**
 * 排查链总览：按现象分组，展示「现象 → 原因 → 处置」完整链路。
 * 数据来自 GET /api/knowledge/link-chains，未发布节点已在后端过滤。
 */
export function TroubleshootingChains({
  chains,
  loading,
  error,
  onOpen,
}: {
  chains: KnowledgeChain[] | null;
  loading: boolean;
  error: string | null;
  onOpen: (id: string) => void;
}) {
  if (loading && !chains) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-line bg-panel/60 px-5 py-10 text-xs text-slate-400">
        <Loader2 size={14} className="animate-spin text-accent" /> 正在加载排查链…
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
        {error}
      </div>
    );
  }

  if (!chains || chains.length === 0) {
    return (
      <p className="rounded-xl border border-line bg-panel/60 px-5 py-10 text-center text-xs text-slate-500">
        还没有排查链，先在知识库里补充「现象：」「原因：」「处置：」类节点。
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-[11px] text-slate-500">
        共 {chains.length} 条排查链。点击任意节点可在右侧抽屉查看讲解，并继续沿链路跳转。
      </p>

      {chains.map((chain) => (
        <article
          key={chain.id}
          className="rounded-xl border border-line bg-panel/70 p-5"
        >
          <div className="flex items-center gap-2">
            <Wrench size={13} className="text-accent" />
            <span className="text-[10px] uppercase tracking-wider text-slate-500">
              {chain.symptom.category} · D{chain.symptom.difficulty}
            </span>
          </div>

          <div className="mt-2">
            <NodeChip node={chain.symptom} label="现象" onOpen={onOpen} />
          </div>

          <div className="mt-3 space-y-3 border-l border-line pl-4">
            {chain.causes.map((cause) => (
              <div key={cause.id}>
                <NodeChip node={cause} label="原因" onOpen={onOpen} />
                {cause.actions.length > 0 && (
                  <div className="mt-1.5 space-y-1.5 pl-3">
                    {cause.actions.map((action) => (
                      <NodeChip key={action.id} node={action} label="处置" onOpen={onOpen} />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}
