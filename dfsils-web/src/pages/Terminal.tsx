import { CheckCircle2, Circle, Loader2, TerminalSquare, XCircle } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  fetchTerminalStatus,
  runTerminalCommand,
  type TerminalStatus,
} from '../api/game';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';

type LineKind = 'input' | 'output' | 'error' | 'notice';

interface TerminalLine {
  id: number;
  kind: LineKind;
  text: string;
}

let lineSeq = 0;
const nextLine = (kind: LineKind, text: string): TerminalLine => {
  lineSeq += 1;
  return { id: lineSeq, kind, text };
};

const SUGGESTIONS = [
  'help',
  'ls /dev/tty*',
  'systemctl status mavlink-router',
  'ss -lunp',
  'tail -n 20 /var/log/mavlink-router.log',
];

const lineClass = (kind: LineKind): string => {
  if (kind === 'input') return 'text-emerald-300';
  if (kind === 'error') return 'text-rose-300';
  if (kind === 'notice') return 'text-amber-300';
  return 'text-slate-300';
};

/**
 * Mock 终端（对应设计文档「协议与软件」主线）
 * 命令由后端白名单回显，不执行任何真实操作；四项排查任务完成后写入黑匣子。
 */
export default function Terminal() {
  const userId = useAppStore((s) => s.userId);
  const setUser = useAppStore((s) => s.setUser);

  const [status, setStatus] = useState<TerminalStatus | null>(null);
  const [lines, setLines] = useState<TerminalLine[]>([]);
  const [command, setCommand] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    fetchTerminalStatus(userId)
      .then((data) => {
        if (!alive) return;
        setStatus(data);
        setLines([
          nextLine('notice', 'DFSILS Mock Terminal v1.0 · 脚本化回显，不执行真实命令'),
          nextLine('output', data.intro),
          nextLine('notice', '输入 help 查看可用命令。'),
        ]);
      })
      .catch((reason: unknown) => {
        console.warn('终端状态加载失败', reason);
        if (alive) setError('Mock 终端加载失败，请确认后端已启动');
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [lines]);

  const prompt = status
    ? `${status.user}@${status.hostname}:${status.cwd}$`
    : 'dfsils@dfsils-sim:~$';

  const append = (next: TerminalLine[]) => setLines((prev) => [...prev, ...next]);

  const execute = async (raw: string) => {
    const text = raw.trim();
    if (!text || busy) return;

    setError(null);
    setHistory((prev) => [...prev, text]);
    setHistoryIndex(null);
    setCommand('');

    if (text === 'clear') {
      setLines([]);
      return;
    }

    append([nextLine('input', `${prompt} ${text}`)]);
    setBusy(true);
    try {
      const result = await runTerminalCommand(text, userId);
      const nextLines: TerminalLine[] = [];
      if (result.stdout) nextLines.push(nextLine('output', result.stdout));
      if (result.stderr) nextLines.push(nextLine('error', result.stderr));
      if (result.newlySolvedTaskIds.length > 0) {
        const titles = result.newlySolvedTaskIds
          .map((id) => status?.tasks.find((task) => task.id === id)?.title ?? id)
          .join('、');
        nextLines.push(nextLine('notice', `任务达成：${titles}`));
      }
      if (result.xpAwarded > 0) {
        nextLines.push(nextLine('notice', `+${result.xpAwarded} XP（已写入黑匣子）`));
      }
      if (result.bonusAwarded) {
        nextLines.push(nextLine('notice', '全部排查任务完成，额外奖励 25 XP。'));
      }
      if (!nextLines.length) nextLines.push(nextLine('output', '（无输出）'));
      append(nextLines);

      setStatus((prev) =>
        prev
          ? {
              ...prev,
              completed: result.completed,
              totalTasks: result.totalTasks,
              tasks: prev.tasks.map((task) => ({
                ...task,
                solved: result.solvedTaskIds.includes(task.id),
              })),
            }
          : prev,
      );

      if (result.xpAwarded > 0 && userId) {
        fetchUser(userId)
          .then((user) => {
            if (user) setUser(user);
          })
          .catch((reason: unknown) => console.warn('XP 刷新失败，后端已记账', reason));
      }
    } catch (reason: unknown) {
      console.warn('终端命令执行失败', reason);
      append([nextLine('error', '命令请求失败，请确认后端已启动。')]);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void execute(command);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!history.length) return;
      const index = historyIndex === null ? history.length - 1 : Math.max(historyIndex - 1, 0);
      setHistoryIndex(index);
      setCommand(history[index]);
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (historyIndex === null) return;
      const index = historyIndex + 1;
      if (index >= history.length) {
        setHistoryIndex(null);
        setCommand('');
        return;
      }
      setHistoryIndex(index);
      setCommand(history[index]);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex items-start gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
          <TerminalSquare size={17} />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Mock 终端</h2>
          <p className="text-xs text-slate-500">
            脚本化机载 Linux 环境 · 命令白名单回显，不会执行真实操作 · 四项排查任务各 +15 XP
          </p>
        </div>
      </div>

      {error && !status ? (
        <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">{error}</p>
        </div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
          {/* 左列：任务单 */}
          <section className="rounded-xl border border-line bg-panel/70 p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium text-slate-100">排查任务</h3>
              <span className="font-mono text-[11px] text-slate-500">
                {status?.completed ?? 0}/{status?.totalTasks ?? 4}
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-400 transition-all duration-500"
                style={{
                  width: `${status ? (status.completed / status.totalTasks) * 100 : 0}%`,
                }}
              />
            </div>

            <ul className="mt-4 space-y-3">
              {(status?.tasks ?? []).map((task) => (
                <li
                  key={task.id}
                  className={[
                    'rounded-lg border px-3 py-2.5',
                    task.solved
                      ? 'border-emerald-500/30 bg-emerald-500/10'
                      : 'border-line bg-slate-900/40',
                  ].join(' ')}
                >
                  <div className="flex items-center gap-2">
                    {task.solved ? (
                      <CheckCircle2 size={14} className="text-emerald-400" />
                    ) : (
                      <Circle size={14} className="text-slate-600" />
                    )}
                    <span
                      className={task.solved ? 'text-xs text-emerald-300' : 'text-xs text-slate-300'}
                    >
                      {task.title}
                    </span>
                  </div>
                  <p className="mt-1 pl-6 text-[11px] leading-5 text-slate-500">{task.hint}</p>
                </li>
              ))}
            </ul>

            <p className="mt-4 border-t border-line pt-3 text-[11px] leading-5 text-slate-500">
              终端只认白名单命令，输入 help 可随时查看；所有命令写入黑匣子，可在复盘中心回放。
            </p>
          </section>

          {/* 右列：终端窗口 */}
          <section className="flex min-h-[480px] flex-col overflow-hidden rounded-xl border border-line bg-[#0b1220]">
            <div className="flex items-center justify-between border-b border-line/70 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400/70" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" />
                <span className="ml-2 font-mono text-[11px] text-slate-500">
                  {status ? `${status.user}@${status.hostname}` : 'dfsils@dfsils-sim'} · mock
                </span>
              </div>
              <span className="font-mono text-[10px] uppercase tracking-wider text-slate-600">
                只读沙箱
              </span>
            </div>

            <div
              ref={scrollRef}
              className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-4 py-4 font-mono text-[12px] leading-6"
            >
              {lines.map((line) => (
                <pre
                  key={line.id}
                  className={`whitespace-pre-wrap break-words ${lineClass(line.kind)}`}
                >
                  {line.text}
                </pre>
              ))}
              {busy && (
                <p className="flex items-center gap-2 text-slate-500">
                  <Loader2 size={12} className="animate-spin" /> 正在回显…
                </p>
              )}
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex items-center gap-2 border-t border-line/70 px-4 py-3"
            >
              <span className="shrink-0 font-mono text-[12px] text-emerald-400">{prompt}</span>
              <input
                aria-label="终端命令输入"
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="输入 help 查看命令"
                autoComplete="off"
                spellCheck={false}
                className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-slate-200 outline-none placeholder:text-slate-600"
              />
              {busy && <Loader2 size={14} className="animate-spin text-slate-500" />}
            </form>

            <div className="flex flex-wrap gap-1.5 border-t border-line/70 px-4 py-3">
              {SUGGESTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  disabled={busy}
                  onClick={() => void execute(item)}
                  className="rounded border border-line bg-slate-900/60 px-2 py-1 font-mono text-[10px] text-slate-400 transition-colors hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {item}
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {error && status && (
        <p className="mt-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          <XCircle size={13} />
          {error}
        </p>
      )}
    </div>
  );
}
