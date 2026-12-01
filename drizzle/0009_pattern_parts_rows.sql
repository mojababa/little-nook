CREATE TABLE "pattern_parts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pattern_id" uuid NOT NULL,
	"name" text NOT NULL,
	"repeat_count" integer DEFAULT 1 NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pattern_parts_repeat_count_check" CHECK ("pattern_parts"."repeat_count" >= 1)
);
--> statement-breakpoint
CREATE TABLE "pattern_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"part_id" uuid NOT NULL,
	"instruction" text NOT NULL,
	"stitch_count" integer,
	"note" text DEFAULT '' NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pattern_rows_stitch_count_check" CHECK ("pattern_rows"."stitch_count" >= 1)
);
--> statement-breakpoint
ALTER TABLE "pattern_parts" ADD CONSTRAINT "pattern_parts_pattern_id_patterns_id_fk" FOREIGN KEY ("pattern_id") REFERENCES "public"."patterns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pattern_rows" ADD CONSTRAINT "pattern_rows_part_id_pattern_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."pattern_parts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pattern_parts_pattern_id_index" ON "pattern_parts" USING btree ("pattern_id");--> statement-breakpoint
CREATE INDEX "pattern_rows_part_id_index" ON "pattern_rows" USING btree ("part_id");