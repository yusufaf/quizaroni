CREATE TABLE `held_username` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`user_id` text,
	`blocked` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `held_username_name_unique` ON `held_username` ("name" COLLATE NOCASE);--> statement-breakpoint
CREATE INDEX `held_username_user_idx` ON `held_username` (`user_id`);--> statement-breakpoint
CREATE TABLE `public_profile` (
	`user_id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`first_enabled_at` integer,
	`about` text NOT NULL,
	`favorite_subject` text,
	`favorite_pasta` text,
	`pinned_sets` text NOT NULL,
	`hidden_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
