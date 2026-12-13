ALTER TABLE `views` ADD `group` text DEFAULT 'state' NOT NULL;
--> statement-breakpoint
UPDATE `views` SET `group` = 'none' WHERE `id` = 'all';
