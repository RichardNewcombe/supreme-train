import { detectIntervals, analyzeIntervalSet } from '../server/analysis/engine';
import * as fs from 'fs';

// Load the ride data from the temp file
const dataStr = fs.readFileSync('/tmp/test_ride_data.json', 'utf-8');
const dataPoints = JSON.parse(dataStr);

console.log(`Data points: ${dataPoints.length}`);
console.log(`Sample: ${JSON.stringify(dataPoints[0])}`);

const intervals = detectIntervals(dataPoints);
console.log(`\nIntervals found: ${intervals.length}`);
for (const iv of intervals) {
  const durMin = (iv.duration / 60).toFixed(1);
  console.log(`  ${iv.type.toUpperCase().padEnd(5)} | ${durMin}min | ${iv.avgPower}W | HR:${iv.avgHeartRate || 'N/A'} | ${iv.startTime}-${iv.endTime}s`);
}

// Find work intervals and test analysis
const workIntervals = intervals.filter(iv => iv.type === 'work');
if (workIntervals.length > 0) {
  const targetIdx = intervals.indexOf(workIntervals[0]);
  console.log(`\nAnalyzing work interval at index ${targetIdx}...`);
  const analysis = analyzeIntervalSet(dataPoints, intervals, targetIdx);
  console.log(`Matching intervals: ${analysis.overlayData?.length || 0}`);
  console.log(`HR Drift data: ${JSON.stringify(analysis.hrDrift)}`);
  console.log(`Recovery data: ${JSON.stringify(analysis.recovery)}`);
}
