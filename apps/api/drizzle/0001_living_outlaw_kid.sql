ALTER TABLE `stop_work_events` ADD `client_id` text;--> statement-breakpoint
ALTER TABLE `stop_work_events` ADD `created_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `stop_work_events_client_id_unique` ON `stop_work_events` (`client_id`);