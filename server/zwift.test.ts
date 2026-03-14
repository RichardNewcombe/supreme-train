import { describe, expect, it } from "vitest";
import { execFile } from "child_process";
import { promisify } from "util";
import * as path from "path";
import * as fs from "fs";
import { appRouter } from "./routers";

const execFileAsync = promisify(execFile);
const PYTHON_BIN = "/usr/bin/python3.11";
const PYTHON_ENV = { ...process.env, PYTHONHOME: "", PYTHONPATH: "" };

describe("Python Analysis Engine", () => {
  const scriptPath = path.join(process.cwd(), "server", "analysis", "fit_parser.py");

  it("script file exists", () => {
    expect(fs.existsSync(scriptPath)).toBe(true);
  });

  it("responds to detect_intervals command", async () => {
    const tmpFile = path.join("/tmp", "test_detect.json");
    const testData = {
      dataPoints: Array.from({ length: 300 }, (_, i) => ({
        timestamp: i,
        elapsed: i,
        power: i < 120 ? 300 : i < 240 ? 150 : 300,
        heartRate: 130 + Math.floor(Math.random() * 20),
      })),
    };
    fs.writeFileSync(tmpFile, JSON.stringify(testData));

    try {
      const { stdout } = await execFileAsync(PYTHON_BIN, [scriptPath, "detect_intervals", tmpFile], {
        maxBuffer: 10 * 1024 * 1024,
        env: PYTHON_ENV,
      });
      const result = JSON.parse(stdout);
      expect(result).toHaveProperty("intervals");
      expect(Array.isArray(result.intervals)).toBe(true);
    } finally {
      fs.unlinkSync(tmpFile);
    }
  });

  it("responds to analyze command with valid data", async () => {
    const tmpFile = path.join("/tmp", "test_analyze.json");
    const dataPoints: any[] = [];
    let t = 0;
    for (let rep = 0; rep < 3; rep++) {
      for (let i = 0; i < 60; i++) {
        dataPoints.push({
          timestamp: t, elapsed: t,
          power: 290 + Math.floor(Math.random() * 20),
          heartRate: 155 + Math.floor(Math.random() * 10) + rep * 3,
        });
        t++;
      }
      for (let i = 0; i < 60; i++) {
        dataPoints.push({
          timestamp: t, elapsed: t,
          power: 140 + Math.floor(Math.random() * 20),
          heartRate: 130 - Math.floor(Math.random() * 10),
        });
        t++;
      }
    }

    const detectFile = path.join("/tmp", "test_detect2.json");
    fs.writeFileSync(detectFile, JSON.stringify({ dataPoints }));

    try {
      const { stdout: detectOut } = await execFileAsync(PYTHON_BIN, [scriptPath, "detect_intervals", detectFile], {
        maxBuffer: 10 * 1024 * 1024,
        env: PYTHON_ENV,
      });
      const detectResult = JSON.parse(detectOut);
      const intervals = detectResult.intervals || [];

      if (intervals.length > 0) {
        fs.writeFileSync(tmpFile, JSON.stringify({ dataPoints, intervals }));
        const { stdout } = await execFileAsync(PYTHON_BIN, [scriptPath, "analyze", tmpFile, "0"], {
          maxBuffer: 10 * 1024 * 1024,
          env: PYTHON_ENV,
        });
        const result = JSON.parse(stdout);
        expect(result).toHaveProperty("overlayData");
        expect(result).toHaveProperty("hrDrift");
        expect(result).toHaveProperty("recovery");
      }
    } finally {
      try { fs.unlinkSync(tmpFile); } catch {}
      try { fs.unlinkSync(detectFile); } catch {}
    }
  });

  it("returns error for unknown command", async () => {
    try {
      await execFileAsync(PYTHON_BIN, [scriptPath, "unknown_command"], {
        maxBuffer: 10 * 1024 * 1024,
        env: PYTHON_ENV,
      });
    } catch (error: any) {
      const output = error.stdout || "";
      const result = JSON.parse(output);
      expect(result.error).toContain("Unknown command");
    }
  });
});

describe("Router Structure", () => {
  it("appRouter has strava namespace with correct procedures", () => {
    const procedureKeys = Object.keys(appRouter._def.procedures);
    expect(procedureKeys).toContain("strava.status");
    expect(procedureKeys).toContain("strava.getAuthUrl");
    expect(procedureKeys).toContain("strava.exchangeCode");
    expect(procedureKeys).toContain("strava.disconnect");
    expect(procedureKeys).toContain("strava.activities");
    expect(procedureKeys).toContain("strava.importActivity");
  });

  it("appRouter has rides namespace", () => {
    const procedureKeys = Object.keys(appRouter._def.procedures);
    expect(procedureKeys).toContain("rides.list");
    expect(procedureKeys).toContain("rides.get");
    expect(procedureKeys).toContain("rides.upload");
    expect(procedureKeys).toContain("rides.delete");
  });

  it("appRouter has analysis namespace", () => {
    const procedureKeys = Object.keys(appRouter._def.procedures);
    expect(procedureKeys).toContain("analysis.analyzeInterval");
    expect(procedureKeys).toContain("analysis.list");
    expect(procedureKeys).toContain("analysis.get");
    expect(procedureKeys).toContain("analysis.delete");
  });
});
