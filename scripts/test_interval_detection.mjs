import mysql from 'mysql2/promise';
import { execFileSync } from 'child_process';
import { writeFileSync, unlinkSync } from 'fs';
import path from 'path';

async function main() {
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  
  // Get the most recent ride
  const [rows] = await conn.query('SELECT id, name, dataPoints FROM rides ORDER BY id DESC LIMIT 1');
  if (rows.length === 0) {
    console.log('No rides found');
    await conn.end();
    return;
  }
  
  const ride = rows[0];
  console.log(`Testing interval detection on: ${ride.name} (ID: ${ride.id})`);
  
  const dataPoints = typeof ride.dataPoints === 'string' ? JSON.parse(ride.dataPoints) : ride.dataPoints;
  console.log(`Total data points: ${dataPoints.length}`);
  
  // Write data to temp file for Python
  const tempPath = '/tmp/test_ride_data.json';
  writeFileSync(tempPath, JSON.stringify({ dataPoints }));
  
  // Run the Python interval detection
  try {
    const result = execFileSync('/usr/bin/python3.11', [
      path.join(process.cwd(), 'server/analysis/fit_parser.py'),
      'detect_intervals',
      tempPath
    ], {
      encoding: 'utf-8',
      env: { ...process.env, PYTHONHOME: '', PYTHONPATH: '' },
      maxBuffer: 50 * 1024 * 1024,
    });
    
    const parsed = JSON.parse(result);
    const intervals = parsed.intervals;
    
    console.log(`\nDetected ${intervals.length} intervals:\n`);
    console.log('ID | Type | Start(min) | Duration(s) | Avg Power(W) | Avg HR(bpm) | Zone Center');
    console.log('-'.repeat(85));
    
    for (const iv of intervals) {
      const startMin = (iv.startElapsed / 60).toFixed(1);
      const type = iv.type.padEnd(4);
      const dur = String(iv.duration).padStart(4);
      const power = String(iv.avgPower).padStart(6);
      const hr = iv.avgHeartRate ? String(iv.avgHeartRate).padStart(6) : '   N/A';
      const zone = String(iv.zoneCenter).padStart(6);
      console.log(`${String(iv.id).padStart(2)} | ${type} | ${startMin.padStart(9)} | ${dur}s | ${power}W | ${hr}bpm | ${zone}W`);
    }
    
    // Show work intervals specifically
    const workIntervals = intervals.filter(i => i.type === 'work');
    console.log(`\n--- Work Intervals (${workIntervals.length}) ---`);
    for (const iv of workIntervals) {
      const startMin = (iv.startElapsed / 60).toFixed(1);
      const endMin = (iv.endElapsed / 60).toFixed(1);
      console.log(`  ${startMin}-${endMin}min: ${iv.avgPower}W for ${iv.duration}s (HR: ${iv.avgHeartRate || 'N/A'}bpm)`);
    }
    
    // Show rest intervals
    const restIntervals = intervals.filter(i => i.type === 'rest');
    console.log(`\n--- Rest Intervals (${restIntervals.length}) ---`);
    for (const iv of restIntervals) {
      const startMin = (iv.startElapsed / 60).toFixed(1);
      const endMin = (iv.endElapsed / 60).toFixed(1);
      console.log(`  ${startMin}-${endMin}min: ${iv.avgPower}W for ${iv.duration}s (HR: ${iv.avgHeartRate || 'N/A'}bpm)`);
    }
    
  } catch (err) {
    console.error('Error:', err.message);
    if (err.stderr) console.error('Stderr:', err.stderr);
  }
  
  try { unlinkSync(tempPath); } catch {}
  await conn.end();
}

main().catch(console.error);
