#!/usr/bin/env python3
"""Debug the zone detection on real ride data."""
import json
import sys
sys.path.insert(0, '/home/ubuntu/zwift-ride-analyzer/server/analysis')
from fit_parser import smooth_power, find_power_zones, assign_zone, get_elapsed

with open('/tmp/test_ride_data.json', 'r') as f:
    data = json.load(f)

dp = data['dataPoints']
print(f"Total data points: {len(dp)}")

# Check what power values look like
powers_raw = [p.get('power', 0) or 0 for p in dp]
print(f"\nRaw power stats:")
print(f"  Min: {min(powers_raw)}, Max: {max(powers_raw)}")
print(f"  Non-zero: {len([p for p in powers_raw if p > 0])}")

# Smooth
smoothed = smooth_power(dp, window=30)
print(f"\nSmoothed power stats (30s window):")
valid_smoothed = [s for s in smoothed if s > 20]
print(f"  Min: {min(valid_smoothed):.0f}, Max: {max(valid_smoothed):.0f}")
print(f"  Count > 20W: {len(valid_smoothed)}")

# Find zones
zones = find_power_zones(smoothed, min_zone_gap=40)
print(f"\nDetected power zones: {zones}")

# Show histogram
bucket_size = 10
max_power = max(valid_smoothed)
num_buckets = int(max_power / bucket_size) + 1
histogram = [0] * num_buckets
for p in valid_smoothed:
    bucket = min(int(p / bucket_size), num_buckets - 1)
    histogram[bucket] += 1

print(f"\nPower histogram (10W buckets, showing > 1% of data):")
threshold = len(valid_smoothed) * 0.01
for i, count in enumerate(histogram):
    if count > threshold:
        pct = (count / len(valid_smoothed)) * 100
        bar = '█' * int(pct * 2)
        print(f"  {i*bucket_size:4d}-{(i+1)*bucket_size-1:4d}W: {count:5d} ({pct:5.1f}%) {bar}")

# Show zone assignments over time (1-min averages)
zone_assignments = [assign_zone(s, zones) for s in smoothed]
print(f"\nZone assignments over time (1-min averages):")
for minute in range(0, len(dp), 60):
    end = min(minute + 60, len(dp))
    slice_zones = zone_assignments[minute:end]
    slice_powers = smoothed[minute:end]
    avg_power = sum(slice_powers) / len(slice_powers)
    # Most common zone in this minute
    zone_counts = {}
    for z in slice_zones:
        zone_counts[z] = zone_counts.get(z, 0) + 1
    dominant_zone = max(zone_counts, key=zone_counts.get)
    elapsed_min = get_elapsed(dp[minute], minute) / 60
    zone_label = f"Zone {dominant_zone} (~{zones[dominant_zone]:.0f}W)"
    print(f"  {elapsed_min:5.1f}min: {avg_power:6.1f}W -> {zone_label}")
