/**
 * Calorie Burn Estimation Module
 * 
 * Provides two estimation methods:
 * 1. Power-based: Uses mechanical work output with efficiency factor
 * 2. HR-based (Keytel formula): Uses heart rate, weight, age, and gender
 * 
 * Power-based is preferred when power data is available, as it's more accurate
 * for cycling. HR-based is used as a fallback or supplement.
 */

export interface CalorieEstimateInput {
  /** Duration in seconds */
  durationSeconds: number;
  /** Average power in watts (if available) */
  avgPower?: number;
  /** Average heart rate in bpm (if available) */
  avgHeartRate?: number;
  /** Athlete weight in kg */
  weightKg?: number;
  /** Athlete age in years */
  age?: number;
  /** Athlete gender */
  gender?: "male" | "female";
  /** Max heart rate (for VO2max estimation) */
  maxHr?: number;
}

export interface CalorieEstimate {
  /** Total calories burned (kcal) */
  totalCalories: number;
  /** Calories per minute */
  caloriesPerMinute: number;
  /** Which method was used */
  method: "power" | "hr" | "met";
  /** Confidence level */
  confidence: "high" | "medium" | "low";
}

/**
 * Estimate calories burned using the best available method.
 * 
 * Priority:
 * 1. Power-based (if avgPower and weightKg available)
 * 2. HR-based Keytel formula (if avgHeartRate, weightKg, age, and gender available)
 * 3. MET-based rough estimate (if avgPower available)
 */
export function estimateCalories(input: CalorieEstimateInput): CalorieEstimate {
  const durationMinutes = input.durationSeconds / 60;

  // Method 1: Power-based estimation (most accurate for cycling)
  // Human cycling efficiency is ~20-25%. We use 24% as a middle ground.
  // Calories = (Power in watts × duration in seconds) / (efficiency × 1000) × (1 kcal / 4.184 kJ)
  if (input.avgPower && input.avgPower > 0) {
    const efficiency = 0.24; // 24% gross mechanical efficiency
    const workKJ = (input.avgPower * input.durationSeconds) / 1000;
    const totalEnergyKJ = workKJ / efficiency;
    const totalCalories = totalEnergyKJ / 4.184;

    return {
      totalCalories: Math.round(totalCalories),
      caloriesPerMinute: Math.round((totalCalories / durationMinutes) * 10) / 10,
      method: "power",
      confidence: "high",
    };
  }

  // Method 2: HR-based Keytel formula
  // Male: kcal/min = (-55.0969 + 0.6309 × HR + 0.1988 × weight + 0.2017 × age) / 4.184
  // Female: kcal/min = (-20.4022 + 0.4472 × HR - 0.1263 × weight + 0.074 × age) / 4.184
  if (input.avgHeartRate && input.weightKg && input.age && input.gender) {
    let kcalPerMin: number;
    if (input.gender === "male") {
      kcalPerMin = (-55.0969 + 0.6309 * input.avgHeartRate + 0.1988 * input.weightKg + 0.2017 * input.age) / 4.184;
    } else {
      kcalPerMin = (-20.4022 + 0.4472 * input.avgHeartRate - 0.1263 * input.weightKg + 0.074 * input.age) / 4.184;
    }

    // Clamp to reasonable range
    kcalPerMin = Math.max(1, kcalPerMin);
    const totalCalories = kcalPerMin * durationMinutes;

    return {
      totalCalories: Math.round(totalCalories),
      caloriesPerMinute: Math.round(kcalPerMin * 10) / 10,
      method: "hr",
      confidence: "medium",
    };
  }

  // Method 3: MET-based rough estimate
  // Use a rough MET value based on intensity
  // Cycling at moderate effort (~150W) ≈ 8 METs
  // Cycling at vigorous effort (~250W+) ≈ 12 METs
  // 1 MET = 1 kcal/kg/hour
  const weight = input.weightKg || 75; // default 75kg
  let mets = 6; // default moderate cycling

  if (input.avgPower) {
    if (input.avgPower > 300) mets = 14;
    else if (input.avgPower > 250) mets = 12;
    else if (input.avgPower > 200) mets = 10;
    else if (input.avgPower > 150) mets = 8;
    else if (input.avgPower > 100) mets = 6;
    else mets = 4;
  } else if (input.avgHeartRate) {
    if (input.avgHeartRate > 170) mets = 12;
    else if (input.avgHeartRate > 150) mets = 10;
    else if (input.avgHeartRate > 130) mets = 8;
    else mets = 6;
  }

  const kcalPerMin = (mets * weight * 3.5) / 200;
  const totalCalories = kcalPerMin * durationMinutes;

  return {
    totalCalories: Math.round(totalCalories),
    caloriesPerMinute: Math.round(kcalPerMin * 10) / 10,
    method: "met",
    confidence: "low",
  };
}

/**
 * Estimate calories for each interval in an analysis.
 */
export function estimateIntervalCalories(
  intervals: Array<{
    duration: number;
    avgPower: number;
    avgHeartRate?: number;
    type: string;
  }>,
  profile: {
    weightKg?: number | null;
    age?: number | null;
    gender?: "male" | "female" | null;
    maxHr?: number | null;
  }
): Array<CalorieEstimate & { intervalIndex: number }> {
  return intervals.map((interval, idx) => {
    const estimate = estimateCalories({
      durationSeconds: interval.duration,
      avgPower: interval.avgPower,
      avgHeartRate: interval.avgHeartRate,
      weightKg: profile.weightKg ?? undefined,
      age: profile.age ?? undefined,
      gender: profile.gender ?? undefined,
      maxHr: profile.maxHr ?? undefined,
    });
    return { ...estimate, intervalIndex: idx };
  });
}

/**
 * Estimate total ride calories from ride-level data.
 */
export function estimateRideCalories(
  ride: {
    durationSeconds?: number | null;
    avgPower?: number | null;
    avgHeartRate?: number | null;
    totalWork?: number | null;
  },
  profile: {
    weightKg?: number | null;
    age?: number | null;
    gender?: "male" | "female" | null;
  }
): CalorieEstimate | null {
  if (!ride.durationSeconds) return null;

  // If we have totalWork (kJ from Strava), use it directly
  if (ride.totalWork && ride.totalWork > 0) {
    const workKJ = ride.totalWork / 1000; // totalWork is in joules
    const efficiency = 0.24;
    const totalEnergyKJ = workKJ / efficiency;
    const totalCalories = totalEnergyKJ / 4.184;
    const durationMinutes = ride.durationSeconds / 60;

    return {
      totalCalories: Math.round(totalCalories),
      caloriesPerMinute: Math.round((totalCalories / durationMinutes) * 10) / 10,
      method: "power",
      confidence: "high",
    };
  }

  return estimateCalories({
    durationSeconds: ride.durationSeconds,
    avgPower: ride.avgPower ?? undefined,
    avgHeartRate: ride.avgHeartRate ?? undefined,
    weightKg: profile.weightKg ?? undefined,
    age: profile.age ?? undefined,
    gender: profile.gender ?? undefined,
  });
}
