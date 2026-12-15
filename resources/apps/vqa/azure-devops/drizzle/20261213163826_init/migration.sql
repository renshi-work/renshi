CREATE TABLE `memory` (
	`name` text PRIMARY KEY,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `news` (
	`item_id` text PRIMARY KEY,
	`at` integer NOT NULL,
	`notification` text NOT NULL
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
	`ado_query` text,
	`layout` text NOT NULL,
	`group` text DEFAULT 'state' NOT NULL,
	`hierarchy` integer DEFAULT false NOT NULL,
	`hidden` text DEFAULT '[]' NOT NULL,
	`notify` integer NOT NULL,
	`position` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `work_item_sessions` (
	`item_id` text NOT NULL,
	`session_id` text NOT NULL,
	`linked_at` integer NOT NULL,
	CONSTRAINT `work_item_sessions_pk` PRIMARY KEY(`item_id`, `session_id`)
);
