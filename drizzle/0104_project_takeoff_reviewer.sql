ALTER TABLE `projects` ADD `takeoffReviewerUserId` int;--> statement-breakpoint
CREATE INDEX `projects_takeoff_reviewer_index` ON `projects` (`takeoffReviewerUserId`);
