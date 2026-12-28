CREATE TABLE `pin` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`user_id` text NOT NULL,
	`view_id` text,
	`doc_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`view_id`) REFERENCES `saved_view`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`doc_id`) REFERENCES `doc`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "pin_target" CHECK(("pin"."view_id" is null) <> ("pin"."doc_id" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pin_view` ON `pin` (`workspace_id`,`user_id`,`view_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `pin_doc` ON `pin` (`workspace_id`,`user_id`,`doc_id`);