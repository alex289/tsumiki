CREATE TABLE `doc_watcher` (
	`workspace_id` text NOT NULL,
	`doc_id` text NOT NULL,
	`user_id` text NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`doc_id`) REFERENCES `doc`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `doc_subscriber` ON `doc_watcher` (`workspace_id`,`doc_id`,`user_id`);--> statement-breakpoint
ALTER TABLE `notification` ADD `included` text;