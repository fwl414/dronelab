import { describe, expect, it } from 'vitest';
import { parseTwinFrame, parseTwinStatus, twinSocketUrl } from './twin';

describe('parseTwinFrame', () => {
  it('把后端帧转成位姿与四路油门', () => {
    const frame = parseTwinFrame({
      schema: 'aeromind.twin.pose/1',
      source: 'twin_log_10_2026-8-6-10-23-32_20261106-221639.jsonl',
      index: 42,
      ts: 1_760_000_000,
      t: 4.2,
      pos_ned: [1, -2, -3],
      quat_wxyz: [1, 0, 0, 0],
      motors: [0.5, 0.4, 0.3, 0.2],
    });

    expect(frame).not.toBeNull();
    expect(frame?.t).toBe(4.2);
    expect(frame?.p).toEqual([1, -2, -3]);
    expect(frame?.q).toEqual([1, 0, 0, 0]);
    expect(frame?.m).toEqual([0.5, 0.4, 0.3, 0.2]);
    expect(frame?.index).toBe(42);
    expect(frame?.source).toContain('twin_log_10');
  });

  it('字段长度不对或数值非法时返回 null', () => {
    expect(parseTwinFrame({ t: 1, pos_ned: [0, 0], quat_wxyz: [1, 0, 0, 0], motors: [0, 0, 0, 0] })).toBeNull();
    expect(parseTwinFrame({ t: 1, pos_ned: [0, 0, 0], quat_wxyz: [1, 0, 0, 0], motors: [0, 0, 0] })).toBeNull();
    expect(
      parseTwinFrame({ t: 1, pos_ned: [0, 0, 0], quat_wxyz: [1, 0, 0, 0], motors: [0, 0, 0, NaN] }),
    ).toBeNull();
  });
});

describe('parseTwinStatus', () => {
  it('解析日志目录、当前文件与可播放列表', () => {
    const status = parseTwinStatus({
      enabled: true,
      running: true,
      schema: 'aeromind.twin.pose/1',
      dir: 'F:\\jianmo\\runs',
      file: 'twin_log_10_2026-8-6-10-23-32_20261106-221639.jsonl',
      frames: 866,
      hz: 10,
      duration_s: 86.5,
      index: 12,
      error: null,
      logs: [
        { name: 'twin_log_10_2026-8-6-10-23-32_20261106-221639.jsonl', frames: 866, hz: 10, duration_s: 86.5 },
        { name: 'twin_log_13_2026-8-6-17-16-50_20261106-223749.jsonl', frames: 69, hz: 5, duration_s: 13.6 },
      ],
    });

    expect(status.dir).toBe('F:\\jianmo\\runs');
    expect(status.durationS).toBe(86.5);
    expect(status.logs.map((log) => log.frames)).toEqual([866, 69]);
    expect(status.logs[1]).toMatchObject({ durationS: 13.6, hz: 5 });
  });

  it('缺失字段时给出安全默认值', () => {
    const status = parseTwinStatus({});

    expect(status.file).toBeNull();
    expect(status.dir).toBe('');
    expect(status.logs).toEqual([]);
    expect(status.error).toBeNull();
  });
});

describe('twinSocketUrl', () => {
  it('切换日志时把文件名带进查询串', () => {
    expect(twinSocketUrl()).toMatch(/\/api\/twin\/ws$/);
    expect(twinSocketUrl('twin log.jsonl')).toMatch(/\/api\/twin\/ws\?log=twin%20log\.jsonl$/);
  });
});
