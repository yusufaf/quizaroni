CREATE TABLE `classroom_post` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`classroom_id` text NOT NULL,
	`parent_id` integer,
	`author_id` text NOT NULL,
	`kind` text NOT NULL,
	`body` text NOT NULL,
	`pinned_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`classroom_id`) REFERENCES `classroom`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_id`) REFERENCES `classroom_post`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `classroom_post_classroom_idx` ON `classroom_post` (`classroom_id`,`id`);--> statement-breakpoint
CREATE INDEX `classroom_post_parent_idx` ON `classroom_post` (`parent_id`,`id`);--> statement-breakpoint
ALTER TABLE `classroom` ADD `post_policy` text DEFAULT 'all' NOT NULL;