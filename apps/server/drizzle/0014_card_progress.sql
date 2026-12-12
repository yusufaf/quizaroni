CREATE TABLE `card_progress` (
	`user_id` text NOT NULL,
	`card_uuid` text NOT NULL,
	`studyset_uuid` text NOT NULL,
	`last_studied` integer NOT NULL,
	`next_review` integer NOT NULL,
	`stability` real NOT NULL,
	`difficulty` real NOT NULL,
	`state` text NOT NULL,
	`reps` integer NOT NULL,
	`lapses` integer NOT NULL,
	`scheduled_days` integer NOT NULL,
	`learning_steps` integer NOT NULL,
	`mastery_level` text NOT NULL,
	`seq` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `card_uuid`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `card_progress_user_seq_idx` ON `card_progress` (`user_id`,`seq`);--> statement-breakpoint
CREATE INDEX `card_progress_user_set_idx` ON `card_progress` (`user_id`,`studyset_uuid`);--> statement-breakpoint
CREATE TABLE `card_progress_reset` (
	`user_id` text NOT NULL,
	`studyset_uuid` text NOT NULL,
	`reset_at` integer NOT NULL,
	`seq` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `studyset_uuid`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `card_progress_reset_user_seq_idx` ON `card_progress_reset` (`user_id`,`seq`);