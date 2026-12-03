import { describe, expect, it } from 'vitest';
import { MODEL, MODEL_SPECS } from './labSpecs';
import { LAB_PARTS } from './labParts';
import { CRAFT_MASS_KG, PACK_CELLS, PACK_NOMINAL_V, PRINCIPLES } from './labPrinciples';

describe('机型参数同源', () => {
  it('规格条与机型参数一致，机架重和整机参考质量分开标注', () => {
    const byKey = Object.fromEntries(MODEL_SPECS.map((spec) => [spec.key, spec]));

    expect(byKey.wheelbase.value).toBe(String(MODEL.wheelbaseMm));
    expect(byKey.wheelbase.unit).toBe('mm');
    expect(byKey.frameMass.value).toBe(`≈ ${MODEL.frameMassKg}`);
    expect(byKey.frameMass.unit).toBe('kg');
    expect(byKey.referenceMass.value).toBe(`≈ ${MODEL.referenceMassKg}`);
    expect(byKey.referenceMass.unit).toBe('kg');
    // 每项规格都有含义说明，页面上以 title 呈现
    expect(MODEL_SPECS.every((spec) => spec.meaning.length > 0)).toBe(true);
  });

  it('机架详情同时给出机架重与整机参考质量，电池参数取自同一份', () => {
    const frame = LAB_PARTS.find((part) => part.id === 'frame_01')!;
    const frameSpecs = Object.fromEntries(frame.specs);
    expect(frameSpecs['轴距']).toBe(`≈ ${MODEL.wheelbaseMm} mm`);
    expect(frameSpecs['机架重']).toBe(`≈ ${MODEL.frameMassKg} kg`);
    expect(frameSpecs['整机参考质量']).toContain(`${MODEL.referenceMassKg} kg`);

    const battery = LAB_PARTS.find((part) => part.id === 'battery_01')!;
    const batterySpecs = Object.fromEntries(battery.specs);
    expect(batterySpecs['电芯']).toBe(MODEL.battery.cells);
    expect(batterySpecs['容量']).toBe(`${MODEL.battery.capacityMah} mAh`);
    expect(batterySpecs['放电倍率']).toBe(`${MODEL.battery.cRate}C`);

    const motor = LAB_PARTS.find((part) => part.id === 'motor_01')!;
    expect(Object.fromEntries(motor.specs)['型号']).toBe(MODEL.motor);
  });

  it('原理课使用同一份整机质量与电池参数', () => {
    expect(CRAFT_MASS_KG).toBe(MODEL.referenceMassKg);

    const power = PRINCIPLES.find((principle) => principle.id === 'power')!;
    const text = power.steps.map((step) => step.body).join(' ');
    expect(text).toContain(`${MODEL.battery.capacityMah} mAh`);
    expect(text).toContain(`${MODEL.battery.cRate}C`);
  });

  it('电池与标称电压规格、原理课相电压换算都从同一份电池参数派生', () => {
    const byKey = Object.fromEntries(MODEL_SPECS.map((spec) => [spec.key, spec]));

    expect(byKey.battery.value).toBe(`${MODEL.battery.cells} · ${MODEL.battery.capacityMah} mAh`);
    expect(byKey.nominalVoltage.unit).toBe('V');
    expect(byKey.nominalVoltage.value).toBe(
      (MODEL.battery.cellCount * MODEL.battery.nominalCellV).toFixed(1),
    );

    // 串联串数与标称电压都由机型参数派生，不再在原理课里各写一份
    expect(PACK_CELLS).toBe(MODEL.battery.cellCount);
    expect(PACK_NOMINAL_V).toBe(
      Number((MODEL.battery.cellCount * MODEL.battery.nominalCellV).toFixed(1)),
    );
  });
});
