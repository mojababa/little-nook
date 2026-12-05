CREATE TABLE "project_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"category_id" uuid,
	"description" text DEFAULT '' NOT NULL,
	"slot_quantity" numeric(14, 3),
	"slot_unit" "item_unit",
	"variant_id" uuid,
	"quantity" numeric(14, 3),
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_materials_quantity_check" CHECK (("project_materials"."variant_id" is null) = ("project_materials"."quantity" is null) and "project_materials"."quantity" > 0),
	CONSTRAINT "project_materials_slot_check" CHECK (("project_materials"."category_id" is null) = ("project_materials"."slot_quantity" is null)
        and ("project_materials"."category_id" is null) = ("project_materials"."slot_unit" is null)
        and ("project_materials"."category_id" is not null or "project_materials"."variant_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "project_materials" ADD CONSTRAINT "project_materials_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_materials" ADD CONSTRAINT "project_materials_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_materials" ADD CONSTRAINT "project_materials_category_id_inventory_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."inventory_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_materials" ADD CONSTRAINT "project_materials_variant_id_inventory_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."inventory_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_materials_workspace_id_index" ON "project_materials" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "project_materials_project_id_index" ON "project_materials" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "project_materials_category_id_index" ON "project_materials" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "project_materials_variant_id_index" ON "project_materials" USING btree ("variant_id");