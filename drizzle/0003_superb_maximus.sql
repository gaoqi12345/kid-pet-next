CREATE TABLE `pet_archives` (
	`id` text PRIMARY KEY NOT NULL,
	`child_id` text NOT NULL,
	`model_id` text NOT NULL,
	`growth` integer NOT NULL,
	`personality` text NOT NULL,
	`archived_at` integer NOT NULL,
	FOREIGN KEY (`child_id`) REFERENCES `children`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `pet_archives_child_at_idx` ON `pet_archives` (`child_id`,`archived_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `children_family_unique` ON `children` (`family_id`);--> statement-breakpoint
ALTER TABLE `classrooms` DROP COLUMN `daily_cap`;