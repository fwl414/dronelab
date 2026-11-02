import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchNodeQuizzes, submitQuizAttempt } from './quiz';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('quiz api', () => {
  it('拉取题目时把 snake_case 映射为前端字段', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => [
        {
          id: 'q_110',
          node_id: 'serial_01',
          question: '串口通信用什么？',
          options: ['波特率', '电压'],
        },
      ],
    });

    const quizzes = await fetchNodeQuizzes('serial_01');

    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:8000/api/knowledge/serial_01/quizzes',
    );
    expect(quizzes).toEqual([
      { id: 'q_110', nodeId: 'serial_01', question: '串口通信用什么？', options: ['波特率', '电压'] },
    ]);
  });

  it('题库不存在时抛错，交由调用方隐藏练习区', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) });

    await expect(fetchNodeQuizzes('missing')).rejects.toThrow('404');
  });

  it('提交作答时带上 user_id 与选项下标，并解析判卷结果', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        quiz_id: 'q_110',
        node_id: 'serial_01',
        selected_index: 1,
        answer_index: 1,
        correct: true,
        explanation: '必须一致',
        xp_awarded: 10,
        already_credited: false,
      }),
    });

    const result = await submitQuizAttempt('q_110', 'u_1', 1);

    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:8000/api/quizzes/q_110/attempts',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ user_id: 'u_1', selected_index: 1 }),
      }),
    );
    expect(result).toEqual({
      quizId: 'q_110',
      nodeId: 'serial_01',
      selectedIndex: 1,
      answerIndex: 1,
      correct: true,
      explanation: '必须一致',
      xpAwarded: 10,
      alreadyCredited: false,
    });
  });
});
