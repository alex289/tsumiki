CREATE TABLE `delivery` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`destination_id` text NOT NULL,
	`issue_id` text,
	`subject` text,
	`lines` text NOT NULL,
	`due_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`sent_at` integer,
	`failed_at` integer,
	FOREIGN KEY (`workspace_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`destination_id`) REFERENCES `destination`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`issue_id`) REFERENCES `issue`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `pending_deliveries` ON `delivery` (`due_at`) WHERE "delivery"."sent_at" is null and "delivery"."failed_at" is null;--> statement-breakpoint
CREATE INDEX `destination_bundle` ON `delivery` (`destination_id`,`issue_id`);--> statement-breakpoint
CREATE TABLE `destination` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`scope` text NOT NULL,
	`project_id` text,
	`user_id` text NOT NULL,
	`channel` text NOT NULL,
	`name` text NOT NULL,
	`secret` text NOT NULL,
	`hint` text NOT NULL,
	`events` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_sent_at` integer,
	`last_error` text,
	FOREIGN KEY (`workspace_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `workspace_destinations` ON `destination` (`workspace_id`,`scope`,`project_id`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_notification` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`issue_id` text,
	`doc_id` text,
	`invitation_id` text,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`actor_id` text,
	`description` text,
	`client_name` text,
	`delivery_key` text,
	`inbox` integer DEFAULT true NOT NULL,
	`count` integer DEFAULT 1 NOT NULL,
	`window_start` integer,
	`created_at` integer NOT NULL,
	`read_at` integer,
	FOREIGN KEY (`workspace_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`issue_id`) REFERENCES `issue`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`doc_id`) REFERENCES `doc`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`invitation_id`) REFERENCES `invitation`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_notification`("id", "workspace_id", "issue_id", "user_id", "kind", "actor_id", "description", "client_name", "delivery_key", "created_at", "read_at") SELECT "id", "workspace_id", "issue_id", "user_id", "kind", "actor_id", "description", "client_name", "delivery_key", "created_at", "read_at" FROM `notification`;--> statement-breakpoint
DROP TABLE `notification`;--> statement-breakpoint
ALTER TABLE `__new_notification` RENAME TO `notification`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `recipient_feed` ON `notification` (`workspace_id`,`user_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_once` ON `notification` (`workspace_id`,`user_id`,`issue_id`,`delivery_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `loose_delivery_once` ON `notification` (`workspace_id`,`user_id`,`delivery_key`) WHERE "notification"."issue_id" is null;--> statement-breakpoint
CREATE INDEX `recipient_invitations` ON `notification` (`user_id`,`kind`);--> statement-breakpoint
ALTER TABLE `user` ADD `notification_settings` text;