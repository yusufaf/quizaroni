CREATE TABLE `classroom` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`join_code` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `classroom_join_code_unique` ON `classroom` (`join_code`);--> statement-breakpoint
CREATE TABLE `classroom_member` (
	`classroom_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`joined_at` integer NOT NULL,
	PRIMARY KEY(`classroom_id`, `user_id`),
	FOREIGN KEY (`classroom_id`) REFERENCES `classroom`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `classroom_member_user_idx` ON `classroom_member` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `classroom_member_owner_unique` ON `classroom_member` (`classroom_id`) WHERE "classroom_member"."role" = 'owner';