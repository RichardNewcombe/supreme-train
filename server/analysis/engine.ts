/**
 * Ride Analysis Engine (TypeScript)
 * 
 * Detects structured intervals via power zone clustering,
 * calculates HR drift and recovery metrics.
 * Ported from the Python fit_parser.py for deployment compatibility.
 */

// ──────────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────────

export interface DataPoint {
  elapsed?: number;
  timestamp?: number;
  power?: number;
  heartRate?: number;
  cadence?: number;
  speed?: number;
  distance?: number;
  altitude?: number;
  temperature?: number;
}

export interface Interval {
  id: number;
  startIndex: number;
  endIndex: number;
  startElapsed: number;
  endElapsed: number;
  duration: number;
  avgPower: number;
  type: "work" | "rest";
  zoneCenter: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
  minHeartRate?: number;
  startHeartRate?: number;
  endHeartRate?: number;
  avgCadence?: number;
}

interface Segment {
  startIndex: number;
  endIndex: number;
  startElapsed: number;
  endElapsed: number;
  duration: number;
  avgPower: number;
  zone: number;
  zoneCenter: number;
}

export interface HrDriftData {
  intervals: Array<{
    intervalIndex: number;
    intervalId: number;
    avgHrFirstHalf: number;
    avgHrSecondHalf: number;
    driftPercent: number;
    avgPower: number;
    duration: number;
    hrTimeSeries: Array<{ elapsed: number; heartRate: number; power: number }>;
  }>;
  overallDrift: number;
  driftTrend: number[];
  progressiveDrift?: number;
}

export interface RecoveryData {
  recoveryPeriods: Array<{
    afterInterval: number;
    peakHr: number;
    recoveryHr: number;
    hrDrop: number;
    recoveryDuration: number;
    recoveryRate: number;
    hrTrace: Array<{ elapsed: number; heartRate: number }>;
  }>;
  avgRecoveryRate: number;
  recoveryTrend: number[];
}

export interface DetectionParams {
  minIntervalDuration?: number;  // Minimum seconds for an interval (default: 30)
  minZoneGap?: number;           // Minimum watts between zones to be considered separate (default: 40)
  smoothingWindow?: number;      // Power smoothing window in data points (default: 30)
}

export const DETECTION_PRESETS: Record<string, DetectionParams & { label: string; description: string }> = {
  short: {
    label: "Short Intervals",
    description: "30/30s, Tabata, micro-intervals",
    minIntervalDuration: 15,
    minZoneGap: 25,
    smoothingWindow: 10,
  },
  standard: {
    label: "Standard",
    description: "Default detection for typical structured workouts",
    minIntervalDuration: 30,
    minZoneGap: 40,
    smoothingWindow: 30,
  },
  long: {
    label: "Long Intervals",
    description: "Tempo, sweet spot, threshold blocks (3min+)",
    minIntervalDuration: 120,
    minZoneGap: 50,
    smoothingWindow: 60,
  },
};

export interface AnalysisResult {
  targetInterval: number;
  equivalentIndices: number[];
  workIndices: number[];
  restIndices: number[];
  hrDrift: HrDriftData;
  recovery: RecoveryData;
  overlayData: Array<{
    intervalIndex: number;
    intervalId: number;
    type: string;
    avgPower: number;
    duration: number;
    trace: Array<{
      normalizedTime: number;
      elapsed: number;
      heartRate: number;
      power: number;
      cadence: number;
    }>;
  }>;
}

// ──────────────────────────────────────────────────────────────
// Utility Functions
// ──────────────────────────────────────────────────────────────

function getElapsed(dp: DataPoint, fallbackIdx: number = 0): number {
  if (dp.elapsed !== undefined) return dp.elapsed;
  if (dp.timestamp !== undefined) return dp.timestamp;
  return fallbackIdx;
}

function smoothPower(dataPoints: DataPoint[], window: number = 10): number[] {
  const powers = dataPoints.map(dp => dp.power || 0);
  const smoothed: number[] = [];
  for (let i = 0; i < powers.length; i++) {
    const start = Math.max(0, i - Math.floor(window / 2));
    const end = Math.min(powers.length, i + Math.floor(window / 2) + 1);
    let sum = 0;
    for (let j = start; j < end; j++) sum += powers[j];
    smoothed.push(Math.round((sum / (end - start)) * 10) / 10);
  }
  return smoothed;
}

function round(val: number, decimals: number = 1): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

// ──────────────────────────────────────────────────────────────
// Power Zone Detection
// ──────────────────────────────────────────────────────────────

function findPowerZones(powers: number[], minZoneGap: number = 40): number[] {
  if (!powers.length) return [];

  // Filter out zeros and very low values (coasting/stopped)
  const valid = powers.filter(p => p > 20);
  if (!valid.length) return [];

  // Build histogram with 25W buckets
  const bucketSize = 25;
  const maxPower = Math.max(...valid);
  const numBuckets = Math.floor(maxPower / bucketSize) + 2;
  const histogram = new Array(numBuckets).fill(0);

  for (const p of valid) {
    const bucket = Math.min(Math.floor(p / bucketSize), numBuckets - 1);
    histogram[bucket]++;
  }

  // Heavy smoothing (window of 3 buckets = 75W)
  const smoothedHist: number[] = [];
  for (let i = 0; i < histogram.length; i++) {
    const start = Math.max(0, i - 1);
    const end = Math.min(histogram.length, i + 2);
    let sum = 0;
    for (let j = start; j < end; j++) sum += histogram[j];
    smoothedHist.push(sum / (end - start));
  }

  // Find significant peaks: local maxima with at least 3% of data
  const minPeakCount = valid.length * 0.03;
  const peaks: Array<[number, number]> = []; // [center, count]

  for (let i = 0; i < smoothedHist.length; i++) {
    let isPeak = true;
    for (let j = Math.max(0, i - 2); j < Math.min(smoothedHist.length, i + 3); j++) {
      if (j !== i && smoothedHist[j] > smoothedHist[i]) {
        isPeak = false;
        break;
      }
    }
    if (isPeak && smoothedHist[i] >= minPeakCount) {
      // Calculate weighted center using raw histogram
      const rawStart = Math.max(0, i - 2);
      const rawEnd = Math.min(histogram.length, i + 3);
      let totalCount = 0;
      let weightedSum = 0;
      for (let k = rawStart; k < rawEnd; k++) {
        const center = k * bucketSize + bucketSize / 2;
        weightedSum += center * histogram[k];
        totalCount += histogram[k];
      }
      if (totalCount > 0) {
        peaks.push([weightedSum / totalCount, totalCount]);
      }
    }
  }

  if (!peaks.length) {
    // Fallback: use median
    const sorted = [...valid].sort((a, b) => a - b);
    return [sorted[Math.floor(sorted.length / 2)]];
  }

  // Merge peaks that are too close
  peaks.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [peaks[0]];
  for (let i = 1; i < peaks.length; i++) {
    const [power, count] = peaks[i];
    const last = merged[merged.length - 1];
    if (power - last[0] < minZoneGap) {
      const total = last[1] + count;
      const newCenter = (last[0] * last[1] + power * count) / total;
      merged[merged.length - 1] = [newCenter, total];
    } else {
      merged.push([power, count]);
    }
  }

  let zones = merged.map(([p]) => round(p));

  // If only one zone found but data has wide spread, try harder
  if (zones.length === 1) {
    const sorted = [...valid].sort((a, b) => a - b);
    const p10 = sorted[Math.floor(sorted.length * 0.1)];
    const p90 = sorted[Math.floor(sorted.length * 0.9)];
    if (p90 - p10 > 100) {
      // Find the biggest gaps in sorted data
      const chunkSize = Math.max(1, Math.floor(sorted.length / 50));
      const gaps: Array<[number, number]> = [];
      for (let i = chunkSize; i < sorted.length - chunkSize; i += chunkSize) {
        const gap = sorted[i] - sorted[i - chunkSize];
        gaps.push([gap, i]);
      }
      gaps.sort((a, b) => b[0] - a[0]);

      const splitPoints = [0];
      for (const [gap, idx] of gaps.slice(0, 3)) {
        if (gap > 30) splitPoints.push(idx);
      }
      splitPoints.push(sorted.length);
      splitPoints.sort((a, b) => a - b);

      const newZones: number[] = [];
      for (let i = 0; i < splitPoints.length - 1; i++) {
        const chunk = sorted.slice(splitPoints[i], splitPoints[i + 1]);
        if (chunk.length >= sorted.length * 0.05) {
          newZones.push(round(chunk.reduce((a, b) => a + b, 0) / chunk.length));
        }
      }
      if (newZones.length > 1) zones = newZones;
    }
  }

  return zones;
}

function assignZone(power: number, zones: number[]): number {
  if (!zones.length) return 0;
  let minDist = Infinity;
  let bestZone = 0;
  for (let i = 0; i < zones.length; i++) {
    const dist = Math.abs(power - zones[i]);
    if (dist < minDist) {
      minDist = dist;
      bestZone = i;
    }
  }
  return bestZone;
}

// ──────────────────────────────────────────────────────────────
// Interval Detection
// ──────────────────────────────────────────────────────────────

export function detectIntervals(
  dataPoints: DataPoint[],
  params?: DetectionParams
): Interval[] {
  const minIntervalDuration = params?.minIntervalDuration ?? 30;
  const minZoneGap = params?.minZoneGap ?? 40;
  const smoothingWindow = params?.smoothingWindow ?? 30;

  if (!dataPoints || dataPoints.length < 30) return [];

  // Step 1: Smooth power with configurable window
  const smoothed = smoothPower(dataPoints, smoothingWindow);

  // Step 2: Find power zones with configurable gap
  const zones = findPowerZones(smoothed, minZoneGap);
  if (!zones.length) return [];

  // Step 3: Assign each data point to a zone
  const zoneAssignments = smoothed.map(s => assignZone(s, zones));

  // Step 4: Merge consecutive same-zone points into segments
  const rawSegments: Segment[] = [];
  let segStart = 0;
  let currentZone = zoneAssignments[0];

  for (let i = 1; i < zoneAssignments.length; i++) {
    if (zoneAssignments[i] !== currentZone) {
      const elapsedStart = getElapsed(dataPoints[segStart], segStart);
      const elapsedEnd = getElapsed(dataPoints[i - 1], i - 1);
      const duration = elapsedEnd - elapsedStart;

      let sumPower = 0;
      for (let j = segStart; j < i; j++) sumPower += dataPoints[j].power || 0;
      const avgPower = sumPower / Math.max(i - segStart, 1);

      rawSegments.push({
        startIndex: segStart,
        endIndex: i - 1,
        startElapsed: elapsedStart,
        endElapsed: elapsedEnd,
        duration: Math.round(duration),
        avgPower: round(avgPower),
        zone: currentZone,
        zoneCenter: zones[currentZone],
      });

      segStart = i;
      currentZone = zoneAssignments[i];
    }
  }

  // Last segment
  const lastStart = getElapsed(dataPoints[segStart], segStart);
  const lastEnd = getElapsed(dataPoints[dataPoints.length - 1], dataPoints.length - 1);
  let lastSum = 0;
  for (let j = segStart; j < dataPoints.length; j++) lastSum += dataPoints[j].power || 0;

  rawSegments.push({
    startIndex: segStart,
    endIndex: dataPoints.length - 1,
    startElapsed: lastStart,
    endElapsed: lastEnd,
    duration: Math.round(lastEnd - lastStart),
    avgPower: round(lastSum / Math.max(dataPoints.length - segStart, 1)),
    zone: currentZone,
    zoneCenter: zones[currentZone],
  });

  // Step 5: Merge very short segments into neighbors
  const mergedSegments: Segment[] = [];
  for (const seg of rawSegments) {
    if (seg.duration < minIntervalDuration && mergedSegments.length > 0) {
      const prev = mergedSegments[mergedSegments.length - 1];
      prev.endIndex = seg.endIndex;
      prev.endElapsed = seg.endElapsed;
      prev.duration = Math.round(prev.endElapsed - prev.startElapsed);

      let sum = 0;
      for (let j = prev.startIndex; j <= seg.endIndex; j++) sum += dataPoints[j].power || 0;
      prev.avgPower = round(sum / Math.max(seg.endIndex - prev.startIndex + 1, 1));
      prev.zone = assignZone(prev.avgPower, zones);
      prev.zoneCenter = zones[prev.zone];
    } else {
      mergedSegments.push({ ...seg });
    }
  }

  // Step 6: Merge adjacent same-zone segments
  const finalSegments: Segment[] = [];
  for (const seg of mergedSegments) {
    if (finalSegments.length > 0 && finalSegments[finalSegments.length - 1].zone === seg.zone) {
      const prev = finalSegments[finalSegments.length - 1];
      prev.endIndex = seg.endIndex;
      prev.endElapsed = seg.endElapsed;
      prev.duration = Math.round(prev.endElapsed - prev.startElapsed);

      let sum = 0;
      for (let j = prev.startIndex; j <= seg.endIndex; j++) sum += dataPoints[j].power || 0;
      prev.avgPower = round(sum / Math.max(seg.endIndex - prev.startIndex + 1, 1));
    } else {
      finalSegments.push({ ...seg });
    }
  }

  if (!finalSegments.length) return [];

  // Step 7: Classify as work/rest
  const zoneCenterSet = new Set(finalSegments.map(s => s.zoneCenter));
    const zoneCenters = Array.from(zoneCenterSet).sort((a, b) => a - b);
  let workThreshold: number;
  if (zoneCenters.length >= 2) {
    let totalWeightedPower = 0;
    let totalDuration = 0;
    for (const s of finalSegments) {
      totalWeightedPower += s.avgPower * s.duration;
      totalDuration += s.duration;
    }
    const overallAvg = totalWeightedPower / Math.max(totalDuration, 1);
    workThreshold = overallAvg * 1.3;
  } else {
    workThreshold = zoneCenters[0] * 1.3;
  }

  const intervals: Interval[] = [];
  for (const seg of finalSegments) {
    if (seg.duration < minIntervalDuration) continue;

    const interval: Interval = {
      id: intervals.length,
      startIndex: seg.startIndex,
      endIndex: seg.endIndex,
      startElapsed: seg.startElapsed,
      endElapsed: seg.endElapsed,
      duration: seg.duration,
      avgPower: seg.avgPower,
      type: seg.avgPower >= workThreshold ? "work" : "rest",
      zoneCenter: seg.zoneCenter,
    };

    // Enrich with HR data
    const hrValues: number[] = [];
    for (let j = seg.startIndex; j <= seg.endIndex; j++) {
      if (j < dataPoints.length && dataPoints[j].heartRate !== undefined) {
        hrValues.push(dataPoints[j].heartRate!);
      }
    }

    if (hrValues.length > 0) {
      interval.avgHeartRate = round(hrValues.reduce((a, b) => a + b, 0) / hrValues.length);
      interval.maxHeartRate = Math.max(...hrValues);
      interval.minHeartRate = Math.min(...hrValues);
      const tenth = Math.max(1, Math.floor(hrValues.length / 10));
      interval.startHeartRate = round(
        hrValues.slice(0, tenth).reduce((a, b) => a + b, 0) / tenth
      );
      interval.endHeartRate = round(
        hrValues.slice(-tenth).reduce((a, b) => a + b, 0) / tenth
      );
    }

    // Enrich with cadence data
    const cadValues: number[] = [];
    for (let j = seg.startIndex; j <= seg.endIndex; j++) {
      if (j < dataPoints.length && dataPoints[j].cadence !== undefined) {
        cadValues.push(dataPoints[j].cadence!);
      }
    }
    if (cadValues.length > 0) {
      interval.avgCadence = round(cadValues.reduce((a, b) => a + b, 0) / cadValues.length);
    }

    intervals.push(interval);
  }

  return intervals;
}

// ──────────────────────────────────────────────────────────────
// Interval Matching
// ──────────────────────────────────────────────────────────────

export function findEquivalentIntervals(
  intervals: Interval[],
  targetIdx: number,
  powerTolerancePct: number = 0.15,
  durationTolerancePct: number = 0.35
): number[] {
  if (targetIdx >= intervals.length) return [];

  const target = intervals[targetIdx];
  const matches: number[] = [];

  for (let i = 0; i < intervals.length; i++) {
    if (intervals[i].type !== target.type) continue;

    const powerDiff = Math.abs(intervals[i].avgPower - target.avgPower) / Math.max(target.avgPower, 1);
    const durationDiff = Math.abs(intervals[i].duration - target.duration) / Math.max(target.duration, 1);

    if (powerDiff <= powerTolerancePct && durationDiff <= durationTolerancePct) {
      matches.push(i);
    }
  }

  return matches;
}

// ──────────────────────────────────────────────────────────────
// HR Drift Calculation
// ──────────────────────────────────────────────────────────────

export function calculateHrDrift(
  intervals: Interval[],
  dataPoints: DataPoint[],
  intervalIndices: number[]
): HrDriftData {
  const driftData: HrDriftData = {
    intervals: [],
    overallDrift: 0,
    driftTrend: [],
  };

  for (const idx of intervalIndices) {
    if (idx >= intervals.length) continue;

    const interval = intervals[idx];
    const hrValues: Array<{ elapsed: number; heartRate: number; power: number }> = [];

    for (let j = interval.startIndex; j <= interval.endIndex; j++) {
      if (j < dataPoints.length && dataPoints[j].heartRate !== undefined) {
        hrValues.push({
          elapsed: getElapsed(dataPoints[j], j) - interval.startElapsed,
          heartRate: dataPoints[j].heartRate!,
          power: dataPoints[j].power || 0,
        });
      }
    }

    if (hrValues.length < 4) continue;

    const mid = Math.floor(hrValues.length / 2);
    const firstHalfHr = hrValues.slice(0, mid).map(v => v.heartRate);
    const secondHalfHr = hrValues.slice(mid).map(v => v.heartRate);

    const avgFirst = firstHalfHr.reduce((a, b) => a + b, 0) / firstHalfHr.length;
    const avgSecond = secondHalfHr.reduce((a, b) => a + b, 0) / secondHalfHr.length;

    const driftPct = ((avgSecond - avgFirst) / Math.max(avgFirst, 1)) * 100;

    driftData.intervals.push({
      intervalIndex: idx,
      intervalId: interval.id,
      avgHrFirstHalf: round(avgFirst),
      avgHrSecondHalf: round(avgSecond),
      driftPercent: round(driftPct, 2),
      avgPower: interval.avgPower,
      duration: interval.duration,
      hrTimeSeries: hrValues,
    });

    driftData.driftTrend.push(round(driftPct, 2));
  }

  if (driftData.intervals.length > 0) {
    const allDrifts = driftData.intervals.map(d => d.driftPercent);
    driftData.overallDrift = round(allDrifts.reduce((a, b) => a + b, 0) / allDrifts.length, 2);

    if (allDrifts.length >= 2) {
      driftData.progressiveDrift = round(allDrifts[allDrifts.length - 1] - allDrifts[0], 2);
    } else {
      driftData.progressiveDrift = 0;
    }
  }

  return driftData;
}

// ──────────────────────────────────────────────────────────────
// Recovery Metrics
// ──────────────────────────────────────────────────────────────

export function calculateRecoveryMetrics(
  intervals: Interval[],
  dataPoints: DataPoint[],
  workIndices: number[]
): RecoveryData {
  const recoveryData: RecoveryData = {
    recoveryPeriods: [],
    avgRecoveryRate: 0,
    recoveryTrend: [],
  };

  for (let i = 0; i < workIndices.length - 1; i++) {
    const currentIdx = workIndices[i];
    const nextIdx = workIndices[i + 1];

    if (currentIdx >= intervals.length || nextIdx >= intervals.length) continue;

    const currentInterval = intervals[currentIdx];
    const nextInterval = intervals[nextIdx];

    // Get HR at end of current work interval
    const endHrValues: number[] = [];
    for (
      let j = Math.max(currentInterval.startIndex, currentInterval.endIndex - 10);
      j <= currentInterval.endIndex;
      j++
    ) {
      if (j < dataPoints.length && dataPoints[j].heartRate !== undefined) {
        endHrValues.push(dataPoints[j].heartRate!);
      }
    }

    // Get HR at start of next work interval
    const startHrValues: number[] = [];
    for (
      let j = nextInterval.startIndex;
      j <= Math.min(nextInterval.startIndex + 10, nextInterval.endIndex);
      j++
    ) {
      if (j < dataPoints.length && dataPoints[j].heartRate !== undefined) {
        startHrValues.push(dataPoints[j].heartRate!);
      }
    }

    if (!endHrValues.length || !startHrValues.length) continue;

    const peakHr = Math.max(...endHrValues);
    const recoveryHr =
      startHrValues.length >= 5
        ? Math.min(...startHrValues.slice(0, 5))
        : Math.min(...startHrValues);

    const recoveryDuration = nextInterval.startElapsed - currentInterval.endElapsed;

    // Get full HR trace during recovery
    const recoveryHrTrace: Array<{ elapsed: number; heartRate: number }> = [];
    for (let j = currentInterval.endIndex; j <= nextInterval.startIndex; j++) {
      if (j < dataPoints.length && dataPoints[j].heartRate !== undefined) {
        recoveryHrTrace.push({
          elapsed: getElapsed(dataPoints[j], j) - currentInterval.endElapsed,
          heartRate: dataPoints[j].heartRate!,
        });
      }
    }

    const hrDrop = peakHr - recoveryHr;
    const recoveryRate =
      recoveryDuration > 0
        ? hrDrop / Math.max(recoveryDuration / 60, 0.1)
        : 0;

    recoveryData.recoveryPeriods.push({
      afterInterval: i,
      peakHr,
      recoveryHr,
      hrDrop,
      recoveryDuration: Math.round(recoveryDuration),
      recoveryRate: round(recoveryRate),
      hrTrace: recoveryHrTrace,
    });

    recoveryData.recoveryTrend.push(round(recoveryRate));
  }

  if (recoveryData.recoveryPeriods.length > 0) {
    const rates = recoveryData.recoveryPeriods.map(p => p.recoveryRate);
    recoveryData.avgRecoveryRate = round(rates.reduce((a, b) => a + b, 0) / rates.length);
  }

  return recoveryData;
}

// ──────────────────────────────────────────────────────────────
// Full Analysis Pipeline
// ──────────────────────────────────────────────────────────────

export function analyzeIntervalSet(
  dataPoints: DataPoint[],
  intervals: Interval[],
  targetIntervalIdx: number
): AnalysisResult {
  const equivalentIndices = findEquivalentIntervals(intervals, targetIntervalIdx);

  const workIndices = equivalentIndices.filter(i => intervals[i].type === "work");
  const restIndices = equivalentIndices.filter(i => intervals[i].type === "rest");

  const hrDrift = calculateHrDrift(
    intervals,
    dataPoints,
    workIndices.length > 0 ? workIndices : equivalentIndices
  );

  const recovery = calculateRecoveryMetrics(
    intervals,
    dataPoints,
    workIndices.length > 0 ? workIndices : equivalentIndices
  );

  const overlayData = equivalentIndices
    .filter(idx => idx < intervals.length)
    .map(idx => {
      const interval = intervals[idx];
      const trace: Array<{
        normalizedTime: number;
        elapsed: number;
        heartRate: number;
        power: number;
        cadence: number;
      }> = [];

      for (let j = interval.startIndex; j <= interval.endIndex; j++) {
        if (j < dataPoints.length) {
          const dp = dataPoints[j];
          trace.push({
            normalizedTime:
              (getElapsed(dp, j) - interval.startElapsed) /
              Math.max(interval.duration, 1),
            elapsed: getElapsed(dp, j) - interval.startElapsed,
            heartRate: dp.heartRate || 0,
            power: dp.power || 0,
            cadence: dp.cadence || 0,
          });
        }
      }

      return {
        intervalIndex: idx,
        intervalId: interval.id,
        type: interval.type,
        avgPower: interval.avgPower,
        duration: interval.duration,
        trace,
      };
    });

  return {
    targetInterval: targetIntervalIdx,
    equivalentIndices,
    workIndices,
    restIndices,
    hrDrift,
    recovery,
    overlayData,
  };
}
