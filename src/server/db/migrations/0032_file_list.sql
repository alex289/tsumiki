DROP INDEX `file_workspace`;--> statement-breakpoint
CREATE INDEX `file_list` ON `file` (`workspace_id`,`project_id`,`kind`,`name_key`,`name`,`parent_id`,`id`);