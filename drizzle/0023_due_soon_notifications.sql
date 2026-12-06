ALTER TYPE "public"."notification_kind" ADD VALUE 'due_soon';--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "due_date" date;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notifications_project_id_index" ON "notifications" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_open_due_soon_index" ON "notifications" USING btree ("project_id") WHERE "notifications"."project_id" is not null and "notifications"."resolved_at" is null;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_due_soon_check" CHECK ("notifications"."kind" = 'low_stock' or ("notifications"."project_id" is not null and "notifications"."due_date" is not null));