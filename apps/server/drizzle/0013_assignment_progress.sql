CREATE TABLE `study_attempt` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`user_id` text NOT NULL,
	`card_uuid` text NOT NULL,
	`prompt` text NOT NULL,
	`correct` integer NOT NULL,
	`answered_at` integer NOT NULL,
	`received_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `study_session`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `study_attempt_session_idx` ON `study_attempt` (`session_id`,`answered_at`);--> statement-breakpoint
CREATE INDEX `study_attempt_user_idx` ON `study_attempt` (`user_id`);--> statement-breakpoint
CREATE TABLE `study_session` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`assignment_id` text,
	`studyset_uuid` text NOT NULL,
	`mode` text NOT NULL,
	`total_cards` integer NOT NULL,
	`started_at` integer NOT NULL,
	`completed_at` integer,
	`received_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`assignment_id`) REFERENCES `classroom_assignment`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`studyset_uuid`) REFERENCES `studyset`(`studyset_uuid`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `study_session_assignment_idx` ON `study_session` (`assignment_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `study_session_user_idx` ON `study_session` (`user_id`);--> statement-breakpoint
CREATE INDEX `study_session_studyset_idx` ON `study_session` (`studyset_uuid`);