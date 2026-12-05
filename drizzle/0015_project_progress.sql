ALTER TABLE "project_parts" ADD COLUMN "done" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "project_parts" ADD COLUMN "bookmark_row" integer;--> statement-breakpoint
ALTER TABLE "project_parts" ADD COLUMN "bookmark_stitch" integer;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "row_counter" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "project_parts" ADD CONSTRAINT "project_parts_bookmark_row_check" CHECK ("project_parts"."bookmark_row" >= 0);--> statement-breakpoint
ALTER TABLE "project_parts" ADD CONSTRAINT "project_parts_bookmark_stitch_check" CHECK ("project_parts"."bookmark_stitch" is null or ("project_parts"."bookmark_stitch" >= 0 and "project_parts"."bookmark_row" is not null));--> statement-breakpoint
ALTER TABLE "project_parts" ADD CONSTRAINT "project_parts_done_check" CHECK (not "project_parts"."done" or "project_parts"."bookmark_row" is null);--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_row_counter_check" CHECK ("projects"."row_counter" >= 0);