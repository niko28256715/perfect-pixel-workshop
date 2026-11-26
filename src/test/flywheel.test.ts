import { describe, expect, it } from "vitest";
import { calculateWinbackFlywheel } from "@/lib/flywheel";

describe("winback flywheel calculator", () => {
  it("calculates 600 daily calls and 48 baseline transfers for 10 lines", () => {
    const metrics = calculateWinbackFlywheel(10);

    expect(metrics.dailyCalls).toBe(600);
    expect(metrics.firstDayTransfers).toBe(48);
    expect(metrics.finalActiveDayTransfers).toBeGreaterThan(metrics.firstDayTransfers);
    expect(metrics.monthlyTransfers).toBeGreaterThan(48 * 26);
  });

  it("enforces the 10-line minimum", () => {
    expect(calculateWinbackFlywheel(1).dailyCalls).toBe(600);
  });

  it("scales 100-line call volume and compounds transfers", () => {
    const metrics = calculateWinbackFlywheel(100);

    expect(metrics.dailyCalls).toBe(6000);
    expect(metrics.firstDayTransfers).toBe(480);
    expect(metrics.finalActiveDayTransfers).toBeGreaterThan(metrics.firstDayTransfers);
    expect(metrics.monthlyTransfers).toBeGreaterThan(480 * 26);
  });

  it("scales daily calls and protected book value with line count", () => {
    const metrics = calculateWinbackFlywheel(1000);
    const baseMetrics = calculateWinbackFlywheel(100);

    expect(metrics.dailyCalls).toBe(60000);
    expect(metrics.monthlyTransfers).toBeGreaterThan(baseMetrics.monthlyTransfers * 9.99);
    expect(metrics.monthlyTransfers).toBeLessThan(baseMetrics.monthlyTransfers * 10.01);
    expect(metrics.protectedBookValue).toBe(metrics.monthlyTransfers * 1800);
  });
});
