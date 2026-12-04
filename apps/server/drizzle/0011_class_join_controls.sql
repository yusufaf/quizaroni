CREATE TABLE `classroom_invite` (
	`id` text PRIMARY KEY NOT NULL,
	`classroom_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`role` text NOT NULL,
	`max_uses` integer,
	`uses` integer DEFAULT 0 NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`expires_at` integer,
	FOREIGN KEY (`classroom_id`) REFERENCES `classroom`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `classroom_invite_token_hash_unique` ON `classroom_invite` (`token_hash`);--> statement-breakpoint
CREATE INDEX `classroom_invite_classroom_idx` ON `classroom_invite` (`classroom_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `classroom` ADD `join_code_expires_at` integer;--> statement-breakpoint
ALTER TABLE `classroom` ADD `join_code_disabled_at` integer;