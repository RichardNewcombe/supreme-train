import { describe, expect, it } from "vitest";
import { detectIntervals, analyzeIntervalSet } from "./analysis/engine";
import type { DataPoint, Interval } from "./analysis/engine";

/**
 * Generate synthetic ride data that mimics a structured workout:
 * - 5 min warmup at ~150W
 * - 6 × (2 min at ~370W + 3 min at ~160W)
 * - 5 min cooldown at ~120W
 */
function generateTestData(): DataPoint[] {
  const points: DataPoint[] = [];
  let t = 0;
  let hr = 100;

  const addBlock = (durationSec: number, targetPower: number, hrTarget: number) => {
    for (let i = 0; i < durationSec; i++) {
      const power = targetPower + (Math.random() - 0.5) * 20;
      // HR gradually approaches target
      hr += (hrTarget - hr) * 0.05 + (Math.random() - 0.5) * 0.5;
      hr = Math.max(80, Math.min(200, hr));
      points.push({
        timestamp: t,
        power: Math.round(power),
        heartRate: Math.round(hr),
        cadence: 85 + Math.round(Math.random() * 10),
      });
      t++;
    }
  };

  // Warmup
  addBlock(300, 150, 130);

  // 6 intervals: 2min work + 3min rest
  for (let i = 0; i < 6; i++) {
    addBlock(120, 370, 175); // 2 min work
    addBlock(180, 160, 140); // 3 min rest
  }

  // Cooldown
  addBlock(300, 120, 110);

  return points;
}

describe("TypeScript Analysis Engine", () => {
  const testData = generateTestData();

  it("detects structured intervals from synthetic workout data", () => {
    const intervals = detectIntervals(testData);

    expect(intervals.length).toBeGreaterThanOrEqual(5);

    // Verify interval structure
    const interval = intervals[0];
    expect(interval).toHaveProperty("id");
    expect(interval).toHaveProperty("type");
    expect(interval).toHaveProperty("avgPower");
    expect(interval).toHaveProperty("duration");
    expect(interval).toHaveProperty("startElapsed");
    expect(interval).toHaveProperty("endElapsed");

    // Should detect work intervals (high power ~370W)
    const workIntervals = intervals.filter(i => i.type === "work");
    expect(workIntervals.length).toBeGreaterThanOrEqual(3);

    // Work intervals should have high power
    for (const wi of workIntervals) {
      expect(wi.avgPower).toBeGreaterThan(300);
    }
  });

  it("correctly classifies work and rest intervals", () => {
    const intervals = detectIntervals(testData);
    const workIntervals = intervals.filter(i => i.type === "work");
    const restIntervals = intervals.filter(i => i.type === "rest");

    expect(workIntervals.length).toBeGreaterThanOrEqual(3);
    expect(restIntervals.length).toBeGreaterThanOrEqual(3);

    // Work intervals should have significantly higher power than rest
    const avgWorkPower = workIntervals.reduce((sum, i) => sum + i.avgPower, 0) / workIntervals.length;
    const avgRestPower = restIntervals.reduce((sum, i) => sum + i.avgPower, 0) / restIntervals.length;
    expect(avgWorkPower).toBeGreaterThan(avgRestPower * 1.5);
  });

  it("analyzes equivalent intervals and calculates HR drift", () => {
    const intervals = detectIntervals(testData);
    const firstWorkIdx = intervals.findIndex(i => i.type === "work");
    expect(firstWorkIdx).toBeGreaterThanOrEqual(0);

    const analysis = analyzeIntervalSet(testData, intervals, firstWorkIdx);

    // Verify equivalent intervals found
    expect(analysis.equivalentIndices).toBeDefined();
    expect(analysis.equivalentIndices.length).toBeGreaterThanOrEqual(3);

    // Verify HR drift data
    expect(analysis.hrDrift).toBeDefined();
    expect(analysis.hrDrift.intervals).toBeDefined();
    expect(analysis.hrDrift.intervals.length).toBeGreaterThanOrEqual(3);
    expect(typeof analysis.hrDrift.overallDrift).toBe("number");

    // Each drift interval should have first/second half HR
    for (const d of analysis.hrDrift.intervals) {
      expect(d.avgHrFirstHalf).toBeGreaterThan(0);
      expect(d.avgHrSecondHalf).toBeGreaterThan(0);
      expect(typeof d.driftPercent).toBe("number");
    }
  });

  it("generates overlay data for interval comparison", () => {
    const intervals = detectIntervals(testData);
    const firstWorkIdx = intervals.findIndex(i => i.type === "work");
    const analysis = analyzeIntervalSet(testData, intervals, firstWorkIdx);

    // Verify overlay data
    expect(analysis.overlayData).toBeDefined();
    expect(analysis.overlayData.length).toBeGreaterThanOrEqual(3);

    for (const seg of analysis.overlayData) {
      expect(seg.trace).toBeDefined();
      expect(seg.trace.length).toBeGreaterThan(0);
      expect(seg.trace[0]).toHaveProperty("heartRate");
      expect(seg.trace[0]).toHaveProperty("power");
    }
  });

  it("calculates recovery metrics between work intervals", () => {
    const intervals = detectIntervals(testData);
    const firstWorkIdx = intervals.findIndex(i => i.type === "work");
    const analysis = analyzeIntervalSet(testData, intervals, firstWorkIdx);

    // Verify recovery data
    expect(analysis.recovery).toBeDefined();
    expect(analysis.recovery.recoveryPeriods).toBeDefined();
    expect(analysis.recovery.recoveryPeriods.length).toBeGreaterThanOrEqual(2);

    for (const r of analysis.recovery.recoveryPeriods) {
      expect(r.peakHr).toBeGreaterThan(0);
      expect(r.recoveryHr).toBeGreaterThan(0);
      expect(r.hrDrop).toBeGreaterThanOrEqual(0);
      expect(typeof r.recoveryRate).toBe("number");
      expect(r.recoveryDuration).toBeGreaterThan(0);
    }

    expect(typeof analysis.recovery.avgRecoveryRate).toBe("number");
  });

  it("handles data with no power gracefully", () => {
    const noPowerData: DataPoint[] = Array.from({ length: 100 }, (_, i) => ({
      timestamp: i,
      heartRate: 120 + Math.round(Math.random() * 10),
    }));

    const intervals = detectIntervals(noPowerData);
    // Should return empty or minimal intervals when no power data exists
    expect(Array.isArray(intervals)).toBe(true);
  });

  it("handles empty data gracefully", () => {
    const intervals = detectIntervals([]);
    expect(intervals).toEqual([]);
  });
});
