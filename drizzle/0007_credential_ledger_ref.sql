DROP INDEX `checkins_child_day_idx`;--> statement-breakpoint
CREATE INDEX `checkins_child_day_habit_idx` ON `checkins` (`child_id`,`day`,`habit_id`);--> statement-breakpoint
ALTER TABLE `ledger` ADD `ref_id` text;--> statement-breakpoint
CREATE INDEX `ledger_child_kind_at_idx` ON `ledger` (`child_id`,`kind`,`at`);--> statement-breakpoint
CREATE UNIQUE INDEX `ledger_ref_unique` ON `ledger` (`ref_id`);--> statement-breakpoint
ALTER TABLE `users` ADD `password_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
UPDATE `ledger` SET `kind` = 'award' WHERE `kind` = 'other' AND (`reason` LIKE '老师奖励%' OR `reason` LIKE '老师扣回%');--> statement-breakpoint
UPDATE `families` SET `code` = lower(`code`) WHERE `code` <> lower(`code`) AND lower(`code`) NOT IN (SELECT `code` FROM `families`);--> statement-breakpoint
UPDATE `users` SET `email` = lower(`email`) WHERE `email` IS NOT NULL AND `email` <> lower(`email`) AND lower(`email`) NOT IN (SELECT `email` FROM `users` WHERE `email` IS NOT NULL);
