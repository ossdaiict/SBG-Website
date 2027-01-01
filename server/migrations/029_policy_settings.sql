-- Seed default configurable booking & event report policy settings
INSERT INTO public.settings (key, value) VALUES
  ('policy_co_curricular_advance_days', '14'),
  ('policy_open_all_advance_days', '20'),
  ('policy_closed_club_advance_days', '1'),
  ('policy_meet_advance_days', '0'),
  ('policy_restricted_start_time', '08:00'),
  ('policy_restricted_end_time', '19:00'),
  ('policy_weekend_start_time', '00:00'),
  ('policy_weekend_end_time', '20:00'),
  ('policy_co_curricular_limit', '4'),
  ('policy_report_deadline_days', '7'),
  ('policy_report_reminder_days', '3,7,10')
ON CONFLICT (key) DO NOTHING;
