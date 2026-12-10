CREATE TABLE `memory` (
	`name` text PRIMARY KEY,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `news` (
	`ticket_id` text PRIMARY KEY,
	`at` integer NOT NULL,
	`notification` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ticket_sessions` (
	`issue_id` text NOT NULL,
	`session_id` text NOT NULL,
	`linked_at` integer NOT NULL,
	CONSTRAINT `ticket_sessions_pk` PRIMARY KEY(`issue_id`, `session_id`)
);
--> statement-breakpoint
CREATE TABLE `told` (
	`event` text PRIMARY KEY,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `views` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`base` text NOT NULL,
	`text` text NOT NULL,
	`filters` text NOT NULL,
	`jira_filter` text,
	`layout` text NOT NULL,
	`notify` integer NOT NULL,
	`position` integer NOT NULL
);
