CREATE TABLE `usage_receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`buyer` text NOT NULL,
	`agent` text NOT NULL,
	`price` integer NOT NULL,
	`payouts` text NOT NULL,
	`created` integer NOT NULL
);
