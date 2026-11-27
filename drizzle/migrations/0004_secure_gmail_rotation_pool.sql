CREATE TABLE public.gmail_rotation_inboxes (
 id text PRIMARY KEY,
 email text NOT NULL UNIQUE,
 daily_limit integer NOT NULL DEFAULT 50 CHECK (daily_limit BETWEEN 50 AND 75),
 sent_today integer NOT NULL DEFAULT 0 CHECK (sent_today >= 0),
 count_date date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
 status text NOT NULL DEFAULT 'paused' CHECK (status IN ('active','paused','warmup_hold')),
 bounce_rate numeric NOT NULL DEFAULT 0,
 notes text,
 password_ciphertext text,
 smtp_status text NOT NULL DEFAULT 'untested' CHECK (smtp_status IN ('untested','passed','failed')),
 tested_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.gmail_rotation_inboxes TO service_role;
ALTER TABLE public.gmail_rotation_inboxes ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.enforce_gmail_rotation_cap() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 PERFORM pg_advisory_xact_lock(117575);
 IF (SELECT count(*) FROM public.gmail_rotation_inboxes) >= 11 THEN RAISE EXCEPTION 'The Gmail pool is limited to 11 inboxes.'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER gmail_rotation_cap BEFORE INSERT ON public.gmail_rotation_inboxes FOR EACH ROW EXECUTE FUNCTION public.enforce_gmail_rotation_cap();
INSERT INTO public.gmail_rotation_inboxes (id,email,daily_limit,sent_today,status,bounce_rate,notes,updated_at)
SELECT item->>'id', lower(item->>'identifier'), greatest(50,least(75,coalesce((item->>'daily_limit')::integer,50))), greatest(0,coalesce((item->>'sent_today')::integer,0)), 'paused', coalesce((item->>'bounce_rate')::numeric,0), item->>'notes', now()
FROM public.app_settings, LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(value)='array' THEN value ELSE '[]'::jsonb END) item
WHERE key='niko_outreach_accounts_v1' AND item->>'channel'='gmail' AND item->>'identifier' IS NOT NULL
LIMIT 11;
ALTER TABLE public.agency_profiles
 ADD COLUMN IF NOT EXISTS sip_trunk_host text,
 ADD COLUMN IF NOT EXISTS sip_trunk_port integer DEFAULT 5060,
 ADD COLUMN IF NOT EXISTS sip_trunk_username text,
 ADD COLUMN IF NOT EXISTS sip_trunk_password text,
 ADD COLUMN IF NOT EXISTS sip_trunk_uri text,
 ADD COLUMN IF NOT EXISTS has_active_sip boolean DEFAULT false,
 ADD COLUMN IF NOT EXISTS alert_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
 ADD COLUMN IF NOT EXISTS alert_destination text,
 ADD COLUMN IF NOT EXISTS alert_channels text[] NOT NULL DEFAULT ARRAY['whatsapp_message']::text[];
CREATE OR REPLACE FUNCTION public.is_platform_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.has_role(auth.uid(), 'admin') $$;