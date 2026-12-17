CREATE TABLE `batches` (
	`id` text PRIMARY KEY,
	`session_id` text NOT NULL,
	`number` integer NOT NULL,
	`name` text NOT NULL,
	`status` text NOT NULL,
	`environment_id` text,
	`environment_name` text,
	`started_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	`config` text NOT NULL,
	`command` text NOT NULL,
	`servers` integer NOT NULL,
	`waits_for` integer,
	`counts` text NOT NULL,
	`problem` text,
	`mark` text,
	`elsewhere` integer NOT NULL,
	`test_dirs` text NOT NULL,
	`dir` text NOT NULL,
	`job_id` text
);
--> statement-breakpoint
CREATE TABLE `catalogs` (
	`session_id` text NOT NULL,
	`environment` text NOT NULL,
	`config` text NOT NULL,
	`listed_at` integer NOT NULL,
	`mark` text,
	`data` text,
	`problem` text,
	CONSTRAINT `catalogs_pk` PRIMARY KEY(`session_id`, `environment`, `config`)
);
--> statement-breakpoint
CREATE TABLE `results` (
	`batch_id` text NOT NULL,
	`case_id` text NOT NULL,
	`position` integer NOT NULL,
	`title` text NOT NULL,
	`describes` text NOT NULL,
	`file` text NOT NULL,
	`line` integer NOT NULL,
	`verdict` text NOT NULL,
	`headline` text,
	`only` text,
	`group_key` text,
	`duration_ms` integer,
	`tries` text NOT NULL,
	`code` text,
	CONSTRAINT `results_pk` PRIMARY KEY(`batch_id`, `case_id`)
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY,
	`environment` text,
	`known` text
);
--> statement-breakpoint
CREATE INDEX `batches_session` ON `batches` (`session_id`,`number`);--> statement-breakpoint
CREATE INDEX `results_case` ON `results` (`case_id`);