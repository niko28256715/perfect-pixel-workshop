-- V1.0 Triple Launch Update: Dual Super-Admin Whitelist, BYO-SIP Trunk Waitlist, and Multi-Channel Alert Preferences

-- 1. Dual Super-Admin Whitelist: assign_default_roles() + is_platform_admin() + backfill
CREATE OR REPLACE FUNCTION public.assign_default_roles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'user')
  ON CONFLICT (user_id, role) DO NOTHING;

  IF lower(NEW.email) IN ('niko.supportt@gmail.com', 'nkawindu0729@gmail.com')
     AND NEW.email_confirmed_at IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'admin')
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role(auth.uid(), 'admin')
      OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('niko.supportt@gmail.com', 'nkawindu0729@gmail.com')
$$;

INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin'::public.app_role
FROM auth.users
WHERE lower(email) IN ('niko.supportt@gmail.com', 'nkawindu0729@gmail.com')
ON CONFLICT (user_id, role) DO NOTHING;

-- 2. BYO-SIP Trunk Gate & sip_needed_waitlist
CREATE TABLE IF NOT EXISTS public.sip_needed_waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_name text NOT NULL,
  contact_name text,
  email text NOT NULL,
  phone text NOT NULL,
  desired_lines integer NOT NULL DEFAULT 10,
  current_telephony_provider text,
  notes text,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.sip_needed_waitlist ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public insert into sip_waitlist" ON public.sip_needed_waitlist;
CREATE POLICY "Public insert into sip_waitlist"
  ON public.sip_needed_waitlist
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Admin manage sip_waitlist" ON public.sip_needed_waitlist;
CREATE POLICY "Admin manage sip_waitlist"
  ON public.sip_needed_waitlist
  FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

GRANT SELECT, INSERT ON public.sip_needed_waitlist TO anon, authenticated;
GRANT UPDATE, DELETE ON public.sip_needed_waitlist TO authenticated;
GRANT ALL ON public.sip_needed_waitlist TO service_role;

-- 3. Agency BYO-SIP Trunk & Multi-Channel Alert Preference columns
ALTER TABLE public.agency_profiles
  ADD COLUMN IF NOT EXISTS sip_trunk_host text,
  ADD COLUMN IF NOT EXISTS sip_trunk_port integer DEFAULT 5060,
  ADD COLUMN IF NOT EXISTS sip_trunk_username text,
  ADD COLUMN IF NOT EXISTS sip_trunk_password text,
  ADD COLUMN IF NOT EXISTS sip_trunk_uri text,
  ADD COLUMN IF NOT EXISTS has_active_sip boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS alert_preferences jsonb NOT NULL DEFAULT '{"destination":"","channels":["whatsapp_message"],"updated_at":null}'::jsonb,
  ADD COLUMN IF NOT EXISTS alert_destination text,
  ADD COLUMN IF NOT EXISTS alert_channels text[] NOT NULL DEFAULT ARRAY['whatsapp_message']::text[];

GRANT UPDATE (
  sip_trunk_host,
  sip_trunk_port,
  sip_trunk_username,
  sip_trunk_password,
  sip_trunk_uri,
  has_active_sip,
  alert_preferences,
  alert_destination,
  alert_channels
) ON public.agency_profiles TO authenticated;

-- 4. Default app_settings initialization (idempotent)
INSERT INTO public.app_settings (key, value, updated_at)
VALUES
  ('niko_wallets_v1', '[]'::jsonb, now()),
  ('outreach_rate_limits', '{"gmail_daily_cap":75,"linkedin_daily_cap":25,"instagram_daily_cap":30,"facebook_daily_cap":30,"tiktok_daily_cap":30}'::jsonb, now()),
  ('tcpa_rules_v1', '{"calling_hours_local":"08:00-20:00","allowed_days":["Mon","Tue","Wed","Thu","Fri","Sat"],"sunday_blackout":true,"qualified_talk_seconds_gt":20}'::jsonb, now()),
  ('admin_alert_preferences', '{"destination":"+94741520966","channels":["whatsapp_message"],"updated_at":null}'::jsonb, now())
ON CONFLICT (key) DO NOTHING;
