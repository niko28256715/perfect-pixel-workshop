CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT (auth.uid() IS NULL OR _user_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'admin'))
     AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$function$;

CREATE OR REPLACE FUNCTION public.agency_has_transfer_funding(p_agency uuid)
 RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ DECLARE p public.agency_profiles; w jsonb; lines integer; rate numeric; BEGIN
IF auth.uid() IS NOT NULL AND p_agency IS DISTINCT FROM auth.uid() AND NOT public.has_role(auth.uid(),'admin') THEN RETURN false; END IF;
SELECT * INTO p FROM public.agency_profiles WHERE user_id=p_agency; IF NOT FOUND OR NOT p.paid THEN RETURN false; END IF; SELECT elem INTO w FROM public.app_settings s, LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.value)='array' THEN s.value ELSE '[]'::jsonb END) elem WHERE s.key='niko_wallets_v1' AND elem->>'agency_id'=p_agency::text LIMIT 1; SELECT greatest(10,coalesce((value->>'activeLines')::integer,10)) INTO lines FROM public.app_settings WHERE key='agency_ext:'||p_agency; rate := CASE WHEN coalesce(lines,10)>=1000 THEN 45 WHEN coalesce(lines,10)>=100 THEN 47.5 ELSE 50 END; IF w IS NULL THEN RETURN p.transfers < 10; END IF; RETURN coalesce((w->>'free_transfers_used')::integer,0) < coalesce((w->>'free_transfers_total')::integer,10) OR coalesce((w->>'cleared_balance')::numeric,0)>=rate; END $function$;

REVOKE EXECUTE ON FUNCTION public.is_phone_suppressed(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_phone_suppressed(text) TO service_role;

CREATE OR REPLACE FUNCTION public.record_dnc_entry(p_phone text, p_reason text, p_agency uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ DECLARE global_scope boolean; BEGIN
IF auth.uid() IS NOT NULL AND p_agency IS DISTINCT FROM auth.uid() AND NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
IF p_phone !~ '^\+[1-9][0-9]{7,14}$' OR length(p_reason) NOT BETWEEN 1 AND 240 THEN RAISE EXCEPTION 'Invalid suppression'; END IF;
global_scope := auth.uid() IS NULL OR public.has_role(auth.uid(),'admin');
INSERT INTO public.dnc_registry(phone_number,reason,agency_id) VALUES(p_phone,p_reason,p_agency) ON CONFLICT(phone_number) DO NOTHING;
UPDATE public.agency_leads SET status='dnc',updated_at=now()
 WHERE regexp_replace(phone,'[^0-9]','','g') IN (substring(p_phone from 2),right(p_phone,10))
   AND (global_scope OR agency_id = p_agency OR user_id = p_agency);
END $function$;

DROP POLICY IF EXISTS "Public insert into sip_waitlist" ON public.sip_needed_waitlist;
CREATE POLICY "Public insert into sip_waitlist" ON public.sip_needed_waitlist
 FOR INSERT TO anon, authenticated
 WITH CHECK (
   status = 'pending'
   AND length(agency_name) BETWEEN 1 AND 160
   AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND length(email) <= 254
   AND phone ~ '^\+?[0-9 ()-]{7,20}$'
   AND desired_lines BETWEEN 1 AND 100000
   AND coalesce(length(contact_name),0) <= 120
   AND coalesce(length(current_telephony_provider),0) <= 120
   AND coalesce(length(notes),0) <= 2000
 );