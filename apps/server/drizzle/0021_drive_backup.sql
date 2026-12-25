CREATE TABLE `drive_backup` (
	`user_id` text PRIMARY KEY NOT NULL,
	`connection_id` text NOT NULL,
	`google_account_id` text NOT NULL,
	`google_email` text,
	`refresh_token_enc` text,
	`folder_id` text,
	`files` text NOT NULL,
	`last_hash` text,
	`last_success_at` integer,
	`next_attempt_at` integer,
	`failures` integer DEFAULT 0 NOT NULL,
	`status` text NOT NULL,
	`notified_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `drive_backup_next_attempt_idx` ON `drive_backup` (`next_attempt_at`);