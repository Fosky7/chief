-- Fix the credit_donation helper added by 20261216000000_paystack_donations.sql:
-- the bills table stores its total in `raised_amount` (and the legacy mirror
-- `amount_raised`), not `raised`, so the original body would fail at runtime.
-- This version credits atomically (row lock + conditional flip) and returns the
-- bill's new totals so the edge functions never need to re-sum donations.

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
  v_bill_id uuid;
  v_raised bigint;
  v_goal bigint;
BEGIN
  IF p_reference IS NULL OR p_reference = '' THEN
    RETURN jsonb_build_object('status', 'failed', 'credited', false, 'message', 'missing reference');
  END IF;

  v_major := GREATEST(0, round(COALESCE(p_amount_minor, 0) / 100.0));

  -- Lock the pending row if this reference is already known.
  SELECT * INTO v_existing
    FROM public.donations
   WHERE paystack_reference = p_reference
   FOR UPDATE;

  IF FOUND THEN
    v_bill_id := v_existing.bill_id;

    -- Already credited (refresh, replay, duplicate webhook): never credit twice.
    IF v_existing.verified THEN
      SELECT COALESCE(raised_amount, 0), COALESCE(goal_amount, 0)
        INTO v_raised, v_goal
        FROM public.bills WHERE id = v_bill_id;
      RETURN jsonb_build_object(
        'status', 'verified',
        'credited', false,
        'reference', p_reference,
        'bill_id', v_bill_id,
        'raised_amount', COALESCE(v_raised, 0),
        'goal_amount', COALESCE(v_goal, 0),
        'message', 'already credited'
      );
    END IF;

    UPDATE public.donations
       SET verified = true,
           status = 'success',
           payment_status = 'verified',
           verified_at = now(),
           amount_minor = p_amount_minor,
           currency = p_currency,
           amount = GREATEST(v_major, 1),
           updated_at = now()
     WHERE id = v_existing.id;

    UPDATE public.bills
       SET raised_amount = COALESCE(raised_amount, 0) + GREATEST(v_major, 1),
           amount_raised = COALESCE(amount_raised, 0) + GREATEST(v_major, 1)
     WHERE id = v_bill_id;

    SELECT COALESCE(raised_amount, 0), COALESCE(goal_amount, 0)
      INTO v_raised, v_goal
      FROM public.bills WHERE id = v_bill_id;

    RETURN jsonb_build_object(
      'status', 'verified',
      'credited', true,
      'reference', p_reference,
      'bill_id', v_bill_id,
      'raised_amount', COALESCE(v_raised, 0),
      'goal_amount', COALESCE(v_goal, 0),
      'message', 'credited'
    );
  END IF;

  -- Unknown reference (webhook arrived before any client verification): record
  -- a fresh verified donation, guarded by the unique reference index.
  INSERT INTO public.donations
    (bill_id, donor_id, amount, amount_minor, currency, paystack_reference,
     status, payment_status, verified, verified_at)
  VALUES
    (p_bill_id, p_donor_id, GREATEST(v_major, 1), p_amount_minor, p_currency, p_reference,
     'success', 'verified', true, now())
  ON CONFLICT (paystack_reference) WHERE paystack_reference IS NOT NULL DO NOTHING
  RETURNING id INTO v_donation_id;

  IF v_donation_id IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'verified',
      'credited', false,
      'reference', p_reference,
      'bill_id', p_bill_id,
      'message', 'already credited'
    );
  END IF;

  UPDATE public.bills
     SET raised_amount = COALESCE(raised_amount, 0) + GREATEST(v_major, 1),
         amount_raised = COALESCE(amount_raised, 0) + GREATEST(v_major, 1)
   WHERE id = p_bill_id;

  SELECT COALESCE(raised_amount, 0), COALESCE(goal_amount, 0)
    INTO v_raised, v_goal
    FROM public.bills WHERE id = p_bill_id;

  RETURN jsonb_build_object(
    'status', 'verified',
    'credited', true,
    'reference', p_reference,
    'bill_id', p_bill_id,
    'raised_amount', COALESCE(v_raised, 0),
    'goal_amount', COALESCE(v_goal, 0),
    'message', 'credited'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.credit_donation(text, uuid, bigint, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.credit_donation(text, uuid, bigint, text, uuid) TO service_role;
