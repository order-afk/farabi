-- Additive schema extension for end-to-end physical inventory count (`inventory_sessions`) workflow.
--
-- Rollback (requires no active 'paused' rows if reverting the enum; note PostgreSQL cannot drop an
-- enum value directly without recreating the type):
--   ALTER TABLE "inventory_sessions" DROP CONSTRAINT IF EXISTS "inventory_sessions_shelf_requires_unit_chk";
--   DROP INDEX IF EXISTS "inventory_sessions_school_started_idx";
--   DROP INDEX IF EXISTS "inventory_scans_school_session_scanned_idx";
--   DROP INDEX IF EXISTS "inventory_scans_school_session_copy_idx";
--   ALTER TABLE "inventory_sessions" DROP CONSTRAINT IF EXISTS "inventory_sessions_school_shelf_fk";
--   ALTER TABLE "inventory_sessions" DROP CONSTRAINT IF EXISTS "inventory_sessions_completed_by_users_id_fk";
--   ALTER TABLE "inventory_sessions"
--     DROP COLUMN IF EXISTS "summary_json",
--     DROP COLUMN IF EXISTS "paused_at",
--     DROP COLUMN IF EXISTS "completed_by",
--     DROP COLUMN IF EXISTS "scope_label",
--     DROP COLUMN IF EXISTS "title",
--     DROP COLUMN IF EXISTS "shelf_location_id";
--   ALTER TABLE "inventory_scans"
--     DROP COLUMN IF EXISTS "copy_unit_name_at_scan",
--     DROP COLUMN IF EXISTS "copy_shelf_code_at_scan",
--     DROP COLUMN IF EXISTS "copy_loan_status_at_scan";

ALTER TYPE "public"."inventory_session_status" ADD VALUE 'paused' BEFORE 'completed';--> statement-breakpoint
ALTER TABLE "inventory_scans" ADD COLUMN "copy_loan_status_at_scan" "copy_loan_status";--> statement-breakpoint
ALTER TABLE "inventory_scans" ADD COLUMN "copy_shelf_code_at_scan" text;--> statement-breakpoint
ALTER TABLE "inventory_scans" ADD COLUMN "copy_unit_name_at_scan" text;--> statement-breakpoint
ALTER TABLE "inventory_sessions" ADD COLUMN "shelf_location_id" uuid;--> statement-breakpoint
ALTER TABLE "inventory_sessions" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "inventory_sessions" ADD COLUMN "scope_label" text;--> statement-breakpoint
ALTER TABLE "inventory_sessions" ADD COLUMN "completed_by" uuid;--> statement-breakpoint
ALTER TABLE "inventory_sessions" ADD COLUMN "paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "inventory_sessions" ADD COLUMN "summary_json" jsonb;--> statement-breakpoint
ALTER TABLE "inventory_sessions" ADD CONSTRAINT "inventory_sessions_completed_by_users_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Only shelf_location_id is cleared when a shelf is deleted; school_id stays.
ALTER TABLE "inventory_sessions" ADD CONSTRAINT "inventory_sessions_school_shelf_fk" FOREIGN KEY ("school_id","shelf_location_id") REFERENCES "public"."shelf_locations"("school_id","id") ON DELETE SET NULL ("shelf_location_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inventory_scans_school_session_copy_idx" ON "inventory_scans" USING btree ("school_id","session_id","copy_id") WHERE "inventory_scans"."copy_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inventory_scans_school_session_scanned_idx" ON "inventory_scans" USING btree ("school_id","session_id","scanned_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "inventory_sessions_school_started_idx" ON "inventory_sessions" USING btree ("school_id","started_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "inventory_sessions" ADD CONSTRAINT "inventory_sessions_shelf_requires_unit_chk" CHECK ("inventory_sessions"."shelf_location_id" IS NULL OR "inventory_sessions"."unit_id" IS NOT NULL);