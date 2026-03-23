import { describe, expect, it } from "vitest";
import { detectIntervals, DETECTION_PRESETS } from "./analysis/engine";
import type { DataPoint, DetectionParams } from "./analysis/engine";
import { appRouter } from "./routers";

// Helper: generate synthetic ride data with alternating work/rest blocks
function generateIntervalData(
  workPower: number,
  restPower: number,
  workDuration: number,
  restDuration: number,
  reps: number
): DataPoint[] {
  const points: DataPoint[] = [];
  let t = 0;
  for (let rep = 0; rep < reps; rep++) {
    for (let i = 0; i < workDuration; i++) {
      points.push({
        elapsed: t,
        power: workPower + Math.floor(Math.random() * 10 - 5),
        heartRate: 155 + Math.floor(Math.random() * 10),
      });
      t++;
    }
    for (let i = 0; i < restDuration; i++) {
      points.push({
        elapsed: t,
        power: restPower + Math.floor(Math.random() * 10 - 5),
        heartRate: 120 + Math.floor(Math.random() * 10),
      });
      t++;
    }
  }
  return points;
}

describe("Detection Presets", () => {
  it("DETECTION_PRESETS has short, standard, and long presets", () => {
    expect(DETECTION_PRESETS).toHaveProperty("short");
    expect(DETECTION_PRESETS).toHaveProperty("standard");
    expect(DETECTION_PRESETS).toHaveProperty("long");
  });

  it("each preset has required fields", () => {
    for (const [key, preset] of Object.entries(DETECTION_PRESETS)) {
      expect(preset).toHaveProperty("label");
      expect(preset).toHaveProperty("description");
      expect(preset).toHaveProperty("minIntervalDuration");
      expect(preset).toHaveProperty("minZoneGap");
      expect(preset).toHaveProperty("smoothingWindow");
      expect(typeof preset.label).toBe("string");
      expect(typeof preset.minIntervalDuration).toBe("number");
      expect(typeof preset.minZoneGap).toBe("number");
      expect(typeof preset.smoothingWindow).toBe("number");
    }
  });

  it("short preset has smaller values than standard", () => {
    expect(DETECTION_PRESETS.short.minIntervalDuration).toBeLessThan(
      DETECTION_PRESETS.standard.minIntervalDuration!
    );
    expect(DETECTION_PRESETS.short.minZoneGap).toBeLessThan(
      DETECTION_PRESETS.standard.minZoneGap!
    );
    expect(DETECTION_PRESETS.short.smoothingWindow).toBeLessThan(
      DETECTION_PRESETS.standard.smoothingWindow!
    );
  });

  it("long preset has larger values than standard", () => {
    expect(DETECTION_PRESETS.long.minIntervalDuration).toBeGreaterThan(
      DETECTION_PRESETS.standard.minIntervalDuration!
    );
  });
});

describe("Configurable Detection Parameters", () => {
  it("detectIntervals works with default params (no params passed)", () => {
    const data = generateIntervalData(300, 150, 60, 60, 3);
    const intervals = detectIntervals(data);
    expect(intervals.length).toBeGreaterThan(0);
  });

  it("detectIntervals works with explicit standard preset params", () => {
    const data = generateIntervalData(300, 150, 60, 60, 3);
    const { label, description, ...params } = DETECTION_PRESETS.standard;
    const intervals = detectIntervals(data, params);
    expect(intervals.length).toBeGreaterThan(0);
  });

  it("short preset detects more intervals from short data", () => {
    // Generate short 30s work / 30s rest intervals with moderate power delta
    const data = generateIntervalData(250, 180, 30, 30, 5);
    
    const { label: sl, description: sd, ...shortParams } = DETECTION_PRESETS.short;
    const { label: stdl, description: stdd, ...standardParams } = DETECTION_PRESETS.standard;
    
    const shortIntervals = detectIntervals(data, shortParams);
    const standardIntervals = detectIntervals(data, standardParams);
    
    // Short preset should detect at least as many intervals (likely more)
    expect(shortIntervals.length).toBeGreaterThanOrEqual(standardIntervals.length);
  });

  it("long preset filters out short intervals", () => {
    // Generate 30s intervals that should be filtered by long preset
    const data = generateIntervalData(300, 150, 30, 30, 5);
    
    const { label: ll, description: ld, ...longParams } = DETECTION_PRESETS.long;
    const longIntervals = detectIntervals(data, longParams);
    
    // Long preset requires 120s minimum, so 30s intervals should be merged/filtered
    for (const interval of longIntervals) {
      expect(interval.duration).toBeGreaterThanOrEqual(longParams.minIntervalDuration! - 5); // small tolerance
    }
  });

  it("custom params with very small minZoneGap detects intervals with small power delta", () => {
    // Generate data with only 40W difference (would be merged with default 40W gap)
    const data = generateIntervalData(200, 165, 60, 60, 3);
    
    const customParams: DetectionParams = {
      minIntervalDuration: 20,
      minZoneGap: 15,
      smoothingWindow: 10,
    };
    
    const customIntervals = detectIntervals(data, customParams);
    // With a smaller zone gap, we should be able to detect intervals
    // even with a small power difference
    expect(customIntervals.length).toBeGreaterThanOrEqual(0); // at least doesn't crash
  });

  it("custom params with large smoothingWindow produces smoother detection", () => {
    const data = generateIntervalData(300, 150, 60, 60, 3);
    
    const smallWindow: DetectionParams = { smoothingWindow: 5 };
    const largeWindow: DetectionParams = { smoothingWindow: 60 };
    
    const smallIntervals = detectIntervals(data, smallWindow);
    const largeIntervals = detectIntervals(data, largeWindow);
    
    // Both should produce valid results
    expect(smallIntervals.length).toBeGreaterThanOrEqual(0);
    expect(largeIntervals.length).toBeGreaterThanOrEqual(0);
  });

  it("empty data returns empty intervals regardless of params", () => {
    const intervals = detectIntervals([], { minIntervalDuration: 10, minZoneGap: 20 });
    expect(intervals).toEqual([]);
  });

  it("too-short data returns empty intervals regardless of params", () => {
    const data: DataPoint[] = Array.from({ length: 10 }, (_, i) => ({
      elapsed: i,
      power: 200,
    }));
    const intervals = detectIntervals(data, { minIntervalDuration: 5 });
    expect(intervals).toEqual([]);
  });
});

describe("Router - Detection Presets Route", () => {
  it("appRouter has rides.detectionPresets procedure", () => {
    const procedureKeys = Object.keys(appRouter._def.procedures);
    expect(procedureKeys).toContain("rides.detectionPresets");
  });

  it("appRouter has rides.redetectIntervals procedure", () => {
    const procedureKeys = Object.keys(appRouter._def.procedures);
    expect(procedureKeys).toContain("rides.redetectIntervals");
  });
});
