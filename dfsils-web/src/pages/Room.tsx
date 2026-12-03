import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Loader2,
  Play,
  RefreshCw,
  Trophy,
  Users,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { ensureAuth, type AuthUser } from '../api/auth';
import { isApiError } from '../api/http';
import { useAppStore } from '../store/useAppStore';
import {
  ROOM_CLOSE_REASONS,
  ROOM_STATUS_LABELS,
  fetchRoom,
  parseRoomMessage,
  roomSocketUrl,
  startRoom,
  type RoomMessage,
  type RoomQuestion,
  type RoomRankingRow,
  type RoomSnapshot,
} from '../api/rooms';

/** 实时对战房间：REST 建房/开局，WS 推送题目、作答结果与结算 */

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const HEARTBEAT_MS = 20_000;

const errorMessage = (error: unknown): string =>
  isApiError(error) || error instanceof Error ? error.message : '发生未知错误，请稍后重试';

const formatSeconds = (ms: number): number => Math.max(0, Math.ceil(ms / 1000));

interface QuestionMeta {
  index: number;
  total: number;
  seconds: number;
}

export default function Room() {
  const { roomId } = useParams<{ roomId: string }>();
  const userId = useAppStore((state) => state.userId);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [question, setQuestion] = useState<RoomQuestion | null>(null);
  const [meta, setMeta] = useState<QuestionMeta | null>(null);
  const [ranking, setRanking] = useState<RoomRankingRow[]>([]);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [answering, setAnswering] = useState(false);
  const [result, setResult] = useState<
    Extract<RoomMessage, { type: 'answer_result' }> | null
  >(null);
  /** 与 result 分开保存：result 只标注当前题选项，feedback 跨题保留到下次作答 */
  const [feedback, setFeedback] = useState<
    Extract<RoomMessage, { type: 'answer_result' }> | null
  >(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [socketState, setSocketState] = useState<'idle' | 'connecting' | 'open' | 'closed'>(
    'idle',
  );
  const [closeInfo, setCloseInfo] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const socketRef = useRef<WebSocket | null>(null);

  const handleMessage = useCallback(
    (message: RoomMessage) => {
      switch (message.type) {
        case 'state':
          setRoom(message.room);
          if (message.room.status === 'PLAYING' && message.room.remainingMs > 0) {
            setDeadline(Date.now() + message.room.remainingMs);
          }
          if (message.room.status === 'FINISHED') {
            setRanking(message.room.ranking);
            setDeadline(null);
          }
          break;
        case 'question':
          setRoom((prev) =>
            prev ? { ...prev, status: 'PLAYING', currentIndex: message.index } : prev,
          );
          setQuestion(message.question);
          setMeta({ index: message.index, total: message.total, seconds: message.seconds });
          setAnswering(false);
          if (message.yourAnswer) {
            const restored = { type: 'answer_result' as const, ...message.yourAnswer };
            setSelected(restored.selectedIndex);
            setResult(restored);
            setFeedback(restored);
          } else {
            setSelected(null);
            setResult(null);
          }
          setDeadline(Date.now() + message.remainingMs);
          break;
        case 'answer_result':
          setResult(message);
          setSelected(message.selectedIndex);
          setAnswering(false);
          // 服务端可能立刻推下一题，反馈独立保存到下次作答前，避免一闪而过
          setFeedback(message);
          break;
        case 'finished':
          setFeedback(null);
          setRoom(message.room);
          setRanking(message.ranking);
          setQuestion(null);
          setMeta(null);
          setDeadline(null);
          setAnswering(false);
          break;
        case 'error':
          setError(message.detail);
          setAnswering(false);
          break;
        default:
          break;
      }
    },
    [],
  );

  useEffect(() => {
    if (!roomId || !userId) return;
    let alive = true;
    let finished = false;
    let socket: WebSocket | null = null;
    setSocketState('connecting');
    setCloseInfo(null);
    setLoadError(null);
    setFeedback(null);

    (async () => {
      try {
        const [session, snapshot] = await Promise.all([ensureAuth(), fetchRoom(roomId)]);
        if (!alive) return;
        setAuthUser(session.user);
        setRoom(snapshot);

        if (snapshot.status === 'FINISHED') {
          setRanking(snapshot.ranking);
          setSocketState('closed');
          return;
        }

        socket = new WebSocket(roomSocketUrl(roomId, session.token));
        socketRef.current = socket;
        socket.onopen = () => {
          if (alive) setSocketState('open');
        };
        socket.onmessage = (event) => {
          if (!alive || finished) return;
          const message = parseRoomMessage(String(event.data));
          handleMessage(message);
          if (message.type === 'finished') {
            finished = true;
            setCloseInfo(null);
            setSocketState('closed');
            socketRef.current = null;
            socket?.close(1000, 'finished');
          }
        };
        socket.onerror = () => {
          if (alive && !finished) setCloseInfo((prev) => prev ?? '连接异常，请重新连接');
        };
        socket.onclose = (event) => {
          if (!alive) return;
          setSocketState('closed');
          socketRef.current = null;
          if (finished) return;
          const reason = ROOM_CLOSE_REASONS[event.code];
          if (reason) setCloseInfo(reason);
          else if (!event.wasClean) setCloseInfo('网络连接已断开，请检查后端服务后重新连接');
        };
      } catch (err: unknown) {
        if (!alive) return;
        setLoadError(errorMessage(err));
        setSocketState('closed');
      }
    })();

    return () => {
      alive = false;
      socket?.close(1000, 'leave');
      socketRef.current = null;
    };
  }, [roomId, userId, retryCount, handleMessage]);

  // 心跳：服务端靠它判断掉线，同时保住连接
  useEffect(() => {
    if (socketState !== 'open') return;
    const timer = window.setInterval(() => {
      const socket = socketRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'ping' }));
      }
    }, HEARTBEAT_MS);
    return () => window.clearInterval(timer);
  }, [socketState]);

  // 本地倒计时：以服务端下发的剩余毫秒为基准，每 200ms 校准一次
  useEffect(() => {
    if (deadline === null) {
      setRemaining(0);
      return;
    }
    const tick = () => setRemaining(Math.max(0, deadline - Date.now()));
    tick();
    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
  }, [deadline]);

  const isHost = Boolean(room && authUser && room.hostId === authUser.id);
  const rankingRows = ranking.length ? ranking : room?.ranking ?? [];
  const status = room?.status ?? 'WAITING';

  const answer = (index: number) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setError('连接尚未就绪，请稍后重试');
      return;
    }
    if (!meta || status !== 'PLAYING' || result || answering || selected !== null) return;
    if (remaining <= 0) {
      setError('本题已超时');
      return;
    }
    setAnswering(true);
    setError(null);
    socket.send(JSON.stringify({ type: 'answer', question_index: meta.index, selected_index: index }));
  };

  const start = async () => {
    if (!roomId) return;
    setStarting(true);
    setError(null);
    try {
      const snapshot = await startRoom(roomId);
      // WS 可能已先完成结算，迟到的开局快照不能把终态回退到 PLAYING。
      setRoom((prev) => (prev?.status === 'FINISHED' ? prev : snapshot));
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setStarting(false);
    }
  };

  const copyLink = async () => {
    try {
      if (!navigator.clipboard) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(window.location.href);
      setNotice('房间链接已复制，发给同学即可加入');
    } catch {
      setNotice('复制失败，请手动复制地址栏链接');
    }
  };

  const myId = authUser?.id ?? null;
  const myRow = useMemo(
    () => rankingRows.find((row) => row.userId === myId) ?? null,
    [rankingRows, myId],
  );
  const progressPercent = useMemo(() => {
    if (!meta || !meta.seconds) return 0;
    return Math.min(100, Math.max(0, (remaining / (meta.seconds * 1000)) * 100));
  }, [meta, remaining]);

  const renderMain = () => {
    if (loadError) {
      return (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6">
          <p className="flex items-center gap-2 text-sm text-rose-300">
            <AlertTriangle size={15} />
            无法进入房间
          </p>
          <p className="mt-2 text-xs leading-6 text-rose-200/80">{loadError}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setRetryCount((value) => value + 1)}
              className="flex items-center gap-2 rounded-lg bg-rose-500/15 px-3 py-1.5 text-xs text-rose-200 transition-colors hover:bg-rose-500/25"
            >
              <RefreshCw size={13} />
              重试
            </button>
            <Link
              to="/community"
              className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-xs text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
            >
              <ArrowLeft size={13} />
              返回社区广场
            </Link>
          </div>
        </div>
      );
    }

    if (!room) {
      return (
        <div
          className="space-y-4 rounded-xl border border-line bg-panel/70 p-6"
          aria-busy="true"
        >
          <p className="flex items-center gap-2 text-xs text-slate-400">
            <Loader2 size={14} className="animate-spin" />
            {userId ? '正在读取房间信息…' : '正在初始化学习者账号…'}
          </p>
          <div className="h-3 w-2/3 animate-pulse rounded bg-slate-800" />
          <div className="h-3 w-1/3 animate-pulse rounded bg-slate-800" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="h-12 animate-pulse rounded-lg bg-slate-800/60" />
            ))}
          </div>
        </div>
      );
    }

    if (status === 'FINISHED') {
      return (
        <section className="rounded-xl border border-line bg-panel/70 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-300">
              <Trophy size={17} />
            </div>
            <div>
              <h3 className="text-sm font-medium text-slate-100">对局结束</h3>
              <p className="text-[11px] text-slate-500">
                共 {room.questionCount} 题 · 第一名额外 +15 XP，参与答题 +5 XP
              </p>
            </div>
          </div>

          <ol className="mt-5 space-y-2">
            {rankingRows.map((row) => (
              <li
                key={row.userId}
                className={[
                  'flex items-center gap-3 rounded-lg border px-4 py-3',
                  row.userId === myId
                    ? 'border-accent/40 bg-accent/10'
                    : 'border-line bg-slate-900/40',
                ].join(' ')}
              >
                <span
                  className={[
                    'flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-xs',
                    row.rank === 1
                      ? 'bg-amber-500/20 text-amber-300'
                      : row.rank === 2
                        ? 'bg-slate-400/20 text-slate-200'
                        : row.rank === 3
                          ? 'bg-orange-600/20 text-orange-300'
                          : 'bg-slate-800 text-slate-400',
                  ].join(' ')}
                >
                  {row.rank}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] text-slate-200">
                    {row.username}
                    {row.userId === myId && (
                      <span className="ml-2 text-[10px] text-accent">我</span>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    答对 {row.correctCount} 题 · 累计 {(row.totalMs / 1000).toFixed(1)}s
                  </p>
                </div>
                <span className="font-mono text-sm text-accent">{row.score}</span>
              </li>
            ))}
            {rankingRows.length === 0 && (
              <p className="rounded-lg border border-line bg-slate-900/40 px-4 py-6 text-center text-xs text-slate-500">
                暂无排名数据
              </p>
            )}
          </ol>

          {myRow && (
            <p className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
              你的名次：第 {myRow.rank} 名 · {myRow.score} 分
            </p>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              to="/community"
              className="flex items-center gap-2 rounded-lg bg-accent/15 px-4 py-2 text-xs text-accent transition-colors hover:bg-accent/25"
            >
              <ArrowLeft size={13} />
              返回社区广场
            </Link>
            <button
              type="button"
              onClick={copyLink}
              className="flex items-center gap-2 rounded-lg border border-line px-4 py-2 text-xs text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
            >
              <Copy size={13} />
              复制房间链接
            </button>
          </div>
        </section>
      );
    }

    if (status === 'WAITING') {
      return (
        <section className="rounded-xl border border-line bg-panel/70 p-6">
          <h3 className="text-sm font-medium text-slate-100">等待开局</h3>
          <p className="mt-1 text-[11px] leading-5 text-slate-500">
            {isHost
              ? '人齐后点击开始，题目会按顺序实时推送。'
              : '房主开始后会自动推送第一题，请保持页面打开。'}
          </p>

          <dl className="mt-5 grid grid-cols-2 gap-3 text-[11px] sm:grid-cols-4">
            <div className="rounded-lg border border-line bg-slate-900/40 px-3 py-2">
              <dt className="text-slate-500">题目数</dt>
              <dd className="mt-1 font-mono text-slate-200">{room.questionCount}</dd>
            </div>
            <div className="rounded-lg border border-line bg-slate-900/40 px-3 py-2">
              <dt className="text-slate-500">每题限时</dt>
              <dd className="mt-1 font-mono text-slate-200">{room.secondsPerQuestion}s</dd>
            </div>
            <div className="rounded-lg border border-line bg-slate-900/40 px-3 py-2">
              <dt className="text-slate-500">题源</dt>
              <dd className="mt-1 text-slate-200">
                {room.questionSource === 'MIXED' ? '社区 + 内置' : '社区题'}
              </dd>
            </div>
            <div className="rounded-lg border border-line bg-slate-900/40 px-3 py-2">
              <dt className="text-slate-500">人数</dt>
              <dd className="mt-1 font-mono text-slate-200">
                {room.participants.length} / 8
              </dd>
            </div>
          </dl>

          <div className="mt-5 flex flex-wrap gap-2">
            {isHost ? (
              <button
                type="button"
                onClick={start}
                disabled={starting || socketState !== 'open'}
                className="flex items-center gap-2 rounded-lg bg-accent/15 px-4 py-2 text-xs text-accent transition-colors hover:bg-accent/25 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {starting ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                {starting ? '正在开局…' : '开始对局'}
              </button>
            ) : (
              <span className="flex items-center gap-2 rounded-lg border border-line px-4 py-2 text-xs text-slate-400">
                <Clock size={13} />
                等待房主开始…
              </span>
            )}
            <button
              type="button"
              onClick={copyLink}
              className="flex items-center gap-2 rounded-lg border border-line px-4 py-2 text-xs text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
            >
              <Copy size={13} />
              复制邀请链接
            </button>
          </div>

          {socketState === 'connecting' && (
            <p className="mt-4 flex items-center gap-2 text-[11px] text-slate-500">
              <Loader2 size={12} className="animate-spin" />
              正在接入实时通道…
            </p>
          )}
        </section>
      );
    }

    // PLAYING
    return (
      <section className="rounded-xl border border-line bg-panel/70 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <span className="rounded-md bg-slate-800 px-2 py-1 font-mono">
              第 {(meta?.index ?? room.currentIndex) + 1} / {meta?.total ?? room.questionCount} 题
            </span>
            {question && (
              <>
                <span className="rounded-md bg-slate-800 px-2 py-1">
                  {question.category}
                </span>
                <span className="rounded-md bg-slate-800 px-2 py-1 font-mono">
                  难度 {'●'.repeat(Math.max(1, question.difficulty))}
                </span>
              </>
            )}
          </div>
          <span
            aria-label={`剩余 ${formatSeconds(remaining)} 秒`}
            className={[
              'flex items-center gap-1.5 font-mono text-sm',
              remaining <= 5000 ? 'text-rose-300' : 'text-cyan-300',
            ].join(' ')}
          >
            <Clock size={14} className={remaining <= 5000 ? 'animate-pulse' : undefined} />
            <span aria-hidden>{formatSeconds(remaining)}s</span>
          </span>
        </div>

        <div
          role="progressbar"
          aria-label="答题剩余时间"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progressPercent)}
          className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
        >
          <div
            className={[
              'h-full rounded-full transition-[width] duration-200',
              remaining <= 5000
                ? 'bg-gradient-to-r from-rose-500 to-orange-400'
                : 'bg-gradient-to-r from-cyan-500 to-sky-400',
            ].join(' ')}
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {question ? (
          <>
            <p className="mt-5 text-sm leading-7 text-slate-100">{question.prompt}</p>
            <div className="mt-4 space-y-2">
              {question.options.map((option, index) => {
                const isCorrect = result?.answerIndex === index;
                const isWrongPick = result && !result.correct && result.selectedIndex === index;
                const isPicked = !result && selected === index;
                return (
                  <button
                    key={`${question.ref}-${index}`}
                    type="button"
                    onClick={() => answer(index)}
                    disabled={Boolean(result) || answering || remaining <= 0}
                    className={[
                      'flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-[13px] transition-colors disabled:cursor-not-allowed',
                      isCorrect
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                        : isWrongPick
                          ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                          : isPicked
                            ? 'border-accent/50 bg-accent/10 text-accent'
                            : 'border-line bg-slate-900/40 text-slate-300 hover:border-accent/40 hover:text-slate-100',
                    ].join(' ')}
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-800 font-mono text-[11px] text-slate-400">
                      {OPTION_LETTERS[index]}
                    </span>
                    <span className="min-w-0 flex-1">{option}</span>
                    {isCorrect && <CheckCircle2 size={15} className="shrink-0" />}
                    {isWrongPick && <XCircle size={15} className="shrink-0" />}
                  </button>
                );
              })}
            </div>

            {feedback && (
              <p
                role="status"
                aria-live="polite"
                className={[
                  'mt-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-[11px]',
                  feedback.correct
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-300',
                ].join(' ')}
              >
                {feedback.correct ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                {feedback.index !== meta?.index && (
                  <span className="text-slate-400">上次作答</span>
                )}
                <span>
                  {feedback.correct
                    ? `回答正确 +${feedback.gain} 分，当前 ${feedback.score} 分`
                    : `回答错误，正确答案是 ${OPTION_LETTERS[feedback.answerIndex]}，当前 ${feedback.score} 分`}
                </span>
              </p>
            )}

            {!result && remaining <= 0 && (
              <p className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                本题已超时，等待下一题…
              </p>
            )}
          </>
        ) : (
          <p className="mt-6 flex items-center gap-2 text-xs text-slate-400">
            <Loader2 size={13} className="animate-spin" />
            正在同步题目…
          </p>
        )}
      </section>
    );
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
            <Users size={17} />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">实时对战</h2>
            <p className="text-xs text-slate-500">
              房间 {roomId ?? '—'} · 服务端权威计时，答对基础 100 分 + 剩余秒数 × 2
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            role="status"
            aria-live="polite"
            className={[
              'flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px]',
              socketState === 'open'
                ? 'bg-emerald-500/10 text-emerald-300'
                : socketState === 'connecting'
                  ? 'bg-amber-500/10 text-amber-300'
                  : 'bg-slate-700/40 text-slate-400',
            ].join(' ')}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {socketState === 'open'
              ? '实时通道已连接'
              : socketState === 'connecting'
                ? '正在连接'
                : '未连接'}
          </span>
          <span className="rounded-md bg-slate-800 px-2 py-1 text-[11px] text-slate-300">
            {ROOM_STATUS_LABELS[status] ?? status}
          </span>
          <Link
            to="/community"
            className="flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-[11px] text-slate-400 transition-colors hover:border-accent/40 hover:text-accent"
          >
            <ArrowLeft size={12} />
            返回社区
          </Link>
        </div>
      </div>

      {closeInfo && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <span className="flex items-center gap-2">
            <WifiOff size={13} />
            {closeInfo}
          </span>
          {!loadError && (
            <button
              type="button"
              onClick={() => setRetryCount((value) => value + 1)}
              className="rounded-md border border-amber-400/40 px-2 py-1 text-amber-200 transition-colors hover:bg-amber-500/10"
            >
              重新连接
            </button>
          )}
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle size={13} />
            {error}
          </span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-rose-300/70 hover:text-rose-200"
            aria-label="关闭提示"
          >
            关闭
          </button>
        </p>
      )}

      {notice && (
        <p
          role="status"
          className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 size={13} />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-300/70 hover:text-emerald-200"
            aria-label="关闭提示"
          >
            关闭
          </button>
        </p>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div>{renderMain()}</div>

        <aside className="h-fit rounded-xl border border-line bg-panel/70 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-slate-100">参与者</h3>
            <span className="font-mono text-[11px] text-slate-500">
              {room?.participants.length ?? 0} / 8
            </span>
          </div>

          <ul className="mt-3 space-y-2">
            {(room?.participants ?? []).map((participant) => (
              <li
                key={participant.userId}
                className={[
                  'rounded-lg border px-3 py-2',
                  participant.userId === myId
                    ? 'border-accent/40 bg-accent/5'
                    : 'border-line bg-slate-900/40',
                ].join(' ')}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={[
                      'h-1.5 w-1.5 shrink-0 rounded-full',
                      participant.connected ? 'bg-emerald-400' : 'bg-slate-600',
                    ].join(' ')}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 truncate text-[12px] text-slate-200">
                    {participant.username}
                    {participant.userId === myId && (
                      <span className="ml-1.5 text-[10px] text-accent">我</span>
                    )}
                  </span>
                  {room?.hostId === participant.userId && (
                    <Crown size={12} className="shrink-0 text-amber-300" aria-label="房主" />
                  )}
                  <span className="font-mono text-[11px] text-slate-400">
                    {status === 'WAITING' ? '—' : participant.score}
                  </span>
                </div>
                {status !== 'WAITING' && (
                  <p className="mt-1 pl-3.5 font-mono text-[10px] text-slate-500">
                    答对 {participant.correctCount} 题 · {(participant.totalMs / 1000).toFixed(1)}s
                  </p>
                )}
              </li>
            ))}
            {(!room || room.participants.length === 0) && (
              <li className="rounded-lg border border-line bg-slate-900/40 px-3 py-6 text-center text-[11px] text-slate-500">
                {room ? '暂无参与者，复制邀请链接喊同学加入' : '正在读取参与者…'}
              </li>
            )}
          </ul>

          <div className="mt-4 space-y-1.5 border-t border-line pt-3 text-[10px] leading-5 text-slate-500">
            <p>· 8 人上限，开局后不可加入</p>
            <p>· 答对得分随剩余秒数递减</p>
            <p>· 房主掉线 30 秒后自动移交</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
