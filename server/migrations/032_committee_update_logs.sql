CREATE TABLE IF NOT EXISTS public.committee_update_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  update_id UUID NOT NULL REFERENCES public.committee_updates(id) ON DELETE CASCADE,
  club_id UUID NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  action VARCHAR(20) NOT NULL CHECK (action IN ('created', 'edited', 'deleted')),
  acted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  acted_by_email VARCHAR(255),
  acted_by_role VARCHAR(32),
  previous_data JSONB,
  new_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_committee_update_logs_update_id
  ON public.committee_update_logs (update_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_committee_update_logs_club_id
  ON public.committee_update_logs (club_id, created_at DESC);
