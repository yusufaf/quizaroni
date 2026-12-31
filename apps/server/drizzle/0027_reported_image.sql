CREATE TABLE `reported_image` (
	`page_id` integer PRIMARY KEY NOT NULL,
	`reporter_id` text,
	`state` text NOT NULL,
	`created_at` integer NOT NULL,
	`decided_at` integer,
	FOREIGN KEY (`reporter_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `reported_image_reporter_idx` ON `reported_image` (`reporter_id`);