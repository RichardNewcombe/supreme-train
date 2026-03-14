CREATE TABLE `zwift_connections` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`zwiftUsername` varchar(320) NOT NULL,
	`zwiftPasswordEnc` text NOT NULL,
	`zwiftPlayerId` bigint,
	`zwiftFirstName` varchar(128),
	`zwiftLastName` varchar(128),
	`accessToken` text,
	`refreshToken` text,
	`tokenExpiresAt` timestamp,
	`isConnected` int NOT NULL DEFAULT 0,
	`lastSyncAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `zwift_connections_id` PRIMARY KEY(`id`),
	CONSTRAINT `zwift_connections_userId_unique` UNIQUE(`userId`)
);
