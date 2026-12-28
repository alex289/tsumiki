CREATE TABLE `instance_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`registration` text NOT NULL,
	CONSTRAINT "singleton" CHECK("instance_settings"."id" = 1)
);
