import { beforeEach, describe, expect, it } from 'vitest';
import { LAB_VIEW_KEY, clearLabView, loadLabView, saveLabView } from './labView';

const base = {
  version: 1 as const,
  explodeLevel: 12,
  partId: 'fc_01',
  position: [5.4, 3.7, 6.7] as [number, number, number],
  target: [0, -0.28, 0] as [number, number, number],
  view: '前视',
  folded: true,
  autoRotate: false,
  courseValues: { attitude: 20 },
};

beforeEach(() => {
  window.sessionStorage.clear();
});

describe('Lab 会话快照', () => {
  it('写入后能原样读回拆解、选件、机位与课程参数', () => {
    saveLabView(base);

    expect(loadLabView()).toEqual(base);
  });

  it('课程参数按该课滑条范围钳制，未知课程直接丢弃', () => {
    saveLabView({ ...base, courseValues: { attitude: 99, lift: 9999, nope: 3 } });

    expect(loadLabView()?.courseValues).toEqual({ attitude: 25, lift: 9000 });
  });

  it('部件 ID、坐标或版本非法时整体丢弃', () => {
    saveLabView({ ...base, partId: 'not_a_part' });
    expect(loadLabView()?.partId).toBeNull();

    saveLabView({ ...base, position: [1, 2] as unknown as [number, number, number] });
    expect(loadLabView()).toBeNull();

    saveLabView({ ...base, position: [1, Number.NaN, 3] });
    expect(loadLabView()).toBeNull();

    window.sessionStorage.setItem(
      LAB_VIEW_KEY,
      JSON.stringify({ ...base, version: 2 }),
    );
    expect(loadLabView()).toBeNull();
  });

  it('未知预设视角退回 null，清除后不再返回快照', () => {
    saveLabView({ ...base, view: '斜视' });
    expect(loadLabView()?.view).toBeNull();

    clearLabView();
    expect(loadLabView()).toBeNull();
  });

  it('层位超出 0–12 时钳制，旧版布尔拆解状态视为全部展开', () => {
    saveLabView({ ...base, explodeLevel: 99 });
    expect(loadLabView()?.explodeLevel).toBe(12);

    window.sessionStorage.setItem(
      LAB_VIEW_KEY,
      JSON.stringify({
        version: 1,
        exploded: true,
        partId: null,
        position: [5, 3, 6],
        target: [0, 0, 0],
        view: '等轴',
        folded: false,
        autoRotate: false,
        courseValues: {},
      }),
    );
    expect(loadLabView()?.explodeLevel).toBe(12);
  });
});
