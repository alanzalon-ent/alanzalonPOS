CREATE TABLE public.pos_sync_state (business_id uuid PRIMARY KEY REFERENCES public.businesses(id),revision bigint NOT NULL DEFAULT 0);
CREATE TABLE public.pos_sync_operations (business_id uuid NOT NULL REFERENCES public.businesses(id),operation_id uuid NOT NULL,revision bigint NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(business_id,operation_id));
GRANT SELECT ON public.pos_sync_state,public.pos_sync_operations TO authenticated;
GRANT ALL ON public.pos_sync_state,public.pos_sync_operations TO service_role;
ALTER TABLE public.pos_sync_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_sync_operations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read sync revision" ON public.pos_sync_state FOR SELECT TO authenticated USING(business_id IN (SELECT public.user_business_ids()));
CREATE POLICY "Members read committed operations" ON public.pos_sync_operations FOR SELECT TO authenticated USING(business_id IN (SELECT public.user_business_ids()));
ALTER PUBLICATION supabase_realtime ADD TABLE public.pos_sync_state;
CREATE OR REPLACE FUNCTION public.commit_pos_changes(_business_id uuid,_expected_revision bigint,_operation_id uuid,_patch jsonb,_import boolean DEFAULT false) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _user uuid:=auth.uid(); _role public.business_role; _revision bigint; _done bigint; _row jsonb; _line jsonb; _order public.orders; _old public.orders; _product public.products; _shift public.shifts; _movement jsonb; _id uuid; _number integer;
BEGIN
IF _user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
SELECT role INTO _role FROM public.business_members WHERE business_id=_business_id AND user_id=_user ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'cashier' THEN 2 ELSE 3 END LIMIT 1;
IF _role IS NULL THEN RAISE EXCEPTION 'Business access denied'; END IF;
IF jsonb_typeof(_patch)<>'object' OR octet_length(_patch::text)>4000000 THEN RAISE EXCEPTION 'Invalid or oversized changes'; END IF;
INSERT INTO public.pos_sync_state(business_id) VALUES(_business_id) ON CONFLICT DO NOTHING;
SELECT revision INTO _revision FROM public.pos_sync_state WHERE business_id=_business_id FOR UPDATE;
SELECT revision INTO _done FROM public.pos_sync_operations WHERE business_id=_business_id AND operation_id=_operation_id;
IF FOUND THEN RETURN _done; END IF;
IF _revision<>_expected_revision THEN RAISE EXCEPTION 'SYNC_CONFLICT: another device changed this business. Keep the pending local record and review before retrying.'; END IF;
IF _import AND (_role NOT IN ('owner','admin') OR _revision<>0 OR EXISTS(SELECT 1 FROM public.products WHERE business_id=_business_id) OR EXISTS(SELECT 1 FROM public.orders WHERE business_id=_business_id) OR EXISTS(SELECT 1 FROM public.shifts WHERE business_id=_business_id)) THEN RAISE EXCEPTION 'Import requires an empty business and owner access'; END IF;
IF _role NOT IN ('owner','admin') AND (_patch ? 'settings' OR jsonb_array_length(coalesce(_patch->'products','[]'))>0 OR _import) THEN RAISE EXCEPTION 'Only owners or admins may change catalog and settings'; END IF;
IF _role='barista' AND jsonb_array_length(coalesce(_patch->'shifts','[]'))>0 THEN RAISE EXCEPTION 'Baristas cannot change shifts'; END IF;
FOR _row IN SELECT value FROM jsonb_array_elements(coalesce(_patch->'products','[]')) LOOP
_product:=jsonb_populate_record(NULL::public.products,_row);
IF EXISTS(SELECT 1 FROM public.products WHERE id=_product.id AND business_id<>_business_id) THEN RAISE EXCEPTION 'Product belongs to another business'; END IF;
IF _product.name IS NULL OR length(trim(_product.name))=0 OR _product.price<0 OR _product.stock<0 THEN RAISE EXCEPTION 'Invalid product'; END IF;
INSERT INTO public.products(id,business_id,name,category,price,stock,barcode,emoji,active) VALUES(_product.id,_business_id,_product.name,_product.category,_product.price,_product.stock,_product.barcode,_product.emoji,coalesce(_product.active,true)) ON CONFLICT(id) DO UPDATE SET name=excluded.name,category=excluded.category,price=excluded.price,stock=excluded.stock,barcode=excluded.barcode,emoji=excluded.emoji,active=excluded.active;
END LOOP;
IF _patch ? 'settings' THEN
_row:=_patch->'settings';
IF (_row->>'vat_rate')::numeric NOT BETWEEN 0 AND 1 OR jsonb_array_length(_row->'payment_options')<1 THEN RAISE EXCEPTION 'Invalid POS settings'; END IF;
UPDATE public.businesses SET name=coalesce(nullif(_row->'store_details'->>'name',''),name),currency=_row->>'currency' WHERE id=_business_id;
INSERT INTO public.pos_settings(business_id,vat_rate,item_discounts,payment_options,special_requests,store_details) VALUES(_business_id,(_row->>'vat_rate')::numeric,(_row->>'item_discounts')::boolean,ARRAY(SELECT jsonb_array_elements_text(_row->'payment_options')),_row->'special_requests',_row->'store_details') ON CONFLICT(business_id) DO UPDATE SET vat_rate=excluded.vat_rate,item_discounts=excluded.item_discounts,payment_options=excluded.payment_options,special_requests=excluded.special_requests,store_details=excluded.store_details,updated_at=now();
END IF;
FOR _row IN SELECT value FROM jsonb_array_elements(coalesce(_patch->'shifts','[]')) LOOP
_shift:=jsonb_populate_record(NULL::public.shifts,_row);
IF EXISTS(SELECT 1 FROM public.shifts WHERE id=_shift.id AND business_id<>_business_id) THEN RAISE EXCEPTION 'Shift belongs to another business'; END IF;
IF EXISTS(SELECT 1 FROM public.shifts WHERE id=_shift.id AND closed_at IS NOT NULL) THEN RAISE EXCEPTION 'Closed shifts cannot be edited'; END IF;
INSERT INTO public.shifts(id,business_id,cashier_user_id,cashier_name,currency,opening_float,opened_at,closed_at,counted_cash,discrepancy,summary) VALUES(_shift.id,_business_id,_user,_shift.cashier_name,_shift.currency,_shift.opening_float,_shift.opened_at,_shift.closed_at,_shift.counted_cash,_shift.discrepancy,_shift.summary) ON CONFLICT(id) DO UPDATE SET closed_at=excluded.closed_at,counted_cash=excluded.counted_cash,discrepancy=excluded.discrepancy,summary=excluded.summary;
FOR _movement IN SELECT value FROM jsonb_array_elements(coalesce(_row->'movements','[]')) LOOP
_id:=(_movement->>'id')::uuid;
IF EXISTS(SELECT 1 FROM public.cash_drawer_movements WHERE id=_id AND (business_id<>_business_id OR shift_id<>_shift.id)) THEN RAISE EXCEPTION 'Movement belongs to another shift'; END IF;
INSERT INTO public.cash_drawer_movements(id,business_id,shift_id,type,amount,reason,created_by,created_at) VALUES(_id,_business_id,_shift.id,_movement->>'type',(_movement->>'amount')::numeric,_movement->>'reason',_user,(_movement->>'created_at')::timestamptz) ON CONFLICT(id) DO NOTHING;
END LOOP;
END LOOP;
FOR _row IN SELECT value FROM jsonb_array_elements(coalesce(_patch->'orders','[]')) LOOP
_order:=jsonb_populate_record(NULL::public.orders,_row);
SELECT * INTO _old FROM public.orders WHERE id=_order.id;
IF FOUND THEN
IF _old.business_id<>_business_id THEN RAISE EXCEPTION 'Order belongs to another business'; END IF;
IF _order.lines IS DISTINCT FROM _old.lines OR _order.total IS DISTINCT FROM _old.total OR _order.currency IS DISTINCT FROM _old.currency OR _order.subtotal IS DISTINCT FROM _old.subtotal OR _order.discount IS DISTINCT FROM _old.discount OR _order.tax IS DISTINCT FROM _old.tax OR _order.tax_rate IS DISTINCT FROM _old.tax_rate OR _order.order_type IS DISTINCT FROM _old.order_type OR _order.pager_number IS DISTINCT FROM _old.pager_number OR _order.created_at IS DISTINCT FROM _old.created_at THEN RAISE EXCEPTION 'Sale snapshots cannot be changed'; END IF;
IF _role='barista' AND (_order.payment_status IS DISTINCT FROM _old.payment_status OR _order.payments IS DISTINCT FROM _old.payments OR _order.method IS DISTINCT FROM _old.method OR _order.tendered IS DISTINCT FROM _old.tendered OR _order.change IS DISTINCT FROM _old.change OR _order.shift_id IS DISTINCT FROM _old.shift_id OR _order.paid_at IS DISTINCT FROM _old.paid_at) THEN RAISE EXCEPTION 'Baristas may change preparation status only'; END IF;
IF _old.payment_status='Paid' AND (_order.payment_status IS DISTINCT FROM _old.payment_status OR _order.payments IS DISTINCT FROM _old.payments OR _order.method IS DISTINCT FROM _old.method OR _order.tendered IS DISTINCT FROM _old.tendered OR _order.change IS DISTINCT FROM _old.change OR _order.shift_id IS DISTINCT FROM _old.shift_id OR _order.paid_at IS DISTINCT FROM _old.paid_at) THEN RAISE EXCEPTION 'Paid orders cannot be settled twice'; END IF;
UPDATE public.orders SET status=_order.status,payment_status=_order.payment_status,payments=_order.payments,method=_order.method,tendered=_order.tendered,change=_order.change,shift_id=_order.shift_id,paid_at=_order.paid_at WHERE id=_order.id;
ELSE
IF _role='barista' THEN RAISE EXCEPTION 'Baristas cannot create sales'; END IF;
IF jsonb_typeof(_order.lines)<>'array' OR jsonb_array_length(_order.lines)=0 THEN RAISE EXCEPTION 'Order needs items'; END IF;
IF abs(_order.total-round(_order.subtotal-_order.discount+_order.tax,2))>0.01 THEN RAISE EXCEPTION 'Invalid sale total'; END IF;
IF NOT _import THEN
FOR _line IN SELECT value FROM jsonb_array_elements(_order.lines) LOOP
IF (_line->>'qty')::integer<=0 OR NOT(_line ? 'productId') THEN RAISE EXCEPTION 'Invalid sale item'; END IF;
UPDATE public.products SET stock=stock-(_line->>'qty')::integer WHERE id=(_line->>'productId')::uuid AND business_id=_business_id AND active AND stock>=(_line->>'qty')::integer;
IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient stock or product unavailable'; END IF;
END LOOP;
END IF;
SELECT coalesce(max(order_number),100)+1 INTO _number FROM public.orders WHERE business_id=_business_id;
INSERT INTO public.orders(id,business_id,shift_id,order_number,lines,order_type,pager_number,subtotal,discount,tax,tax_rate,total,currency,method,tendered,change,payments,payment_status,paid_at,status,created_by,created_at) VALUES(_order.id,_business_id,_order.shift_id,CASE WHEN _import THEN _order.order_number ELSE _number END,_order.lines,_order.order_type,_order.pager_number,_order.subtotal,_order.discount,_order.tax,_order.tax_rate,_order.total,_order.currency,_order.method,_order.tendered,_order.change,_order.payments,coalesce(_order.payment_status,'Paid'),_order.paid_at,_order.status,_user,_order.created_at);
END IF;
END LOOP;
UPDATE public.pos_sync_state SET revision=revision+1 WHERE business_id=_business_id RETURNING revision INTO _revision;
INSERT INTO public.pos_sync_operations(business_id,operation_id,revision) VALUES(_business_id,_operation_id,_revision);
RETURN _revision;
END $$;
REVOKE EXECUTE ON FUNCTION public.commit_pos_changes(uuid,bigint,uuid,jsonb,boolean) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.commit_pos_changes(uuid,bigint,uuid,jsonb,boolean) TO authenticated;