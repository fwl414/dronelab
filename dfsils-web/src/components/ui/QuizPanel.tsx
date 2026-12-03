import { useEffect, useState } from 'react';
import { fetchNodeQuizzes, submitQuizAttempt, type Quiz, type QuizAttemptResult } from '../../api/quiz';
import { fetchUser } from '../../api/user';
import { useAppStore } from '../../store/useAppStore';

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

interface QuizPanelProps {
  nodeId: string;
}

/**
 * 随堂练习：题目与判卷都在服务端，前端只负责展示与提交。
 * 拉不到题库时整块隐藏，避免在抽屉里出现空的“练习”区。
 */
export function QuizPanel({ nodeId }: QuizPanelProps) {
  const userId = useAppStore((s) => s.userId);
  const setUser = useAppStore((s) => s.setUser);
  const refreshProgress = useAppStore((s) => s.refreshProgress);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [results, setResults] = useState<Record<string, QuizAttemptResult>>({});
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoaded(false);
    setResults({});
    setSubmitError(false);
    fetchNodeQuizzes(nodeId)
      .then((list) => {
        if (!alive) return;
        setQuizzes(list);
        setLoaded(true);
      })
      .catch((error: unknown) => {
        console.warn('随堂练习加载失败', error);
        if (!alive) return;
        setQuizzes([]);
        setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [nodeId]);

  const handleAnswer = async (quiz: Quiz, index: number) => {
    if (!userId || results[quiz.id] || pendingId) return;
    setPendingId(quiz.id);
    setSubmitError(false);
    try {
      const result = await submitQuizAttempt(quiz.id, userId, index);
      setResults((prev) => ({ ...prev, [quiz.id]: result }));
      // 作答会改变关卡进度（通关 / 待巩固），即时刷新一次
      void refreshProgress(userId);
      if (result.xpAwarded > 0) {
        // 服务端已加分，这里只做一次校准，保证 XP 卡片显示服务端真实值
        fetchUser(userId)
          .then((user) => {
            if (user) setUser(user);
          })
          .catch((error: unknown) => console.warn('XP 校准失败', error));
      }
    } catch (error) {
      console.warn('练习提交失败', error);
      // 提交失败时明确提示，并保留题目以便重新作答
      setSubmitError(true);
    } finally {
      setPendingId(null);
    }
  };

  if (!loaded || quizzes.length === 0) return null;

  return (
    <section className="mt-8 border-t border-line pt-5">
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-medium text-slate-100">随堂练习</h3>
        <span className="text-[11px] text-slate-500">{quizzes.length} 题 · 首次答对 +10 XP</span>
      </div>

      {!userId && (
        <p className="mt-2 text-[11px] text-amber-400">未连接后端，作答无法记分。</p>
      )}

      {submitError && (
        <p className="mt-2 text-[11px] text-rose-400">
          作答提交失败，请确认后端已连接后重新选择选项重试。
        </p>
      )}

      <ol className="mt-4 space-y-5">
        {quizzes.map((quiz, questionIndex) => {
          const result = results[quiz.id];
          const pending = pendingId === quiz.id;
          return (
            <li key={quiz.id}>
              <p className="text-[13px] leading-6 text-slate-200">
                {questionIndex + 1}. {quiz.question}
              </p>

              <div className="mt-2 space-y-1.5">
                {quiz.options.map((option, index) => {
                  const isAnswer = result?.answerIndex === index;
                  const isPicked = result?.selectedIndex === index;
                  const stateClass = result
                    ? isAnswer
                      ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200'
                      : isPicked
                        ? 'border-rose-500/50 bg-rose-500/10 text-rose-200'
                        : 'border-line/60 bg-slate-900/30 text-slate-500'
                    : 'border-line bg-slate-900/40 text-slate-300 hover:border-accent/40 hover:text-accent';

                  return (
                    <button
                      key={option}
                      type="button"
                      disabled={Boolean(result) || pending || !userId}
                      onClick={() => void handleAnswer(quiz, index)}
                      className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors disabled:cursor-default ${stateClass}`}
                    >
                      <span className="font-mono text-[10px] text-slate-500">
                        {OPTION_LETTERS[index] ?? index + 1}
                      </span>
                      <span className="flex-1">{option}</span>
                      {pending && isPicked && <span className="text-[10px]">提交中…</span>}
                    </button>
                  );
                })}
              </div>

              {result && (
                <div className="mt-2 rounded-lg border border-line/70 bg-slate-900/40 px-3 py-2">
                  <p
                    className={`text-[11px] font-medium ${
                      result.correct ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {result.correct
                      ? result.xpAwarded > 0
                        ? `答对了，+${result.xpAwarded} XP`
                        : '答对了（本题已加过分）'
                      : `答错了，正确答案是 ${
                          OPTION_LETTERS[result.answerIndex] ?? result.answerIndex + 1
                        }`}
                  </p>
                  {result.explanation && (
                    <p className="mt-1 text-[11px] leading-5 text-slate-400">{result.explanation}</p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
