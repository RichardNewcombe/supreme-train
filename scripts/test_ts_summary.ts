import { detectIntervals, analyzeIntervalSet } from '../server/analysis/engine';
import * as fs from 'fs';

const dataPoints = JSON.parse(fs.readFileSync('/tmp/test_ride_data.json', 'utf-8'));
console.log(`Data points: ${dataPoints.length}`);

const intervals = detectIntervals(dataPoints);
console.log(`Intervals found: ${intervals.length}`);
for (const iv of intervals) {
  const durMin = (iv.duration / 60).toFixed(1);
  console.log(`  ${iv.type.toUpperCase().padEnd(5)} | ${durMin}min | ${iv.avgPower}W | HR:${iv.avgHeartRate || 'N/A'}`);
}

const workIntervals = intervals.filter(iv => iv.type === 'work');
console.log(`\nWork intervals: ${workIntervals.length}`);
if (workIntervals.length > 0) {
  const targetIdx = intervals.indexOf(workIntervals[0]);
  console.log(`Analyzing work interval at index ${targetIdx}...`);
  const analysis = analyzeIntervalSet(dataPoints, intervals, targetIdx);
  console.log(`Matching intervals: ${analysis.overlayData?.length || 0}`);
  console.log(`HR Drift avg: ${analysis.hrDrift?.avgDrift || 'N/A'}%`);
  console.log(`Avg recovery rate: ${analysis.recovery?.avgRecoveryRate || 'N/A'} bpm/min`);
  console.log(`Recovery trend: ${JSON.stringify(analysis.recovery?.recoveryTrend || [])}`);
}
