CREATE OR REPLACE FUNCTION public.guard_pos_tenant_links() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.business_id IS DISTINCT FROM OLD.business_id THEN
    RAISE EXCEPTION 'Business cannot be changed';
  END IF;
  IF NEW.shift_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.shifts WHERE id = NEW.shift_id AND business_id = NEW.business_id
  ) THEN RAISE EXCEPTION 'Shift must belong to the same business'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_tenant_links BEFORE INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.guard_pos_tenant_links();
CREATE TRIGGER movements_tenant_links BEFORE INSERT OR UPDATE ON public.cash_drawer_movements FOR EACH ROW EXECUTE FUNCTION public.guard_pos_tenant_links();

CREATE OR REPLACE FUNCTION public.guard_barista_order_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.business_members WHERE user_id = auth.uid()
      AND business_id = OLD.business_id AND role IN ('owner','admin','cashier')
  ) AND (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status') THEN
    RAISE EXCEPTION 'Baristas may change preparation status only';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_barista_guard BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.guard_barista_order_update();

CREATE OR REPLACE FUNCTION public.create_business(_name text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF _name IS NULL OR length(trim(_name)) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Business name must be 1 to 120 characters'; END IF;
  INSERT INTO public.businesses (name, created_by) VALUES (trim(_name), auth.uid()) RETURNING id INTO _id;
  INSERT INTO public.business_members (business_id, user_id, role) VALUES (_id, auth.uid(), 'owner');
  INSERT INTO public.pos_settings (business_id) VALUES (_id);
  RETURN _id;
END $$;
REVOKE EXECUTE ON FUNCTION public.create_business(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_business(text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.guard_pos_tenant_links(), public.guard_barista_order_update() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_pos_tenant_links(), public.guard_barista_order_update() TO service_role;