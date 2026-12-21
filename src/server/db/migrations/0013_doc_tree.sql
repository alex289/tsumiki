CREATE TABLE `doc` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`project_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`title_key` text NOT NULL,
	`parent_id` text,
	`body` text DEFAULT '' NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`updated_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_id`) REFERENCES `doc`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_doc_title` ON `doc` (`workspace_id`,`project_id`,`title_key`) WHERE "doc"."kind"='doc';--> statement-breakpoint
CREATE UNIQUE INDEX `sibling_folder_name` ON `doc` (`workspace_id`,`project_id`,`parent_id`,`title_key`) WHERE "doc"."kind"='folder';--> statement-breakpoint
CREATE UNIQUE INDEX `root_folder_name` ON `doc` (`workspace_id`,`project_id`,`title_key`) WHERE "doc"."kind"='folder' and "doc"."parent_id" is null;--> statement-breakpoint
CREATE INDEX `project_tree` ON `doc` (`workspace_id`,`project_id`,`parent_id`);