/**
 * 回放判读关卡：直接用真机日志出题。
 *
 * 题目只问日志里能算出来的事实（首次告警、峰值速度区间、悬停占比），
 * 不引入额外的知识点，做完题再回看回放就能对上答案。
 */

import { analyzeTwinFlight, type TwinFlightSummary, type TwinReplay } from './twinReplay';

export interface FlightQuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  /** 正确选项下标 */
  answer: number;
  /** 提交后展示的解析 */
  explain: string;
}

export interface FlightQuizRecord {
  bestStars: number;
  lastStars: number;
  attempts: number;
  /** 最近一次作答时间，ISO 字符串 */
  updatedAt: string;
}

const ALERT_TITLES = ['电机饱和', '姿态超限', '下降过快', '电压偏低'];
const NO_ALERT = '未检测到明显异常';

/** 把日志里的告警、速度与悬停占比各出一题 */
export function buildFlightQuiz(
  replay: TwinReplay,
  summary: TwinFlightSummary = analyzeTwinFlight(replay),
): FlightQuizQuestion[] {
  const questions: FlightQuizQuestion[] = [];

  // 1. 首次告警：从复盘里取第一条，选项覆盖四类告警
  const firstAlert = summary.alerts[0];
  if (firstAlert) {
    questions.push({
      id: 'alert',
      prompt: '这份日志里首次出现的告警是哪一类？',
      options: ALERT_TITLES,
      answer: Math.max(0, ALERT_TITLES.indexOf(firstAlert.title)),
      explain: `首次告警在 ${firstAlert.t.toFixed(1)} s：${firstAlert.title}（${firstAlert.detail}）。`,
    });
  } else {
    questions.push({
      id: 'alert',
      prompt: '这份日志里有没有触发告警？',
      options: ['电机饱和', '姿态超限', NO_ALERT, '下降过快'],
      answer: 2,
      explain: '整份日志没有出现电机饱和、姿态超限、下降过快或电压偏低。',
    });
  }

  // 2. 峰值速度区间：以 1.5 m/s 为宽度切四段，正确答案落在其中一段
  const width = 1.5;
  const start = Math.max(0, Math.floor((summary.maxSpeedMs - width) / width) * width);
  const options = Array.from(
    { length: 4 },
    (_, index) =>
      `${(start + index * width).toFixed(1)}–${(start + (index + 1) * width).toFixed(1)} m/s`,
  );
  const speedAnswer = Math.min(3, Math.max(0, Math.floor((summary.maxSpeedMs - start) / width)));
  questions.push({
    id: 'speed',
    prompt: '本次飞行的最大水平速度落在哪个区间？',
    options,
    answer: speedAnswer,
    explain: `按相邻帧位置差计算，最大水平速度约 ${summary.maxSpeedMs.toFixed(1)} m/s。`,
  });

  // 3. 悬停占比：油门落在悬停点 ±3% 的帧占比，按四等分选择
  const hoverOptions = ['0–25%', '25–50%', '50–75%', '75–100%'];
  const hoverPercent = summary.hoverRatio * 100;
  questions.push({
    id: 'hover',
    prompt: '油门处于悬停点 ±3% 的时间占比约为多少？',
    options: hoverOptions,
    answer: Math.min(3, Math.max(0, Math.floor(hoverPercent / 25))),
    explain: `悬停帧占比 ${hoverPercent.toFixed(0)}%，其余时间在爬升、机动或下降。`,
  });

  return questions;
}

/** 三题对应三星：答对几题就几颗星，不额外加权 */
export function starsFor(correct: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(total, Math.round(correct)));
}

const STORAGE_PREFIX = 'aeromind.flightQuiz.v1:';

export function quizStorageKey(source: string): string {
  return `${STORAGE_PREFIX}${source}`;
}

/** 读取某份日志的历史成绩；脏数据或未作答时返回 null */
export function readQuizRecord(source: string): FlightQuizRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(quizStorageKey(source));
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<FlightQuizRecord>;
    if (
      typeof data.bestStars !== 'number' ||
      typeof data.lastStars !== 'number' ||
      typeof data.attempts !== 'number'
    ) {
      return null;
    }
    return {
      bestStars: data.bestStars,
      lastStars: data.lastStars,
      attempts: data.attempts,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
    };
  } catch {
    return null;
  }
}

/** 写入本次成绩并返回合并后的记录；localStorage 不可用时只返回内存结果 */
export function saveQuizRecord(source: string, stars: number): FlightQuizRecord {
  const previous = readQuizRecord(source);
  const next: FlightQuizRecord = {
    bestStars: Math.max(previous?.bestStars ?? 0, stars),
    lastStars: stars,
    attempts: (previous?.attempts ?? 0) + 1,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(quizStorageKey(source), JSON.stringify(next));
    } catch {
      // 隐私模式下 localStorage 可能抛错，成绩只在本次会话里展示
    }
  }
  return next;
}
