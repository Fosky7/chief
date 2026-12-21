-- Paystack donations: idempotent donation records keyed on the Paystack reference.
-- Bills are credited only after server-side verification (return-URL verify or webhook).

-- 1. Give donation rows the Paystack fields. `amount` (whole naira) stays for existing screens.
ALTER TABLE public.donations
  ADD COLUMN IF NOT EXISTS amount_minor bigint,
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'NGN',
  ADD COLUMN IF NOT EXISTS paystack_reference text,
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS donor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 2. Fill amount_minor for any legacy rows so it is never null going forward.
UPDATE public.donations
   SET amount_minor = round(amount * 100)
 WHERE amount_minor IS NULL AND amount IS NOT NULL;

ALTER TABLE public.donations
  ALTER COLUMN amount_minor SET DEFAULT 0;

-- 3. Constrain payment_status to the known states.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'donations_payment_status_check'
  ) THEN
    ALTER TABLE public.donations
      ADD CONSTRAINT donations_payment_status_check
      CHECK (payment_status IN ('pending', 'verified', 'failed', 'cancelled'));
  END IF;
END $$;

-- 4. Idempotency: one donation row per Paystack reference.
CREATE UNIQUE INDEX IF NOT EXISTS donations_paystack_reference_key
  ON public.donations (paystack_reference)
  WHERE paystack_reference IS NOT NULL;

-- 5. Fast lookup by bill and verification state.
CREATE INDEX IF NOT EXISTS donations_bill_id_idx ON public.donations (bill_id);
CREATE INDEX IF NOT EXISTS donations_verified_idx ON public.donations (bill_id, verified);

-- 6. Keep updated_at fresh.
CREATE OR REPLACE FUNCTION public.touch_donations_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS donations_touch_updated_at ON public.donations;
CREATE TRIGGER donations_touch_updated_at
BEFORE UPDATE ON public.donations
FOR EACH ROW EXECUTE FUNCTION public.touch_donations_updated_at();

-- 7. Credit a bill exactly once per reference. Returns the credited amount in
--    whole naira, or 0 when the reference was already verified (duplicate).
CREATE OR REPLACE FUNCTION public.credit_donation(
  p_reference text,
  p_bill_id uuid,
  p_amount_minor bigint,
  p_currency text,
  p_donor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.donations%ROWTYPE;
  v_major bigint;
  v_donation_id uuid;
BEGIN
  IF p_reference IS NULL OR p_reference = '' THEN
    RETURN jsonb_build_object('status', 'failed', 'credited', false, 'message', 'missing reference');
  END IF;

  v_major := GREATEST(0, round(p_amount_minor / 100.0));

  -- Lock the existing row if the reference is already known.
  SELECT * INTO v_existing
    FROM public.donations
   WHERE paystack_reference = p_reference
   FOR UPDATE;

  IF FOUND THEN
    IF v_existing.verified THEN
      RETURN jsonb_build_object(
        'status', 'verified',
        'credited', false,
        'reference', p_reference,
        'bill_id', v_existing.bill_id,
        'message', 'already credited'
      );
    END IF;

    UPDATE public.donations
       SET verified = true,
           payment_status = 'verified',
           verified_at = now(),
           amount_minor = p_amount_minor,
           currency = p_currency,
           amount = v_major
     WHERE id = v_existing.id;

    UPDATE public.bills
       SET raised = COALESCE(raised, 0) + v_major
     WHERE id = v_existing.bill_id;

    RETURN jsonb_build_object(
      'status', 'verified',
      'credited', true,
      'reference', p_reference,
      'bill_id', v_existing.bill_id,
      'message', 'credited'
    );
  END IF;

  -- Fresh reference: insert the verified donation and credit the bill.
  INSERT INTO public.donations
    (bill_id, donor_id, amount, amount_minor, currency, paystack_reference, payment_status, verified, verified_at)
  VALUES
    (p_bill_id, p_donor_id, v_major, p_amount_minor, p_currency, p_reference, 'verified', true, now())
  ON CONFLICT (paystack_reference) WHERE paystack_reference IS NOT NULL DO NOTHING
  RETURNING id INTO v_donation_id;

  IF v_donation_id IS NULL THEN
    -- A concurrent call inserted the same reference first.
    RETURN jsonb_build_object(
      'status', 'verified',
      'credited', false,
      'reference', p_reference,
      'bill_id', p_bill_id,
      'message', 'already credited'
    );
  END IF;

  UPDATE public.bills
     SET raised = COALESCE(raised, 0) + v_major
   WHERE id = p_bill_id;

  RETURN jsonb_build_object(
    'status', 'verified',
    'credited', true,
    'reference', p_reference,
    'bill_id', p_bill_id,
    'message', 'credited'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.credit_donation(text, uuid, bigint, text, uuid) FROM PUBLIC;

-- Only the service role (edge functions) and the bill owner path need to call
-- credit_donation; donors themselves go through the edge functions.
GRANT EXECUTE ON FUNCTION public.credit_donation(text, uuid, bigint, text, uuid) TO service_role;

-- 8. Donations are written by the server; RLS keeps the existing read policies
--    and lets a donor read their own verified donations.
ALTER TABLE public.donations ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'donations'
       AND policyname = 'donors can read own donations'
  ) THEN
    CREATE POLICY "donors can read own donations"
      ON public.donations
      FOR SELECT
      USING (
        verified = true
        OR (donor_id IS NOT NULL AND donor_id = auth.uid())
      );
  END IF;
END $$;
