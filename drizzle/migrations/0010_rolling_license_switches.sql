ALTER TABLE public.licenses ADD COLUMN daily_switch_limit integer DEFAULT 2 CHECK (daily_switch_limit IS NULL OR daily_switch_limit >= 0);
CREATE TABLE public.license_switch_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 license_id uuid NOT NULL REFERENCES public.licenses(id) ON DELETE CASCADE,
 license_key text NOT NULL,
 switched_at timestamptz NOT NULL DEFAULT now(),
 account_email text,
 device_id text
);
COMMENT ON COLUMN public.license_switch_logs.license_key IS 'SHA-256 of normalized license key, never plaintext; retained column name for integration compatibility.';
COMMENT ON COLUMN public.license_switch_logs.device_id IS 'SHA-256 of trimmed case-preserving device identifier.';
GRANT SELECT ON public.license_switch_logs TO authenticated;
GRANT ALL ON public.license_switch_logs TO service_role;
ALTER TABLE public.license_switch_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Administrators read switch history" ON public.license_switch_logs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE INDEX license_switch_logs_key_time ON public.license_switch_logs(license_key, switched_at DESC);
CREATE INDEX license_switch_logs_license_time ON public.license_switch_logs(license_id, switched_at DESC);
CREATE INDEX license_switch_logs_time ON public.license_switch_logs(switched_at);

CREATE FUNCTION public.license_switch_quota(_license_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _limit integer; _count integer; _next timestamptz; _remaining integer;
BEGIN
 SELECT daily_switch_limit INTO _limit FROM public.licenses WHERE id = _license_id;
 SELECT count(*) INTO _count FROM public.license_switch_logs WHERE license_id = _license_id AND switched_at > now() - interval '1445 minutes';
 _remaining := CASE WHEN _limit IS NULL THEN NULL ELSE greatest(0, _limit - _count) END;
 IF _remaining = 0 THEN
  -- When an administrator lowers the limit below current usage, enough entries must expire to actually reopen a slot.
  SELECT switched_at + interval '1445 minutes' INTO _next FROM public.license_switch_logs
  WHERE license_id = _license_id AND switched_at > now() - interval '1445 minutes'
  ORDER BY switched_at, id OFFSET greatest(0, _count - _limit) LIMIT 1;
 END IF;
 RETURN jsonb_build_object('daily_switch_limit', _limit, 'switches_used_in_window', _count, 'switches_remaining', _remaining,
 'next_switch_available_at', _next, 'resets_in_seconds', CASE WHEN _next IS NULL THEN 0 ELSE greatest(0, ceil(extract(epoch FROM (_next - now())))::integer) END);
END; $$;
REVOKE ALL ON FUNCTION public.license_switch_quota(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.license_switch_quota(uuid) TO service_role;

CREATE FUNCTION public.worker_license_switch(_operation text, _key_hash text, _device_hash text, _bucket_key text, _account_email text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid; _validation jsonb; _quota jsonb; _log uuid;
BEGIN
 IF _operation NOT IN ('verify', 'consume', 'rollback') THEN RAISE EXCEPTION 'Invalid operation'; END IF;
 SELECT l.id INTO _id FROM public.licenses l JOIN public.products p ON p.id = l.product_id
 WHERE l.key_hash = _key_hash AND p.identifier = 'browser-extension-core' AND l.archived_at IS NULL FOR UPDATE OF l;
 _validation := public.public_license_operation('check', _key_hash, 'browser-extension-core', _device_hash, _bucket_key);
 IF NOT coalesce((_validation->>'valid')::boolean, false) THEN
  RETURN _validation || jsonb_build_object('ok', false, 'allowed', false, 'error', 'invalid_or_expired_license');
 END IF;
 _quota := public.license_switch_quota(_id);
 IF _operation = 'verify' THEN RETURN _validation || _quota; END IF;
 IF _operation = 'rollback' THEN
  SELECT id INTO _log FROM public.license_switch_logs WHERE license_id = _id AND switched_at > now() - interval '5 minutes'
   AND account_email IS NOT DISTINCT FROM nullif(lower(trim(_account_email)), '')
   AND (_device_hash IS NULL OR device_id = _device_hash) ORDER BY switched_at DESC, id DESC LIMIT 1;
  IF _log IS NOT NULL THEN DELETE FROM public.license_switch_logs WHERE id = _log; END IF;
  RETURN jsonb_build_object('ok', true, 'refunded', _log IS NOT NULL) || public.license_switch_quota(_id);
 END IF;
 IF (_quota->>'switches_remaining')::integer = 0 THEN
  RETURN jsonb_build_object('ok', false, 'allowed', false, 'error', 'daily_switch_limit_reached', 'message', 'Daily switch limit reached. Each switch recharges after 24 hours and 5 minutes.') || _quota;
 END IF;
 INSERT INTO public.license_switch_logs(license_id, license_key, device_id, account_email)
 VALUES(_id, _key_hash, _device_hash, nullif(lower(trim(_account_email)), '')) RETURNING id INTO _log;
 RETURN jsonb_build_object('ok', true, 'allowed', true, 'switch_id', _log) || public.license_switch_quota(_id);
END; $$;
REVOKE ALL ON FUNCTION public.worker_license_switch(text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.worker_license_switch(text,text,text,text,text) TO service_role;

CREATE FUNCTION public.reset_license_switches(_license_id uuid, _administrator_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _count integer;
BEGIN
 PERFORM id FROM public.licenses WHERE id = _license_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'License not found'; END IF;
 DELETE FROM public.license_switch_logs WHERE license_id = _license_id AND switched_at > now() - interval '1445 minutes';
 GET DIAGNOSTICS _count = ROW_COUNT;
 INSERT INTO public.audit_logs(administrator_id, action, license_id, after_data)
 VALUES(_administrator_id, 'customer_updated', _license_id, jsonb_build_object('action', 'switch_cooldown_reset', 'cleared_logs_count', _count));
 RETURN jsonb_build_object('ok', true, 'cleared_logs_count', _count);
END; $$;
REVOKE ALL ON FUNCTION public.reset_license_switches(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_license_switches(uuid,uuid) TO service_role;

CREATE FUNCTION public.admin_reset_license_switches(_license_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
 RETURN public.reset_license_switches(_license_id, auth.uid());
END; $$;
REVOKE ALL ON FUNCTION public.admin_reset_license_switches(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reset_license_switches(uuid) TO authenticated;

CREATE FUNCTION public.admin_switch_usage() RETURNS TABLE(license_id uuid, switches_used_in_window bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
 RETURN QUERY SELECT s.license_id, count(*) FROM public.license_switch_logs s WHERE s.switched_at > now() - interval '1445 minutes' GROUP BY s.license_id;
END; $$;
REVOKE ALL ON FUNCTION public.admin_switch_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_switch_usage() TO authenticated;

CREATE FUNCTION public.admin_set_switch_limit(_license_id uuid, _limit integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _before integer;
BEGIN
 IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
 IF _limit < 0 THEN RAISE EXCEPTION 'Switch limit cannot be negative'; END IF;
 SELECT daily_switch_limit INTO _before FROM public.licenses WHERE id = _license_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'License not found'; END IF;
 UPDATE public.licenses SET daily_switch_limit = _limit, updated_at = now() WHERE id = _license_id;
 INSERT INTO public.audit_logs(administrator_id, action, license_id, before_data, after_data)
 VALUES(auth.uid(), 'customer_updated', _license_id, jsonb_build_object('daily_switch_limit', _before), jsonb_build_object('daily_switch_limit', _limit));
END; $$;
REVOKE ALL ON FUNCTION public.admin_set_switch_limit(uuid,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_switch_limit(uuid,integer) TO authenticated;

CREATE FUNCTION public.admin_create_license_with_switches(_product_identifier text, _customer_name text, _phone text, _email text, _handle text, _customer_notes text, _key_hash text, _key_ciphertext text, _key_preview text, _license_type public.license_type, _duration_seconds bigint, _amount_paid numeric, _payment_reference text, _license_notes text, _device_limit integer, _daily_switch_limit integer DEFAULT 2) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid;
BEGIN
 _id := public.admin_create_license(_product_identifier, _customer_name, _phone, _email, _handle, _customer_notes, _key_hash, _key_ciphertext, _key_preview, _license_type, _duration_seconds, _amount_paid, _payment_reference, _license_notes, _device_limit);
 PERFORM public.admin_set_switch_limit(_id, _daily_switch_limit);
 RETURN _id;
END; $$;
REVOKE ALL ON FUNCTION public.admin_create_license_with_switches(text,text,text,text,text,text,text,text,text,public.license_type,bigint,numeric,text,text,integer,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_license_with_switches(text,text,text,text,text,text,text,text,text,public.license_type,bigint,numeric,text,text,integer,integer) TO authenticated;

CREATE FUNCTION public.admin_update_customer_with_switches(_license_id uuid, _name text, _phone text, _email text, _handle text, _notes text, _amount_paid numeric, _payment_reference text, _license_notes text, _daily_switch_limit integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 PERFORM public.admin_update_customer(_license_id, _name, _phone, _email, _handle, _notes, _amount_paid, _payment_reference, _license_notes);
 PERFORM public.admin_set_switch_limit(_license_id, _daily_switch_limit);
END; $$;
REVOKE ALL ON FUNCTION public.admin_update_customer_with_switches(uuid,text,text,text,text,text,numeric,text,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_customer_with_switches(uuid,text,text,text,text,text,numeric,text,text,integer) TO authenticated;

CREATE FUNCTION public.machine_license_info(_key_hash text, _reset boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _license public.licenses%ROWTYPE; _logs jsonb; _customer jsonb;
BEGIN
 SELECT l.* INTO _license FROM public.licenses l JOIN public.products p ON p.id = l.product_id WHERE l.key_hash = _key_hash AND p.identifier = 'browser-extension-core' FOR UPDATE OF l;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'license_not_found'); END IF;
 IF _reset THEN RETURN public.reset_license_switches(_license.id); END IF;
 SELECT to_jsonb(c) INTO _customer FROM public.customers c WHERE c.id = _license.customer_id;
 SELECT coalesce(jsonb_agg(t), '[]'::jsonb) INTO _logs FROM (SELECT id, switched_at, account_email, device_id FROM public.license_switch_logs WHERE license_id = _license.id ORDER BY switched_at DESC, id DESC LIMIT 20) t;
 RETURN jsonb_build_object('ok', true, 'license', to_jsonb(_license) - 'key_hash' - 'key_ciphertext', 'customer', _customer, 'switch_logs', _logs) || public.license_switch_quota(_license.id);
END; $$;
REVOKE ALL ON FUNCTION public.machine_license_info(text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.machine_license_info(text,boolean) TO service_role;

CREATE FUNCTION public.machine_create_license(_customer_name text, _plan public.license_type, _duration_seconds bigint, _daily_switch_limit integer, _key_hash text, _key_ciphertext text, _key_preview text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _customer uuid; _license uuid; _product uuid;
BEGIN
 IF char_length(trim(_customer_name)) NOT BETWEEN 1 AND 160 OR _duration_seconds <= 0 OR _daily_switch_limit < 0 THEN RAISE EXCEPTION 'Invalid license input'; END IF;
 SELECT id INTO _product FROM public.products WHERE identifier = 'browser-extension-core';
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown product'; END IF;
 INSERT INTO public.customers(name) VALUES(trim(_customer_name)) RETURNING id INTO _customer;
 INSERT INTO public.licenses(product_id,customer_id,key_hash,key_ciphertext,key_preview,license_type,duration_seconds,daily_switch_limit,device_limit)
 VALUES(_product,_customer,_key_hash,_key_ciphertext,_key_preview,_plan,_duration_seconds,_daily_switch_limit,1) RETURNING id INTO _license;
 INSERT INTO public.audit_logs(action,license_id,after_data) VALUES('license_created',_license,jsonb_build_object('source','machine_admin','daily_switch_limit',_daily_switch_limit,'duration_seconds',_duration_seconds));
 RETURN _license;
END; $$;
REVOKE ALL ON FUNCTION public.machine_create_license(text,public.license_type,bigint,integer,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.machine_create_license(text,public.license_type,bigint,integer,text,text,text) TO service_role;