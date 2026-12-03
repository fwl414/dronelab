import { describe, expect, it } from 'vitest';
import { checkWiring } from '../lib/wiringCheck';
import {
  PART_MAP,
  WIRING_PRESETS,
  buildCompleteExample,
  buildWiringExample,
} from './wiringParts';

/** 三种机型的预期规模，防止增删配件或连接时漏改方案过滤逻辑 */
const EXPECTED: Record<string, { parts: number; wires: number }> = {
  fpv5: { parts: 14, wires: 36 },
  teaching: { parts: 13, wires: 37 },
  inspection: { parts: 16, wires: 43 },
};

describe('机型方案数据', () => {
  it('每个方案的配件数与导线数符合预期', () => {
    WIRING_PRESETS.forEach((preset) => {
      const example = buildWiringExample(preset.id);
      expect(example.parts, `${preset.name} 配件数`).toHaveLength(EXPECTED[preset.id].parts);
      expect(example.wires, `${preset.name} 导线数`).toHaveLength(EXPECTED[preset.id].wires);
    });
  });

  it('导线端点都指向方案内已安装的配件与真实焊盘', () => {
    WIRING_PRESETS.forEach((preset) => {
      const { parts, wires } = buildWiringExample(preset.id);
      const instanceIds = new Set(parts.map((part) => part.instanceId));
      expect(instanceIds.size, `${preset.name} 实例 ID 不应重复`).toBe(parts.length);

      parts.forEach((placed) => {
        expect(PART_MAP[placed.partId], `${preset.name} 含未知配件 ${placed.partId}`).toBeDefined();
      });

      wires.forEach((wire) => {
        [wire.from, wire.to].forEach((end) => {
          expect(instanceIds.has(end.instanceId), `${preset.name} 导线引用了未安装配件`).toBe(true);
          const placed = parts.find((part) => part.instanceId === end.instanceId)!;
          const padExists = PART_MAP[placed.partId].pads.some((pad) => pad.id === end.padId);
          expect(padExists, `${preset.name} 导线引用了不存在的焊盘 ${end.padId}`).toBe(true);
        });
      });
    });
  });

  it('各方案按机型裁剪配件：穿越机无 GPS，教学机无图传', () => {
    const fpv = buildWiringExample('fpv5');
    expect(fpv.parts.some((part) => part.partId === 'gps')).toBe(false);
    expect(fpv.parts.some((part) => part.partId === 'led')).toBe(false);

    const teaching = buildWiringExample('teaching');
    expect(teaching.parts.some((part) => part.partId === 'gps')).toBe(true);
    expect(teaching.parts.some((part) => part.partId === 'vtx')).toBe(false);
  });

  it('每个方案加载后都能通过接线检查', () => {
    WIRING_PRESETS.forEach((preset) => {
      const { parts, wires } = buildWiringExample(preset.id);
      const report = checkWiring(parts, wires);
      expect(report.passed, `${preset.name} 存在未通过项：${report.missing.join('、')}`).toBe(true);
    });
  });

  it('未知方案回退到配置最全的巡检机型', () => {
    expect(buildWiringExample('unknown')).toEqual(buildWiringExample('inspection'));
    expect(buildCompleteExample()).toEqual(buildWiringExample('inspection'));
  });
});
