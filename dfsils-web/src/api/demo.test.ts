import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_DEMO', '1');
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('静态演示接口', () => {
  it('开发模式不拦截真实请求', async () => {
    vi.stubEnv('VITE_DEMO', '0');
    vi.stubEnv('PROD', false);
    const { demoResponse } = await import('./demo');
    expect(demoResponse('/api/game/pidlab')).toBeNull();
  });

  it('生产环境未配置后端时自动启用演示', async () => {
    vi.stubEnv('VITE_DEMO', '');
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_API_BASE', '');
    const { demoResponse } = await import('./demo');
    expect(demoResponse('/api/game/pidlab')?.ok).toBe(true);
  });

  it('生产环境配置真实后端后不再拦截请求', async () => {
    vi.stubEnv('VITE_DEMO', '');
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_API_BASE', 'http://127.0.0.1:8000');
    const { demoResponse } = await import('./demo');
    expect(demoResponse('/api/game/pidlab')).toBeNull();
  });

  it.each(['kp', 'ki', 'kd'] as const)('PID 的 %s 参数实际参与计算', async (key) => {
    const { fetchPidLab, simulatePid } = await import('./pidLab');
    const { scenarios } = await fetchPidLab();
    const scenario = scenarios[0];
    const gains = { kp: scenario.kp.default, ki: scenario.ki.default, kd: scenario.kd.default };
    const before = await simulatePid(scenario.id, gains);
    const changed = { ...gains, [key]: scenario[key].maximum };
    const after = await simulatePid(scenario.id, changed);
    expect(before.gains).toEqual(gains);
    expect(after.gains).toEqual(changed);
    expect(after.samples).not.toEqual(before.samples);
    expect(after.samples.every((sample) => Number.isFinite(sample.output))).toBe(true);
  });

  it.each(['altitude', 'yaw'])('PID %s 的扰动生效，清除后恢复无扰动曲线', async (id) => {
    const { simulatePid } = await import('./pidLab');
    const gains = { kp: 1.2, ki: 0.2, kd: 0.15 };
    const baseline = await simulatePid(id, gains);
    const disturbed = await simulatePid(id, gains, null, { time: 2, magnitude: -6 });
    expect(disturbed.samples.filter((sample) => sample.t < 2)).toEqual(
      baseline.samples.filter((sample) => sample.t < 2),
    );
    expect(disturbed.samples).not.toEqual(baseline.samples);
    const cleared = await simulatePid(id, gains, null, { time: 2, magnitude: 0 });
    expect(cleared.samples).toEqual(baseline.samples);
  });

  it('PID 保留零增益，但零响应不能被判为达标，且支持零时刻注入扰动', async () => {
    const { simulatePid } = await import('./pidLab');
    const gains = { kp: 0, ki: 0, kd: 0 };
    const baseline = await simulatePid('altitude', gains);
    expect(baseline.gains).toEqual(gains);
    expect(baseline.samples.every((sample) => sample.output === 0)).toBe(true);
    expect(baseline.passed).toBe(false);
    expect(baseline.score).toBeLessThan(60);
    expect(baseline.metrics.stable).toBe(false);
    expect(baseline.metrics.steadyStateError).toBe(100);
    expect(baseline.suggestions.join('')).not.toMatch(/响应形态不错/);
    const disturbed = await simulatePid('altitude', gains, null, { time: 0, magnitude: 2 });
    expect(disturbed.samples[0].output).toBe(0);
    expect(disturbed.samples[1].output).toBeGreaterThan(0);
  });

  it('上升与收敛指标严格按 10%→90% 和 ±2% 计算，步长为 0.01s', async () => {
    const { simulatePid } = await import('./pidLab');
    const result = await simulatePid('altitude', { kp: 2.75, ki: 0, kd: 0.8 });
    const samples = result.samples;
    expect(samples[1].t - samples[0].t).toBeCloseTo(0.01, 6);

    const t10 = samples.find((sample) => sample.output >= result.target * 0.1)!.t;
    const t90 = samples.find(
      (sample) => sample.t >= t10 && sample.output >= result.target * 0.9,
    )!.t;
    expect(result.metrics.riseTime).toBeCloseTo(t90 - t10, 3);

    const lastOutside = samples.reduce(
      (index, sample, current) =>
        Math.abs(sample.output - result.target) > result.target * 0.02 ? current : index,
      -1,
    );
    const expectedSettle =
      lastOutside < 0 ? 0 : lastOutside < samples.length - 3
        ? Number(((lastOutside + 1) * 0.01).toFixed(3))
        : null;
    expect(result.metrics.settlingTime).toBe(expectedSettle);
    expect(result.passed).toBe(true);
  });

  it.each([
    ['altitude', { kp: 2.75, ki: 0, kd: 0.8 }],
    ['yaw', { kp: 1, ki: 0, kd: 0.2 }],
  ])('%s 场景存在可达标参数，且达标必须满足全部指标', async (id, gains) => {
    const { fetchPidLab, simulatePid } = await import('./pidLab');
    const { scenarios } = await fetchPidLab();
    const scenario = scenarios.find((item) => item.id === id)!;
    const result = await simulatePid(id, gains);
    expect(result.passed).toBe(true);
    expect(result.metrics.stable).toBe(true);
    expect(result.metrics.overshoot).toBeLessThanOrEqual(scenario.thresholds.maxOvershoot);
    expect(result.metrics.steadyStateError).toBeLessThanOrEqual(scenario.thresholds.maxSteadyError);
    expect(result.metrics.riseTime).toBeLessThanOrEqual(scenario.thresholds.targetRise);
    expect(result.metrics.settlingTime).toBeLessThanOrEqual(scenario.thresholds.targetSettle);
    expect(result.score).toBeGreaterThanOrEqual(scenario.thresholds.passLine);
  });

  it('静态演示提供可运行的姿态角环：单位 rad、目标 1.0，参考增益可达标', async () => {
    const { fetchPidLab, simulatePid } = await import('./pidLab');
    const { scenarios } = await fetchPidLab();
    const scenario = scenarios.find((item) => item.id === 'pid_attitude')!;
    expect(scenario.unit).toBe('rad');
    expect(scenario.target).toBe(1);

    const result = await simulatePid('pid_attitude', { kp: 0.7, ki: 0, kd: 0.2 });
    expect(result.passed).toBe(true);
    expect(result.metrics.overshoot).toBeLessThanOrEqual(scenario.thresholds.maxOvershoot);
    expect(result.metrics.riseTime).toBeLessThanOrEqual(scenario.thresholds.targetRise);
    expect(result.metrics.settlingTime).toBeLessThanOrEqual(scenario.thresholds.targetSettle);
    expect(result.score).toBeGreaterThanOrEqual(scenario.thresholds.passLine);
  });

  it('PID 尝试次数累计、最佳成绩只升不降、通关状态不会回退', async () => {
    const { fetchPidLab, simulatePid } = await import('./pidLab');
    const passing = await simulatePid('altitude', { kp: 2.75, ki: 0, kd: 0.8 });
    const failing = await simulatePid('altitude', { kp: 0, ki: 0, kd: 0 });
    expect(passing.passed).toBe(true);
    expect(failing.passed).toBe(false);
    expect(failing.attempts).toBe(passing.attempts + 1);
    expect(failing.bestScore).toBe(passing.score);

    const overview = await fetchPidLab();
    const scenario = overview.scenarios.find((item) => item.id === 'altitude')!;
    expect(scenario.solved).toBe(true);
    expect(scenario.attempts).toBe(failing.attempts);
    expect(scenario.bestScore).toBe(passing.score);
    expect(overview.solvedCount).toBe(1);
    expect(overview.xpPerScenario).toBe(0);
  });

  it('静态黑匣子与 XP 在会话内真实更新，可被复盘页读取', async () => {
    const { demoResponse } = await import('./demo');
    const { fetchDiscoveredPartIds } = await import('./user');
    const { validateWiring } = await import('./game');

    const before = await demoResponse('/api/users/u_demo')!.json();
    const updated = await demoResponse('/api/users/u_demo/xp', {
      method: 'POST',
      body: JSON.stringify({ amount: 5 }),
    })!.json();
    expect(updated.xp).toBe(before.xp + 5);
    expect((await demoResponse('/api/users/u_demo')!.json()).xp).toBe(before.xp + 5);

    const written = await demoResponse('/api/action-logs', {
      method: 'POST',
      body: JSON.stringify({
        user_id: 'u_demo',
        session_id: 'lab_explore',
        action_type: 'PART_DISCOVER',
        payload: { nodeId: 'motor_01' },
      }),
    })!.json();
    expect(written.id).toMatch(/^log_demo_/);
    expect(written.session_id).toBe('lab_explore');
    expect(await fetchDiscoveredPartIds('u_demo')).toEqual(['motor_01']);

    const taskId = (await (await import('./game')).fetchWiringTasks())[0].id;
    await validateWiring({ taskId, startPort: 'fc_5v', endPort: 'rx_gnd', userId: 'u_demo' });
    await validateWiring({ taskId, startPort: 'fc_5v', endPort: 'rx_5v', userId: 'u_demo' });
    const wiring = await demoResponse('/api/action-logs?user_id=u_demo&session_id=wiring')!.json();
    expect(wiring).toHaveLength(2);
    expect(wiring.map((log: { payload: { correct: boolean } }) => log.payload.correct)).toEqual([
      false,
      true,
    ]);
    expect((await demoResponse('/api/action-logs?user_id=u_demo&action_type=PART_DISCOVER')!.json()))
      .toHaveLength(1);
    expect((await demoResponse('/api/action-logs?user_id=other&session_id=wiring')!.json()))
      .toEqual([]);
  });

  it('面试历史和报告使用真实的空记录结构，不伪造成绩', async () => {
    const { fetchInterviewStats, fetchInterviewHistory } = await import('./interview');
    const stats = await fetchInterviewStats('u_demo');
    expect(stats.total_sessions).toBe(0);
    expect(stats.average_score).toBeNull();
    expect(stats.weak_nodes.slice(0, 5)).toEqual([]);
    expect(Object.values(stats.grade_counts)).toEqual([]);
    expect(stats.trend).toEqual([]);
    expect(await fetchInterviewHistory('u_demo')).toEqual([]);
  });

  it('本地词法搜索返回可解析且有原文依据的结果', async () => {
    const { searchKnowledge } = await import('./knowledge');
    const { mockKnowledge } = await import('../data/mockKnowledge');
    const result = await searchKnowledge('UART', 2);
    expect(result.ragMode).toBe('lexical');
    expect(result.total).toBeGreaterThan(0);
    expect(result.hits.length).toBeLessThanOrEqual(2);
    for (const hit of result.hits) {
      const node = mockKnowledge.find((item) => item.id === hit.nodeId);
      expect(node?.content).toContain(hit.snippet);
      expect(`${node?.title} ${node?.content}`.toLowerCase()).toContain('uart');
    }
    expect((await searchKnowledge('zzznomatch99771')).hits).toEqual([]);
    expect((await searchKnowledge('   ')).hits).toEqual([]);
  });

  it('保留搜索与排查链路由，不把未知 ID 当作首个知识点', async () => {
    const { demoResponse } = await import('./demo');
    expect(await demoResponse('/api/knowledge/link-chains')!.json()).toEqual({ total: 0, chains: [] });
    expect(demoResponse('/api/knowledge/nonexistent')!.status).toBe(404);
    const links = await demoResponse('/api/knowledge/motor_01/links')!.json();
    expect(links.node_id).toBe('motor_01');
    expect(links.causes).toEqual([]);
  });

  it('导师流式入口使用本地摘录，绝不请求后端或伪称模型作答', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const { fetchMentorInfo, askMentorStream } = await import('./mentor');
    const info = await fetchMentorInfo();
    expect(info.llmEnabled).toBe(false);
    expect(info.suggestions.length).toBeGreaterThan(0);
    const onMeta = vi.fn();
    const onDelta = vi.fn();
    const onDone = vi.fn();
    const result = await askMentorStream('UART 接线为什么交叉？', null, { onMeta, onDelta, onDone });
    expect(result?.mode).toBe('retrieval');
    expect(result?.llmEnabled).toBe(false);
    expect(result?.answer).toContain('未调用大模型');
    expect(result?.citations.length).toBeGreaterThan(0);
    expect(onMeta).toHaveBeenCalledOnce();
    expect(onDelta).toHaveBeenCalledWith(result?.answer);
    expect(onDone).toHaveBeenCalledWith(result);
    expect(fetch).not.toHaveBeenCalled();
    const missing = await askMentorStream('zzznomatch99771');
    expect(missing?.lowEvidence).toBe(true);
    expect(missing?.citations).toEqual([]);
  });

  it.each([
    ['GET', '/api/unimplemented'],
    ['POST', '/api/auth/claim'],
    ['POST', '/api/interview/sessions'],
    ['POST', '/api/showcase/posts'],
    ['POST', '/api/showcase/posts/post_demo_2/like'],
    ['POST', '/api/showcase/arenas/arena_demo_2/vote'],
    ['POST', '/api/showcase/crashes'],
  ])('未实现的 %s %s 明确失败，不返回无效成功或访问网络', async (method, path) => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const { requestJson } = await import('./http');
    await expect(requestJson(path, { method })).rejects.toMatchObject({ status: 501, message: expect.stringContaining('静态演示不支持') });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('接线闯关拒绝错线，正确连线去重且完成后不伪造云端奖励', async () => {
    const { fetchWiringTasks, validateWiring } = await import('./game');
    const taskId = (await fetchWiringTasks())[0].id;
    const wrong = await validateWiring({ taskId, startPort: 'fc_5v', endPort: 'rx_gnd' });
    expect(wrong.correct).toBe(false);
    expect(wrong.connectedPairs).toEqual([]);
    const pairs = [['fc_5v', 'rx_5v'], ['fc_gnd', 'rx_gnd'], ['fc_s1', 'rx_rx'], ['fc_r1', 'rx_tx']];
    for (const [startPort, endPort] of pairs) {
      expect((await validateWiring({ taskId, startPort, endPort })).correct).toBe(true);
    }
    const duplicate = await validateWiring({ taskId, startPort: 'rx_5v', endPort: 'fc_5v' });
    expect(duplicate.connectedPairs).toHaveLength(4);
    expect(duplicate.taskCompleted).toBe(true);
    expect(duplicate.xpAwarded).toBe(0);
    expect((await fetchWiringTasks())[0].completed).toBe(true);
  });
});
