CREATE TABLE `classroom_activity` (
	`classroom_id` text NOT NULL,
	`user_id` text NOT NULL,
	`session_id` text NOT NULL,
	`local_day` text NOT NULL,
	`studyset_uuid` text,
	`active_seconds` integer NOT NULL,
	`cards` integer NOT NULL,
	`completed` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`classroom_id`, `user_id`, `session_id`, `local_day`),
	FOREIGN KEY (`studyset_uuid`) REFERENCES `studyset`(`studyset_uuid`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`classroom_id`,`user_id`) REFERENCES `classroom_member`(`classroom_id`,`user_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `classroom_activity_day_idx` ON `classroom_activity` (`classroom_id`,`local_day`);--> statement-breakpoint
CREATE INDEX `classroom_activity_studyset_idx` ON `classroom_activity` (`studyset_uuid`);--> statement-breakpoint
ALTER TABLE `classroom` ADD `leaderboard_disabled_at` integer;--> statement-breakpoint
ALTER TABLE `classroom_member` ADD `leaderboard_joined_at` integer;