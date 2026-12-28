ALTER TABLE "students" ADD COLUMN "card_code_hash" text;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "card_code_issued_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "card_barcode" text;--> statement-breakpoint
CREATE UNIQUE INDEX "students_school_card_barcode_uidx" ON "students" USING btree ("school_id","card_barcode") WHERE "students"."card_barcode" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "students" ADD CONSTRAINT "students_card_barcode_alnum_chk" CHECK ("students"."card_barcode" IS NULL OR "students"."card_barcode" ~ '^[A-Z0-9]+$');--> statement-breakpoint
ALTER TABLE "students" ADD CONSTRAINT "students_card_code_hash_issued_chk" CHECK (("students"."card_code_hash" IS NULL) = ("students"."card_code_issued_at" IS NULL));