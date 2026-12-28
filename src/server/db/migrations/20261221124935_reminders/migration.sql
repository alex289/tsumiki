CREATE TABLE `reminder` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`issue_id` text NOT NULL,
	`user_id` text NOT NULL,
	`rule` text NOT NULL,
	`fire_at` integer NOT NULL,
	`sent_at` integer,
	FOREIGN KEY (`workspace_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`issue_id`) REFERENCES `issue`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `pending_reminders` ON `reminder` (`workspace_id`,`fire_at`) WHERE "reminder"."sent_at" is null;--> statement-breakpoint
CREATE INDEX `personal_reminders` ON `reminder` (`workspace_id`,`user_id`,`issue_id`);--> statement-breakpoint
ALTER TABLE `user` ADD `timed_minutes` integer;--> statement-breakpoint
ALTER TABLE `user` ADD `all_day_time` text;