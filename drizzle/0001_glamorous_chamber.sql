CREATE TABLE `analyses` (
	`id` int AUTO_INCREMENT NOT NULL,
	`rideId` int NOT NULL,
	`userId` int NOT NULL,
	`name` varchar(256) NOT NULL,
	`intervalPattern` json,
	`segments` json,
	`hrDriftData` json,
	`recoveryData` json,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `analyses_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `rides` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`name` varchar(512) NOT NULL,
	`source` enum('upload','zwift_api') NOT NULL DEFAULT 'upload',
	`fitFileKey` varchar(512),
	`fitFileUrl` text,
	`rideDate` timestamp,
	`durationSeconds` int,
	`distanceMeters` float,
	`avgPower` float,
	`maxPower` int,
	`normalizedPower` float,
	`avgHeartRate` float,
	`maxHeartRate` int,
	`avgCadence` float,
	`totalWork` float,
	`dataPoints` json,
	`detectedIntervals` json,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `rides_id` PRIMARY KEY(`id`)
);
