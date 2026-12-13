-- Assigned to me and Current sprint become views of filters, like any: Assigned to: Me and State: Not done; Sprint: Current sprint.
UPDATE `views` SET `filters` = json_set(`filters`, '$.state', json('["@open"]')) WHERE `base` = 'mine' AND coalesce(json_array_length(`filters`, '$.state'), 0) = 0;
--> statement-breakpoint
UPDATE `views` SET `base` = 'all', `filters` = json_set(`filters`, '$.assignee', json('["me"]')) WHERE `base` = 'mine';
--> statement-breakpoint
UPDATE `views` SET `filters` = json_set(`filters`, '$.iteration', json('["@current"]')) WHERE `base` = 'sprint' AND coalesce(json_array_length(`filters`, '$.iteration'), 0) = 0;
--> statement-breakpoint
UPDATE `views` SET `base` = 'all' WHERE `base` = 'sprint';
