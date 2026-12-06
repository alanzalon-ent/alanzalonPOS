CREATE TYPE public.business_role AS ENUM ('owner','admin','cashier','barista');

CREATE TABLE public.businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_ar text,
  currency text NOT NULL DEFAULT 'SAR',
  timezone text NOT NULL DEFAULT 'Asia/Riyadh',
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.business_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role public.business_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, user_id, role)
);
CREATE INDEX business_members_user_idx ON public.business_members (user_id, business_id);

CREATE OR REPLACE FUNCTION public.user_business_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT business_id FROM public.business_members WHERE user_id = auth.uid()
$$;
CREATE OR REPLACE FUNCTION public.user_business_ids_with(_roles public.business_role[]) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT business_id FROM public.business_members WHERE user_id = auth.uid() AND role = ANY(_roles)
$$;
REVOKE EXECUTE ON FUNCTION public.user_business_ids() FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.user_business_ids_with(public.business_role[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.user_business_ids() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.user_business_ids_with(public.business_role[]) TO authenticated, service_role;

CREATE TABLE public.pos_settings (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  vat_rate numeric(5,4) NOT NULL DEFAULT 0.15,
  item_discounts boolean NOT NULL DEFAULT true,
  payment_options text[] NOT NULL DEFAULT ARRAY['Cash','Card','mada'],
  special_requests jsonb NOT NULL DEFAULT '[]'::jsonb,
  store_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  name_ar text,
  category text NOT NULL,
  price numeric(12,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  stock integer NOT NULL DEFAULT 0,
  barcode text,
  emoji text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX products_business_idx ON public.products (business_id, category);
CREATE TABLE public.shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  cashier_user_id uuid NOT NULL,
  cashier_name text NOT NULL,
  currency text NOT NULL,
  opening_float numeric(12,2) NOT NULL CHECK (opening_float >= 0),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  counted_cash numeric(12,2),
  discrepancy numeric(12,2),
  summary jsonb
);
CREATE INDEX shifts_business_idx ON public.shifts (business_id, opened_at DESC);
CREATE TABLE public.cash_drawer_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  shift_id uuid NOT NULL REFERENCES public.shifts(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('in','out')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cash_movements_shift_idx ON public.cash_drawer_movements (shift_id);
CREATE INDEX cash_movements_business_idx ON public.cash_drawer_movements (business_id);
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  shift_id uuid REFERENCES public.shifts(id) ON DELETE SET NULL,
  order_number integer NOT NULL,
  lines jsonb NOT NULL,
  order_type text CHECK (order_type IN ('Dine In','Take Out','Delivery')),
  pager_number text,
  subtotal numeric(12,2) NOT NULL,
  discount numeric(12,2) NOT NULL DEFAULT 0,
  tax numeric(12,2) NOT NULL DEFAULT 0,
  tax_rate numeric(5,4),
  total numeric(12,2) NOT NULL,
  currency text NOT NULL,
  method text,
  tendered numeric(12,2) NOT NULL DEFAULT 0,
  change numeric(12,2) NOT NULL DEFAULT 0,
  payments jsonb,
  payment_status text NOT NULL DEFAULT 'Paid' CHECK (payment_status IN ('Paid','Unpaid')),
  paid_at timestamptz,
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Preparing','Ready','Done')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_business_idx ON public.orders (business_id, created_at DESC);
CREATE INDEX orders_shift_idx ON public.orders (shift_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.businesses, public.business_members, public.pos_settings, public.products, public.shifts, public.cash_drawer_movements, public.orders TO authenticated;
GRANT ALL ON public.businesses, public.business_members, public.pos_settings, public.products, public.shifts, public.cash_drawer_movements, public.orders TO service_role;

ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_drawer_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members view business" ON public.businesses FOR SELECT TO authenticated USING (id IN (SELECT public.user_business_ids()));
CREATE POLICY "Owners update business" ON public.businesses FOR UPDATE TO authenticated USING (id IN (SELECT public.user_business_ids_with(ARRAY['owner']::public.business_role[]))) WITH CHECK (id IN (SELECT public.user_business_ids_with(ARRAY['owner']::public.business_role[])));

CREATE POLICY "Members view team" ON public.business_members FOR SELECT TO authenticated USING (business_id IN (SELECT public.user_business_ids()));
CREATE POLICY "Owners add members" ON public.business_members FOR INSERT TO authenticated WITH CHECK (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner']::public.business_role[])));
CREATE POLICY "Owners change members" ON public.business_members FOR UPDATE TO authenticated USING (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner']::public.business_role[]))) WITH CHECK (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner']::public.business_role[])));
CREATE POLICY "Owners remove members" ON public.business_members FOR DELETE TO authenticated USING (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner']::public.business_role[])) AND user_id <> (SELECT auth.uid()));

CREATE POLICY "Members view settings" ON public.pos_settings FOR SELECT TO authenticated USING (business_id IN (SELECT public.user_business_ids()));
CREATE POLICY "Admins add settings" ON public.pos_settings FOR INSERT TO authenticated WITH CHECK (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin']::public.business_role[])));
CREATE POLICY "Admins change settings" ON public.pos_settings FOR UPDATE TO authenticated USING (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin']::public.business_role[]))) WITH CHECK (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin']::public.business_role[])));

CREATE POLICY "Members view products" ON public.products FOR SELECT TO authenticated USING (business_id IN (SELECT public.user_business_ids()));
CREATE POLICY "Admins add products" ON public.products FOR INSERT TO authenticated WITH CHECK (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin']::public.business_role[])));
CREATE POLICY "Admins change products" ON public.products FOR UPDATE TO authenticated USING (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin']::public.business_role[]))) WITH CHECK (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin']::public.business_role[])));
CREATE POLICY "Admins remove products" ON public.products FOR DELETE TO authenticated USING (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin']::public.business_role[])));

CREATE POLICY "Staff view shifts" ON public.shifts FOR SELECT TO authenticated USING (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin','cashier']::public.business_role[])));
CREATE POLICY "Cashiers open shifts" ON public.shifts FOR INSERT TO authenticated WITH CHECK (cashier_user_id = (SELECT auth.uid()) AND business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin','cashier']::public.business_role[])));
CREATE POLICY "Cashiers close shifts" ON public.shifts FOR UPDATE TO authenticated USING (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin','cashier']::public.business_role[]))) WITH CHECK (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin','cashier']::public.business_role[])));

CREATE POLICY "Staff view movements" ON public.cash_drawer_movements FOR SELECT TO authenticated USING (business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin','cashier']::public.business_role[])));
CREATE POLICY "Cashiers record movements" ON public.cash_drawer_movements FOR INSERT TO authenticated WITH CHECK (created_by = (SELECT auth.uid()) AND business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin','cashier']::public.business_role[])));

CREATE POLICY "Members view orders" ON public.orders FOR SELECT TO authenticated USING (business_id IN (SELECT public.user_business_ids()));
CREATE POLICY "Cashiers create orders" ON public.orders FOR INSERT TO authenticated WITH CHECK (created_by = (SELECT auth.uid()) AND business_id IN (SELECT public.user_business_ids_with(ARRAY['owner','admin','cashier']::public.business_role[])));
CREATE POLICY "Staff update orders" ON public.orders FOR UPDATE TO authenticated USING (business_id IN (SELECT public.user_business_ids())) WITH CHECK (business_id IN (SELECT public.user_business_ids()));

CREATE OR REPLACE FUNCTION public.create_business(_name text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  INSERT INTO public.businesses (name, created_by) VALUES (_name, auth.uid()) RETURNING id INTO _id;
  INSERT INTO public.business_members (business_id, user_id, role) VALUES (_id, auth.uid(), 'owner');
  INSERT INTO public.pos_settings (business_id) VALUES (_id);
  RETURN _id;
END $$;
REVOKE EXECUTE ON FUNCTION public.create_business(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_business(text) TO authenticated, service_role;