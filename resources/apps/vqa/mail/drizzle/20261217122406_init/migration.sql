CREATE TABLE `bodies` (
	`message_id` integer PRIMARY KEY,
	`body` text NOT NULL,
	`plain` text DEFAULT '' NOT NULL,
	`fetched_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `contacts` (
	`address` text PRIMARY KEY,
	`name` text,
	`sent` integer DEFAULT 0 NOT NULL,
	`received` integer DEFAULT 0 NOT NULL,
	`last_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `draft_files` (
	`id` text PRIMARY KEY,
	`draft` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`size` integer NOT NULL,
	`data` blob NOT NULL
);
--> statement-breakpoint
CREATE TABLE `drafts` (
	`id` text PRIMARY KEY,
	`draft` text NOT NULL,
	`folder` text,
	`uid` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `folders` (
	`path` text PRIMARY KEY,
	`name` text NOT NULL,
	`role` text,
	`uid_validity` text,
	`uid_next` integer,
	`modseq` text,
	`oldest` integer,
	`complete` integer DEFAULT false NOT NULL,
	`unread` integer DEFAULT 0 NOT NULL,
	`total` integer DEFAULT 0 NOT NULL,
	`synced_at` integer
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`folder` text NOT NULL,
	`uid` integer NOT NULL,
	`message_id` text,
	`thread` text NOT NULL,
	`subject` text DEFAULT '' NOT NULL,
	`from_json` text NOT NULL,
	`to_json` text DEFAULT '[]' NOT NULL,
	`cc_json` text DEFAULT '[]' NOT NULL,
	`bcc_json` text DEFAULT '[]' NOT NULL,
	`reply_to_json` text DEFAULT '[]' NOT NULL,
	`in_reply_to` text,
	`refs` text,
	`date` integer NOT NULL,
	`seen` integer DEFAULT false NOT NULL,
	`flagged` integer DEFAULT false NOT NULL,
	`answered` integer DEFAULT false NOT NULL,
	`draft` integer DEFAULT false NOT NULL,
	`attachments` integer DEFAULT false NOT NULL,
	`snippet` text DEFAULT '' NOT NULL,
	`size` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `prefs` (
	`name` text PRIMARY KEY,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `thread_sessions` (
	`thread` text NOT NULL,
	`session_id` text NOT NULL,
	`linked_at` integer NOT NULL,
	CONSTRAINT `thread_sessions_pk` PRIMARY KEY(`thread`, `session_id`)
);
--> statement-breakpoint
CREATE INDEX `messages_folder_uid` ON `messages` (`folder`,`uid`);--> statement-breakpoint
CREATE INDEX `messages_thread` ON `messages` (`thread`);--> statement-breakpoint
CREATE INDEX `messages_message_id` ON `messages` (`message_id`);