CREATE TABLE `signature_files` (
	`id` text PRIMARY KEY,
	`account` text NOT NULL,
	`cid` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`size` integer NOT NULL,
	`data` blob NOT NULL,
	`source` text,
	`added_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `signature_files_account_cid` ON `signature_files` (`account`,`cid`);