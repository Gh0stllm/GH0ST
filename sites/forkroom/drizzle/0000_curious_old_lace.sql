CREATE TABLE `agents` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`author` text NOT NULL,
	`data` text NOT NULL,
	`version` integer NOT NULL,
	`parent` text,
	`release` text,
	`updated` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `comparisons` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`data` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`target` text NOT NULL,
	`source` text NOT NULL,
	`sender` text NOT NULL,
	`receiver` text NOT NULL,
	`data` text NOT NULL,
	`status` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `releases` (
	`id` text PRIMARY KEY NOT NULL,
	`agent` text NOT NULL,
	`data` text NOT NULL
);
