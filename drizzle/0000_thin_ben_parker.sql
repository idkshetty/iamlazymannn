CREATE TABLE `exchanges` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`budget` text NOT NULL,
	`exchange_date` text NOT NULL,
	`note` text NOT NULL,
	`admin_hash` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `exchanges_admin_hash_unique` ON `exchanges` (`admin_hash`);--> statement-breakpoint
CREATE TABLE `participants` (
	`id` text PRIMARY KEY NOT NULL,
	`exchange_id` text NOT NULL,
	`name` text NOT NULL,
	`token_hash` text NOT NULL,
	`encrypted_token` text NOT NULL,
	`recipient_id` text NOT NULL,
	`revealed_at` integer,
	FOREIGN KEY (`exchange_id`) REFERENCES `exchanges`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `participants_token_hash_unique` ON `participants` (`token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_recipient_per_exchange` ON `participants` (`exchange_id`,`recipient_id`);