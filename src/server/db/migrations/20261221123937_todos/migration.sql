ALTER TABLE `issue` ADD `completed_at` integer;--> statement-breakpoint
ALTER TABLE `issue` ADD `due_date` text;--> statement-breakpoint
ALTER TABLE `issue` ADD `due_at` integer;--> statement-breakpoint
CREATE INDEX `workspace_todos` ON `issue` (`workspace_id`,`project_id`,`completed_at`);