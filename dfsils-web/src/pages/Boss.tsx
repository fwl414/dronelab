import {
  BookOpen,
  Briefcase,
  Cable,
  Compass,
  Layers,
  Loader2,
  Star,
  Swords,
  TerminalSquare,
  Trophy,
  XCircle,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  fetchBadges,
  fetchBoss,
  submitBossAttempt,
  type BadgeList,
  type BossAttemptResult,
  type BossOverview,
} from '../api/game';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';

const BADGE_ICONS: Record<string, LucideIcon> = {
  compass: Compass,
  book: BookOpen,
  cable: Cable,
  terminal: TerminalSquare,
  briefcase: Briefcase,
  swords: Swords,
  star: Star,
  layers: Layers,
};

const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];

/**
 * Boss 战 + 徽章
 * Boss 题目由后端从三个分类的已发布随堂题中抽取，答案只在服务端；
 * 徽章进度全部由真实行为推导，不写死“已获得”。
 */
export default function Boss() {
  const userId = useAppStore((s) => s.userId);
  const setUser = useAppStore((s) => s.setUser);

  const [boss, setBoss] = useState<BossOverview | null>(null);
  const [badges, setBadges] = useState<BadgeList | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<BossAttemptResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [badgeError, setBadgeError] = useState<string | null>(null);

  const loadBadges = async (id: string) => {
    try {
      setBadges(await fetchBadges(id));
      setBadgeError(null);
    } catch (badgeLoadError) {
      console.warn('徽章加载失败', badgeLoadError);
      setBadgeError('徽章数据加载失败，刷新页面可重试。');
    }
  };

  useEffect(() => {
    let alive = true;
    fetchBoss(userId)
      .then((data) => {
        if (alive) setBoss(data);
      })
      .catch((loadError: unknown) => {
        console.warn('Boss 配置加载失败', loadError);
        if (alive) setError('Boss 配置加载失败，请确认后端已启动');
      });
    if (userId) void loadBadges(userId);
    return () => {
      alive = false;
    };
  }, [userId]);

  const choose = (quizId: string, index: number) => {
    setAnswers((prev) => ({ ...prev, [quizId]: index }));
    setResult(null);
  };

  const answeredCount = boss
    ? boss.questions.filter((question) => answers[question.quizId] !== undefined).length
    : 0;
  const allAnswered = Boolean(boss) && answeredCount === (boss?.questions.length ?? 0);

  const handleSubmit = async () => {
    if (!boss) return;
    if (!userId) {
      setError('后端用户尚未就绪，请确认 FastAPI 服务已启动');
      return;
    }
    if (!allAnswered) {
      setError('还有题目未作答，全部选完才能提交');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const attempt = await submitBossAttempt(
        userId,
        boss.questions.map((question) => ({
          quizId: question.quizId,
          selectedIndex: answers[question.quizId],
        })),
        boss.boss.id,
      );
      setResult(attempt);
      setBoss((prev) =>
        prev
          ? {
              ...prev,
              state: {
                ...prev.state,
                defeated: attempt.defeated,
                attempts: prev.state.attempts + 1,
                bestScore: Math.max(prev.state.bestScore, attempt.score),
              },
            }
          : prev,
      );
      await loadBadges(userId);
      if (attempt.xpAwarded > 0) {
        fetchUser(userId)
          .then((user) => {
            if (user) setUser(user);
          })
          .catch((reason: unknown) => console.warn('XP 刷新失败，后端已记账', reason));
      }
    } catch (submitError) {
      console.error('Boss 提交失败', submitError);
      setError('提交失败，请确认后端已启动');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex items-start gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-500/10 text-rose-400">
          <Swords size={17} />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Boss 战</h2>
          <p className="text-xs text-slate-500">
            跨分类综合测验 · 正确率 ≥ {boss?.boss.passLine ?? 80}% 通关 · 徽章由真实学习行为推导
          </p>
        </div>
      </div>

      {!boss ? (
        <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">{error ?? '正在加载 Boss 配置…'}</p>
        </div>
      ) : !boss.available ? (
        <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">{boss.message ?? '当前没有可用的 Boss 题目。'}</p>
        </div>
      ) : (
        <>
          {/* 上次挑战结果 */}
          {result && (
            <section
              className={[
                'mb-5 rounded-xl border px-5 py-4',
                result.passed
                  ? 'border-emerald-500/30 bg-emerald-500/10'
                  : 'border-rose-500/30 bg-rose-500/10',
              ].join(' ')}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {result.passed ? (
                    <Trophy size={20} className="text-emerald-400" />
                  ) : (
                    <XCircle size={20} className="text-rose-400" />
                  )}
                  <div>
                    <p
                      className={
                        result.passed
                          ? 'text-sm font-medium text-emerald-300'
                          : 'text-sm font-medium text-rose-300'
                      }
                    >
                      {result.passed ? 'Boss 通关' : '挑战失败'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      正确 {result.correctCount}/{result.total} · {result.feedback}
                    </p>
                  </div>
                </div>
                <div className="flex items-end gap-4">
                  <div className="text-right">
                    <p className="text-3xl font-semibold text-slate-100">{result.score}</p>
                    <p className="text-[10px] text-slate-500">正确率 %</p>
                  </div>
                  {result.xpAwarded > 0 && (
                    <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 font-mono text-[11px] text-amber-300">
                      +{result.xpAwarded} XP
                    </span>
                  )}
                </div>
              </div>
            </section>
          )}

          <div className="grid gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
            {/* 左列：Boss 信息 */}
            <section className="space-y-5">
              <div className="rounded-xl border border-line bg-panel/70 p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium text-slate-100">{boss.boss.name}</h3>
                  <span
                    className={[
                      'rounded-full border px-2.5 py-0.5 text-[10px]',
                      boss.state.defeated
                        ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                        : 'border-slate-600 bg-slate-800/60 text-slate-400',
                    ].join(' ')}
                  >
                    {boss.state.defeated ? '已通关' : '未通关'}
                  </span>
                </div>
                <p className="mt-1 text-[11px] uppercase tracking-wider text-slate-500">
                  {boss.boss.subtitle}
                </p>
                <p className="mt-3 text-[12px] leading-6 text-slate-400">{boss.boss.description}</p>

                <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-line bg-slate-900/40 py-2">
                    <dt className="text-[10px] text-slate-500">挑战次数</dt>
                    <dd className="mt-0.5 text-sm text-slate-200">{boss.state.attempts}</dd>
                  </div>
                  <div className="rounded-lg border border-line bg-slate-900/40 py-2">
                    <dt className="text-[10px] text-slate-500">最高分</dt>
                    <dd className="mt-0.5 text-sm text-slate-200">{boss.state.bestScore}</dd>
                  </div>
                  <div className="rounded-lg border border-line bg-slate-900/40 py-2">
                    <dt className="text-[10px] text-slate-500">通关线</dt>
                    <dd className="mt-0.5 text-sm text-slate-200">{boss.boss.passLine}%</dd>
                  </div>
                </dl>

                <div className="mt-4 flex items-center justify-between text-[11px] text-slate-500">
                  <span>答题进度</span>
                  <span className="font-mono">
                    {answeredCount}/{boss.questions.length}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all duration-500"
                    style={{ width: `${(answeredCount / boss.questions.length) * 100}%` }}
                  />
                </div>

                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={busy || !allAnswered}
                  className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg border border-rose-400/40 bg-rose-500/10 py-2 text-sm text-rose-300 transition-colors hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <Swords size={15} />}
                  {boss.state.defeated ? '再次挑战' : '开战'}
                </button>
                <p className="mt-2 text-center text-[10px] text-slate-600">
                  每题答对 +{boss.boss.xpPerCorrect} XP，首次通关额外 +{boss.boss.clearBonusXp}{' '}
                  XP
                </p>
              </div>
            </section>

            {/* 右列：题目 */}
            <section className="space-y-3">
              {boss.questions.map((question, index) => {
                const detail = result?.details.find((item) => item.quizId === question.quizId);
                const selected = answers[question.quizId];
                return (
                  <article
                    key={question.quizId}
                    className={[
                      'rounded-xl border bg-panel/70 p-5',
                      detail?.correct
                        ? 'border-emerald-500/30'
                        : detail
                          ? 'border-rose-500/30'
                          : 'border-line',
                    ].join(' ')}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-500">
                        <span className="rounded border border-line px-1.5 py-0.5">
                          {question.categoryLabel}
                        </span>
                        <span>难度 {question.difficulty}</span>
                        <span>· {question.nodeTitle}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        {detail && (
                          <span
                            className={[
                              'rounded px-1.5 py-0.5 text-[10px]',
                              detail.correct
                                ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                : 'border border-rose-500/30 bg-rose-500/10 text-rose-300',
                            ].join(' ')}
                          >
                            {detail.correct ? '答对' : '答错'}
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-slate-600">
                          #{index + 1}
                        </span>
                      </div>
                    </div>

                    <p className="mt-3 text-sm leading-6 text-slate-200">{question.question}</p>

                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {question.options.map((option, optionIndex) => {
                        const isSelected = selected === optionIndex;
                        const isAnswer = detail?.answerIndex === optionIndex;
                        return (
                          <button
                            key={option}
                            type="button"
                            disabled={busy}
                            onClick={() => choose(question.quizId, optionIndex)}
                            className={[
                              'flex items-start gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                              detail && isAnswer
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                                : detail && isSelected
                                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                                  : isSelected
                                    ? 'border-accent/60 bg-accent/10 text-accent'
                                    : 'border-line bg-slate-900/40 text-slate-300 hover:border-slate-600',
                            ].join(' ')}
                          >
                            <span className="mt-0.5 font-mono text-[10px] text-slate-500">
                              {OPTION_LABELS[optionIndex] ?? optionIndex + 1}
                            </span>
                            <span>{option}</span>
                          </button>
                        );
                      })}
                    </div>

                    {detail?.explanation && (
                      <p className="mt-3 rounded-lg border border-line bg-slate-900/40 px-3 py-2 text-[11px] leading-5 text-slate-400">
                        解析：{detail.explanation}
                      </p>
                    )}
                  </article>
                );
              })}
            </section>
          </div>

          {/* 徽章 */}
          <section className="mt-6 rounded-xl border border-line bg-panel/70 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Trophy size={16} className="text-amber-300" />
                <h3 className="text-sm font-medium text-slate-100">成就徽章</h3>
              </div>
              <span className="text-[11px] text-slate-500">
                {badges ? `已获得 ${badges.earnedCount} / ${badges.total}` : '加载中…'}
              </span>
            </div>

            {badgeError && <p className="mt-3 text-xs text-amber-400/80">{badgeError}</p>}

            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {(badges?.badges ?? []).map((badge) => {
                const Icon = BADGE_ICONS[badge.icon] ?? Star;
                const percent = Math.min(100, Math.round((badge.progress / badge.target) * 100));
                return (
                  <div
                    key={badge.code}
                    className={[
                      'rounded-xl border p-4 transition-colors',
                      badge.earned
                        ? 'border-amber-400/30 bg-amber-400/5'
                        : 'border-line bg-slate-900/30',
                    ].join(' ')}
                  >
                    <div className="flex items-start justify-between">
                      <div
                        className={[
                          'flex h-9 w-9 items-center justify-center rounded-lg',
                          badge.earned
                            ? 'bg-amber-400/15 text-amber-300'
                            : 'bg-slate-800/60 text-slate-500',
                        ].join(' ')}
                      >
                        <Icon size={16} />
                      </div>
                      <span
                        className={[
                          'rounded-full border px-2 py-0.5 text-[10px]',
                          badge.earned
                            ? 'border-amber-400/30 bg-amber-400/10 text-amber-300'
                            : 'border-line text-slate-500',
                        ].join(' ')}
                      >
                        {badge.earned ? '已获得' : '未获得'}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-slate-200">{badge.name}</p>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-5 text-slate-500">
                      {badge.description}
                    </p>
                    <div className="mt-3">
                      <div className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>{badge.requirement}</span>
                        <span className="font-mono">
                          {Math.min(badge.progress, badge.target)}/{badge.target}
                        </span>
                      </div>
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={[
                            'h-full rounded-full transition-all duration-500',
                            badge.earned
                              ? 'bg-gradient-to-r from-amber-400 to-yellow-300'
                              : 'bg-slate-600',
                          ].join(' ')}
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}

      {error && boss && (
        <p className="mt-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          <XCircle size={13} />
          {error}
        </p>
      )}
      {!userId && (
        <p className="mt-3 text-[11px] text-amber-400/80">
          后端用户尚未就绪，当前只能浏览 Boss 题目，无法提交答卷。
        </p>
      )}
    </div>
  );
}
