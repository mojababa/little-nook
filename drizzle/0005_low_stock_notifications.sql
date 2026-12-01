CREATE TYPE "public"."notification_kind" AS ENUM('low_stock');--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" "notification_kind" NOT NULL,
	"variant_id" uuid,
	"read_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_low_stock_check" CHECK ("notifications"."kind" <> 'low_stock' or "notifications"."variant_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "inventory_categories" ADD COLUMN "default_low_stock_threshold" numeric(14, 3);--> statement-breakpoint
ALTER TABLE "inventory_variants" ADD COLUMN "low_stock_threshold" numeric(14, 3);--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_variant_id_inventory_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."inventory_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notifications_workspace_id_index" ON "notifications" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_open_low_stock_index" ON "notifications" USING btree ("variant_id") WHERE "notifications"."kind" = 'low_stock' and "notifications"."resolved_at" is null;