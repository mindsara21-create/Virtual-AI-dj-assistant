ALTER TABLE "tracks"
ADD COLUMN IF NOT EXISTS "analysis_data" jsonb;
