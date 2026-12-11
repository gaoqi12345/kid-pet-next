ALTER TABLE `classrooms` ADD `feed_limit` integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE `classrooms` ADD `wash_limit` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `classrooms` ADD `play_limit` integer DEFAULT 3 NOT NULL;