create table if not exists public.agency_state (
  id text primary key default 'shared' check (id = 'shared'),
  payload jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.agency_state enable row level security;
grant all on public.agency_state to service_role;
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
grant all on public.app_settings to service_role;
alter table public.app_settings enable row level security;

CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role public.app_role NOT NULL,
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;
CREATE POLICY "Users read own roles" ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid());
CREATE OR REPLACE FUNCTION public.assign_default_roles()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'user') ON CONFLICT DO NOTHING;
  IF lower(NEW.email) = 'nkawindu0729@gmail.com' AND NEW.email_confirmed_at IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'admin') ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER on_auth_user_roles
  AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.assign_default_roles();

CREATE TABLE public.agency_profiles (
  user_id uuid PRIMARY KEY,
  plan text NOT NULL CHECK (plan IN ('basic','enterprise','custom')),
  paid boolean NOT NULL DEFAULT false,
  agency_name text,
  agent_name text,
  avatar text,
  agent_voice text,
  states text[] NOT NULL DEFAULT '{}',
  caller_voices text[] NOT NULL DEFAULT '{}',
  niche text,
  knowledge text,
  sip_trunk text,
  whatsapp_closer text,
  whatsapp_ai text,
  auto_calling boolean NOT NULL DEFAULT false,
  auto_pay boolean NOT NULL DEFAULT true,
  calls_made integer NOT NULL DEFAULT 0,
  transfers integer NOT NULL DEFAULT 0,
  free_quota integer NOT NULL DEFAULT 50,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.agency_profiles TO authenticated;
GRANT UPDATE (agency_name, agent_name, avatar, agent_voice, states, caller_voices, niche, knowledge, sip_trunk, whatsapp_closer, whatsapp_ai, auto_calling, auto_pay, updated_at) ON public.agency_profiles TO authenticated;
GRANT ALL ON public.agency_profiles TO service_role;
ALTER TABLE public.agency_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner reads own agency" ON public.agency_profiles FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "Owner updates own agency" ON public.agency_profiles FOR UPDATE TO authenticated USING (user_id = auth.uid() OR public.has_role(auth.uid(),'admin')) WITH CHECK (user_id = auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "Admin deletes agency" ON public.agency_profiles FOR DELETE TO authenticated USING (public.has_role(auth.uid(),'admin'));
GRANT DELETE ON public.agency_profiles TO authenticated;
CREATE OR REPLACE FUNCTION public.enforce_agency_limits() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.plan = 'basic' AND (cardinality(NEW.states) > 3 OR cardinality(NEW.caller_voices) > 3) THEN
    RAISE EXCEPTION 'Basic plan allows up to 3 states and 3 calling voices';
  END IF;
  IF NEW.plan = 'enterprise' AND (cardinality(NEW.states) > 5 OR cardinality(NEW.caller_voices) > 5) THEN
    RAISE EXCEPTION 'Enterprise plan allows up to 5 states and 5 calling voices';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER agency_limits BEFORE INSERT OR UPDATE ON public.agency_profiles FOR EACH ROW EXECUTE FUNCTION public.enforce_agency_limits();
CREATE OR REPLACE FUNCTION public.activate_plan(_plan text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF _plan NOT IN ('basic','enterprise') THEN RAISE EXCEPTION 'Invalid plan'; END IF;
  INSERT INTO public.agency_profiles (user_id, plan, paid, free_quota)
  VALUES (auth.uid(), _plan, true, CASE WHEN _plan='basic' THEN 50 ELSE 150 END)
  ON CONFLICT (user_id) DO UPDATE SET plan = EXCLUDED.plan, paid = true, free_quota = EXCLUDED.free_quota;
END $$;
REVOKE EXECUTE ON FUNCTION public.activate_plan(text) FROM authenticated, anon, PUBLIC;

CREATE TABLE public.system_controls (
  id text PRIMARY KEY DEFAULT 'global',
  calling_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.system_controls TO authenticated;
GRANT UPDATE ON public.system_controls TO authenticated;
GRANT ALL ON public.system_controls TO service_role;
ALTER TABLE public.system_controls ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admin updates controls" ON public.system_controls FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
INSERT INTO public.system_controls (id) VALUES ('global');

CREATE TABLE public.demo_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_name text NOT NULL,
  phone_number text NOT NULL UNIQUE,
  ip_hash text NOT NULL UNIQUE,
  niche text NOT NULL,
  call_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.demo_calls TO service_role;
GRANT SELECT ON public.demo_calls TO authenticated;
ALTER TABLE public.demo_calls ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read demo calls" ON public.demo_calls FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(auth.uid(), 'admin')
      OR lower(coalesce(auth.jwt() ->> 'email', '')) = 'nkawindu0729@gmail.com'
$$;

CREATE TABLE public.founder_waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  email text,
  owner_name text NOT NULL,
  agency_name text NOT NULL,
  phone text NOT NULL,
  whatsapp text,
  target_lines integer NOT NULL DEFAULT 100 CHECK (target_lines >= 100),
  notes text,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','invited','activated')),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.founder_waitlist TO authenticated;
GRANT ALL ON public.founder_waitlist TO service_role;
ALTER TABLE public.founder_waitlist ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own waitlist read" ON public.founder_waitlist FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin());
CREATE POLICY "own waitlist insert" ON public.founder_waitlist FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND status = 'waiting');
CREATE POLICY "admin waitlist update" ON public.founder_waitlist FOR UPDATE TO authenticated
  USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

CREATE TABLE public.hermes_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  conversion_baseline numeric NOT NULL DEFAULT 0.08 CHECK (conversion_baseline BETWEEN 0.01 AND 0.5),
  daily_lift numeric NOT NULL DEFAULT 0.0015 CHECK (daily_lift BETWEEN 0 AND 0.05),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.hermes_settings (id) VALUES (1);
GRANT SELECT, UPDATE ON public.hermes_settings TO authenticated;
GRANT ALL ON public.hermes_settings TO service_role;
ALTER TABLE public.hermes_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "settings admin update" ON public.hermes_settings FOR UPDATE TO authenticated
  USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

CREATE TABLE public.objection_playbook (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL UNIQUE,
  response text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.objection_playbook (category, response) VALUES
 ('Price / Cost', 'Acknowledge the budget, then show the locked renewal rate is lower than starting a new policy at today''s age.'),
 ('Already covered elsewhere', 'Congratulate them, then offer a quick side-by-side so they know the old benefit they gave up.'),
 ('Not interested / busy', 'Ask permission for 30 seconds, name the agency and the lapsed policy, and offer a callback time.'),
 ('Skeptical of the call', 'Identify the agency and licensed agent by name, and offer to send the details by text first.');
GRANT SELECT, INSERT, UPDATE, DELETE ON public.objection_playbook TO authenticated;
GRANT ALL ON public.objection_playbook TO service_role;
ALTER TABLE public.objection_playbook ENABLE ROW LEVEL SECURITY;
CREATE POLICY "playbook admin write" ON public.objection_playbook FOR ALL TO authenticated
  USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

CREATE OR REPLACE FUNCTION public.admin_activate_agency(_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  INSERT INTO public.agency_profiles (user_id, plan, paid)
  VALUES (_user_id, 'enterprise', true)
  ON CONFLICT (user_id) DO UPDATE SET plan = 'enterprise', paid = true;
  UPDATE public.founder_waitlist SET status = 'activated' WHERE user_id = _user_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_activate_agency(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.admin_activate_agency(uuid) TO authenticated;

CREATE TABLE public.agency_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id uuid REFERENCES public.agency_profiles(user_id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  name text NOT NULL,
  phone text NOT NULL,
  state varchar(2) NOT NULL,
  previous_plan text,
  unsubscribe_reason text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','calling','transferred','dnc_blocked','completed')),
  tcpa_consent_confirmed boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.agency_leads TO authenticated;
GRANT ALL ON public.agency_leads TO service_role;
ALTER TABLE public.agency_leads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "agency leads select" ON public.agency_leads FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin());
CREATE POLICY "agency leads insert" ON public.agency_leads FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "agency leads update" ON public.agency_leads FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_platform_admin());
CREATE POLICY "agency leads delete admin" ON public.agency_leads FOR DELETE TO authenticated
  USING (public.is_platform_admin());

CREATE TABLE public.hot_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id uuid NOT NULL,
  lead_id uuid REFERENCES public.agency_leads(id) ON DELETE SET NULL,
  prospect_name text NOT NULL,
  prospect_phone text NOT NULL,
  previous_plan text,
  unsubscribe_reason text,
  new_plan_interest text,
  prospect_expectation text,
  is_locked boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'ready' CHECK (status IN ('ready','bridged','closed','expired')),
  recording_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.hot_transfers TO authenticated;
GRANT ALL ON public.hot_transfers TO service_role;
ALTER TABLE public.hot_transfers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "hot transfers select" ON public.hot_transfers FOR SELECT TO authenticated
  USING (agency_id = auth.uid() OR public.is_platform_admin());
CREATE POLICY "hot transfers update" ON public.hot_transfers FOR UPDATE TO authenticated
  USING (agency_id = auth.uid() OR public.is_platform_admin())
  WITH CHECK (agency_id = auth.uid() OR public.is_platform_admin());
CREATE POLICY "hot transfers insert" ON public.hot_transfers FOR INSERT TO authenticated
  WITH CHECK (agency_id = auth.uid());
CREATE POLICY "hot transfers delete admin" ON public.hot_transfers FOR DELETE TO authenticated
  USING (public.is_platform_admin());

CREATE TABLE public.agency_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  agency_name text NOT NULL,
  category text NOT NULL CHECK (category IN ('rebuttal_suggestion','feature_request','niche_update','bug_report')),
  subject text NOT NULL,
  content text NOT NULL,
  status text NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review','approved','implemented','dismissed')),
  admin_response text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agency_feedback TO authenticated;
GRANT ALL ON public.agency_feedback TO service_role;
ALTER TABLE public.agency_feedback ENABLE ROW LEVEL SECURITY;
CREATE POLICY "agency feedback select" ON public.agency_feedback FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin());
CREATE POLICY "agency feedback insert" ON public.agency_feedback FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "agency feedback update" ON public.agency_feedback FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_platform_admin());
CREATE POLICY "agency feedback delete admin" ON public.agency_feedback FOR DELETE TO authenticated
  USING (public.is_platform_admin());

CREATE OR REPLACE FUNCTION public.is_paid_agency()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.agency_profiles WHERE user_id = auth.uid() AND paid = true)
$$;
CREATE POLICY "Paid agency or admin read controls" ON public.system_controls
  FOR SELECT TO authenticated USING (public.is_platform_admin() OR public.is_paid_agency());
CREATE POLICY "Paid agency or admin read playbook" ON public.objection_playbook
  FOR SELECT TO authenticated USING (public.is_platform_admin() OR public.is_paid_agency());
CREATE POLICY "Admin read hermes settings" ON public.hermes_settings
  FOR SELECT TO authenticated USING (public.is_platform_admin());

CREATE OR REPLACE FUNCTION public.protect_agency_billing_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_platform_admin() THEN
    RETURN NEW;
  END IF;
  IF NEW.paid IS DISTINCT FROM OLD.paid
     OR NEW.plan IS DISTINCT FROM OLD.plan
     OR NEW.free_quota IS DISTINCT FROM OLD.free_quota
     OR NEW.calls_made IS DISTINCT FROM OLD.calls_made
     OR NEW.transfers IS DISTINCT FROM OLD.transfers
     OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Billing and usage fields can only be changed by payment confirmation or the platform admin';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER agency_billing_guard BEFORE UPDATE ON public.agency_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_agency_billing_fields();