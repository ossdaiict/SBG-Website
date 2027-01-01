CREATE TABLE IF NOT EXISTS public.committee_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id UUID NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  content TEXT NOT NULL,
  attachment_url TEXT,
  attachment_name VARCHAR(255),
  attachment_type VARCHAR(20) CHECK (attachment_type IN ('image', 'file') OR attachment_type IS NULL),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_committee_updates_created_at
  ON public.committee_updates (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_committee_updates_club_id_created_at
  ON public.committee_updates (club_id, created_at DESC);
