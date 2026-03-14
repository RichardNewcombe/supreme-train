CREATE TABLE `strava_connections` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`stravaAthleteId` bigint NOT NULL,
	`athleteName` varchar(256),
	`athleteProfileUrl` text,
	`accessToken` text NOT NULL,
	`refreshToken` text NOT NULL,
	`tokenExpiresAt` timestamp NOT NULL,
	`isConnected` int NOT NULL DEFAULT 1,
	`lastSyncAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `strava_connections_id` PRIMARY KEY(`id`),
	CONSTRAINT `strava_connections_userId_unique` UNIQUE(`userId`)
);
--> statement-breakpoint
DROP TABLE `zwift_connections`;--> statement-breakpoint
ALTER TABLE `rides` MODIFY COLUMN `source` enum('upload','strava') NOT NULL DEFAULT 'upload';--> statement-breakpoint
ALTER TABLE `rides` ADD `externalId` varchar(128);