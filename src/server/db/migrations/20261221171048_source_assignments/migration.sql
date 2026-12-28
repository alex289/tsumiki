ALTER TABLE `external_reference` ADD `assignees` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `external_reference` ADD `source_due_at` integer;--> statement-breakpoint
ALTER TABLE `external_reference` ADD `local_assignee_id` text REFERENCES user(id);--> statement-breakpoint
ALTER TABLE `external_reference` ADD `local_due_at` integer;--> statement-breakpoint
ALTER TABLE `external_reference` ADD `local_due_date` text;