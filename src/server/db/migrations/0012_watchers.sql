CREATE TABLE `watcher` (
	`workspace_id` text NOT NULL,
	`issue_id` text NOT NULL,
	`user_id` text NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`issue_id`) REFERENCES `issue`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `issue_watcher` ON `watcher` (`workspace_id`,`issue_id`,`user_id`);