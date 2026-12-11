CREATE TABLE `active_days` (
	`child_id` text NOT NULL,
	`day` text NOT NULL,
	PRIMARY KEY(`child_id`, `day`),
	FOREIGN KEY (`child_id`) REFERENCES `children`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `checkins` (
	`id` text PRIMARY KEY NOT NULL,
	`child_id` text NOT NULL,
	`habit_id` text NOT NULL,
	`stars` integer NOT NULL,
	`day` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`child_id`) REFERENCES `children`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `checkins_child_day_idx` ON `checkins` (`child_id`,`day`);--> statement-breakpoint
CREATE TABLE `children` (
	`id` text PRIMARY KEY NOT NULL,
	`classroom_id` text NOT NULL,
	`family_id` text NOT NULL,
	`name` text NOT NULL,
	`avatar` text NOT NULL,
	`model_id` text DEFAULT 'xueling' NOT NULL,
	`stars` integer DEFAULT 6 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`classroom_id`) REFERENCES `classrooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`family_id`) REFERENCES `families`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `classrooms` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`code` text NOT NULL,
	`daily_cap` integer DEFAULT 15 NOT NULL,
	`voice` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `classrooms_code_unique` ON `classrooms` (`code`);--> statement-breakpoint
CREATE TABLE `families` (
	`id` text PRIMARY KEY NOT NULL,
	`classroom_id` text NOT NULL,
	`name` text NOT NULL,
	`code` text NOT NULL,
	`pin_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`classroom_id`) REFERENCES `classrooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `families_code_unique` ON `families` (`code`);--> statement-breakpoint
CREATE TABLE `habits` (
	`id` text PRIMARY KEY NOT NULL,
	`classroom_id` text NOT NULL,
	`label` text NOT NULL,
	`icon` text NOT NULL,
	`stars` integer DEFAULT 2 NOT NULL,
	`max_per_day` integer DEFAULT 2 NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`classroom_id`) REFERENCES `classrooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `habits_classroom_idx` ON `habits` (`classroom_id`);--> statement-breakpoint
CREATE TABLE `inventory` (
	`child_id` text NOT NULL,
	`item_id` text NOT NULL,
	`qty` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`child_id`, `item_id`),
	FOREIGN KEY (`child_id`) REFERENCES `children`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`child_id` text NOT NULL,
	`delta` integer NOT NULL,
	`reason` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`child_id`) REFERENCES `children`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ledger_child_at_idx` ON `ledger` (`child_id`,`at`);--> statement-breakpoint
CREATE TABLE `owned_items` (
	`child_id` text NOT NULL,
	`item_id` text NOT NULL,
	PRIMARY KEY(`child_id`, `item_id`),
	FOREIGN KEY (`child_id`) REFERENCES `children`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `pets` (
	`child_id` text PRIMARY KEY NOT NULL,
	`personality` text DEFAULT 'lively' NOT NULL,
	`growth` integer DEFAULT 0 NOT NULL,
	`seen_stage` integer DEFAULT 0 NOT NULL,
	`hunger` integer DEFAULT 70 NOT NULL,
	`mood` integer DEFAULT 80 NOT NULL,
	`clean` integer DEFAULT 90 NOT NULL,
	`energy` integer DEFAULT 90 NOT NULL,
	`last_tick_at` integer NOT NULL,
	FOREIGN KEY (`child_id`) REFERENCES `children`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `placed_items` (
	`child_id` text NOT NULL,
	`item_id` text NOT NULL,
	PRIMARY KEY(`child_id`, `item_id`),
	FOREIGN KEY (`child_id`) REFERENCES `children`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text,
	`password_hash` text NOT NULL,
	`role` text NOT NULL,
	`name` text NOT NULL,
	`classroom_id` text,
	`family_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`classroom_id`) REFERENCES `classrooms`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);