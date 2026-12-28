ALTER TABLE `issue` ADD `snoozed_at` integer;--> statement-breakpoint
ALTER TABLE `issue` ADD `snoozed_until` integer;--> statement-breakpoint
ALTER TABLE `issue` ADD `snoozed_by` text REFERENCES user(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE INDEX `pending_snoozes` ON `issue` (`workspace_id`,`snoozed_until`) WHERE "issue"."snoozed_at" is not null and "issue"."snoozed_until" is not null;