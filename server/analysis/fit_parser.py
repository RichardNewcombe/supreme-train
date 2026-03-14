#!/usr/bin/env python3
"""
FIT File Parser and Analysis Engine for Ride Analyzer.
Parses FIT files, detects intervals via power zone clustering,
calculates HR drift and recovery metrics.
"""

import json
import sys
import os
import math
from datetime import datetime, timezone
from collections import defaultdict

import fitdecode


# ──────────────────────────────────────────────────────────────
# FIT File Parsing
# ──────────────────────────────────────────────────────────────

def parse_fit_file(file_path: str) -> dict:
    """Parse a FIT file and extract all relevant cycling data points."""
    data_points = []
    session_data = {}
    lap_data = []

    with fitdecode.FitReader(file_path) as fit:
        for frame in fit:
            if not isinstance(frame, fitdecode.FitDataMessage):
                continue
            if frame.name == 'record':
                point = extract_record(frame)
                if point:
                    data_points.append(point)
            elif frame.name == 'session':
                session_data = extract_session(frame)
            elif frame.name == 'lap':
                lap = extract_lap(frame)
                if lap:
                    lap_data.append(lap)

    # Normalize timestamps to elapsed seconds from start
    if data_points:
        start_ts = data_points[0].get('timestamp', 0)
        for dp in data_points:
            dp['elapsed'] = dp.get('timestamp', start_ts) - start_ts

    return {
        'dataPoints': data_points,
        'session': session_data,
        'laps': lap_data,
    }


def extract_record(frame) -> dict | None:
    """Extract a single data record from a FIT frame."""
    point = {}
    for field in frame.fields:
        name = field.name
        val = field.value
        if val is None:
            continue
        if name == 'timestamp':
            if isinstance(val, datetime):
                point['timestamp'] = val.replace(tzinfo=timezone.utc).timestamp()
            else:
                point['timestamp'] = float(val)
        elif name == 'heart_rate':
            point['heartRate'] = int(val)
        elif name == 'power':
            point['power'] = int(val)
        elif name == 'cadence':
            point['cadence'] = int(val)
        elif name == 'speed':
            point['speed'] = round(float(val) * 3.6, 2)
        elif name == 'distance':
            point['distance'] = round(float(val), 1)
        elif name in ('altitude', 'enhanced_altitude'):
            point['altitude'] = round(float(val), 1)
        elif name == 'temperature':
            point['temperature'] = int(val)

    if 'timestamp' in point and ('power' in point or 'heartRate' in point):
        return point
    return None


def extract_session(frame) -> dict:
    """Extract session-level summary data."""
    session = {}
    for field in frame.fields:
        name = field.name
        val = field.value
        if val is None:
            continue
        if name == 'start_time':
            if isinstance(val, datetime):
                session['startTime'] = val.replace(tzinfo=timezone.utc).isoformat()
                session['startTimestamp'] = val.replace(tzinfo=timezone.utc).timestamp()
            else:
                session['startTime'] = str(val)
        elif name == 'total_elapsed_time':
            session['durationSeconds'] = int(float(val))
        elif name == 'total_distance':
            session['distanceMeters'] = round(float(val), 1)
        elif name == 'avg_power':
            session['avgPower'] = round(float(val), 1)
        elif name == 'max_power':
            session['maxPower'] = int(val)
        elif name == 'normalized_power':
            session['normalizedPower'] = round(float(val), 1)
        elif name == 'avg_heart_rate':
            session['avgHeartRate'] = round(float(val), 1)
        elif name == 'max_heart_rate':
            session['maxHeartRate'] = int(val)
        elif name == 'avg_cadence':
            session['avgCadence'] = round(float(val), 1)
        elif name == 'total_work':
            session['totalWork'] = round(float(val), 1)
    return session


def extract_lap(frame) -> dict | None:
    """Extract lap data."""
    lap = {}
    for field in frame.fields:
        name = field.name
        val = field.value
        if val is None:
            continue
        if name == 'start_time':
            if isinstance(val, datetime):
                lap['startTime'] = val.replace(tzinfo=timezone.utc).timestamp()
        elif name == 'total_elapsed_time':
            lap['duration'] = round(float(val), 1)
        elif name == 'avg_power':
            lap['avgPower'] = round(float(val), 1)
        elif name == 'max_power':
            lap['maxPower'] = int(val)
        elif name == 'avg_heart_rate':
            lap['avgHeartRate'] = round(float(val), 1)
        elif name == 'max_heart_rate':
            lap['maxHeartRate'] = int(val)
        elif name == 'avg_cadence':
            lap['avgCadence'] = round(float(val), 1)
        elif name == 'total_distance':
            lap['distance'] = round(float(val), 1)
    if 'startTime' in lap and 'duration' in lap:
        return lap
    return None


# ──────────────────────────────────────────────────────────────
# Interval Detection (Improved Algorithm)
# ──────────────────────────────────────────────────────────────

def smooth_power(data_points: list, window: int = 10) -> list:
    """Apply rolling average smoothing to power data."""
    powers = [dp.get('power', 0) or 0 for dp in data_points]
    smoothed = []
    for i in range(len(powers)):
        start = max(0, i - window // 2)
        end = min(len(powers), i + window // 2 + 1)
        avg = sum(powers[start:end]) / (end - start)
        smoothed.append(round(avg, 1))
    return smoothed


def get_elapsed(dp, fallback_idx=0):
    """Get elapsed time from a data point, handling both FIT and Strava formats."""
    if 'elapsed' in dp:
        return dp['elapsed']
    if 'timestamp' in dp:
        return dp['timestamp']
    return fallback_idx


def find_power_zones(powers: list, min_zone_gap: float = 40.0) -> list:
    """
    Find distinct power zones using wide-bucket histogram with valley detection.
    Returns sorted list of zone centers.
    
    The approach:
    1. Build a wide-bucket histogram (25W buckets) to see major power clusters
    2. Heavily smooth it to find broad peaks
    3. Find valleys (local minima) to split zones
    4. Calculate weighted center for each zone
    """
    if not powers:
        return []

    # Filter out zeros and very low values (coasting/stopped)
    valid = [p for p in powers if p > 20]
    if not valid:
        return []

    # Build histogram with 25W buckets for broader view
    bucket_size = 25
    max_power = max(valid)
    num_buckets = int(max_power / bucket_size) + 2
    histogram = [0] * num_buckets

    for p in valid:
        bucket = min(int(p / bucket_size), num_buckets - 1)
        histogram[bucket] += 1

    # Heavy smoothing (window of 3 buckets = 75W)
    smoothed_hist = []
    for i in range(len(histogram)):
        start = max(0, i - 1)
        end = min(len(histogram), i + 2)
        smoothed_hist.append(sum(histogram[start:end]) / (end - start))

    # Find significant peaks: local maxima with at least 3% of data
    min_peak_count = len(valid) * 0.03
    peaks = []
    for i in range(len(smoothed_hist)):
        is_peak = True
        # Check it's a local maximum in a wider window
        for j in range(max(0, i - 2), min(len(smoothed_hist), i + 3)):
            if j != i and smoothed_hist[j] > smoothed_hist[i]:
                is_peak = False
                break
        if is_peak and smoothed_hist[i] >= min_peak_count:
            # Calculate weighted center using raw histogram
            # Look at the raw buckets around this peak
            raw_start = max(0, i - 2)
            raw_end = min(len(histogram), i + 3)
            total_count = 0
            weighted_sum = 0
            for k in range(raw_start, raw_end):
                center = k * bucket_size + bucket_size / 2
                weighted_sum += center * histogram[k]
                total_count += histogram[k]
            if total_count > 0:
                zone_center = weighted_sum / total_count
                peaks.append((zone_center, total_count))

    if not peaks:
        # Fallback: use percentile-based zones
        valid.sort()
        n = len(valid)
        if n > 100:
            # Try to find natural clusters using gaps in sorted data
            zones = [valid[n // 2]]  # Start with median
            return zones
        return [valid[n // 2]]

    # Merge peaks that are too close (within min_zone_gap)
    peaks.sort(key=lambda x: x[0])
    merged = [peaks[0]]
    for power, count in peaks[1:]:
        if power - merged[-1][0] < min_zone_gap:
            # Weighted merge
            total = merged[-1][1] + count
            new_center = (merged[-1][0] * merged[-1][1] + power * count) / total
            merged[-1] = (new_center, total)
        else:
            merged.append((power, count))

    zones = [round(p, 1) for p, _ in sorted(merged)]
    
    # If only one zone found but data has wide spread, try harder
    if len(zones) == 1:
        valid.sort()
        p10 = valid[int(len(valid) * 0.1)]
        p90 = valid[int(len(valid) * 0.9)]
        if p90 - p10 > 100:  # Wide spread suggests multiple zones
            # Use percentile-based splitting
            # Find the biggest gap in the sorted data
            gaps = []
            chunk_size = max(1, len(valid) // 50)
            for i in range(chunk_size, len(valid) - chunk_size, chunk_size):
                gap = valid[i] - valid[i - chunk_size]
                gaps.append((gap, i))
            gaps.sort(reverse=True)
            
            # Use the top gaps to split into zones
            split_points = [0]
            for gap, idx in gaps[:3]:  # Up to 3 splits = 4 zones
                if gap > 30:  # Minimum 30W gap
                    split_points.append(idx)
            split_points.append(len(valid))
            split_points.sort()
            
            zones = []
            for i in range(len(split_points) - 1):
                chunk = valid[split_points[i]:split_points[i+1]]
                if len(chunk) >= len(valid) * 0.05:  # At least 5% of data
                    zones.append(round(sum(chunk) / len(chunk), 1))
    
    return zones


def assign_zone(power: float, zones: list) -> int:
    """Assign a power value to the nearest zone. Returns zone index."""
    if not zones:
        return 0
    min_dist = float('inf')
    best_zone = 0
    for i, z in enumerate(zones):
        dist = abs(power - z)
        if dist < min_dist:
            min_dist = dist
            best_zone = i
    return best_zone


def detect_intervals(data_points: list, min_interval_duration: int = 30,
                     power_threshold_pct: float = 0.15) -> list:
    """
    Detect structured intervals in ride data using power zone clustering.

    Algorithm:
    1. Smooth power data to reduce noise (30s rolling average)
    2. Find distinct power zones via histogram peak detection
    3. Assign each second to a zone
    4. Merge consecutive same-zone seconds into segments
    5. Filter out very short segments (transitions)
    6. Classify as work/rest based on zone level
    7. Enrich with HR, cadence, and other metrics
    """
    if not data_points or len(data_points) < 30:
        return []

    # Step 1: Smooth power with a wider window for zone detection
    smoothed = smooth_power(data_points, window=30)

    # Step 2: Find power zones
    zones = find_power_zones(smoothed, min_zone_gap=40)
    if not zones:
        return []

    # Step 3: Assign each data point to a zone
    zone_assignments = [assign_zone(s, zones) for s in smoothed]

    # Step 4: Merge consecutive same-zone points into segments
    raw_segments = []
    seg_start = 0
    current_zone = zone_assignments[0]

    for i in range(1, len(zone_assignments)):
        if zone_assignments[i] != current_zone:
            elapsed_start = get_elapsed(data_points[seg_start], seg_start)
            elapsed_end = get_elapsed(data_points[i - 1], i - 1)
            duration = elapsed_end - elapsed_start

            # Calculate actual average power for this segment
            seg_powers = [data_points[j].get('power', 0) or 0
                          for j in range(seg_start, i)]
            avg_power = sum(seg_powers) / max(len(seg_powers), 1)

            raw_segments.append({
                'startIndex': seg_start,
                'endIndex': i - 1,
                'startElapsed': elapsed_start,
                'endElapsed': elapsed_end,
                'duration': round(duration),
                'avgPower': round(avg_power, 1),
                'zone': current_zone,
                'zoneCenter': zones[current_zone],
            })

            seg_start = i
            current_zone = zone_assignments[i]

    # Last segment
    elapsed_start = get_elapsed(data_points[seg_start], seg_start)
    elapsed_end = get_elapsed(data_points[-1], len(data_points) - 1)
    duration = elapsed_end - elapsed_start
    seg_powers = [data_points[j].get('power', 0) or 0
                  for j in range(seg_start, len(data_points))]
    avg_power = sum(seg_powers) / max(len(seg_powers), 1)

    raw_segments.append({
        'startIndex': seg_start,
        'endIndex': len(data_points) - 1,
        'startElapsed': elapsed_start,
        'endElapsed': elapsed_end,
        'duration': round(duration),
        'avgPower': round(avg_power, 1),
        'zone': current_zone,
        'zoneCenter': zones[current_zone],
    })

    # Step 5: Merge very short segments (< min_duration) into neighbors
    # Short segments are usually transitions between intervals
    merged_segments = []
    for seg in raw_segments:
        if seg['duration'] < min_interval_duration and merged_segments:
            # Merge into previous segment
            prev = merged_segments[-1]
            total_dur = prev['duration'] + seg['duration']
            if total_dur > 0:
                prev['endIndex'] = seg['endIndex']
                prev['endElapsed'] = seg['endElapsed']
                prev['duration'] = round(total_dur)
                # Recalculate average power
                all_powers = [data_points[j].get('power', 0) or 0
                              for j in range(prev['startIndex'], seg['endIndex'] + 1)]
                prev['avgPower'] = round(sum(all_powers) / max(len(all_powers), 1), 1)
                # Reassign zone based on new average
                prev['zone'] = assign_zone(prev['avgPower'], zones)
                prev['zoneCenter'] = zones[prev['zone']]
        else:
            merged_segments.append(dict(seg))

    # Step 6: Second pass - merge adjacent segments that ended up in the same zone
    final_segments = []
    for seg in merged_segments:
        if final_segments and final_segments[-1]['zone'] == seg['zone']:
            prev = final_segments[-1]
            prev['endIndex'] = seg['endIndex']
            prev['endElapsed'] = seg['endElapsed']
            prev['duration'] = round(prev['endElapsed'] - prev['startElapsed'])
            all_powers = [data_points[j].get('power', 0) or 0
                          for j in range(prev['startIndex'], seg['endIndex'] + 1)]
            prev['avgPower'] = round(sum(all_powers) / max(len(all_powers), 1), 1)
        else:
            final_segments.append(dict(seg))

    # Step 7: Classify as work/rest and build interval objects
    if not final_segments:
        return []

    # Determine the work/rest threshold
    # Use the midpoint between the highest and lowest zone centers
    zone_centers = sorted(set(s['zoneCenter'] for s in final_segments))
    if len(zone_centers) >= 2:
        # Work threshold is midpoint between the two highest distinct zones
        # or between the highest zone and the overall average
        overall_avg = sum(s['avgPower'] * s['duration'] for s in final_segments) / \
                      max(sum(s['duration'] for s in final_segments), 1)
        work_threshold = overall_avg * 1.3
    else:
        overall_avg = zone_centers[0]
        work_threshold = overall_avg * 1.3

    intervals = []
    for seg in final_segments:
        # Skip very short segments
        if seg['duration'] < min_interval_duration:
            continue

        interval = {
            'id': len(intervals),
            'startIndex': seg['startIndex'],
            'endIndex': seg['endIndex'],
            'startElapsed': seg['startElapsed'],
            'endElapsed': seg['endElapsed'],
            'duration': seg['duration'],
            'avgPower': seg['avgPower'],
            'type': 'work' if seg['avgPower'] >= work_threshold else 'rest',
            'zoneCenter': seg['zoneCenter'],
        }

        # Enrich with HR data
        hr_values = []
        for j in range(seg['startIndex'], seg['endIndex'] + 1):
            if j < len(data_points) and 'heartRate' in data_points[j]:
                hr_values.append(data_points[j]['heartRate'])

        if hr_values:
            interval['avgHeartRate'] = round(sum(hr_values) / len(hr_values), 1)
            interval['maxHeartRate'] = max(hr_values)
            interval['minHeartRate'] = min(hr_values)
            tenth = max(1, len(hr_values) // 10)
            interval['startHeartRate'] = round(sum(hr_values[:tenth]) / tenth, 1)
            interval['endHeartRate'] = round(sum(hr_values[-tenth:]) / tenth, 1)

        # Enrich with cadence data
        cad_values = []
        for j in range(seg['startIndex'], seg['endIndex'] + 1):
            if j < len(data_points) and 'cadence' in data_points[j]:
                cad_values.append(data_points[j]['cadence'])
        if cad_values:
            interval['avgCadence'] = round(sum(cad_values) / len(cad_values), 1)

        intervals.append(interval)

    return intervals


# ──────────────────────────────────────────────────────────────
# Interval Matching & Analysis
# ──────────────────────────────────────────────────────────────

def find_equivalent_intervals(intervals: list, target_idx: int,
                              power_tolerance_pct: float = 0.15,
                              duration_tolerance_pct: float = 0.35) -> list:
    """
    Find all intervals equivalent to the target interval.
    Matches by similar power and duration.
    """
    if target_idx >= len(intervals):
        return []

    target = intervals[target_idx]
    target_power = target['avgPower']
    target_duration = target['duration']
    target_type = target['type']

    matches = []
    for i, interval in enumerate(intervals):
        if interval['type'] != target_type:
            continue

        power_diff = abs(interval['avgPower'] - target_power) / max(target_power, 1)
        duration_diff = abs(interval['duration'] - target_duration) / max(target_duration, 1)

        if power_diff <= power_tolerance_pct and duration_diff <= duration_tolerance_pct:
            matches.append(i)

    return matches


def calculate_hr_drift(intervals: list, data_points: list,
                       interval_indices: list) -> dict:
    """
    Calculate heart rate drift across a set of equivalent intervals.

    HR drift = (HR_second_half - HR_first_half) / HR_first_half for each interval,
    and the trend across all intervals.
    """
    drift_data = {
        'intervals': [],
        'overallDrift': 0,
        'driftTrend': [],
    }

    for idx in interval_indices:
        if idx >= len(intervals):
            continue

        interval = intervals[idx]
        start_i = interval['startIndex']
        end_i = interval['endIndex']

        hr_values = []
        for j in range(start_i, end_i + 1):
            if j < len(data_points) and 'heartRate' in data_points[j]:
                hr_values.append({
                    'elapsed': get_elapsed(data_points[j], j) - interval['startElapsed'],
                    'heartRate': data_points[j]['heartRate'],
                    'power': data_points[j].get('power', 0),
                })

        if len(hr_values) < 4:
            continue

        mid = len(hr_values) // 2
        first_half_hr = [v['heartRate'] for v in hr_values[:mid]]
        second_half_hr = [v['heartRate'] for v in hr_values[mid:]]

        avg_first = sum(first_half_hr) / len(first_half_hr)
        avg_second = sum(second_half_hr) / len(second_half_hr)

        drift_pct = ((avg_second - avg_first) / max(avg_first, 1)) * 100

        interval_drift = {
            'intervalIndex': idx,
            'intervalId': interval.get('id', idx),
            'avgHrFirstHalf': round(avg_first, 1),
            'avgHrSecondHalf': round(avg_second, 1),
            'driftPercent': round(drift_pct, 2),
            'avgPower': interval['avgPower'],
            'duration': interval['duration'],
            'hrTimeSeries': hr_values,
        }

        drift_data['intervals'].append(interval_drift)
        drift_data['driftTrend'].append(round(drift_pct, 2))

    if drift_data['intervals']:
        all_drifts = [d['driftPercent'] for d in drift_data['intervals']]
        drift_data['overallDrift'] = round(sum(all_drifts) / len(all_drifts), 2)

        if len(all_drifts) >= 2:
            drift_data['progressiveDrift'] = round(all_drifts[-1] - all_drifts[0], 2)
        else:
            drift_data['progressiveDrift'] = 0

    return drift_data


def calculate_recovery_metrics(intervals: list, data_points: list,
                               work_indices: list) -> dict:
    """
    Calculate recovery performance between work intervals.
    """
    recovery_data = {
        'recoveryPeriods': [],
        'avgRecoveryRate': 0,
        'recoveryTrend': [],
    }

    for i in range(len(work_indices) - 1):
        current_idx = work_indices[i]
        next_idx = work_indices[i + 1]

        if current_idx >= len(intervals) or next_idx >= len(intervals):
            continue

        current_interval = intervals[current_idx]
        next_interval = intervals[next_idx]

        # Get HR at end of current work interval
        end_hr_values = []
        for j in range(max(current_interval['startIndex'], current_interval['endIndex'] - 10),
                       current_interval['endIndex'] + 1):
            if j < len(data_points) and 'heartRate' in data_points[j]:
                end_hr_values.append(data_points[j]['heartRate'])

        # Get HR at start of next work interval
        start_hr_values = []
        for j in range(next_interval['startIndex'],
                       min(next_interval['startIndex'] + 10, next_interval['endIndex'] + 1)):
            if j < len(data_points) and 'heartRate' in data_points[j]:
                start_hr_values.append(data_points[j]['heartRate'])

        if not end_hr_values or not start_hr_values:
            continue

        peak_hr = max(end_hr_values)
        recovery_hr = min(start_hr_values[:5]) if len(start_hr_values) >= 5 else min(start_hr_values)

        recovery_duration = next_interval['startElapsed'] - current_interval['endElapsed']

        # Get full HR trace during recovery
        recovery_hr_trace = []
        for j in range(current_interval['endIndex'], next_interval['startIndex'] + 1):
            if j < len(data_points) and 'heartRate' in data_points[j]:
                recovery_hr_trace.append({
                    'elapsed': get_elapsed(data_points[j], j) - current_interval['endElapsed'],
                    'heartRate': data_points[j]['heartRate'],
                })

        hr_drop = peak_hr - recovery_hr
        recovery_rate = (hr_drop / max(recovery_duration / 60, 0.1)) if recovery_duration > 0 else 0

        period = {
            'afterInterval': i,
            'peakHr': peak_hr,
            'recoveryHr': recovery_hr,
            'hrDrop': hr_drop,
            'recoveryDuration': round(recovery_duration),
            'recoveryRate': round(recovery_rate, 1),
            'hrTrace': recovery_hr_trace,
        }

        recovery_data['recoveryPeriods'].append(period)
        recovery_data['recoveryTrend'].append(round(recovery_rate, 1))

    if recovery_data['recoveryPeriods']:
        rates = [p['recoveryRate'] for p in recovery_data['recoveryPeriods']]
        recovery_data['avgRecoveryRate'] = round(sum(rates) / len(rates), 1)

    return recovery_data


# ──────────────────────────────────────────────────────────────
# Full Analysis Pipeline
# ──────────────────────────────────────────────────────────────

def run_full_analysis(file_path: str) -> dict:
    """Run complete analysis pipeline on a FIT file."""
    parsed = parse_fit_file(file_path)
    data_points = parsed['dataPoints']
    session = parsed['session']

    intervals = detect_intervals(data_points)

    return {
        'session': session,
        'dataPointCount': len(data_points),
        'dataPoints': data_points,
        'intervals': intervals,
        'laps': parsed['laps'],
    }


def analyze_interval_set(data_points: list, intervals: list,
                         target_interval_idx: int) -> dict:
    """
    Analyze a specific set of equivalent intervals.
    Returns HR drift, recovery metrics, and overlay data.
    """
    equivalent_indices = find_equivalent_intervals(intervals, target_interval_idx)

    work_indices = [i for i in equivalent_indices if intervals[i]['type'] == 'work']
    rest_indices = [i for i in equivalent_indices if intervals[i]['type'] == 'rest']

    hr_drift = calculate_hr_drift(
        intervals, data_points,
        work_indices if work_indices else equivalent_indices
    )

    recovery = calculate_recovery_metrics(
        intervals, data_points,
        work_indices if work_indices else equivalent_indices
    )

    overlay_data = []
    for idx in equivalent_indices:
        if idx >= len(intervals):
            continue
        interval = intervals[idx]
        trace = []
        for j in range(interval['startIndex'], interval['endIndex'] + 1):
            if j < len(data_points):
                dp = data_points[j]
                trace.append({
                    'normalizedTime': (get_elapsed(dp, j) - interval['startElapsed']) / max(interval['duration'], 1),
                    'elapsed': get_elapsed(dp, j) - interval['startElapsed'],
                    'heartRate': dp.get('heartRate', 0),
                    'power': dp.get('power', 0),
                    'cadence': dp.get('cadence', 0),
                })
        overlay_data.append({
            'intervalIndex': idx,
            'intervalId': interval.get('id', idx),
            'type': interval['type'],
            'avgPower': interval['avgPower'],
            'duration': interval['duration'],
            'trace': trace,
        })

    return {
        'targetInterval': target_interval_idx,
        'equivalentIndices': equivalent_indices,
        'workIndices': work_indices,
        'restIndices': rest_indices,
        'hrDrift': hr_drift,
        'recovery': recovery,
        'overlayData': overlay_data,
    }


# ──────────────────────────────────────────────────────────────
# CLI Entry Point
# ──────────────────────────────────────────────────────────────

if __name__ == '__main__':
    if len(sys.argv) < 2:
        print(json.dumps({'error': 'Usage: fit_parser.py <command> [args...]'}))
        sys.exit(1)

    command = sys.argv[1]

    try:
        if command == 'parse':
            if len(sys.argv) < 3:
                print(json.dumps({'error': 'Usage: fit_parser.py parse <file_path>'}))
                sys.exit(1)
            result = run_full_analysis(sys.argv[2])
            print(json.dumps(result, default=str))

        elif command == 'detect_intervals':
            if len(sys.argv) < 3:
                print(json.dumps({'error': 'Usage: fit_parser.py detect_intervals <json_data_path>'}))
                sys.exit(1)
            with open(sys.argv[2], 'r') as f:
                data = json.load(f)
            intervals = detect_intervals(data['dataPoints'])
            print(json.dumps({'intervals': intervals}, default=str))

        elif command == 'analyze':
            if len(sys.argv) < 4:
                print(json.dumps({'error': 'Usage: fit_parser.py analyze <json_data_path> <target_interval_idx>'}))
                sys.exit(1)
            with open(sys.argv[2], 'r') as f:
                data = json.load(f)
            target_idx = int(sys.argv[3])
            result = analyze_interval_set(
                data['dataPoints'],
                data['intervals'],
                target_idx
            )
            print(json.dumps(result, default=str))

        else:
            print(json.dumps({'error': f'Unknown command: {command}'}))
            sys.exit(1)

    except Exception as e:
        print(json.dumps({'error': str(e)}))
        sys.exit(1)
