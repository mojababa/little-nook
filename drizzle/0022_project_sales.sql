ALTER TYPE "public"."ledger_transaction_type" ADD VALUE 'sale';--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD COLUMN "offer_id" uuid;--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD COLUMN "buyer" text;--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_offer_id_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."offers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_transactions_offer_id_index" ON "ledger_transactions" USING btree ("offer_id");--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_sale_check" CHECK ("ledger_transactions"."type"::text <> 'sale' or ("ledger_transactions"."variant_id" is null and "ledger_transactions"."quantity" is null and "ledger_transactions"."amount" is not null and "ledger_transactions"."amount" >= 0));--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_sale_fields_check" CHECK ("ledger_transactions"."type"::text = 'sale' or ("ledger_transactions"."offer_id" is null and "ledger_transactions"."buyer" is null));