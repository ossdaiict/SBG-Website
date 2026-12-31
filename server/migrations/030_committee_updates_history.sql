ALTER TABLE public.committee_updates
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS tenure_label VARCHAR(64);

-- Backfill tenure_label for existing rows based on created_at (IST)
-- Jan-Jun -> Sem 1 (AY prev-curr), Jul-Dec -> Sem 2 (AY curr-next)
UPDATE public.committee_updates
SET tenure_label = CASE
  WHEN EXTRACT(MONTH FROM created_at AT TIME ZONE 'Asia/Kolkata') <= 6 THEN
    'AY ' || (EXTRACT(YEAR FROM created_at AT TIME ZONE 'Asia/Kolkata')::int - 1)
          || '-' || RIGHT(EXTRACT(YEAR FROM created_at AT TIME ZONE 'Asia/Kolkata')::text, 2)
          || ' (Jan-Jun)'
  ELSE
    'AY ' || EXTRACT(YEAR FROM created_at AT TIME ZONE 'Asia/Kolkata')::int
          || '-' || RIGHT((EXTRACT(YEAR FROM created_at AT TIME ZONE 'Asia/Kolkata')::int + 1)::text, 2)
          || ' (Jul-Dec)'
END
WHERE tenure_label IS NULL;

CREATE INDEX IF NOT EXISTS idx_committee_updates_active_created_at
  ON public.committee_updates (is_active, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_committee_updates_tenure_club
  ON public.committee_updates (tenure_label, club_id);
