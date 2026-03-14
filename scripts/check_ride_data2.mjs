import mysql from 'mysql2/promise';

async function main() {
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  
  const [rows] = await conn.query('SELECT id, name, JSON_LENGTH(dataPoints) as numPoints, JSON_LENGTH(detectedIntervals) as numIntervals FROM rides ORDER BY id DESC LIMIT 5');
  console.log('Rides:', JSON.stringify(rows, null, 2));
  
  if (rows.length > 0) {
    const rideId = rows[0].id;
    console.log('\nAnalyzing ride:', rows[0].name, '- ID:', rideId);
    console.log('Data points:', rows[0].numPoints, '| Detected intervals:', rows[0].numIntervals);
    
    // Get power values at regular intervals to see the pattern
    const numPoints = rows[0].numPoints;
    const sampleIndices = [];
    for (let i = 0; i < numPoints; i += 10) {
      sampleIndices.push(i);
    }
    
    // Query power and HR at sampled indices
    const cases = sampleIndices.slice(0, 400).map(i => 
      `JSON_EXTRACT(dataPoints, '$[${i}].power') as p${i}`
    ).join(', ');
    const hrCases = sampleIndices.slice(0, 400).map(i => 
      `JSON_EXTRACT(dataPoints, '$[${i}].heartRate') as hr${i}`
    ).join(', ');
    const tsCases = sampleIndices.slice(0, 400).map(i => 
      `JSON_EXTRACT(dataPoints, '$[${i}].timestamp') as ts${i}`
    ).join(', ');
    
    // Get power samples
    const [pRows] = await conn.query(`SELECT ${cases} FROM rides WHERE id = ?`, [rideId]);
    const [hrRows] = await conn.query(`SELECT ${hrCases} FROM rides WHERE id = ?`, [rideId]);
    const [tsRows] = await conn.query(`SELECT ${tsCases} FROM rides WHERE id = ?`, [rideId]);
    
    console.log('\n--- Power & HR over time (every 10 data points) ---');
    console.log('Time(min) | Power(W) | HR(bpm)');
    console.log('-'.repeat(40));
    
    const powers = [];
    for (const idx of sampleIndices.slice(0, 400)) {
      const p = pRows[0][`p${idx}`];
      const hr = hrRows[0][`hr${idx}`];
      const ts = tsRows[0][`ts${idx}`];
      if (p !== null && p !== undefined) {
        powers.push({ idx, power: Number(p), hr: Number(hr), ts: Number(ts) });
        const mins = (Number(ts) / 60).toFixed(1);
        if (idx % 60 === 0) { // Print every ~60 points
          console.log(`  ${mins}min: ${p}W, ${hr}bpm`);
        }
      }
    }
    
    // Analyze power distribution
    const powerVals = powers.map(p => p.power).filter(p => p > 0);
    powerVals.sort((a, b) => a - b);
    console.log('\n--- Power Stats ---');
    console.log('Min:', powerVals[0], 'Max:', powerVals[powerVals.length - 1]);
    console.log('Median:', powerVals[Math.floor(powerVals.length / 2)]);
    console.log('Avg:', Math.round(powerVals.reduce((a, b) => a + b, 0) / powerVals.length));
    console.log('P25:', powerVals[Math.floor(powerVals.length * 0.25)]);
    console.log('P75:', powerVals[Math.floor(powerVals.length * 0.75)]);
    
    // Show 1-minute averages to see the ride structure
    console.log('\n--- 1-minute average power (ride structure) ---');
    let currentMin = 0;
    let minPowers = [];
    for (const p of powers) {
      const min = Math.floor(p.ts / 60);
      if (min !== currentMin) {
        if (minPowers.length > 0) {
          const avgP = Math.round(minPowers.reduce((a, b) => a + b, 0) / minPowers.length);
          const bar = '█'.repeat(Math.min(50, Math.round(avgP / 10)));
          console.log(`  ${String(currentMin).padStart(3)}min: ${String(avgP).padStart(4)}W ${bar}`);
        }
        currentMin = min;
        minPowers = [];
      }
      minPowers.push(p.power);
    }
    // Last minute
    if (minPowers.length > 0) {
      const avgP = Math.round(minPowers.reduce((a, b) => a + b, 0) / minPowers.length);
      const bar = '█'.repeat(Math.min(50, Math.round(avgP / 10)));
      console.log(`  ${String(currentMin).padStart(3)}min: ${String(avgP).padStart(4)}W ${bar}`);
    }
  }
  
  await conn.end();
}

main().catch(console.error);
