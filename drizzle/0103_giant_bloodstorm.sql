ALTER TABLE `diesel_guideline_prices` ADD `effectiveFromAt` datetime;--> statement-breakpoint
ALTER TABLE `diesel_guideline_prices` ADD `effectiveToAt` datetime;--> statement-breakpoint
CREATE INDEX `diesel_guideline_prices_project_status_time_index` ON `diesel_guideline_prices` (`projectId`,`status`,`effectiveFromAt`);