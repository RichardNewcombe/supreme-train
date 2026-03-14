#!/usr/bin/env python3
"""
Generate a synthetic FIT file with structured intervals for testing.
Creates a workout with warmup, 5x (2min @ 370W / 3min @ 170W), cooldown.
"""

import struct
import os
import sys
from datetime import datetime, timedelta, timezone

# FIT file constants
FIT_EPOCH = datetime(1989, 12, 31, tzinfo=timezone.utc)

def fit_timestamp(dt):
    """Convert datetime to FIT timestamp (seconds since FIT epoch)."""
    return int((dt - FIT_EPOCH).total_seconds())

def crc16(data):
    """Calculate CRC-16 for FIT file."""
    crc = 0
    for byte in data:
        crc ^= byte
        for _ in range(8):
            if crc & 1:
                crc = (crc >> 1) ^ 0xA001
            else:
                crc >>= 1
    return crc & 0xFFFF

class FitWriter:
    def __init__(self):
        self.data = bytearray()
        self.local_message_defs = {}

    def write_definition(self, local_msg_type, global_msg_num, fields):
        """Write a definition message."""
        record_header = 0x40 | (local_msg_type & 0x0F)  # Definition message
        self.data.append(record_header)
        self.data.append(0)  # Reserved
        self.data.append(0)  # Architecture: Little Endian
        self.data.extend(struct.pack('<H', global_msg_num))
        self.data.append(len(fields))
        for field_def_num, field_size, field_type in fields:
            self.data.append(field_def_num)
            self.data.append(field_size)
            self.data.append(field_type)
        self.local_message_defs[local_msg_type] = fields

    def write_data(self, local_msg_type, values):
        """Write a data message."""
        record_header = local_msg_type & 0x0F  # Data message
        self.data.append(record_header)
        for val in values:
            self.data.extend(val)

    def build_file(self):
        """Build complete FIT file with header and CRC."""
        data_size = len(self.data)
        # 14-byte header
        header = struct.pack('<BBHI4s',
            14,              # Header size
            0x20,            # Protocol version 2.0
            0x0813,          # Profile version
            data_size,       # Data size
            b'.FIT'          # Data type
        )
        header_crc = crc16(header)
        header += struct.pack('<H', header_crc)

        file_data = header + bytes(self.data)
        file_crc = crc16(file_data)
        file_data += struct.pack('<H', file_crc)
        return file_data


def generate_workout_fit(output_path):
    """Generate a FIT file simulating a structured interval workout."""
    writer = FitWriter()

    start_time = datetime(2026, 3, 10, 18, 0, 0, tzinfo=timezone.utc)
    ts = fit_timestamp(start_time)

    # File ID message (global msg 0)
    # Fields: type(0), manufacturer(1), product(2), serial_number(3), time_created(4)
    writer.write_definition(0, 0, [
        (0, 1, 0),    # type: enum
        (1, 2, 132),  # manufacturer: uint16
        (2, 2, 132),  # product: uint16
        (3, 4, 140),  # serial_number: uint32z
        (4, 4, 134),  # time_created: uint32
    ])
    writer.write_data(0, [
        struct.pack('<B', 4),       # type: activity
        struct.pack('<H', 1),       # manufacturer: Garmin
        struct.pack('<H', 1),       # product
        struct.pack('<I', 12345),   # serial
        struct.pack('<I', ts),      # time_created
    ])

    # Record definition (global msg 20)
    # Fields: timestamp(253), heart_rate(3), cadence(4), distance(5), speed(6), power(7)
    writer.write_definition(1, 20, [
        (253, 4, 134),  # timestamp: uint32
        (3, 1, 2),      # heart_rate: uint8
        (4, 1, 2),      # cadence: uint8
        (5, 4, 134),    # distance: uint32 (in cm * 100)
        (6, 2, 132),    # speed: uint16 (mm/s)
        (7, 2, 132),    # power: uint16
    ])

    # Generate data points
    import random
    random.seed(42)

    current_time = ts
    distance = 0
    records = []

    def add_records(duration_sec, target_power, target_hr, target_cadence, speed_kmh):
        nonlocal current_time, distance
        for s in range(duration_sec):
            power = max(0, int(target_power + random.gauss(0, target_power * 0.05)))
            hr = max(60, int(target_hr + random.gauss(0, 2) + (s / duration_sec) * 3))  # slight drift
            cadence = max(0, int(target_cadence + random.gauss(0, 3)))
            speed_ms = speed_kmh / 3.6
            dist_cm = int(distance * 100)
            speed_mms = int(speed_ms * 1000)

            writer.write_data(1, [
                struct.pack('<I', current_time),
                struct.pack('<B', hr),
                struct.pack('<B', cadence),
                struct.pack('<I', dist_cm),
                struct.pack('<H', speed_mms),
                struct.pack('<H', power),
            ])

            records.append({
                'timestamp': current_time,
                'power': power,
                'hr': hr,
                'cadence': cadence,
            })

            current_time += 1
            distance += speed_ms

    # Warmup: 5 minutes @ 150W
    add_records(300, 150, 120, 85, 30)

    # 5 intervals: 2min @ 370W / 3min @ 170W
    base_hr_work = 155
    for rep in range(5):
        # Work: 2 minutes @ 370W
        work_hr = base_hr_work + rep * 3  # Progressive HR increase
        add_records(120, 370, work_hr, 95, 38)
        # Rest: 3 minutes @ 170W
        rest_hr = 130 + rep * 2
        add_records(180, 170, rest_hr, 80, 28)

    # Cooldown: 5 minutes @ 120W
    add_records(300, 120, 110, 75, 25)

    # Session message (global msg 18)
    total_duration = current_time - ts
    total_distance = distance

    writer.write_definition(2, 18, [
        (253, 4, 134),  # timestamp
        (2, 4, 134),    # start_time
        (7, 4, 134),    # total_elapsed_time (in ms)
        (8, 4, 134),    # total_timer_time (in ms)
        (9, 4, 134),    # total_distance (in cm)
        (11, 2, 132),   # total_calories
        (20, 2, 132),   # avg_power
        (21, 2, 132),   # max_power
        (16, 1, 2),     # avg_heart_rate
        (17, 1, 2),     # max_heart_rate
        (18, 1, 2),     # avg_cadence
    ])

    # Calculate averages from records
    avg_power = sum(r['power'] for r in records) / len(records)
    max_power = max(r['power'] for r in records)
    avg_hr = sum(r['hr'] for r in records) / len(records)
    max_hr = max(r['hr'] for r in records)
    avg_cad = sum(r['cadence'] for r in records) / len(records)

    writer.write_data(2, [
        struct.pack('<I', current_time),
        struct.pack('<I', ts),
        struct.pack('<I', int(total_duration * 1000)),
        struct.pack('<I', int(total_duration * 1000)),
        struct.pack('<I', int(total_distance * 100)),
        struct.pack('<H', 800),
        struct.pack('<H', int(avg_power)),
        struct.pack('<H', int(max_power)),
        struct.pack('<B', int(avg_hr)),
        struct.pack('<B', int(max_hr)),
        struct.pack('<B', int(avg_cad)),
    ])

    # Activity message (global msg 34)
    writer.write_definition(3, 34, [
        (253, 4, 134),  # timestamp
        (0, 4, 134),    # total_timer_time
        (1, 2, 132),    # num_sessions
        (2, 1, 0),      # type
        (3, 1, 0),      # event
        (4, 1, 0),      # event_type
    ])
    writer.write_data(3, [
        struct.pack('<I', current_time),
        struct.pack('<I', int(total_duration * 1000)),
        struct.pack('<H', 1),
        struct.pack('<B', 0),  # manual
        struct.pack('<B', 26), # activity
        struct.pack('<B', 1),  # stop
    ])

    # Build and write file
    fit_data = writer.build_file()
    with open(output_path, 'wb') as f:
        f.write(fit_data)

    print(f"Generated FIT file: {output_path}")
    print(f"  Duration: {total_duration}s ({total_duration/60:.1f} min)")
    print(f"  Records: {len(records)}")
    print(f"  Avg Power: {avg_power:.0f}W")
    print(f"  Max Power: {max_power}W")
    print(f"  Avg HR: {avg_hr:.0f} bpm")
    print(f"  File size: {len(fit_data)} bytes")

    return output_path


if __name__ == '__main__':
    output = sys.argv[1] if len(sys.argv) > 1 else '/tmp/test_workout.fit'
    generate_workout_fit(output)
