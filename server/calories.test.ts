import { describe, expect, it } from "vitest";
import { estimateCalories, estimateIntervalCalories, estimateRideCalories } from "./analysis/calories";

describe("Calorie Estimation", () => {
  describe("estimateCalories - power-based", () => {
    it("calculates calories from power and duration", () => {
      const result = estimateCalories({
        durationSeconds: 120, // 2 minutes
        avgPower: 300,
      });

      expect(result.method).toBe("power");
      expect(result.confidence).toBe("high");
      expect(result.totalCalories).toBeGreaterThan(0);
      // 300W × 120s = 36kJ of work
      // 36kJ / 0.24 efficiency = 150kJ total energy
      // 150kJ / 4.184 = ~35.9 kcal
      expect(result.totalCalories).toBeCloseTo(36, -1);
      expect(result.caloriesPerMinute).toBeGreaterThan(0);
    });

    it("uses power-based method even when HR data is available", () => {
      const result = estimateCalories({
        durationSeconds: 600,
        avgPower: 200,
        avgHeartRate: 155,
        weightKg: 75,
        age: 35,
        gender: "male",
      });

      // Power-based should be preferred
      expect(result.method).toBe("power");
      expect(result.confidence).toBe("high");
    });

    it("returns reasonable calories for a 1-hour ride at 200W", () => {
      const result = estimateCalories({
        durationSeconds: 3600,
        avgPower: 200,
      });

      // 200W × 3600s = 720kJ work
      // 720 / 0.24 = 3000kJ total
      // 3000 / 4.184 = ~717 kcal
      expect(result.totalCalories).toBeGreaterThan(600);
      expect(result.totalCalories).toBeLessThan(900);
    });
  });

  describe("estimateCalories - HR-based (Keytel formula)", () => {
    it("uses HR-based method when no power data", () => {
      const result = estimateCalories({
        durationSeconds: 600,
        avgHeartRate: 155,
        weightKg: 75,
        age: 35,
        gender: "male",
      });

      expect(result.method).toBe("hr");
      expect(result.confidence).toBe("medium");
      expect(result.totalCalories).toBeGreaterThan(0);
    });

    it("calculates different values for male vs female", () => {
      const maleResult = estimateCalories({
        durationSeconds: 600,
        avgHeartRate: 155,
        weightKg: 70,
        age: 30,
        gender: "male",
      });

      const femaleResult = estimateCalories({
        durationSeconds: 600,
        avgHeartRate: 155,
        weightKg: 70,
        age: 30,
        gender: "female",
      });

      // Different formulas should give different results
      expect(maleResult.totalCalories).not.toBe(femaleResult.totalCalories);
    });
  });

  describe("estimateCalories - MET-based fallback", () => {
    it("uses MET-based method when only duration is available", () => {
      const result = estimateCalories({
        durationSeconds: 600,
      });

      expect(result.method).toBe("met");
      expect(result.confidence).toBe("low");
      expect(result.totalCalories).toBeGreaterThan(0);
    });

    it("adjusts MET based on heart rate when no power", () => {
      const lowHr = estimateCalories({
        durationSeconds: 600,
        avgHeartRate: 120,
      });

      const highHr = estimateCalories({
        durationSeconds: 600,
        avgHeartRate: 180,
      });

      // Higher HR should estimate more calories
      expect(highHr.totalCalories).toBeGreaterThan(lowHr.totalCalories);
    });
  });

  describe("estimateIntervalCalories", () => {
    it("estimates calories for each interval", () => {
      const intervals = [
        { duration: 120, avgPower: 300, avgHeartRate: 170, type: "work" },
        { duration: 180, avgPower: 150, avgHeartRate: 130, type: "rest" },
        { duration: 120, avgPower: 310, avgHeartRate: 172, type: "work" },
      ];

      const results = estimateIntervalCalories(intervals, {
        weightKg: 75,
        age: 35,
        gender: "male",
        maxHr: 190,
      });

      expect(results).toHaveLength(3);
      results.forEach((r, idx) => {
        expect(r.intervalIndex).toBe(idx);
        expect(r.totalCalories).toBeGreaterThan(0);
        expect(r.method).toBe("power");
      });

      // Work intervals should burn more per minute than rest
      expect(results[0].caloriesPerMinute).toBeGreaterThan(results[1].caloriesPerMinute);
    });
  });

  describe("estimateRideCalories", () => {
    it("uses totalWork from Strava when available", () => {
      const result = estimateRideCalories(
        {
          durationSeconds: 3600,
          avgPower: 200,
          avgHeartRate: 150,
          totalWork: 720000, // 720kJ in joules
        },
        { weightKg: 75, age: 35, gender: "male" }
      );

      expect(result).not.toBeNull();
      expect(result!.method).toBe("power");
      expect(result!.confidence).toBe("high");
      expect(result!.totalCalories).toBeGreaterThan(0);
    });

    it("falls back to avgPower when no totalWork", () => {
      const result = estimateRideCalories(
        {
          durationSeconds: 3600,
          avgPower: 200,
          avgHeartRate: 150,
          totalWork: null,
        },
        { weightKg: 75, age: 35, gender: "male" }
      );

      expect(result).not.toBeNull();
      expect(result!.method).toBe("power");
    });

    it("returns null when no duration", () => {
      const result = estimateRideCalories(
        {
          durationSeconds: null,
          avgPower: 200,
          avgHeartRate: 150,
          totalWork: null,
        },
        { weightKg: 75, age: 35, gender: "male" }
      );

      expect(result).toBeNull();
    });
  });
});

describe("Profile Routes", () => {
  // These test the route definitions exist and schemas are valid
  it("profile router should be defined in appRouter", async () => {
    const { appRouter } = await import("./routers");
    expect(appRouter._def.procedures).toHaveProperty("profile.get");
    expect(appRouter._def.procedures).toHaveProperty("profile.update");
  });

  it("calories router should be defined in appRouter", async () => {
    const { appRouter } = await import("./routers");
    expect(appRouter._def.procedures).toHaveProperty("calories.estimateForRide");
  });
});
