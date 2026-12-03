import {
  AlertTriangle,
  BadgeCheck,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  ExternalLink,
  Loader2,
  Target,
  Wrench,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '../data/routes';
import {
  fetchStudyPlan,
  toggleStudyTask,
  type StudyPlan,
  type StudyTask,
  type StudyTaskKind,
} from '../api/studyPlan';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';

const KIND_LABEL: Record<StudyTaskKind, string> = {
  GOAL: '目标',
  PRACTICE: '实践',
  ACCEPTANCE: '验收',
};

const KIND_STYLE: Record<StudyTaskKind, string> = {
  GOAL: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  PRACTICE: 'border-violet-500/30 bg-violet-500/10 text-violet-300',
  ACCEPTANCE: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
};

const KIND_ICON = {
  GOAL: Target,
  PRACTICE: Wrench,
  ACCEPTANCE: BadgeCheck,
} as const;

/** 乐观更新：把某个任务在周 / 逐日 / 基础三处同时改写，并重算周完成数 */
const markTask = (plan: StudyPlan, taskId: string, done: boolean): StudyPlan => ({
  ...plan,
  weeks: plan.weeks.map((week) => {
    if (!week.tasks.some((task) => task.id === taskId)) return week;
    const tasks = week.tasks.map((task) => (task.id === taskId ? { ...task, done } : task));
    const completed = tasks.filter((task) => task.done).length;
    return { ...week, tasks, completed, done: completed === tasks.length };
  }),
  daily: plan.daily.map((item) => (item.id === taskId ? { ...item, done } : item)),
  basics: plan.basics.map((item) => (item.id === taskId ? { ...item, done } : item)),
});

/** 勾选项：用 button + role=checkbox，键盘与读屏都能识别 */
function TaskRow({
  task,
  label,
  disabled,
  pending,
  onToggle,
  onStudy,
  nodeTitle,
}: {
  task: StudyTask;
  label: string;
  disabled: boolean;
  pending: boolean;
  onToggle: (id: string, done: boolean) => void;
  /** 关联关卡存在时提供跳转；不存在则不渲染入口 */
  onStudy?: () => void;
  nodeTitle?: string;
}) {
  return (
    <div className="flex items-start gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-white/5">
      <button
        type="button"
        role="checkbox"
        aria-checked={task.done}
        aria-label={label}
        disabled={disabled}
        onClick={() => onToggle(task.id, !task.done)}
        className={[
          'flex flex-1 items-start gap-2 rounded text-left',
          disabled ? 'cursor-not-allowed opacity-60' : '',
        ].join(' ')}
      >
        <span className="mt-0.5 shrink-0">
          {pending ? (
            <Loader2 size={14} className="animate-spin text-accent" />
          ) : task.done ? (
            <CheckCircle2 size={14} className="text-emerald-400" />
          ) : (
            <Circle size={14} className="text-slate-600" />
          )}
        </span>
        <span
          className={[
            'text-[12px] leading-5',
            task.done ? 'text-slate-500 line-through' : 'text-slate-300',
          ].join(' ')}
        >
          {task.text}
        </span>
      </button>
      {onStudy && (
        <button
          type="button"
          onClick={onStudy}
          aria-label={`去学习：${nodeTitle ?? task.text}`}
          title={`去学习：${nodeTitle ?? task.text}`}
          className="mt-0.5 flex shrink-0 items-center gap-1 rounded border border-accent/30 px-1.5 py-0.5 text-[10px] text-accent/80 transition-colors hover:border-accent/60 hover:text-accent"
        >
          <BookOpen size={11} />
          去学习
        </button>
      )}
    </div>
  );
}

/**
 * 学习计划（AeroMind 10 周路线）
 * 计划文案由后端随版本下发，勾选进度按用户存库；首次完成才加 XP。
 */
export default function StudyPlanPage() {
  const userId = useAppStore((s) => s.userId);
  const setUser = useAppStore((s) => s.setUser);
  const knowledgeNodes = useAppStore((s) => s.knowledgeNodes);
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const navigate = useNavigate();

  const [plan, setPlan] = useState<StudyPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingTask, setPendingTask] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ 'week-1': true });

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchStudyPlan(userId)
      .then((data) => {
        if (alive) setPlan(data);
      })
      .catch((reason: unknown) => {
        console.warn('学习计划加载失败', reason);
        if (alive) setError('学习计划加载失败，请确认后端已启动。');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  const toggleExpanded = (key: string) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // 计划任务关联到知识点时，直接跳到对应路线关卡，避免两套进度各走各的
  const studyNode = (nodeId?: string | null) => {
    const node = knowledgeNodes.find((item) => item.id === nodeId);
    const route = node && ROUTES.find((item) => item.category === node.category);
    if (!node || !route) return undefined;
    return () => {
      setActivePartId(node.id);
      navigate(`/route/${route.id}`);
    };
  };
  const studyNodeTitle = (nodeId?: string | null) =>
    knowledgeNodes.find((item) => item.id === nodeId)?.title;

  const handleToggle = async (taskId: string, done: boolean) => {
    if (!plan || !userId || pendingTask) return;
    const snapshot = plan;
    setPendingTask(taskId);
    setError(null);
    setPlan(markTask(plan, taskId, done));
    try {
      const result = await toggleStudyTask(userId, taskId, done);
      setPlan((prev) =>
        prev
          ? { ...prev, completed: result.completedCount, percent: result.percent }
          : prev,
      );
      if (result.xpAwarded > 0) {
        // 服务端已加分，这里只校准一次，避免本地 XP 与服务端漂移
        fetchUser(userId)
          .then((user) => {
            if (user) setUser(user);
          })
          .catch((reason: unknown) => console.warn('XP 校准失败', reason));
      }
    } catch (reason) {
      console.warn('学习计划进度保存失败', reason);
      setPlan(snapshot);
      setError('进度保存失败，请确认后端已启动。');
    } finally {
      setPendingTask(null);
    }
  };

  const totalDone = plan?.completed ?? 0;
  const totalTasks = plan?.total ?? 0;
  const percent = plan?.percent ?? 0;

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex items-start gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
          <CalendarCheck size={17} />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-slate-100">
            {plan?.title ?? '学习计划'}
          </h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            {plan?.subtitle ?? '10 周路线：从跑起来，到能解释为什么运行、在哪里失败。'}
          </p>
        </div>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-300">
          {error}
        </p>
      )}

      {loading && !plan ? (
        <div className="flex items-center gap-2 rounded-xl border border-line bg-panel/60 px-5 py-10 text-xs text-slate-400">
          <Loader2 size={14} className="animate-spin text-accent" /> 正在加载学习计划…
        </div>
      ) : (
        plan && (
          <>
            {/* 总进度 */}
            <section className="mb-5 rounded-xl border border-line bg-panel/70 p-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500">
                    总进度
                  </p>
                  <p className="mt-1 text-2xl font-semibold text-slate-100">
                    {percent}%
                    <span className="ml-2 text-xs font-normal text-slate-500">
                      {totalDone} / {totalTasks} 项
                    </span>
                  </p>
                </div>
                <p className="text-[11px] text-slate-500">
                  每完成一项 +{plan.xpPerTask} XP · 仅首次完成计分
                </p>
              </div>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-400 transition-all duration-500"
                  style={{ width: `${Math.min(percent, 100)}%` }}
                />
              </div>
              {!userId && (
                <p className="mt-3 flex items-center gap-1.5 text-[11px] text-amber-300/80">
                  <AlertTriangle size={11} />
                  未取得登录用户，可以浏览计划，但勾选进度不会保存。
                </p>
              )}
            </section>

            {/* 十周路线 */}
            <section className="space-y-3">
              {plan.weeks.map((week) => {
                const key = `week-${week.week}`;
                const open = expanded[key] ?? false;
                const grouped: Record<StudyTaskKind, StudyTask[]> = {
                  GOAL: week.tasks.filter((task) => task.kind === 'GOAL'),
                  PRACTICE: week.tasks.filter((task) => task.kind === 'PRACTICE'),
                  ACCEPTANCE: week.tasks.filter((task) => task.kind === 'ACCEPTANCE'),
                };
                return (
                  <div
                    key={key}
                    className="overflow-hidden rounded-xl border border-line bg-panel/70"
                  >
                    <button
                      type="button"
                      onClick={() => toggleExpanded(key)}
                      aria-expanded={open}
                      className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-white/5"
                    >
                      {open ? (
                        <ChevronDown size={14} className="shrink-0 text-slate-500" />
                      ) : (
                        <ChevronRight size={14} className="shrink-0 text-slate-500" />
                      )}
                      <span className="shrink-0 rounded border border-line px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                        W{week.week}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13px] text-slate-200">
                        {week.title}
                      </span>
                      <span
                        className={[
                          'shrink-0 rounded-full border px-2 py-0.5 text-[10px]',
                          week.done
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            : 'border-line bg-slate-900/40 text-slate-500',
                        ].join(' ')}
                      >
                        {week.completed}/{week.total}
                        {week.done ? ' 已完成' : ''}
                      </span>
                    </button>

                    {open && (
                      <div className="border-t border-line px-5 py-4">
                        <div className="space-y-3">
                          {(['GOAL', 'PRACTICE', 'ACCEPTANCE'] as StudyTaskKind[]).map(
                            (kind) => {
                              const Icon = KIND_ICON[kind];
                              return (
                                <div key={kind}>
                                  <span
                                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${KIND_STYLE[kind]}`}
                                  >
                                    <Icon size={10} />
                                    {KIND_LABEL[kind]}
                                  </span>
                                  <div className="mt-1.5 space-y-0.5">
                                    {grouped[kind].map((task) => (
                                      <TaskRow
                                        key={task.id}
                                        task={task}
                                        label={`${KIND_LABEL[kind]}：${task.text}`}
                                        disabled={!userId || pendingTask !== null}
                                        pending={pendingTask === task.id}
                                        onToggle={handleToggle}
                                        onStudy={studyNode(task.nodeId)}
                                        nodeTitle={studyNodeTitle(task.nodeId)}
                                      />
                                    ))}
                                  </div>
                                </div>
                              );
                            },
                          )}
                        </div>

                        {week.note && (
                          <p className="mt-3 rounded-lg border border-line bg-slate-900/40 px-3 py-2 text-[11px] leading-5 text-slate-400">
                            {week.note}
                          </p>
                        )}

                        <p className="mt-3 border-t border-line pt-2 text-[11px] text-slate-500">
                          交付物：<span className="text-slate-300">{week.deliverable}</span>
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </section>

            {/* 第一周逐日安排 */}
            <section className="mt-5 overflow-hidden rounded-xl border border-line bg-panel/70">
              <button
                type="button"
                onClick={() => toggleExpanded('daily')}
                aria-expanded={expanded.daily ?? false}
                className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-white/5"
              >
                {expanded.daily ? (
                  <ChevronDown size={14} className="text-slate-500" />
                ) : (
                  <ChevronRight size={14} className="text-slate-500" />
                )}
                <span className="flex-1 text-[13px] text-slate-200">第一周逐日安排</span>
                <span className="text-[10px] text-slate-500">
                  {plan.daily.filter((item) => item.done).length}/{plan.daily.length}
                </span>
              </button>

              {expanded.daily && (
                <div className="border-t border-line px-5 py-4">
                  <p className="mb-3 text-[11px] leading-5 text-slate-500">
                    每天 15 分钟概念 → 30 分钟实践 → 15 分钟复述与验收。D4 的 15 个词：
                    {plan.dailyTerms.join('、')}。
                  </p>
                  <div className="space-y-2">
                    {plan.daily.map((item) => {
                      const task: StudyTask = {
                        id: item.id,
                        kind: 'PRACTICE',
                        text: item.practice,
                        done: item.done,
                      };
                      return (
                        <div
                          key={item.id}
                          className="rounded-lg border border-line bg-slate-900/30 px-3 py-2"
                        >
                          <div className="flex items-center gap-2">
                            <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                              {item.day}
                            </span>
                            <span className="text-[12px] text-slate-200">{item.concept}</span>
                          </div>
                          <div className="mt-1.5">
                            <TaskRow
                              task={task}
                              label={`${item.day} 实践：${item.practice}`}
                              disabled={!userId || pendingTask !== null}
                              pending={pendingTask === item.id}
                              onToggle={handleToggle}
                            />
                          </div>
                          <p className="pl-6 text-[11px] leading-5 text-slate-500">
                            复述 / 验收：{item.review}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* 基础补强 */}
            <section className="mt-4 overflow-hidden rounded-xl border border-line bg-panel/70">
              <button
                type="button"
                onClick={() => toggleExpanded('basics')}
                aria-expanded={expanded.basics ?? false}
                className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-white/5"
              >
                {expanded.basics ? (
                  <ChevronDown size={14} className="text-slate-500" />
                ) : (
                  <ChevronRight size={14} className="text-slate-500" />
                )}
                <span className="flex-1 text-[13px] text-slate-200">穿插补齐的基础</span>
                <span className="text-[10px] text-slate-500">
                  {plan.basics.filter((item) => item.done).length}/{plan.basics.length}
                </span>
              </button>
              {expanded.basics && (
                <div className="space-y-0.5 border-t border-line px-5 py-4">
                  {plan.basics.map((item) => (
                    <TaskRow
                      key={item.id}
                      task={{ id: item.id, kind: 'GOAL', text: item.text, done: item.done }}
                      label={`基础：${item.text}`}
                      disabled={!userId || pendingTask !== null}
                      pending={pendingTask === item.id}
                      onToggle={handleToggle}
                    />
                  ))}
                  <p className="mt-2 border-t border-line pt-2 text-[11px] leading-5 text-slate-500">
                    学到再补：{plan.deferred[0]}
                  </p>
                  <p className="text-[11px] leading-5 text-slate-500">
                    暂缓：{plan.deferred[1]}
                  </p>
                </div>
              )}
            </section>

            {/* 资料 */}
            <section className="mt-4 overflow-hidden rounded-xl border border-line bg-panel/70">
              <button
                type="button"
                onClick={() => toggleExpanded('materials')}
                aria-expanded={expanded.materials ?? false}
                className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-white/5"
              >
                {expanded.materials ? (
                  <ChevronDown size={14} className="text-slate-500" />
                ) : (
                  <ChevronRight size={14} className="text-slate-500" />
                )}
                <span className="flex flex-1 items-center gap-1.5 text-[13px] text-slate-200">
                  <BookOpen size={13} className="text-accent" />
                  精选学习资料
                </span>
                <span className="text-[10px] text-slate-500">{plan.materials.length} 份</span>
              </button>
              {expanded.materials && (
                <div className="grid gap-2 border-t border-line px-5 py-4 md:grid-cols-2">
                  {plan.materials.map((item) => (
                    <a
                      key={item.url}
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="group rounded-lg border border-line bg-slate-900/30 px-3 py-2 transition-colors hover:border-accent/40"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] uppercase tracking-wider text-slate-500">
                          {item.topic}
                        </span>
                        <ExternalLink
                          size={11}
                          className="text-slate-600 group-hover:text-accent"
                        />
                      </div>
                      <p className="mt-0.5 text-[12px] text-slate-200 group-hover:text-accent">
                        {item.name}
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500">{item.usage}</p>
                    </a>
                  ))}
                </div>
              )}
            </section>

            {/* 边界 */}
            <section className="mt-4 rounded-xl border border-line bg-panel/50 p-5">
              <h3 className="flex items-center gap-1.5 text-[12px] font-medium text-slate-300">
                <AlertTriangle size={13} className="text-amber-400" />
                学习练习边界
              </h3>
              <ul className="mt-2 space-y-1.5">
                {plan.boundaries.map((text) => (
                  <li
                    key={text}
                    className="flex gap-2 text-[11px] leading-5 text-slate-400"
                  >
                    <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-slate-600" />
                    {text}
                  </li>
                ))}
              </ul>
            </section>
          </>
        )
      )}
    </div>
  );
}
