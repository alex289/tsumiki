CREATE TABLE `connector` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`project_id` text NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`remote` text NOT NULL,
	`remote_id` text NOT NULL,
	`process` text,
	`mapping` text NOT NULL,
	`interval_minutes` integer NOT NULL,
	`token` text,
	`webhook_secret` text,
	`created_at` integer NOT NULL,
	`last_sync_at` integer,
	`next_sync_at` integer,
	`last_error` text,
	`run_id` text,
	`lease_until` integer,
	FOREIGN KEY (`workspace_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `connector_source` ON `connector` (`workspace_id`,`project_id`,`provider`,`remote_id`);--> statement-breakpoint
CREATE INDEX `connector_schedule` ON `connector` (`workspace_id`,`next_sync_at`);--> statement-breakpoint
CREATE TABLE `external_reference` (
	`workspace_id` text NOT NULL,
	`connector_id` text NOT NULL,
	`issue_id` text NOT NULL,
	`external_id` text NOT NULL,
	`number` integer NOT NULL,
	`url` text NOT NULL,
	`state` text NOT NULL,
	`labels` text NOT NULL,
	`last_sync_at` integer NOT NULL,
	`missing` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connector_id`) REFERENCES `connector`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`issue_id`) REFERENCES `issue`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `external_source` ON `external_reference` (`workspace_id`,`connector_id`,`external_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `external_issue` ON `external_reference` (`workspace_id`,`issue_id`);