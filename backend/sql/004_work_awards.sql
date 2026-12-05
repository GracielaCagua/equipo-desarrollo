ALTER TABLE works
  ADD COLUMN IF NOT EXISTS award_won BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS award_details TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'works_award_details_require_award') THEN
    ALTER TABLE works
      ADD CONSTRAINT works_award_details_require_award
      CHECK (award_won OR award_details IS NULL);
  END IF;
END $$;
