DROP INDEX `push_subscription_endpoint`;--> statement-breakpoint
DELETE FROM `push_subscription` WHERE `rowid` NOT IN (SELECT MAX(`rowid`) FROM `push_subscription` GROUP BY `endpoint_hash`);--> statement-breakpoint
ALTER TABLE `push_subscription` ADD `session_id` text REFERENCES session(id) ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `push_subscription` ADD `last_error` text;--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscription_endpoint` ON `push_subscription` (`endpoint_hash`);--> statement-breakpoint
ALTER TABLE `push_delivery` ADD `renotify` integer DEFAULT false NOT NULL;
