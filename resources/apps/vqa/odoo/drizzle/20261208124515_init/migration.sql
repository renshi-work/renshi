CREATE TABLE `memory` (
	`name` text PRIMARY KEY,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `news` (
	`task_id` text PRIMARY KEY,
	`at` integer NOT NULL,
	`read` integer NOT NULL,
	`notification` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `project_folders` (
	`odoo_project` integer PRIMARY KEY,
	`project` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `task_sessions` (
	`task_id` integer NOT NULL,
	`session_id` text NOT NULL,
	`linked_at` integer NOT NULL,
	CONSTRAINT `task_sessions_pk` PRIMARY KEY(`task_id`, `session_id`)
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
	`layout` text NOT NULL,
	`group` text NOT NULL,
	`notify` integer NOT NULL,
	`position` integer NOT NULL
);
