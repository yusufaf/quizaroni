CREATE TABLE `classroom_studyset` (
	`classroom_id` text NOT NULL,
	`studyset_uuid` text NOT NULL,
	`added_by` text,
	`added_at` integer NOT NULL,
	PRIMARY KEY(`classroom_id`, `studyset_uuid`),
	FOREIGN KEY (`classroom_id`) REFERENCES `classroom`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`studyset_uuid`) REFERENCES `studyset`(`studyset_uuid`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`added_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `classroom_studyset_studyset_idx` ON `classroom_studyset` (`studyset_uuid`);--> statement-breakpoint
ALTER TABLE `classroom` ADD `archived_at` integer;