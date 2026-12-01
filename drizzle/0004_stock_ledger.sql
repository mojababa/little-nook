CREATE TYPE "public"."ledger_transaction_type" AS ENUM('purchase', 'adjustment');--> statement-breakpoint
CREATE TABLE "ledger_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"type" "ledger_transaction_type" NOT NULL,
	"variant_id" uuid,
	"quantity" numeric(14, 3),
	"amount" bigint,
	"date" date NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_transactions_purchase_check" CHECK ("ledger_transactions"."type" <> 'purchase' or ("ledger_transactions"."variant_id" is not null and "ledger_transactions"."quantity" > 0 and "ledger_transactions"."amount" >= 0)),
	CONSTRAINT "ledger_transactions_adjustment_check" CHECK ("ledger_transactions"."type" <> 'adjustment' or ("ledger_transactions"."variant_id" is not null and "ledger_transactions"."quantity" <> 0 and "ledger_transactions"."amount" is null))
);
--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_variant_id_inventory_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."inventory_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_transactions_workspace_id_index" ON "ledger_transactions" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "ledger_transactions_variant_id_index" ON "ledger_transactions" USING btree ("variant_id");