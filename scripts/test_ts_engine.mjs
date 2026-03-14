import { drizzle } from 'drizzle-orm/mysql2';
import { rides } from '../drizzle/schema.ts';

// We can't import TS directly, so we'll inline a quick test
// by loading the data and running the algorithm manually

const db = drizzle(process.env.DATABASE_URL);
const allRides = await db.select().from(rides).limit(1);
if (allRides.length === 0) { console.log('No rides found'); process.exit(0); }
const ride = allRides[0];
const dataPoints = ride.dataPoints;
if (!dataPoints || !Array.isArray(dataPoints)) { console.log('No data points'); process.exit(0); }
console.log('Data points:', dataPoints.length);
console.log('Sample point:', JSON.stringify(dataPoints[0]));
console.log('Sample point 1000:', JSON.stringify(dataPoints[1000]));

// Write data to temp file for tsx test
import fs from 'fs';
fs.writeFileSync('/tmp/test_ride_data.json', JSON.stringify(dataPoints));
console.log('Wrote data to /tmp/test_ride_data.json');

process.exit(0);
