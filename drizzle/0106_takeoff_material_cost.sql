ALTER TABLE `measurement_takeoff_records` ADD COLUMN `materialCostSource` enum('self_purchase','project_supplied') NULL;
--> statement-breakpoint
ALTER TABLE `measurement_takeoff_records` ADD COLUMN `materialCost` decimal(16,2) NULL;
