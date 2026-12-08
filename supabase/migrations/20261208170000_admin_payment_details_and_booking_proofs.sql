ALTER TABLE public.property_settings
  ADD COLUMN IF NOT EXISTS bank_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_account_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_account_number text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_branch text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_swift_code text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS mobile_money_provider text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS mobile_money_account_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS mobile_money_number text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS mobile_money_merchant_code text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS other_payment_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS other_payment_recipient text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS other_payment_details text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS other_payment_instructions text NOT NULL DEFAULT '';

ALTER TABLE public.booking_requests
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS payment_timing text,
  ADD COLUMN IF NOT EXISTS payment_amount numeric(12, 2),
  ADD COLUMN IF NOT EXISTS payment_proof_path text,
  ADD COLUMN IF NOT EXISTS payment_proof_upload_token uuid;

ALTER TABLE public.booking_requests
  DROP CONSTRAINT IF EXISTS booking_requests_payment_method_check,
  DROP CONSTRAINT IF EXISTS booking_requests_payment_timing_check,
  DROP CONSTRAINT IF EXISTS booking_requests_payment_amount_check,
  DROP CONSTRAINT IF EXISTS booking_requests_payment_choice_check;

ALTER TABLE public.booking_requests
  ADD CONSTRAINT booking_requests_payment_method_check
    CHECK (payment_method IS NULL OR payment_method IN ('bank_transfer', 'mobile_money', 'other')),
  ADD CONSTRAINT booking_requests_payment_timing_check
    CHECK (payment_timing IS NULL OR payment_timing IN ('pay_now', 'after_confirmation')),
  ADD CONSTRAINT booking_requests_payment_amount_check
    CHECK (payment_amount IS NULL OR payment_amount >= 0),
  ADD CONSTRAINT booking_requests_payment_choice_check
    CHECK (
      payment_timing IS DISTINCT FROM 'pay_now'
      OR (payment_method IS NOT NULL AND payment_amount IS NOT NULL)
    );

CREATE UNIQUE INDEX IF NOT EXISTS booking_requests_payment_proof_upload_token_idx
  ON public.booking_requests (payment_proof_upload_token)
  WHERE payment_proof_upload_token IS NOT NULL;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'booking-payment-proofs',
  'booking-payment-proofs',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.can_upload_booking_payment_proof(p_booking_reference text, p_filename text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    p_booking_reference ~ '^DEMI-[0-9]{4}-[A-F0-9]{6}$'
    AND p_filename ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|heic|heif|pdf)$'
    AND EXISTS (
      SELECT 1
      FROM public.booking_requests b
      WHERE b.booking_reference = p_booking_reference
        AND b.payment_proof_upload_token::text = split_part(p_filename, '_', 1)
        AND b.status = 'pending'
        AND b.payment_timing = 'pay_now'
        AND b.payment_status = 'awaiting_payment'
        AND b.payment_proof_path IS NULL
    );
$$;

REVOKE ALL ON FUNCTION public.can_upload_booking_payment_proof(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_upload_booking_payment_proof(text, text)
  TO anon, authenticated;

DROP POLICY IF EXISTS "Guests upload booking payment proof" ON storage.objects;
CREATE POLICY "Guests upload booking payment proof"
  ON storage.objects
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    bucket_id = 'booking-payment-proofs'
    AND public.can_upload_booking_payment_proof(split_part(name, '/', 1), split_part(name, '/', 2))
    AND split_part(name, '/', 3) = ''
  );

DROP POLICY IF EXISTS "Admins view booking payment proof" ON storage.objects;
CREATE POLICY "Admins view booking payment proof"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'booking-payment-proofs'
    AND (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

CREATE OR REPLACE FUNCTION public.create_reservation_request_with_payment(
  p_apartment_slug text,
  p_check_in date,
  p_check_out date,
  p_adults integer,
  p_children integer,
  p_guest_first_name text,
  p_guest_last_name text,
  p_guest_email text,
  p_guest_phone text,
  p_guest_country text,
  p_policies_accepted boolean,
  p_accepted_house_rule_ids uuid[],
  p_accepted_house_rule_revisions integer[],
  p_special_requests text,
  p_estimated_arrival_time text,
  p_payment_method text,
  p_payment_timing text,
  p_acknowledged_amount numeric
)
RETURNS TABLE (
  request_reference text,
  apartment_name text,
  check_in date,
  check_out date,
  guests integer,
  estimated_total numeric,
  currency text,
  payment_upload_token uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reference text;
  v_apartment_name text;
  v_check_in date;
  v_check_out date;
  v_guests integer;
  v_estimated_total numeric;
  v_currency text;
  v_payment_details_configured boolean;
  v_upload_token uuid;
BEGIN
  IF p_payment_method IS NULL
    OR p_payment_method NOT IN ('bank_transfer', 'mobile_money', 'other')
    OR p_payment_timing IS NULL
    OR p_payment_timing NOT IN ('pay_now', 'after_confirmation') THEN
    RAISE EXCEPTION 'Choose a valid payment method and timing.' USING ERRCODE = '22023';
  END IF;

  SELECT
    CASE p_payment_method
      WHEN 'bank_transfer' THEN
        nullif(btrim(bank_account_name), '') IS NOT NULL
        AND nullif(btrim(bank_account_number), '') IS NOT NULL
      WHEN 'mobile_money' THEN
        nullif(btrim(mobile_money_account_name), '') IS NOT NULL
        AND nullif(btrim(mobile_money_number), '') IS NOT NULL
      WHEN 'other' THEN
        nullif(btrim(other_payment_name), '') IS NOT NULL
        AND (
          nullif(btrim(other_payment_details), '') IS NOT NULL
          OR nullif(btrim(other_payment_instructions), '') IS NOT NULL
        )
    END
  INTO v_payment_details_configured
  FROM public.property_settings
  WHERE id = 1;

  IF p_payment_timing = 'pay_now' AND NOT COALESCE(v_payment_details_configured, false) THEN
    RAISE EXCEPTION 'The selected payment method does not have verified payment instructions yet.' USING ERRCODE = '22023';
  END IF;
  IF p_payment_method IN ('bank_transfer', 'mobile_money')
    AND NOT COALESCE(v_payment_details_configured, false) THEN
    RAISE EXCEPTION 'The selected payment method has not been configured by the property.' USING ERRCODE = '22023';
  END IF;

  IF p_payment_timing = 'pay_now' AND p_acknowledged_amount IS NULL THEN
    RAISE EXCEPTION 'Review and confirm the full estimated amount before paying.' USING ERRCODE = '22023';
  END IF;
  IF p_payment_timing = 'after_confirmation' AND p_acknowledged_amount IS NOT NULL THEN
    RAISE EXCEPTION 'Do not submit an amount when payment is planned after confirmation.' USING ERRCODE = '22023';
  END IF;

  SELECT
    r.request_reference,
    r.apartment_name,
    r.check_in,
    r.check_out,
    r.guests,
    r.estimated_total,
    r.currency
  INTO
    v_reference,
    v_apartment_name,
    v_check_in,
    v_check_out,
    v_guests,
    v_estimated_total,
    v_currency
  FROM public.create_reservation_request(
    p_apartment_slug,
    p_check_in,
    p_check_out,
    p_adults,
    p_children,
    p_guest_first_name,
    p_guest_last_name,
    p_guest_email,
    p_guest_phone,
    p_guest_country,
    p_policies_accepted,
    p_accepted_house_rule_ids,
    p_accepted_house_rule_revisions,
    p_special_requests,
    p_estimated_arrival_time
  ) r;

  IF p_payment_timing = 'pay_now' AND (
    v_estimated_total IS NULL
    OR round(p_acknowledged_amount, 2) IS DISTINCT FROM v_estimated_total
  ) THEN
    RAISE EXCEPTION 'The estimated total changed. Review the updated amount before sending your request.' USING ERRCODE = '22023';
  END IF;

  IF p_payment_timing = 'pay_now' THEN
    v_upload_token := gen_random_uuid();
  END IF;

  UPDATE public.booking_requests
  SET payment_method = p_payment_method,
      payment_timing = p_payment_timing,
      payment_amount = CASE WHEN p_payment_timing = 'pay_now' THEN v_estimated_total ELSE NULL END,
      payment_proof_upload_token = v_upload_token,
      payment_status = CASE WHEN p_payment_timing = 'pay_now' THEN 'awaiting_payment' ELSE 'not_initiated' END
  WHERE booking_reference = v_reference;

  RETURN QUERY SELECT v_reference, v_apartment_name, v_check_in, v_check_out, v_guests, v_estimated_total, v_currency, v_upload_token;
END;
$$;

REVOKE ALL ON FUNCTION public.create_reservation_request_with_payment(
  text, date, date, integer, integer, text, text, text, text, text, boolean,
  uuid[], integer[], text, text, text, text, numeric
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_reservation_request_with_payment(
  text, date, date, integer, integer, text, text, text, text, text, boolean,
  uuid[], integer[], text, text, text, text, numeric
) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.attach_reservation_payment_proof(
  p_booking_reference text,
  p_guest_email text,
  p_upload_token text,
  p_storage_path text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_booking_reference IS NULL
    OR p_booking_reference !~ '^DEMI-[0-9]{4}-[A-F0-9]{6}$'
    OR p_guest_email IS NULL
    OR p_upload_token IS NULL
    OR p_upload_token !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR p_storage_path IS NULL
    OR split_part(p_storage_path, '/', 1) IS DISTINCT FROM p_booking_reference
    OR split_part(p_storage_path, '/', 2) !~ ('^' || p_upload_token || '_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|heic|heif|pdf)$')
    OR split_part(p_storage_path, '/', 3) <> '' THEN
    RAISE EXCEPTION 'The payment proof reference or file path is invalid.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM storage.objects o
    WHERE o.bucket_id = 'booking-payment-proofs'
      AND o.name = p_storage_path
  ) THEN
    RAISE EXCEPTION 'The payment proof could not be found in secure storage.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.booking_requests
  SET payment_proof_path = p_storage_path,
      payment_status = 'processing'
  WHERE booking_reference = p_booking_reference
    AND lower(guest_email) = lower(btrim(p_guest_email))
    AND payment_proof_upload_token::text = p_upload_token
    AND status = 'pending'
    AND payment_timing = 'pay_now'
    AND payment_status IN ('awaiting_payment', 'processing')
    AND (payment_proof_path IS NULL OR payment_proof_path = p_storage_path);

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'The payment proof does not match an active request for this email.' USING ERRCODE = '22023';
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.attach_reservation_payment_proof(text, text, text, text)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.attach_reservation_payment_proof(text, text, text, text)
  TO anon, authenticated;
