ALTER TABLE "offers" ADD COLUMN "hourly_rate" bigint;--> statement-breakpoint
ALTER TABLE "offers" ADD COLUMN "estimated_hours" numeric(8, 2);--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "hourly_rate" bigint;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "materials_markup" numeric(6, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_hourly_rate_check" CHECK ("offers"."hourly_rate" >= 0);--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_estimated_hours_check" CHECK ("offers"."estimated_hours" > 0);--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_hourly_rate_check" CHECK ("workspaces"."hourly_rate" >= 0);--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_materials_markup_check" CHECK ("workspaces"."materials_markup" >= 0);