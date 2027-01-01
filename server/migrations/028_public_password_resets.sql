-- Store password reset OTPs in public schema so managed Supabase auth.users never needs ALTER TABLE
CREATE TABLE IF NOT EXISTS public.password_resets (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  reset_otp VARCHAR(255),
  reset_otp_expires_at TIMESTAMPTZ
);
