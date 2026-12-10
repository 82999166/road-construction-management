CREATE TABLE `machine_lease_status_periods` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`machineId` int NOT NULL,
	`projectId` int NOT NULL,
	`status` enum('paused','stopped') NOT NULL,
	`startsOn` date NOT NULL,
	`endsOn` date,
	`reason` varchar(500) NOT NULL,
	`createdBy` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `machine_lease_status_periods_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `machine_lease_status_periods_machine_period_index` ON `machine_lease_status_periods` (`machineId`,`projectId`,`startsOn`,`endsOn`);--> statement-breakpoint
