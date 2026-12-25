ALTER TABLE `file` ADD `name` text;--> statement-breakpoint
ALTER TABLE `file` ADD `name_key` text;--> statement-breakpoint
ALTER TABLE `file` ADD `parent_id` text REFERENCES doc(id);--> statement-breakpoint
CREATE UNIQUE INDEX `project_image_name` ON `file` (`project_id`,`name_key`) WHERE "file"."kind" = 'image';