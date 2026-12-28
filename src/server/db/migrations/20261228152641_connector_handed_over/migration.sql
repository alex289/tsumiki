ALTER TABLE `external_reference` ADD `handed_over` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `connector` DROP COLUMN `ignored`;