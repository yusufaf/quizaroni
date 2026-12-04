CREATE TABLE `classroom_assignment` (
	`id` text PRIMARY KEY NOT NULL,
	`classroom_id` text NOT NULL,
	`studyset_uuid` text NOT NULL,
	`title` text NOT NULL,
	`due_at` integer,
	`created_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`classroom_id`) REFERENCES `classroom`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`studyset_uuid`) REFERENCES `studyset`(`studyset_uuid`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `classroom_assignment_classroom_idx` ON `classroom_assignment` (`classroom_id`,`due_at`);