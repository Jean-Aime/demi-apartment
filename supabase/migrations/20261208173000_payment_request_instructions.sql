ALTER TABLE public.booking_requests
  ADD COLUMN IF NOT EXISTS payment_instruction_message text,
  ADD COLUMN IF NOT EXISTS payment_proof_method text,
  ADD COLUMN IF NOT EXISTS payment_proof_contact text;

ALTER TABLE public.booking_requests
  DROP CONSTRAINT IF EXISTS booking_requests_payment_proof_method_check,
  DROP CONSTRAINT IF EXISTS booking_requests_payment_instruction_message_check,
  DROP CONSTRAINT IF EXISTS booking_requests_payment_proof_contact_check;

ALTER TABLE public.booking_requests
  ADD CONSTRAINT booking_requests_payment_proof_method_check
    CHECK (payment_proof_method IS NULL OR payment_proof_method IN ('system_upload', 'whatsapp', 'email')),
  ADD CONSTRAINT booking_requests_payment_instruction_message_check
    CHECK (payment_instruction_message IS NULL OR char_length(payment_instruction_message) <= 2000),
  ADD CONSTRAINT booking_requests_payment_proof_contact_check
    CHECK (
      (payment_proof_contact IS NULL OR char_length(payment_proof_contact) <= 254)
      AND (
        payment_proof_method IS NULL
        OR payment_proof_method = 'system_upload'
        OR nullif(btrim(payment_proof_contact), '') IS NOT NULL
      )
    );

GRANT UPDATE (
  status,
  payment_status,
  payment_amount,
  currency,
  payment_verified_at,
  payment_instruction_message,
  payment_proof_method,
  payment_proof_contact
) ON TABLE public.booking_requests TO authenticated;

CREATE OR REPLACE FUNCTION public.prepare_booking_payment_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF pg_trigger_depth() = 1 THEN
      UPDATE public.booking_requests
      SET status = 'expired',
          payment_status = CASE
            WHEN payment_status IN ('paid', 'paid_unassigned') THEN payment_status
            WHEN payment_proof_path IS NOT NULL THEN 'processing'
            ELSE 'expired'
          END,
          hold_expires_at = NULL
      WHERE status = 'awaiting_payment'
        AND hold_expires_at <= now();
    END IF;
    RETURN NEW;
  END IF;

  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'awaiting_payment' AND OLD.status IS DISTINCT FROM NEW.status THEN
    NEW.hold_expires_at := now() + interval '24 hours';
    IF NEW.payment_status IN ('not_required', 'not_initiated') THEN
      NEW.payment_status := 'awaiting_payment';
    END IF;
    IF NEW.payment_timing IS NULL THEN
      NEW.payment_timing := 'after_confirmation';
    END IF;
    IF NEW.payment_proof_method = 'system_upload' AND NEW.payment_proof_path IS NULL THEN
      NEW.payment_proof_upload_token := gen_random_uuid();
    ELSE
      NEW.payment_proof_upload_token := NULL;
    END IF;
  ELSIF NEW.status = 'awaiting_payment'
    AND NEW.payment_status = 'awaiting_payment'
    AND NEW.payment_proof_method = 'system_upload'
    AND NEW.payment_proof_path IS NULL
    AND NEW.payment_proof_upload_token IS NULL THEN
    NEW.payment_proof_upload_token := gen_random_uuid();
  END IF;

  IF OLD.status = 'awaiting_payment' AND NEW.status IS DISTINCT FROM 'awaiting_payment' THEN
    NEW.hold_expires_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS booking_requests_prepare_payment_request ON public.booking_requests;
CREATE TRIGGER booking_requests_prepare_payment_request
  BEFORE INSERT OR UPDATE ON public.booking_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.prepare_booking_payment_request();

CREATE OR REPLACE FUNCTION public.admin_expire_booking_holds()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_expired_count integer;
BEGIN
  IF (auth.jwt() -> 'app_metadata' ->> 'role') IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.booking_requests
  SET status = 'expired',
      payment_status = CASE
        WHEN payment_status IN ('paid', 'paid_unassigned') THEN payment_status
        WHEN payment_proof_path IS NOT NULL THEN 'processing'
        ELSE 'expired'
      END,
      hold_expires_at = NULL
  WHERE status = 'awaiting_payment'
    AND hold_expires_at <= now();

  GET DIAGNOSTICS v_expired_count = ROW_COUNT;
  RETURN v_expired_count;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_expire_booking_holds() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_expire_booking_holds() TO authenticated;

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
        AND b.payment_status = 'awaiting_payment'
        AND b.payment_proof_path IS NULL
        AND (
          (b.status = 'pending' AND b.payment_timing = 'pay_now')
          OR (b.status = 'awaiting_payment' AND b.payment_proof_method = 'system_upload')
        )
    );
$$;

REVOKE ALL ON FUNCTION public.can_upload_booking_payment_proof(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_upload_booking_payment_proof(text, text)
  TO anon, authenticated;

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
    AND (
      (payment_status = 'awaiting_payment' AND payment_proof_path IS NULL)
      OR (payment_status = 'processing' AND payment_proof_path = p_storage_path)
    )
    AND (
      (status = 'pending' AND payment_timing = 'pay_now')
      OR (status = 'awaiting_payment' AND payment_proof_method = 'system_upload')
    );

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

DROP FUNCTION IF EXISTS public.get_booking_request_status(text, text);
CREATE FUNCTION public.get_booking_request_status(
  p_booking_reference text,
  p_guest_email text
)
RETURNS TABLE (
  booking_reference text,
  apartment_name text,
  check_in date,
  check_out date,
  guests integer,
  status text,
  payment_status text,
  payment_method text,
  payment_timing text,
  payment_amount numeric,
  currency text,
  payment_instruction_message text,
  payment_proof_method text,
  payment_proof_contact text,
  payment_proof_upload_token uuid,
  hold_expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_booking_reference IS NULL
    OR char_length(btrim(p_booking_reference)) NOT BETWEEN 1 AND 40
    OR p_guest_email IS NULL
    OR char_length(btrim(p_guest_email)) NOT BETWEEN 3 AND 254
    OR btrim(p_guest_email) !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RETURN;
  END IF;

  UPDATE public.booking_requests
  SET status = 'expired',
      payment_status = CASE
        WHEN payment_status IN ('paid', 'paid_unassigned') THEN payment_status
        WHEN payment_proof_path IS NOT NULL THEN 'processing'
        ELSE 'expired'
      END,
      hold_expires_at = NULL
  WHERE booking_reference = upper(btrim(p_booking_reference))
    AND guest_email = lower(btrim(p_guest_email))
    AND status = 'awaiting_payment'
    AND hold_expires_at <= now();

  RETURN QUERY
  SELECT
    b.booking_reference,
    a.name,
    b.check_in,
    b.check_out,
    b.guests,
    b.status,
    b.payment_status,
    b.payment_method,
    b.payment_timing,
    b.payment_amount,
    b.currency,
    b.payment_instruction_message,
    CASE
      WHEN b.status = 'pending' AND b.payment_timing = 'pay_now' THEN 'system_upload'
      ELSE b.payment_proof_method
    END,
    b.payment_proof_contact,
    CASE
      WHEN b.payment_status = 'awaiting_payment'
        AND b.payment_proof_path IS NULL
        AND (
          (b.status = 'pending' AND b.payment_timing = 'pay_now')
          OR (b.status = 'awaiting_payment' AND b.payment_proof_method = 'system_upload')
        )
      THEN b.payment_proof_upload_token
      ELSE NULL
    END,
    b.hold_expires_at
  FROM public.booking_requests AS b
  JOIN public.property_apartments AS a ON a.slug = b.apartment_slug
  WHERE b.booking_reference = upper(btrim(p_booking_reference))
    AND b.guest_email = lower(btrim(p_guest_email))
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.get_booking_request_status(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_booking_request_status(text, text)
  TO anon, authenticated;
