import { describe, expect, it, vi, beforeEach } from "vitest";
import { execFile } from "child_process";
import { promisify } from "util";
import * as path from "path";
import * as fs from "fs";

const execFileAsync = promisify(execFile);

// Test the Python analysis engine directly
describe("Python FIT Parser Engine", () => {
  const scriptPath = path.join(process.cwd(), "server", "analysis", "fit_parser.py");
  const genScript = path.join(process.cwd(), "server", "analysis", "generate_test_fit.py");
  const testFitPath = "/tmp/vitest_workout.fit";

  // Generate test FIT file before tests
  beforeEach(async () => {
    if (!fs.existsSync(testFitPath)) {
      await execFileAsync("python3", [genScript, testFitPath], { timeout: 30000 });
    }
  });

  it("parses a FIT file and returns session data", async () => {
    const { stdout } = await execFileAsync("python3", [scriptPath, "parse", testFitPath], {
      maxBuffer: 50 * 1024 * 1024,
      timeout: 30000,
    });
    const result = JSON.parse(stdout);

    // Verify session data
    expect(result.session).toBeDefined();
    expect(result.session.durationSeconds).toBeGreaterThan(0);
    expect(result.session.avgPower).toBeGreaterThan(0);
    expect(result.session.avgHeartRate).toBeGreaterThan(0);
    expect(result.session.avgCadence).toBeGreaterThan(0);
  });

  it("extracts data points with power and heart rate", async () => {
    const { stdout } = await execFileAsync("python3", [scriptPath, "parse", testFitPath], {
      maxBuffer: 50 * 1024 * 1024,
      timeout: 30000,
    });
    const result = JSON.parse(stdout);

    expect(result.dataPoints).toBeDefined();
    expect(result.dataPoints.length).toBeGreaterThan(100);

    // Verify data point structure
    const dp = result.dataPoints[0];
    expect(dp).toHaveProperty("elapsed");
    expect(dp).toHaveProperty("power");
    expect(dp).toHaveProperty("heartRate");
  });

  it("detects structured intervals from the workout", async () => {
    const { stdout } = await execFileAsync("python3", [scriptPath, "parse", testFitPath], {
      maxBuffer: 50 * 1024 * 1024,
      timeout: 30000,
    });
    const result = JSON.parse(stdout);

    expect(result.intervals).toBeDefined();
    expect(result.intervals.length).toBeGreaterThanOrEqual(5);

    // Verify interval structure
    const interval = result.intervals[0];
    expect(interval).toHaveProperty("id");
    expect(interval).toHaveProperty("type");
    expect(interval).toHaveProperty("avgPower");
    expect(interval).toHaveProperty("duration");
    expect(interval).toHaveProperty("startElapsed");
    expect(interval).toHaveProperty("endElapsed");

    // Should detect work intervals (high power ~370W)
    const workIntervals = result.intervals.filter((i: any) => i.type === "work");
    expect(workIntervals.length).toBeGreaterThanOrEqual(3);

    // Work intervals should have high power
    for (const wi of workIntervals) {
      expect(wi.avgPower).toBeGreaterThan(300);
    }
  });

  it("analyzes equivalent intervals and calculates HR drift", async () => {
    // First parse
    const { stdout: parseOut } = await execFileAsync("python3", [scriptPath, "parse", testFitPath], {
      maxBuffer: 50 * 1024 * 1024,
      timeout: 30000,
    });
    const parsed = JSON.parse(parseOut);

    // Write to temp file for analysis
    const tmpPath = "/tmp/vitest_analysis_data.json";
    fs.writeFileSync(tmpPath, JSON.stringify({
      dataPoints: parsed.dataPoints,
      intervals: parsed.intervals,
    }));

    // Find first work interval
    const firstWorkIdx = parsed.intervals.findIndex((i: any) => i.type === "work");
    expect(firstWorkIdx).toBeGreaterThanOrEqual(0);

    // Run analysis
    const { stdout: analysisOut } = await execFileAsync(
      "python3",
      [scriptPath, "analyze", tmpPath, String(firstWorkIdx)],
      { maxBuffer: 50 * 1024 * 1024, timeout: 30000 }
    );
    const analysis = JSON.parse(analysisOut);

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

    // Verify overlay data
    expect(analysis.overlayData).toBeDefined();
    expect(analysis.overlayData.length).toBeGreaterThanOrEqual(3);

    for (const seg of analysis.overlayData) {
      expect(seg.trace).toBeDefined();
      expect(seg.trace.length).toBeGreaterThan(0);
      expect(seg.trace[0]).toHaveProperty("heartRate");
      expect(seg.trace[0]).toHaveProperty("power");
    }

    // Clean up
    fs.unlinkSync(tmpPath);
  });

  it("calculates recovery metrics between work intervals", async () => {
    const { stdout: parseOut } = await execFileAsync("python3", [scriptPath, "parse", testFitPath], {
      maxBuffer: 50 * 1024 * 1024,
      timeout: 30000,
    });
    const parsed = JSON.parse(parseOut);

    const tmpPath = "/tmp/vitest_recovery_data.json";
    fs.writeFileSync(tmpPath, JSON.stringify({
      dataPoints: parsed.dataPoints,
      intervals: parsed.intervals,
    }));

    const firstWorkIdx = parsed.intervals.findIndex((i: any) => i.type === "work");

    const { stdout: analysisOut } = await execFileAsync(
      "python3",
      [scriptPath, "analyze", tmpPath, String(firstWorkIdx)],
      { maxBuffer: 50 * 1024 * 1024, timeout: 30000 }
    );
    const analysis = JSON.parse(analysisOut);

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

    fs.unlinkSync(tmpPath);
  });

  it("handles invalid file gracefully", async () => {
    const invalidPath = "/tmp/invalid.fit";
    fs.writeFileSync(invalidPath, "not a fit file");

    try {
      const { stdout } = await execFileAsync("python3", [scriptPath, "parse", invalidPath], {
        maxBuffer: 10 * 1024 * 1024,
        timeout: 10000,
      });
      const result = JSON.parse(stdout);
      expect(result.error).toBeDefined();
    } catch (e: any) {
      // Python exits with error code, which is acceptable
      expect(e.code).toBeTruthy();
    }

    fs.unlinkSync(invalidPath);
  });
});
