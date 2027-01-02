CREATE TABLE `profile_report` (
	`user_id` text NOT NULL,
	`reporter_id` text NOT NULL,
	`reason` text NOT NULL,
	`details` text,
	`username` text NOT NULL,
	`about` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `reporter_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reporter_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `profile_report_reporter_idx` ON `profile_report` (`reporter_id`);