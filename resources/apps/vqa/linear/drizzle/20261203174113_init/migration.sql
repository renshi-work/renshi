CREATE TABLE `issue_sessions` (
	`issue_id` text NOT NULL,
	`session_id` text NOT NULL,
	`linked_at` integer NOT NULL,
	CONSTRAINT `issue_sessions_pk` PRIMARY KEY(`issue_id`, `session_id`)
);
