-- Alanzalon POS: client-configured stations
-- Run once in Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to re-run (idempotent).
--
-- pos_settings.stations holds the client's station list as jsonb:
-- [{id, name, categories[], productIds[], excludedProductIds[]}].
-- NULL (pre-migration / never saved) means the Bar/Kitchen defaults;
-- an explicit [] means the client deleted every station.
--
-- orders.station_done is the canonical per-station completion map
-- {station_id: finished_at}. It is backfilled from the legacy
-- bar_done_at / kitchen_done_at columns (default station ids "bar" /
-- "kitchen"), which keep mirroring those two stations for older clients.
-- An order is Done when every station with lines has an entry; Recall
-- removes that station's entry. Station staff (barista role) may change
-- only status + station_done (+ legacy mirrors); station config lives in
-- settings, which only owners/admins may change.
--
-- The RPC below is the same body as 20261229020000 plus stations /
-- station_done handling.

alter table public.pos_settings
  add column if not exists stations jsonb;

alter table public.orders
  add column if not exists station_done jsonb not null default '{}'::jsonb;

alter table public.orders
  add column if not exists bar_done_at timestamptz;

alter table public.orders
  add column if not exists kitchen_done_at timestamptz;

-- Backfill the completion map from legacy per-station timestamps, and
-- legacy Done orders so their station History has a finished time.
update public.orders
set station_done = coalesce(station_done, '{}'::jsonb)
  || case when bar_done_at is not null and not (station_done ? 'bar')
       then jsonb_build_object('bar', bar_done_at) else '{}'::jsonb end
  || case when kitchen_done_at is not null and not (station_done ? 'kitchen')
       then jsonb_build_object('kitchen', kitchen_done_at) else '{}'::jsonb end
where bar_done_at is not null or kitchen_done_at is not null;

update public.orders
set bar_done_at = coalesce(bar_done_at, paid_at, created_at),
    kitchen_done_at = coalesce(kitchen_done_at, paid_at, created_at),
    station_done = coalesce(station_done, '{}'::jsonb)
      || jsonb_build_object(
           'bar', coalesce(bar_done_at, paid_at, created_at),
           'kitchen', coalesce(kitchen_done_at, paid_at, created_at))
where status = 'Done';

create or replace function public.commit_pos_changes(
  _business_id uuid,
  _expected_revision bigint,
  _operation_id text,
  _patch jsonb,
  _import boolean default false
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _role public.business_role;
  _revision bigint;
  _existing_revision bigint;
  _item jsonb;
  _id text;
  _uuid_re constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  _is_admin boolean;
begin
  if _uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if _patch is null or jsonb_typeof(_patch) <> 'object' then
    raise exception 'INVALID_PATCH';
  end if;

  select role into _role
  from public.business_members
  where business_id = _business_id and user_id = _uid;
  if _role is null then
    raise exception 'NOT_A_MEMBER';
  end if;
  _is_admin := _role in ('owner', 'admin');

  -- Idempotency: a retried operation returns its original revision.
  select revision into _existing_revision
  from public.pos_sync_operations
  where business_id = _business_id and operation_id = _operation_id;
  if _existing_revision is not null then
    return _existing_revision;
  end if;

  -- Optimistic concurrency: lock the sync-state row for this business.
  insert into public.pos_sync_state (business_id, revision)
  values (_business_id, 0)
  on conflict (business_id) do nothing;

  select revision into _revision
  from public.pos_sync_state
  where business_id = _business_id
  for update;

  if _revision <> _expected_revision then
    raise exception 'SYNC_CONFLICT: expected %, actual %', _expected_revision, _revision;
  end if;

  -- Import: owner/admin only, and only into an empty business.
  if coalesce(_import, false) then
    if not _is_admin then
      raise exception 'FORBIDDEN: only owners or admins may import';
    end if;
    if _revision <> 0
       or exists (select 1 from public.products where business_id = _business_id)
       or exists (select 1 from public.orders where business_id = _business_id) then
      raise exception 'IMPORT_NOT_ALLOWED: business is not empty';
    end if;
  end if;

  -- Validate that every id in the patch is a UUID (local seed ids like "1"
  -- must go through the import path, which remaps them).
  for _item in select value from jsonb_array_elements(coalesce(_patch -> 'products', '[]'::jsonb))
  loop
    if coalesce(_item ->> 'id', '') !~ _uuid_re then
      raise exception 'INVALID_ID: product id %', _item ->> 'id';
    end if;
  end loop;
  for _id in select elem from jsonb_array_elements_text(coalesce(_patch -> 'deleted_product_ids', '[]'::jsonb)) as elem
  loop
    if _id !~ _uuid_re then
      raise exception 'INVALID_ID: deleted product id %', _id;
    end if;
  end loop;
  for _item in select value from jsonb_array_elements(coalesce(_patch -> 'shifts', '[]'::jsonb))
  loop
    if coalesce(_item ->> 'id', '') !~ _uuid_re then
      raise exception 'INVALID_ID: shift id %', _item ->> 'id';
    end if;
    for _id in select m ->> 'id' from jsonb_array_elements(coalesce(_item -> 'movements', '[]'::jsonb)) as m
    loop
      if coalesce(_id, '') !~ _uuid_re then
        raise exception 'INVALID_ID: cash movement id %', _id;
      end if;
    end loop;
  end loop;
  for _item in select value from jsonb_array_elements(coalesce(_patch -> 'orders', '[]'::jsonb))
  loop
    if coalesce(_item ->> 'id', '') !~ _uuid_re then
      raise exception 'INVALID_ID: order id %', _item ->> 'id';
    end if;
    if _item ->> 'shift_id' is not null and (_item ->> 'shift_id') !~ _uuid_re then
      raise exception 'INVALID_ID: order shift_id %', _item ->> 'shift_id';
    end if;
  end loop;

  -- Role gates (mirrored client-side for UI feedback only).
  if not _is_admin then
    if jsonb_array_length(coalesce(_patch -> 'products', '[]'::jsonb)) > 0
       or jsonb_array_length(coalesce(_patch -> 'deleted_product_ids', '[]'::jsonb)) > 0 then
      raise exception 'FORBIDDEN: only owners or admins may change the catalog';
    end if;
    if _patch ? 'settings' then
      raise exception 'FORBIDDEN: only owners or admins may change store settings';
    end if;
  end if;
  if _role = 'barista'
     and jsonb_array_length(coalesce(_patch -> 'shifts', '[]'::jsonb)) > 0 then
    raise exception 'FORBIDDEN: baristas may change preparation status only';
  end if;

  -- Products (owner/admin; import already checked above).
  for _item in select value from jsonb_array_elements(coalesce(_patch -> 'products', '[]'::jsonb))
  loop
    if exists (select 1 from public.products
               where id = (_item ->> 'id')::uuid and business_id <> _business_id) then
      raise exception 'INVALID_ID: product belongs to another business';
    end if;
    insert into public.products (id, business_id, name, category, price, stock, barcode, emoji, active)
    values (
      (_item ->> 'id')::uuid,
      _business_id,
      coalesce(_item ->> 'name', ''),
      coalesce(_item ->> 'category', 'Coffee'),
      coalesce((_item ->> 'price')::numeric, 0),
      coalesce((_item ->> 'stock')::integer, 0),
      _item ->> 'barcode',
      _item ->> 'emoji',
      coalesce((_item ->> 'active')::boolean, true)
    )
    on conflict (id) do update set
      name = excluded.name,
      category = excluded.category,
      price = excluded.price,
      stock = excluded.stock,
      barcode = excluded.barcode,
      emoji = excluded.emoji,
      active = excluded.active
    where public.products.business_id = _business_id;
  end loop;

  -- Deleted products are soft-deleted so historical order lines keep context.
  update public.products
  set active = false
  where business_id = _business_id
    and id in (select elem::uuid
               from jsonb_array_elements_text(coalesce(_patch -> 'deleted_product_ids', '[]'::jsonb)) as elem);

  -- Settings (owner/admin). Unknown keys are ignored.
  if _patch ? 'settings' then
    if (_patch -> 'settings') ? 'stations'
       and jsonb_typeof(_patch -> 'settings' -> 'stations') <> 'array' then
      raise exception 'INVALID_PATCH: stations must be an array';
    end if;
    insert into public.pos_settings (
      business_id, vat_rate, vat_included, item_discounts, payment_options,
      special_requests, stations, store_details, currency, updated_at
    )
    values (
      _business_id,
      case
        when (_patch -> 'settings' ->> 'vat_rate') is null then 15
        when (_patch -> 'settings' ->> 'vat_rate')::numeric <= 1
          then (_patch -> 'settings' ->> 'vat_rate')::numeric * 100
        else (_patch -> 'settings' ->> 'vat_rate')::numeric
      end,
      coalesce((_patch -> 'settings' ->> 'vat_included')::boolean, false),
      coalesce((_patch -> 'settings' ->> 'item_discounts')::boolean, false),
      coalesce(
        (select array_agg(elem) from jsonb_array_elements_text(_patch -> 'settings' -> 'payment_options') as elem),
        array['Cash', 'Card']
      ),
      coalesce(_patch -> 'settings' -> 'special_requests', '[]'::jsonb),
      _patch -> 'settings' -> 'stations',
      coalesce(_patch -> 'settings' -> 'store_details', '{}'::jsonb),
      coalesce(_patch -> 'settings' ->> 'currency', 'SAR'),
      now()
    )
    on conflict (business_id) do update set
      vat_rate = excluded.vat_rate,
      vat_included = excluded.vat_included,
      item_discounts = excluded.item_discounts,
      payment_options = excluded.payment_options,
      special_requests = excluded.special_requests,
      -- Keep existing stations when an older client omits the key.
      stations = case when (_patch -> 'settings') ? 'stations'
        then excluded.stations else public.pos_settings.stations end,
      store_details = excluded.store_details,
      currency = excluded.currency,
      updated_at = now();

    -- Keep businesses.currency in step; the client reads currency from there.
    if (_patch -> 'settings' ->> 'currency') in ('PHP', 'USD', 'SAR') then
      update public.businesses
      set currency = _patch -> 'settings' ->> 'currency'
      where id = _business_id;
    end if;
  end if;

  -- Shifts + cash drawer movements.
  for _item in select value from jsonb_array_elements(coalesce(_patch -> 'shifts', '[]'::jsonb))
  loop
    if exists (select 1 from public.shifts
               where id = (_item ->> 'id')::uuid and business_id <> _business_id) then
      raise exception 'INVALID_ID: shift belongs to another business';
    end if;
    insert into public.shifts (
      id, business_id, cashier_user_id, cashier_name, currency,
      opening_float, counted_cash, discrepancy, summary, opened_at, closed_at
    )
    values (
      (_item ->> 'id')::uuid,
      _business_id,
      _uid,
      coalesce(_item ->> 'cashier_name', ''),
      coalesce(_item ->> 'currency', 'SAR'),
      coalesce((_item ->> 'opening_float')::numeric, 0),
      (_item ->> 'counted_cash')::numeric,
      (_item ->> 'discrepancy')::numeric,
      _item -> 'summary',
      coalesce((_item ->> 'opened_at')::timestamptz, now()),
      (_item ->> 'closed_at')::timestamptz
    )
    on conflict (id) do update set
      -- cashier_user_id is preserved on update so closing/editing a shift
      -- never transfers ownership of an open shift to another user.
      cashier_name = excluded.cashier_name,
      currency = excluded.currency,
      opening_float = excluded.opening_float,
      counted_cash = excluded.counted_cash,
      discrepancy = excluded.discrepancy,
      summary = excluded.summary,
      opened_at = excluded.opened_at,
      closed_at = excluded.closed_at
    where public.shifts.business_id = _business_id;

    insert into public.cash_drawer_movements (
      id, business_id, shift_id, type, amount, reason, created_by, created_at
    )
    select
      (m ->> 'id')::uuid,
      _business_id,
      (_item ->> 'id')::uuid,
      coalesce(m ->> 'type', 'out'),
      coalesce((m ->> 'amount')::numeric, 0),
      coalesce(m ->> 'reason', ''),
      _uid,
      coalesce((m ->> 'created_at')::timestamptz, now())
    from jsonb_array_elements(coalesce(_item -> 'movements', '[]'::jsonb)) as m
    on conflict (id) do update set
      type = excluded.type,
      amount = excluded.amount,
      reason = excluded.reason,
      created_at = excluded.created_at
    where public.cash_drawer_movements.business_id = _business_id;
  end loop;

  -- Orders. Never deleted. Barista: status change on existing orders only.
  for _item in select value from jsonb_array_elements(coalesce(_patch -> 'orders', '[]'::jsonb))
  loop
    declare
      _order_id uuid := (_item ->> 'id')::uuid;
      _existing public.orders%rowtype;
      _found boolean;
      _becomes_paid boolean;
      _shift_id uuid;
    begin
      select * into _existing from public.orders where id = _order_id;
      _found := found;
      if _found and _existing.business_id <> _business_id then
        raise exception 'INVALID_ID: order belongs to another business';
      end if;

      if _role = 'barista' then
        if not _found then
          raise exception 'FORBIDDEN: baristas cannot create sales';
        end if;
        -- Only the preparation status and per-station completion map may
        -- change; every other field in the patch is ignored for baristas.
        -- Removing a station key from station_done means Recall.
        update public.orders
        set status = coalesce(_item ->> 'status', status),
            station_done = case
              when (_item ? 'station_done') and jsonb_typeof(_item -> 'station_done') = 'object'
                then _item -> 'station_done'
              else station_done end,
            bar_done_at = case when _item ? 'bar_done_at'
              then (_item ->> 'bar_done_at')::timestamptz else bar_done_at end,
            kitchen_done_at = case when _item ? 'kitchen_done_at'
              then (_item ->> 'kitchen_done_at')::timestamptz else kitchen_done_at end
        where id = _order_id and business_id = _business_id;
        continue;
      end if;

      _becomes_paid := coalesce(_item ->> 'payment_status', 'Paid') = 'Paid'
        and (not _found or coalesce(_existing.payment_status, 'Paid') <> 'Paid');

      -- A shift_id that does not exist in this business is dropped to null
      -- rather than failing the whole commit on the foreign key.
      _shift_id := null;
      if (_item ->> 'shift_id') is not null and exists (
        select 1 from public.shifts
        where id = (_item ->> 'shift_id')::uuid and business_id = _business_id
      ) then
        _shift_id := (_item ->> 'shift_id')::uuid;
      end if;

      insert into public.orders (
        id, business_id, shift_id, order_number, order_type, pager_number,
        lines, subtotal, discount, tax, tax_rate, tax_included, total, tendered, change,
        currency, method, payments, payment_status, status,
        bar_done_at, kitchen_done_at, station_done,
        created_by, created_at, paid_at
      )
      values (
        _order_id,
        _business_id,
        _shift_id,
        coalesce((_item ->> 'order_number')::integer, 0),
        _item ->> 'order_type',
        _item ->> 'pager_number',
        coalesce(_item -> 'lines', '[]'::jsonb),
        coalesce((_item ->> 'subtotal')::numeric, 0),
        coalesce((_item ->> 'discount')::numeric, 0),
        coalesce((_item ->> 'tax')::numeric, 0),
        (_item ->> 'tax_rate')::numeric,
        coalesce((_item ->> 'tax_included')::boolean, false),
        coalesce((_item ->> 'total')::numeric, 0),
        coalesce((_item ->> 'tendered')::numeric, 0),
        coalesce((_item ->> 'change')::numeric, 0),
        coalesce(_item ->> 'currency', 'SAR'),
        _item ->> 'method',
        _item -> 'payments',
        coalesce(_item ->> 'payment_status', 'Paid'),
        coalesce(_item ->> 'status', 'Pending'),
        (_item ->> 'bar_done_at')::timestamptz,
        (_item ->> 'kitchen_done_at')::timestamptz,
        case when jsonb_typeof(_item -> 'station_done') = 'object'
          then _item -> 'station_done' else '{}'::jsonb end,
        _uid,
        coalesce((_item ->> 'created_at')::timestamptz, now()),
        (_item ->> 'paid_at')::timestamptz
      )
      on conflict (id) do update set
        shift_id = excluded.shift_id,
        order_number = excluded.order_number,
        order_type = excluded.order_type,
        pager_number = excluded.pager_number,
        lines = excluded.lines,
        subtotal = excluded.subtotal,
        discount = excluded.discount,
        tax = excluded.tax,
        tax_rate = excluded.tax_rate,
        tax_included = excluded.tax_included,
        total = excluded.total,
        tendered = excluded.tendered,
        change = excluded.change,
        currency = excluded.currency,
        method = excluded.method,
        payments = excluded.payments,
        payment_status = excluded.payment_status,
        status = excluded.status,
        bar_done_at = excluded.bar_done_at,
        kitchen_done_at = excluded.kitchen_done_at,
        station_done = excluded.station_done,
        paid_at = excluded.paid_at
        -- created_by and created_at are preserved on update.
      where public.orders.business_id = _business_id;

      -- Deduct stock once, when the order becomes Paid (not on import:
      -- imported stock already reflects those historical sales).
      if _becomes_paid and not coalesce(_import, false) then
        update public.products p
        set stock = greatest(0, p.stock - sold.qty)
        from (
          select (line ->> 'productId')::uuid as product_id,
                 sum(coalesce((line ->> 'qty')::integer, 0)) as qty
          from jsonb_array_elements(coalesce(_item -> 'lines', '[]'::jsonb)) as line
          where coalesce(line ->> 'productId', '') ~ _uuid_re
          group by 1
        ) as sold
        where p.id = sold.product_id and p.business_id = _business_id;
      end if;
    end;
  end loop;

  _revision := _revision + 1;
  update public.pos_sync_state
  set revision = _revision
  where business_id = _business_id;

  insert into public.pos_sync_operations (business_id, operation_id, revision)
  values (_business_id, _operation_id, _revision);

  return _revision;
end;
$$;

grant execute on function public.commit_pos_changes(uuid, bigint, text, jsonb, boolean) to authenticated;

-- Realtime: other devices listen for revision bumps on pos_sync_state.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'pos_sync_state'
  ) then
    alter publication supabase_realtime add table public.pos_sync_state;
  end if;
exception when others then
  -- Publication may not exist in some environments; sync still works via
  -- fetch-on-load and conflict retry, just without live push.
  null;
end $$;
