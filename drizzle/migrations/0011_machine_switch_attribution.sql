CREATE OR REPLACE FUNCTION public.machine_create_license(_customer_name text, _plan public.license_type, _duration_seconds bigint, _daily_switch_limit integer, _key_hash text, _key_ciphertext text, _key_preview text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _customer uuid; _license uuid; _product uuid; _creator uuid;
BEGIN
 IF char_length(trim(_customer_name)) NOT BETWEEN 1 AND 160 OR _duration_seconds <= 0 OR _daily_switch_limit < 0 THEN RAISE EXCEPTION 'Invalid license input'; END IF;
 SELECT user_id INTO _creator FROM public.user_roles WHERE role = 'admin' ORDER BY created_at, id LIMIT 1;
 IF _creator IS NULL THEN RAISE EXCEPTION 'An administrator must be established first'; END IF;
 SELECT id INTO _product FROM public.products WHERE identifier = 'browser-extension-core';
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown product'; END IF;
 INSERT INTO public.customers(name) VALUES(trim(_customer_name)) RETURNING id INTO _customer;
 INSERT INTO public.licenses(product_id,customer_id,key_hash,key_ciphertext,key_preview,license_type,duration_seconds,daily_switch_limit,device_limit,created_by)
 VALUES(_product,_customer,_key_hash,_key_ciphertext,_key_preview,_plan,_duration_seconds,_daily_switch_limit,1,_creator) RETURNING id INTO _license;
 INSERT INTO public.audit_logs(administrator_id,action,license_id,after_data) VALUES(_creator,'license_created',_license,jsonb_build_object('source','machine_admin','daily_switch_limit',_daily_switch_limit,'duration_seconds',_duration_seconds));
 RETURN _license;
END; $$;

CREATE FUNCTION public.worker_rollback_switch(_key_hash text, _account_email text, _bucket_key text, _device_hash text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid; _device text;
BEGIN
 SELECT l.id INTO _id FROM public.licenses l JOIN public.products p ON p.id = l.product_id
 WHERE l.key_hash = _key_hash AND p.identifier = 'browser-extension-core' AND l.archived_at IS NULL FOR UPDATE OF l;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'refunded', false, 'error', 'invalid_or_expired_license'); END IF;
 SELECT device_id INTO _device FROM public.license_switch_logs WHERE license_id = _id AND switched_at > now() - interval '5 minutes'
 AND account_email IS NOT DISTINCT FROM nullif(lower(trim(_account_email)), '') AND (_device_hash IS NULL OR device_id = _device_hash)
 ORDER BY switched_at DESC, id DESC LIMIT 1;
 IF _device IS NULL THEN RETURN jsonb_build_object('ok', true, 'refunded', false) || public.license_switch_quota(_id); END IF;
 RETURN public.worker_license_switch('rollback', _key_hash, _device, _bucket_key, _account_email);
END; $$;
REVOKE ALL ON FUNCTION public.worker_rollback_switch(text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.worker_rollback_switch(text,text,text,text) TO service_role;