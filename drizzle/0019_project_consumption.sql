ALTER TYPE "public"."ledger_transaction_type" ADD VALUE 'consumption';--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD COLUMN "unit_cost" numeric(20, 6);--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_transactions_project_id_index" ON "ledger_transactions" USING btree ("project_id");--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_consumption_check" CHECK ("ledger_transactions"."type"::text <> 'consumption' or ("ledger_transactions"."variant_id" is not null and "ledger_transactions"."quantity" < 0 and "ledger_transactions"."amount" >= 0 and "ledger_transactions"."unit_cost" >= 0));--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_unit_cost_check" CHECK ("ledger_transactions"."type"::text = 'consumption' or "ledger_transactions"."unit_cost" is null);