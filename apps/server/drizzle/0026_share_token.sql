ALTER TABLE `studyset` ADD `share_token` text;--> statement-breakpoint
CREATE UNIQUE INDEX `studyset_share_token_unique` ON `studyset` (`share_token`);