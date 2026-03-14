#!/usr/bin/env python3
"""
FIT File Parser and Analysis Engine for Zwift Ride Analyzer.
Parses FIT files, detects intervals, calculates HR drift and recovery metrics.
"""

import json
import sys
import os
import math
from datetime import datetime, timezone
from collections import defaultdict

import fitdecode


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
            point['speed'] = round(float(val) * 3.6, 2)  # m/s to km/h
        elif name == 'distance':
            point['distance'] = round(float(val), 1)
        elif name == 'altitude' or name == 'enhanced_altitude':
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


def smooth_power(data_points: list, window: int = 10) -> list:
    """Apply rolling average smoothing to power data."""
    powers = [dp.get('power', 0) for dp in data_points]
    smoothed = []
    for i in range(len(powers)):
        start = max(0, i - window // 2)
        end = min(len(powers), i + window // 2 + 1)
        avg = sum(powers[start:end]) / (end - start)
        smoothed.append(round(avg, 1))
    return smoothed


def detect_intervals(data_points: list, min_interval_duration: int = 30,
                     power_threshold_pct: float = 0.15) -> list:
    """
    Detect structured intervals in ride data using power change detection.

    Algorithm:
    1. Smooth power data to reduce noise
    2. Identify segments where power is relatively stable
    3. Detect transitions between high/low power zones
    4. Group consecutive stable segments into intervals
    """
    if not data_points or len(data_points) < 30:
        return []

    smoothed = smooth_power(data_points, window=15)

    # Calculate overall average power for thresholding
    valid_powers = [p for p in smoothed if p > 0]
    if not valid_powers:
        return []
    overall_avg = sum(valid_powers) / len(valid_powers)

    # Phase 1: Segment the ride into stable power zones
    segments = []
    seg_start = 0
    seg_power_sum = smoothed[0]
    seg_count = 1

    for i in range(1, len(smoothed)):
        current_avg = seg_power_sum / seg_count
        if current_avg == 0:
            current_avg = 1

        # Check if power has changed significantly
        deviation = abs(smoothed[i] - current_avg) / max(current_avg, 1)

        if deviation > power_threshold_pct and seg_count >= 5:
            elapsed_start = data_points[seg_start].get('elapsed', 0)
            elapsed_end = data_points[i - 1].get('elapsed', 0)
            duration = elapsed_end - elapsed_start

            if duration >= min_interval_duration:
                avg_pwr = seg_power_sum / seg_count
                segments.append({
                    'startIndex': seg_start,
                    'endIndex': i - 1,
                    'startElapsed': elapsed_start,
                    'endElapsed': elapsed_end,
                    'duration': round(duration),
                    'avgPower': round(avg_pwr, 1),
                })

            seg_start = i
            seg_power_sum = smoothed[i]
            seg_count = 1
        else:
            seg_power_sum += smoothed[i]
            seg_count += 1

    # Don't forget the last segment
    if seg_count >= 5:
        elapsed_start = data_points[seg_start].get('elapsed', 0)
        elapsed_end = data_points[-1].get('elapsed', 0)
        duration = elapsed_end - elapsed_start
        if duration >= min_interval_duration:
            avg_pwr = seg_power_sum / seg_count
            segments.append({
                'startIndex': seg_start,
                'endIndex': len(data_points) - 1,
                'startElapsed': elapsed_start,
                'endElapsed': elapsed_end,
                'duration': round(duration),
                'avgPower': round(avg_pwr, 1),
            })

    # Phase 2: Classify segments as "work" or "rest"
    if not segments:
        return []

    power_values = [s['avgPower'] for s in segments]
    median_power = sorted(power_values)[len(power_values) // 2]

    for seg in segments:
        seg['type'] = 'work' if seg['avgPower'] > median_power * 1.15 else 'rest'

    # Phase 3: Build interval pairs (work + rest)
    intervals = []
    i = 0
    while i < len(segments):
        seg = segments[i]
        interval = {
            'id': len(intervals),
            'startIndex': seg['startIndex'],
            'endIndex': seg['endIndex'],
            'startElapsed': seg['startElapsed'],
            'endElapsed': seg['endElapsed'],
            'duration': seg['duration'],
            'avgPower': seg['avgPower'],
            'type': seg['type'],
        }

        # Extract HR data for this segment
        hr_values = []
        for j in range(seg['startIndex'], seg['endIndex'] + 1):
            if j < len(data_points) and 'heartRate' in data_points[j]:
                hr_values.append(data_points[j]['heartRate'])

        if hr_values:
            interval['avgHeartRate'] = round(sum(hr_values) / len(hr_values), 1)
            interval['maxHeartRate'] = max(hr_values)
            interval['minHeartRate'] = min(hr_values)
            # HR at start and end of interval (first/last 10% of values)
            tenth = max(1, len(hr_values) // 10)
            interval['startHeartRate'] = round(sum(hr_values[:tenth]) / tenth, 1)
            interval['endHeartRate'] = round(sum(hr_values[-tenth:]) / tenth, 1)

        # Extract cadence data
        cad_values = []
        for j in range(seg['startIndex'], seg['endIndex'] + 1):
            if j < len(data_points) and 'cadence' in data_points[j]:
                cad_values.append(data_points[j]['cadence'])
        if cad_values:
            interval['avgCadence'] = round(sum(cad_values) / len(cad_values), 1)

        intervals.append(interval)
        i += 1

    return intervals


def find_equivalent_intervals(intervals: list, target_idx: int,
                              power_tolerance_pct: float = 0.12,
                              duration_tolerance_pct: float = 0.25) -> list:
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
                    'elapsed': data_points[j].get('elapsed', 0) - interval['startElapsed'],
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

        # Calculate progressive drift (how drift changes across reps)
        if len(all_drifts) >= 2:
            drift_data['progressiveDrift'] = round(all_drifts[-1] - all_drifts[0], 2)
        else:
            drift_data['progressiveDrift'] = 0

    return drift_data


def calculate_recovery_metrics(intervals: list, data_points: list,
                               work_indices: list) -> dict:
    """
    Calculate recovery performance between work intervals.

    For each pair of consecutive work intervals, analyze the rest period between them:
    - HR at end of work interval
    - HR at start of next work interval
    - Time to recover
    - Recovery rate (bpm/min)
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

        # Recovery period duration
        recovery_duration = next_interval['startElapsed'] - current_interval['endElapsed']

        # Get full HR trace during recovery
        recovery_hr_trace = []
        for j in range(current_interval['endIndex'], next_interval['startIndex'] + 1):
            if j < len(data_points) and 'heartRate' in data_points[j]:
                recovery_hr_trace.append({
                    'elapsed': data_points[j].get('elapsed', 0) - current_interval['endElapsed'],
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
            'recoveryRate': round(recovery_rate, 1),  # bpm per minute
            'hrTrace': recovery_hr_trace,
        }

        recovery_data['recoveryPeriods'].append(period)
        recovery_data['recoveryTrend'].append(round(recovery_rate, 1))

    if recovery_data['recoveryPeriods']:
        rates = [p['recoveryRate'] for p in recovery_data['recoveryPeriods']]
        recovery_data['avgRecoveryRate'] = round(sum(rates) / len(rates), 1)

    return recovery_data


def run_full_analysis(file_path: str) -> dict:
    """Run complete analysis pipeline on a FIT file."""
    parsed = parse_fit_file(file_path)
    data_points = parsed['dataPoints']
    session = parsed['session']

    # Detect intervals
    intervals = detect_intervals(data_points)

    # Build result
    result = {
        'session': session,
        'dataPointCount': len(data_points),
        'dataPoints': data_points,
        'intervals': intervals,
        'laps': parsed['laps'],
    }

    return result


def analyze_interval_set(data_points: list, intervals: list,
                         target_interval_idx: int) -> dict:
    """
    Analyze a specific set of equivalent intervals.
    Returns HR drift, recovery metrics, and overlay data.
    """
    # Find all equivalent intervals
    equivalent_indices = find_equivalent_intervals(intervals, target_interval_idx)

    # Separate work and rest intervals in the equivalent set
    work_indices = [i for i in equivalent_indices if intervals[i]['type'] == 'work']
    rest_indices = [i for i in equivalent_indices if intervals[i]['type'] == 'rest']

    # Calculate HR drift for work intervals
    hr_drift = calculate_hr_drift(intervals, data_points, work_indices if work_indices else equivalent_indices)

    # Calculate recovery metrics between work intervals
    recovery = calculate_recovery_metrics(intervals, data_points, work_indices if work_indices else equivalent_indices)

    # Build overlay data: normalized HR traces for each interval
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
                    'normalizedTime': (dp.get('elapsed', 0) - interval['startElapsed']) / max(interval['duration'], 1),
                    'elapsed': dp.get('elapsed', 0) - interval['startElapsed'],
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
