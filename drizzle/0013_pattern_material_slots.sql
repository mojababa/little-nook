CREATE TABLE "pattern_material_slots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"pattern_id" uuid NOT NULL,
	"label" text NOT NULL,
	"category_id" uuid NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"quantity" numeric(14, 3) NOT NULL,
	"unit" "item_unit" NOT NULL,
	"suggested_item_id" uuid,
	"suggested_variant_id" uuid,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pattern_material_slots_quantity_check" CHECK ("pattern_material_slots"."quantity" > 0),
	CONSTRAINT "pattern_material_slots_suggested_variant_check" CHECK ("pattern_material_slots"."suggested_variant_id" is null or "pattern_material_slots"."suggested_item_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "pattern_material_slots" ADD CONSTRAINT "pattern_material_slots_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pattern_material_slots" ADD CONSTRAINT "pattern_material_slots_pattern_id_patterns_id_fk" FOREIGN KEY ("pattern_id") REFERENCES "public"."patterns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pattern_material_slots" ADD CONSTRAINT "pattern_material_slots_category_id_inventory_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."inventory_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pattern_material_slots" ADD CONSTRAINT "pattern_material_slots_suggested_item_id_inventory_items_id_fk" FOREIGN KEY ("suggested_item_id") REFERENCES "public"."inventory_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pattern_material_slots" ADD CONSTRAINT "pattern_material_slots_suggested_variant_id_inventory_variants_id_fk" FOREIGN KEY ("suggested_variant_id") REFERENCES "public"."inventory_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pattern_material_slots_workspace_id_index" ON "pattern_material_slots" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "pattern_material_slots_pattern_id_index" ON "pattern_material_slots" USING btree ("pattern_id");--> statement-breakpoint
CREATE INDEX "pattern_material_slots_category_id_index" ON "pattern_material_slots" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "pattern_material_slots_suggested_item_id_index" ON "pattern_material_slots" USING btree ("suggested_item_id");--> statement-breakpoint
CREATE INDEX "pattern_material_slots_suggested_variant_id_index" ON "pattern_material_slots" USING btree ("suggested_variant_id");