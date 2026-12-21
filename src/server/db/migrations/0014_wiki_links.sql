CREATE TABLE `wiki_link` (
	`workspace_id` text NOT NULL,
	`project_id` text NOT NULL,
	`source_kind` text NOT NULL,
	`source_id` text NOT NULL,
	`target_key` text NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wiki_source` ON `wiki_link` (`workspace_id`,`source_kind`,`source_id`,`target_key`);--> statement-breakpoint
CREATE INDEX `wiki_target` ON `wiki_link` (`workspace_id`,`target_key`,`project_id`);