ALTER TABLE `user` ADD `calendar_hash` text;--> statement-breakpoint
CREATE UNIQUE INDEX `calendar_user` ON `user` (`calendar_hash`);