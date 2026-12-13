ALTER TABLE `views` ADD `hierarchy` integer DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE `views` SET `hierarchy` = 1 WHERE `group` = 'parent';
