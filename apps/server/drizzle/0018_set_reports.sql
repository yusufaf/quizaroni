CREATE TABLE `studyset_report` (
	`studyset_uuid` text NOT NULL,
	`reporter_id` text NOT NULL,
	`reason` text NOT NULL,
	`details` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`studyset_uuid`, `reporter_id`),
	FOREIGN KEY (`studyset_uuid`) REFERENCES `studyset`(`studyset_uuid`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reporter_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `studyset_report_reporter_idx` ON `studyset_report` (`reporter_id`);