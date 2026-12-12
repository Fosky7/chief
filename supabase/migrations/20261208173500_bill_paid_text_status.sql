-- Chief's review action writes "paid". The live status column is text, not an enum.
-- Preserve every existing status, record, permission and review trigger.
do $fix$
declare
  status_column smallint;
  status_constraint text;
  current_definition text;
  constraint_count integer;
begin
  select attnum into strict status_column from pg_attribute
    where attrelid = 'public.bills'::regclass and attname = 'status' and not attisdropped;
  select count(*) into constraint_count from pg_constraint
    where conrelid = 'public.bills'::regclass and contype = 'c' and conkey = array[status_column];
  if constraint_count <> 1 then
    raise exception 'Expected one status-only check; inspect the live schema before changing it';
  end if;
  select conname, pg_get_constraintdef(oid) into strict status_constraint, current_definition
    from pg_constraint where conrelid = 'public.bills'::regclass and contype = 'c' and conkey = array[status_column];
  if current_definition = $$CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'funded'::text, 'paid'::text])))$$ then
    return;
  end if;
  if current_definition <> $$CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'funded'::text])))$$ then
    raise exception 'Status check changed; do not replace an unfamiliar rule';
  end if;
  execute format('alter table public.bills drop constraint %I, add constraint %I check (status in (''pending'', ''approved'', ''rejected'', ''funded'', ''paid''))', status_constraint, status_constraint);
end;
$fix$;
