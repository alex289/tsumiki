CREATE TABLE `agent_grant_workspace` (
	`workspace_id` text NOT NULL,
	`grant_id` text NOT NULL,
	CONSTRAINT `fk_agent_grant_workspace_workspace_id_organization_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `organization`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_agent_grant_workspace_grant_id_agent_grant_id_fk` FOREIGN KEY (`grant_id`) REFERENCES `agent_grant`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `grant_workspace` ON `agent_grant_workspace` (`workspace_id`,`grant_id`);--> statement-breakpoint
CREATE INDEX `grant_workspaces` ON `agent_grant_workspace` (`grant_id`);--> statement-breakpoint
INSERT INTO `agent_grant_workspace` (`workspace_id`, `grant_id`) SELECT `workspace_id`, `id` FROM `agent_grant`;
