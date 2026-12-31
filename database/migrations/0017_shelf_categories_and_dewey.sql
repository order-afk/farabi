-- Additive schema extension for physical shelf subject categories and DOS 20 Dewey ranges.
-- Preserves all existing columns and rows without destructive changes.
--
-- Rollback:
--   DROP INDEX IF EXISTS "shelf_locations_school_active_category_idx";
--   ALTER TABLE "shelf_locations"
--     DROP COLUMN IF EXISTS "dewey_range",
--     DROP COLUMN IF EXISTS "category";

ALTER TABLE "shelf_locations" ADD COLUMN "category" varchar(80);--> statement-breakpoint
ALTER TABLE "shelf_locations" ADD COLUMN "dewey_range" varchar(120);--> statement-breakpoint
CREATE INDEX "shelf_locations_school_active_category_idx" ON "shelf_locations" USING btree ("school_id","is_active","category") WHERE "shelf_locations"."category" IS NOT NULL;