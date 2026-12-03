import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildFlightQuiz,
  quizStorageKey,
  readQuizRecord,
  saveQuizRecord,
  starsFor,
} from './flightQuiz';
import { analyzeTwinFlight, type TwinReplay } from './twinReplay';

/** 悬停 5 秒、其中 1 秒电机饱和的日志：三道题都有确定答案 */
function makeReplay(): TwinReplay {
  const hover = 0.5132;
  return {
    schema: 'aeromind.replay/1',
    source: 'quiz_test.jsonl',
    vehicle: 'high',
    durationS: 5,
    maxAltitudeM: 10,
    maxSpeedMs: 2,
    frames: Array.from({ length: 6 }, (_, index) => ({
      t: index,
      p: [index * 2, 0, -10] as [number, number, number],
      q: [1, 0, 0, 0] as [number, number, number, number],
      m:
        index === 2
          ? ([0.99, hover, hover, hover] as [number, number, number, number])
          : ([hover, hover, hover, hover] as [number, number, number, number]),
    })),
  };
}

describe('飞行判读关卡', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('按日志算出三道题，答案与复盘一致', () => {
    const replay = makeReplay();
    const summary = analyzeTwinFlight(replay);
    const questions = buildFlightQuiz(replay, summary);

    expect(questions).toHaveLength(3);
    // 首次告警是电机饱和
    expect(questions[0].id).toBe('alert');
    expect(questions[0].options[questions[0].answer]).toBe('电机饱和');
    // 最大水平速度 2 m/s，落在 1.5–3.0 m/s
    expect(questions[1].options[questions[1].answer]).toBe('1.5–3.0 m/s');
    // 5/6 帧悬停，落在 75–100%
    expect(questions[2].options[questions[2].answer]).toBe('75–100%');
    expect(summary.hoverRatio).toBeCloseTo(5 / 6, 6);
  });

  it('答对几题就几颗星，越界时收敛到 0..总题数', () => {
    expect(starsFor(3, 3)).toBe(3);
    expect(starsFor(2, 3)).toBe(2);
    expect(starsFor(0, 3)).toBe(0);
    expect(starsFor(9, 3)).toBe(3);
    expect(starsFor(1, 0)).toBe(0);
  });

  it('成绩按日志分别写入 localStorage，保留历史最佳', () => {
    expect(readQuizRecord('quiz_test.jsonl')).toBeNull();

    const first = saveQuizRecord('quiz_test.jsonl', 1);
    expect(first).toMatchObject({ bestStars: 1, lastStars: 1, attempts: 1 });
    expect(window.localStorage.getItem(quizStorageKey('quiz_test.jsonl'))).toBeTruthy();

    const second = saveQuizRecord('quiz_test.jsonl', 3);
    expect(second).toMatchObject({ bestStars: 3, lastStars: 3, attempts: 2 });

    const third = saveQuizRecord('quiz_test.jsonl', 2);
    expect(third).toMatchObject({ bestStars: 3, lastStars: 2, attempts: 3 });
    expect(readQuizRecord('quiz_test.jsonl')?.bestStars).toBe(3);

    // 另一份日志互不影响
    expect(readQuizRecord('other.jsonl')).toBeNull();
  });
});
