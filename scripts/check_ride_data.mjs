import mysql from 'mysql2/promise';

async function main() {
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  
  const [rows] = await conn.query('SELECT id, name, JSON_LENGTH(dataPoints) as numPoints, JSON_LENGTH(detectedIntervals) as numIntervals FROM rides ORDER BY id DESC LIMIT 5');
  console.log('Rides:', JSON.stringify(rows, null, 2));
  
  if (rows.length > 0) {
    const rideId = rows[0].id;
    
    // Get sample data points
    const [dp] = await conn.query(`SELECT 
      JSON_EXTRACT(dataPoints, '$[0]') as p0, 
      JSON_EXTRACT(dataPoints, '$[100]') as p100, 
      JSON_EXTRACT(dataPoints, '$[500]') as p500, 
      JSON_EXTRACT(dataPoints, '$[1000]') as p1000, 
      JSON_EXTRACT(dataPoints, '$[2000]') as p2000,
      JSON_EXTRACT(dataPoints, '$[3000]') as p3000
    FROM rides WHERE id = ?`, [rideId]);
    console.log('Sample data points:', JSON.stringify(dp[0], null, 2));
    
    // Get detected intervals
    const [iv] = await conn.query('SELECT detectedIntervals FROM rides WHERE id = ?', [rideId]);
    const intervals = iv[0].detectedIntervals ? JSON.parse(iv[0].detectedIntervals) : [];
    console.log('Total intervals:', intervals.length);
    if (intervals.length > 0) {
      console.log('First 3 intervals:', JSON.stringify(intervals.slice(0, 3), null, 2));
    }
    
    // Extract power distribution to understand the ride pattern
    const [powerData] = await conn.query(`SELECT 
      JSON_LENGTH(dataPoints) as total,
      dataPoints
    FROM rides WHERE id = ?`, [rideId]);
    
    const allPoints = JSON.parse(powerData[0].dataPoints);
    const powers = allPoints.map(p => p.power).filter(p => p !== null && p !== undefined);
    const hrs = allPoints.map(p => p.heartRate).filter(p => p !== null && p !== undefined);
    
    console.log('\n--- Power Distribution ---');
    console.log('Total data points:', allPoints.length);
    console.log('Points with power:', powers.length);
    console.log('Points with HR:', hrs.length);
    
    if (powers.length > 0) {
      powers.sort((a, b) => a - b);
      console.log('Min power:', powers[0]);
      console.log('Max power:', powers[powers.length - 1]);
      console.log('Median power:', powers[Math.floor(powers.length / 2)]);
      console.log('Avg power:', Math.round(powers.reduce((a, b) => a + b, 0) / powers.length));
      
      // Power histogram (buckets of 50W)
      const buckets = {};
      for (const p of powers) {
        const bucket = Math.floor(p / 50) * 50;
        buckets[bucket] = (buckets[bucket] || 0) + 1;
      }
      console.log('\nPower histogram (50W buckets):');
      for (const [bucket, count] of Object.entries(buckets).sort((a, b) => Number(a[0]) - Number(b[0]))) {
        const pct = ((count / powers.length) * 100).toFixed(1);
        console.log(`  ${bucket}-${Number(bucket) + 49}W: ${count} points (${pct}%)`);
      }
    }
    
    // Show power over time (every 60 seconds)
    console.log('\n--- Power over time (every 60s) ---');
    const timeStep = 60;
    for (let t = 0; t < allPoints.length; t += timeStep) {
      const slice = allPoints.slice(t, t + timeStep);
      const avgP = slice.filter(p => p.power != null).reduce((a, b) => a + b.power, 0) / Math.max(1, slice.filter(p => p.power != null).length);
      const avgHR = slice.filter(p => p.heartRate != null).reduce((a, b) => a + b.heartRate, 0) / Math.max(1, slice.filter(p => p.heartRate != null).length);
      const elapsed = allPoints[t].timestamp || t;
      const mins = Math.floor(elapsed / 60);
      console.log(`  ${mins}min: ${Math.round(avgP)}W, ${Math.round(avgHR)}bpm`);
    }
  }
  
  await conn.end();
}

main().catch(console.error);
