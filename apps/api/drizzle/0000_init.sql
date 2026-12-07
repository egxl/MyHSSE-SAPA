CREATE TABLE `appeals` (
	`id` text PRIMARY KEY NOT NULL,
	`sanction_id` text NOT NULL,
	`user_id` text NOT NULL,
	`reason` text NOT NULL,
	`evidence_photo_ref` text,
	`witness_note` text,
	`deadline_at` text NOT NULL,
	`hsse_decision` text DEFAULT 'pending' NOT NULL,
	`sc_decision` text DEFAULT 'pending' NOT NULL,
	`decided_at` text,
	FOREIGN KEY (`sanction_id`) REFERENCES `sanctions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `calibration_config` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_by` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `companies` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`worker_count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `incidents_90d` (
	`id` text PRIMARY KEY NOT NULL,
	`zone_id` text NOT NULL,
	`occurred_at` text NOT NULL,
	`summary` text NOT NULL,
	`chronology` text NOT NULL,
	FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `induction_modules` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`video_url` text NOT NULL,
	`duration_sec` integer NOT NULL,
	`quiz_json` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`source_cluster_note` text,
	`scheduled_for_date` text
);
--> statement-breakpoint
CREATE TABLE `induction_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`zone_id` text,
	`ppe_check_id` text,
	`weather_briefing_ack_at` text,
	`video_completed_at` text,
	`quiz_score` integer,
	`status` text DEFAULT 'in_progress' NOT NULL,
	`activated_at` text,
	`expires_at` text,
	`exited_at` text,
	`focus_mission_failed_reason` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `point_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source_type` text NOT NULL,
	`source_id` text,
	`delta` integer NOT NULL,
	`occurred_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `ppe_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`selfie_photo_ref` text,
	`boots_photo_ref` text,
	`face_score` real NOT NULL,
	`helmet_score` real NOT NULL,
	`vest_score` real NOT NULL,
	`boots_score` real NOT NULL,
	`checklist_json` text NOT NULL,
	`declaration_accepted` integer DEFAULT false NOT NULL,
	`ai_outcome` text NOT NULL,
	`gate_reviewer_id` text,
	`gate_decision` text,
	`reviewed_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`gate_reviewer_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `reports` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`reporter_id` text,
	`is_anonymous` integer DEFAULT false NOT NULL,
	`reported_target_user_id` text,
	`incident_time` text NOT NULL,
	`zone_id` text NOT NULL,
	`category` text NOT NULL,
	`description` text NOT NULL,
	`photo_ref` text,
	`merged_group_id` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`is_late_shift` integer DEFAULT false NOT NULL,
	`sanction_severity` text,
	`safe_way_tip` text,
	`validated_by` text,
	`validated_at` text,
	FOREIGN KEY (`reporter_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reported_target_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`validated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reports_client_id_unique` ON `reports` (`client_id`);--> statement-breakpoint
CREATE TABLE `sanctions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`report_id` text NOT NULL,
	`severity` text NOT NULL,
	`level` text NOT NULL,
	`block_days` integer,
	`blocked_until` text,
	`status` text DEFAULT 'active' NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`report_id`) REFERENCES `reports`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `stop_work_events` (
	`id` text PRIMARY KEY NOT NULL,
	`reporter_id` text NOT NULL,
	`zone_id` text NOT NULL,
	`hazard_type` text NOT NULL,
	`gps_detected` integer DEFAULT true NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`cleared_by` text,
	`cleared_at` text,
	`validated_by` text,
	`validated_at` text,
	FOREIGN KEY (`reporter_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cleared_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`validated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`myhsse_id` text NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`worker_type` text NOT NULL,
	`company_id` text,
	`pin_hash` text NOT NULL,
	`photo_url` text,
	`uu_pdp_consent_at` text,
	`face_verified_at` text,
	`face_fail_count` integer DEFAULT 0 NOT NULL,
	`access_status` text DEFAULT 'unverified' NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_myhsse_id_unique` ON `users` (`myhsse_id`);--> statement-breakpoint
CREATE TABLE `weather_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`template_key` text NOT NULL,
	`meaning_text` text NOT NULL,
	`precautions_json` text NOT NULL,
	`quiz_question_json` text,
	`is_draft` integer DEFAULT true NOT NULL,
	`published_by` text,
	`published_at` text,
	FOREIGN KEY (`published_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `weather_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`wind_knots` real NOT NULL,
	`gust_knots` real NOT NULL,
	`wind_dir` text NOT NULL,
	`condition` text NOT NULL,
	`wave_meters` real NOT NULL,
	`visibility_km` real NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `zone_presence` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`zone_id` text NOT NULL,
	`recorded_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `zones` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`is_tool_zone` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `zones_code_unique` ON `zones` (`code`);