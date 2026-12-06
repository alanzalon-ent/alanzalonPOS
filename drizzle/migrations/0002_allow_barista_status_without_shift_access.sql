CREATE OR REPLACE FUNCTION public.guard_pos_tenant_links() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.business_id IS DISTINCT FROM OLD.business_id THEN
    RAISE EXCEPTION 'Business cannot be changed';
  END IF;
  IF TG_OP = 'INSERT' OR NEW.shift_id IS DISTINCT FROM OLD.shift_id THEN
    IF NEW.shift_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.shifts WHERE id = NEW.shift_id AND business_id = NEW.business_id
    ) THEN RAISE EXCEPTION 'Shift must belong to the same business'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_pos_tenant_links() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_pos_tenant_links() TO service_role;