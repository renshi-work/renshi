CREATE TABLE `agent_actions` (
	`id` text PRIMARY KEY,
	`action` text NOT NULL,
	`threads` text NOT NULL,
	`first_json` text NOT NULL,
	`count` integer NOT NULL,
	`state` text NOT NULL,
	`said` text,
	`undo` text,
	`chat` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `agent_set_items` (
	`set_id` text NOT NULL,
	`position` integer NOT NULL,
	`account` text NOT NULL,
	`thread` text NOT NULL,
	`subject` text DEFAULT '' NOT NULL,
	`people` text DEFAULT '' NOT NULL,
	`snippet` text DEFAULT '' NOT NULL,
	`at` integer DEFAULT 0 NOT NULL,
	`draft` text,
	`state` text DEFAULT 'open' NOT NULL,
	CONSTRAINT `agent_set_items_pk` PRIMARY KEY(`set_id`, `position`)
);
--> statement-breakpoint
CREATE TABLE `agent_sets` (
	`id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`query` text,
	`count` integer NOT NULL,
	`chat` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `drafts` ADD `account` text DEFAULT '1' NOT NULL;--> statement-breakpoint
ALTER TABLE `drafts` ADD `revision` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `drafts` ADD `by` text DEFAULT 'user' NOT NULL;--> statement-breakpoint
ALTER TABLE `drafts` ADD `previous` text;--> statement-breakpoint
ALTER TABLE `messages` ADD `account` text DEFAULT '1' NOT NULL;--> statement-breakpoint
ALTER TABLE `thread_sessions` ADD `account` text DEFAULT '1' NOT NULL;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_folders` (
	`account` text DEFAULT '1' NOT NULL,
	`path` text NOT NULL,
	`name` text NOT NULL,
	`role` text,
	`uid_validity` text,
	`uid_next` integer,
	`modseq` text,
	`oldest` integer,
	`complete` integer DEFAULT false NOT NULL,
	`unread` integer DEFAULT 0 NOT NULL,
	`total` integer DEFAULT 0 NOT NULL,
	`synced_at` integer,
	CONSTRAINT `folders_pk` PRIMARY KEY(`account`, `path`)
);
--> statement-breakpoint
INSERT INTO `__new_folders`(`path`, `name`, `role`, `uid_validity`, `uid_next`, `modseq`, `oldest`, `complete`, `unread`, `total`, `synced_at`) SELECT `path`, `name`, `role`, `uid_validity`, `uid_next`, `modseq`, `oldest`, `complete`, `unread`, `total`, `synced_at` FROM `folders`;--> statement-breakpoint
DROP TABLE `folders`;--> statement-breakpoint
ALTER TABLE `__new_folders` RENAME TO `folders`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
DROP INDEX `messages_folder_uid`;--> statement-breakpoint
DROP INDEX `messages_message_id`;--> statement-breakpoint
CREATE INDEX `agent_set_items_thread` ON `agent_set_items` (`set_id`,`thread`);--> statement-breakpoint
CREATE INDEX `messages_account_folder_uid` ON `messages` (`account`,`folder`,`uid`);--> statement-breakpoint
CREATE INDEX `messages_account_message_id` ON `messages` (`account`,`message_id`);