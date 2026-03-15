CREATE TABLE `athlete_profiles` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`weightKg` float,
	`age` int,
	`weightSource` enum('strava','manual') DEFAULT 'strava',
	`ageSource` enum('strava','manual') DEFAULT 'manual',
	`gender` enum('male','female'),
	`maxHr` int,
	`restingHr` int,
	`ftp` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `athlete_profiles_id` PRIMARY KEY(`id`),
	CONSTRAINT `athlete_profiles_userId_unique` UNIQUE(`userId`)
);
