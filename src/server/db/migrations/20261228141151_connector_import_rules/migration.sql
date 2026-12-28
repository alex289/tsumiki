ALTER TABLE `connector` ADD `assigned_to_me` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `connector` ADD `ignored` text DEFAULT '[]' NOT NULL;