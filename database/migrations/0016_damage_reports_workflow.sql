-- Additive schema extension for end-to-end damage reporting & resolution (`damage_reports`) workflow.
-- Preserves all existing columns without destructive changes.
--
-- Rollback:
--   ALTER TABLE "damage_reports" DROP CONSTRAINT IF EXISTS "damage_reports_resolution_consistency_chk";
--   DROP INDEX IF EXISTS "damage_reports_school_created_idx";
--   DROP INDEX IF EXISTS "damage_reports_school_status_created_idx";
--   DROP INDEX IF EXISTS "damage_reports_school_copy_active_uidx";
--   ALTER TABLE "damage_reports"
--     DROP COLUMN IF EXISTS "updated_at",
--     DROP COLUMN IF EXISTS "resolution_notes",
--     DROP COLUMN IF EXISTS "status",
--     DROP COLUMN IF EXISTS "damage_type";
--   DROP TYPE IF EXISTS "public"."damage_type";
--   DROP TYPE IF EXISTS "public"."damage_report_status";

CREATE TYPE "public"."damage_report_status" AS ENUM('open', 'under_repair', 'repaired', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."damage_type" AS ENUM('torn_pages', 'water_damage', 'spine_binding', 'cover_damage', 'missing_pages', 'writing_marks', 'other');--> statement-breakpoint
ALTER TABLE "damage_reports" ADD COLUMN "damage_type" "damage_type" DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE "damage_reports" ADD COLUMN "status" "damage_report_status" DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "damage_reports" ADD COLUMN "resolution_notes" text;--> statement-breakpoint
ALTER TABLE "damage_reports" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
UPDATE "damage_reports" SET "status" = 'repaired', "updated_at" = COALESCE("resolved_at", "created_at") WHERE "resolved_at" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "damage_reports_school_copy_active_uidx" ON "damage_reports" USING btree ("school_id","copy_id") WHERE "damage_reports"."resolved_at" IS NULL;--> statement-breakpoint
CREATE INDEX "damage_reports_school_status_created_idx" ON "damage_reports" USING btree ("school_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "damage_reports_school_created_idx" ON "damage_reports" USING btree ("school_id","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "damage_reports" ADD CONSTRAINT "damage_reports_resolution_consistency_chk" CHECK (("damage_reports"."status" IN ('repaired', 'withdrawn')) = ("damage_reports"."resolved_at" IS NOT NULL));