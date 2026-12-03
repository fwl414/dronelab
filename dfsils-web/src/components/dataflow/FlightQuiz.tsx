import { Check, RotateCcw, Star, Target, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { fetchTwinLog, fetchTwinLogs, type TwinLogInfo } from '../../api/twin';
import { REAL_VEHICLES } from '../../data/realVehicle';
import {
  buildFlightQuiz,
  readQuizRecord,
  saveQuizRecord,
  starsFor,
  type FlightQuizRecord,
} from '../../lib/flightQuiz';
import { analyzeTwinFlight, type TwinReplay } from '../../lib/twinReplay';

function Stars({ value, total = 3 }: { value: number; total?: number }) {
  return (
    <span
      className="inline-flex items-center gap-0.5"
      aria-label={`${value} 星，共 ${total} 星`}
    >
      {Array.from({ length: total }, (_, index) => (
        <Star
          key={index}
          size={12}
          aria-hidden="true"
          className={index < value ? 'text-amber-300' : 'text-slate-600'}
          fill={index < value ? 'currentColor' : 'none'}
        />
      ))}
    </span>
  );
}

/** 下拉里的短名，保留机型编号、帧数与时长 */
function logLabel(log: TwinLogInfo): string {
  const model = /^twin_log_(\d+)/.exec(log.name)?.[1] ?? log.name.replace(/\.jsonl$/i, '');
  return `#${model} · ${log.frames} 帧 / ${log.durationS.toFixed(0)} s`;
}

/**
 * 回放判读关卡：从真机日志出三道题（首次告警 / 峰值速度区间 / 悬停占比），
 * 作答后按答对题数评星，并把成绩写进 localStorage，换日志会重新出题。
 */
export default function FlightQuiz() {
  const [logs, setLogs] = useState<TwinLogInfo[]>([]);
  const [logName, setLogName] = useState('');
  const [replay, setReplay] = useState<TwinReplay | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [record, setRecord] = useState<FlightQuizRecord | null>(null);

  // 先列日志，再默认打开第一份；后端不可用时给出降级提示
  useEffect(() => {
    let cancelled = false;
    fetchTwinLogs()
      .then(({ files }) => {
        if (cancelled) return;
        setLogs(files);
        if (files.length > 0) {
          setLogName(files[0].name);
        } else {
          setLoading(false);
          setError('后端未启动，或日志目录里没有可出题的架次');
        }
      })
      .catch((cause) => {
        if (cancelled) return;
        setLoading(false);
        setError((cause as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 切换日志时重新载入并清空作答，历史成绩按日志分别保存
  useEffect(() => {
    if (!logName) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setAnswers({});
    setSubmitted(false);
    fetchTwinLog(logName)
      .then((data) => {
        if (cancelled) return;
        setReplay(data);
        setRecord(readQuizRecord(data.source));
      })
      .catch((cause) => {
        if (!cancelled) setError((cause as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [logName]);

  const questions = useMemo(
    () =>
      replay
        ? buildFlightQuiz(replay, analyzeTwinFlight(replay, REAL_VEHICLES[replay.vehicle]))
        : [],
    [replay],
  );
  const correctCount = questions.filter((item) => answers[item.id] === item.answer).length;
  const answeredCount = questions.filter((item) => answers[item.id] != null).length;
  const allAnswered = questions.length > 0 && answeredCount === questions.length;

  const submit = () => {
    if (!replay || !allAnswered || submitted) return;
    setSubmitted(true);
    setRecord(saveQuizRecord(replay.source, starsFor(correctCount, questions.length)));
  };

  const retry = () => {
    setAnswers({});
    setSubmitted(false);
  };

  return (
    <section className="mt-5 rounded-xl border border-line bg-panel/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs text-slate-300">
          <Target size={13} className="text-accent" />
          飞行判读 · 回放关卡
          <span className="hidden text-[10px] text-slate-600 sm:inline">
            从真机日志出题：首次告警 / 峰值速度 / 悬停占比
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
          {logs.length > 1 && (
            <label className="flex items-center gap-1">
              日志
              <select
                value={logName}
                onChange={(event) => setLogName(event.target.value)}
                disabled={loading}
                aria-label="选择判读关卡日志"
                className="max-w-[220px] rounded border border-line/70 bg-slate-950/80 px-1 py-0.5 text-[10px] text-slate-200 disabled:opacity-60"
              >
                {logs.map((item) => (
                  <option key={item.name} value={item.name}>
                    {logLabel(item)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {record && (
            <span className="flex items-center gap-1">
              历史最佳
              <Stars value={record.bestStars} />
              <span className="tabular-nums">· 挑战 {record.attempts} 次</span>
            </span>
          )}
        </div>
      </div>

      {error ? (
        <p className="mt-3 rounded border border-dashed border-line px-3 py-2 text-[11px] text-slate-500">
          {error}
        </p>
      ) : loading ? (
        <p className="mt-3 text-[11px] text-slate-500">正在载入真机日志并出题…</p>
      ) : (
        <>
          <div className="mt-3 grid gap-2 lg:grid-cols-3">
            {questions.map((item, questionIndex) => {
              const chosen = answers[item.id];
              return (
                <div
                  key={item.id}
                  className="rounded-lg border border-line/70 bg-slate-950/40 p-2.5"
                >
                  <p className="text-[11px] leading-snug text-slate-200">
                    <span className="mr-1 font-mono text-slate-500">
                      {String(questionIndex + 1).padStart(2, '0')}
                    </span>
                    {item.prompt}
                  </p>
                  <div className="mt-1.5 grid gap-1">
                    {item.options.map((option, optionIndex) => {
                      const selected = chosen === optionIndex;
                      const correct = submitted && optionIndex === item.answer;
                      const wrong = submitted && selected && optionIndex !== item.answer;
                      return (
                        <button
                          key={option}
                          type="button"
                          disabled={submitted}
                          onClick={() =>
                            setAnswers((previous) => ({ ...previous, [item.id]: optionIndex }))
                          }
                          aria-pressed={selected}
                          aria-label={`第 ${questionIndex + 1} 题选项 ${String.fromCharCode(
                            65 + optionIndex,
                          )}：${option}`}
                          className={[
                            'flex items-center gap-1.5 rounded border px-1.5 py-1 text-left text-[10px] transition-colors',
                            correct
                              ? 'border-emerald-400/50 bg-emerald-500/10 text-emerald-200'
                              : wrong
                                ? 'border-rose-400/50 bg-rose-500/10 text-rose-200'
                                : selected
                                  ? 'border-accent/50 bg-accent/10 text-slate-100'
                                  : 'border-line/60 text-slate-400 hover:border-accent/30 hover:text-slate-200',
                            submitted ? 'cursor-default' : '',
                          ].join(' ')}
                        >
                          <span
                            aria-hidden="true"
                            className="flex h-3.5 w-3.5 flex-none items-center justify-center rounded-full border border-current text-[8px]"
                          >
                            {String.fromCharCode(65 + optionIndex)}
                          </span>
                          <span className="min-w-0 flex-1">{option}</span>
                          {correct && <Check size={11} aria-hidden="true" />}
                          {wrong && <X size={11} aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                  {submitted && (
                    <p
                      className={`mt-1.5 text-[9px] leading-snug ${
                        chosen === item.answer ? 'text-emerald-300/80' : 'text-rose-300/80'
                      }`}
                    >
                      {chosen === item.answer ? '答对' : '答错'} · {item.explain}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            {submitted ? (
              <>
                <span className="flex items-center gap-1.5 text-[11px] text-slate-300">
                  本次答对
                  <b className="font-mono text-amber-200">
                    {correctCount}/{questions.length}
                  </b>
                  <Stars value={starsFor(correctCount, questions.length)} />
                  {record && (
                    <span className="text-[10px] text-slate-500">
                      历史最佳 {record.bestStars} 星 · 已挑战 {record.attempts} 次
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={retry}
                  aria-label="再做一次判读题"
                  className="inline-flex items-center gap-1 rounded border border-line px-2 py-0.5 text-[10px] text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
                >
                  <RotateCcw size={10} />
                  再答一次
                </button>
              </>
            ) : (
              <>
                <span className="text-[10px] text-slate-500">
                  已答 {answeredCount}/{questions.length} 题 · 答案都能在回放里找到
                </span>
                <button
                  type="button"
                  onClick={submit}
                  disabled={!allAnswered}
                  aria-label="提交判读答案"
                  className="rounded border border-accent/40 bg-accent/10 px-2.5 py-1 text-[11px] text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  提交判读
                </button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
