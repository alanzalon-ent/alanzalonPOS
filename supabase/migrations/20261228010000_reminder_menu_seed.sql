-- Alanzalon POS: load Reminder Coffee Shop (first client) menu + store details
-- Run once in Supabase Dashboard -> SQL Editor -> New query -> Run
-- Project: ewxgzvpkzawxltlzleds (alanzalonPOS)
--
-- What this does, for the existing business named 'Reminder':
--   * Upserts the 32-item Reminder menu (SAR prices, Arabic names in name_ar).
--     Product ids are deterministic UUIDs, so re-running updates prices
--     instead of duplicating products, and current stock is preserved.
--   * Sets store details (name/address/contact/instagram), currency SAR,
--     VAT 15%, payment options Cash/Card/mada. Existing special-request
--     presets and item-discount setting are preserved.
--   * Bumps pos_sync_state.revision and records a sync operation so every
--     signed-in device refreshes via realtime (same as a normal app commit).
-- Existing products not on the menu (e.g. a test product) and all orders
-- are left untouched. Safe to re-run.

do $$
declare
  _business_id uuid;
  _revision bigint;
begin
  select id into _business_id
  from public.businesses
  where name = 'Reminder'
  order by created_at
  limit 1;
  if _business_id is null then
    raise exception 'No business named Reminder found - create it in the POS app first';
  end if;

  insert into public.products (id, business_id, name, name_ar, category, price, stock, barcode, emoji, active)
  select v.id, _business_id, v.name, v.name_ar, v.category, v.price, v.stock, null, v.emoji, true
  from (values
    ('92f7535d-e625-5329-ba21-67300ebb543e'::uuid, 'Iced Americano', 'أمريكانو', 'Coffee', 13, 100, '🧊'),
    ('bba7b2a4-b10c-57b5-95d3-e0ce162872f5'::uuid, 'Iced Spanish Latte', 'سبانيش لاتيه بارد', 'Coffee', 22, 100, '🧊'),
    ('87455c3d-cfa3-5eb3-b3e1-663f8e265a39'::uuid, 'Iced Latte', 'لاتيه بارد', 'Coffee', 18, 100, '🧊'),
    ('e565da1a-be07-5bdc-b67a-998ab2d70e65'::uuid, 'Karkadeh', 'كركديه', 'Non-Coffee', 20, 100, '🌺'),
    ('49d146c3-28fa-57a1-9afd-f73f272e9a97'::uuid, 'Watermelon Iced Tea', 'آيس تي بطيخ', 'Non-Coffee', 20, 100, '🧋'),
    ('9e5489be-3eef-5459-b720-0345bd368ad0'::uuid, 'Peach Iced Tea', 'آيس تي خوخ', 'Non-Coffee', 20, 100, '🧋'),
    ('292d4e12-e7b5-5391-9960-ac297c594250'::uuid, 'Freddo', 'الفريدو', 'Coffee', 16, 100, '🧊'),
    ('7560f78e-a666-5c06-aeed-73ddaf5abe9b'::uuid, 'Iced Flat White', 'آيس فلات وايت', 'Coffee', 17, 100, '🧊'),
    ('9c22a9ef-3cc0-5a3e-afce-10d087cf5fcc'::uuid, 'Coffee of the Day — Cold', 'قهوة اليوم بارد', 'Coffee', 15, 100, '🧊'),
    ('a24b29fa-9df0-5c34-9db4-d45acf68e28e'::uuid, 'Matcha', 'ماتشا', 'Non-Coffee', 23, 100, '🍵'),
    -- Seasonal item (owner request); price confirmed by owner: 21 SAR
    ('8acc03d6-8986-5e65-8c04-f44fbe1aff5b'::uuid, 'Hot Chocolate (Seasonal)', 'هوت شوكولاتة (موسمي)', 'Non-Coffee', 21, 100, '🍫'),
    ('db8adf40-62ff-5f7e-97d4-01e26c5a54f2'::uuid, 'Luxury Espresso', 'إسبريسو فاخر', 'Coffee', 15, 100, '☕'),
    ('2f45ea02-4723-5182-8e82-b1493956542d'::uuid, 'Espresso', 'إسبريسو', 'Coffee', 11, 100, '☕'),
    ('772598f0-3ac0-5f28-ae54-82c36c9b7784'::uuid, 'Americano', 'أمريكانو', 'Coffee', 12, 100, '☕'),
    ('b84d8013-87d5-52c8-b136-b45da5e8d764'::uuid, 'Latte', 'لاتيه', 'Coffee', 17, 100, '☕'),
    ('52750ec4-b20e-5c1e-aff7-952c678396e5'::uuid, 'Cappuccino', 'كابتشينو', 'Coffee', 18, 100, '☕'),
    ('2711db65-7986-5be3-a75f-f62843a995cb'::uuid, 'Flat White', 'فلات وايت', 'Coffee', 16, 100, '☕'),
    ('5f3909a3-e3f7-577d-9ff0-5f0ae29d8129'::uuid, 'Cortado', 'كورتادو', 'Coffee', 14, 100, '☕'),
    ('1d96f717-9b33-5fd8-8c1d-b992218aca00'::uuid, 'Spanish Latte', 'سبانيش لاتيه', 'Coffee', 20, 100, '☕'),
    ('7349a006-801a-5f96-be74-9f583e31a3ce'::uuid, 'Coffee of the Day — Hot, Large', 'قهوة اليوم حار (كبير)', 'Coffee', 13, 100, '☕'),
    ('c7c7d253-ae99-5d00-8b52-8ed5e40672ec'::uuid, 'Coffee of the Day — Hot, Small', 'قهوة اليوم حار (صغير)', 'Coffee', 11, 100, '☕'),
    ('c37f45f7-b7e5-5e6d-b313-963f915941d1'::uuid, 'Ethiopian V60 — Cold', 'V60 إثيوبي بارد', 'Coffee', 20, 100, '🫗'),
    ('2ca96c24-175a-5680-adc5-8c8807f668af'::uuid, 'Colombian V60 — Cold', 'V60 كولومبي بارد', 'Coffee', 20, 100, '🫗'),
    ('8b6d6e60-ca41-5555-9e9b-23c409ca308e'::uuid, 'Ethiopian V60 — Hot', 'V60 إثيوبي حار', 'Coffee', 18, 100, '🫗'),
    ('ca89fdef-352e-5173-bcfb-f227355e272d'::uuid, 'Colombian V60 — Hot', 'V60 كولومبي حار', 'Coffee', 18, 100, '🫗'),
    ('07666839-1ead-5888-9988-59aaf193b95f'::uuid, 'Pecan Pie', 'فطيرة البيكان', 'Pastries', 25, 20, '🥧'),
    ('51393267-7bdf-5dfa-8570-28a43ffc292f'::uuid, 'Chocolate Mousse', 'تشوكليت موس', 'Pastries', 26, 20, '🍫'),
    ('8dd1ddc0-6c4b-58f9-98cc-4bcea0024245'::uuid, 'Cookies', 'كوكيز', 'Pastries', 18, 20, '🍪'),
    ('4fd1df41-aa6c-585c-bc95-ed970b451c75'::uuid, 'Brownies (2 pieces)', 'براونيز (قطعتين)', 'Pastries', 12, 20, '🍫'),
    ('e6fc7790-5bf9-509d-9be8-5cab4eaaf63a'::uuid, 'Tiramisu', 'تيراميسو', 'Pastries', 28, 20, '🍰'),
    ('708499b9-c9f2-55b2-b349-c9a69893778c'::uuid, 'Mini Cookies (6 pieces)', 'ميني كوكيز (6 قطع)', 'Pastries', 12, 20, '🍪'),
    ('2d49b484-aeec-590b-9ab7-a6159ebffdda'::uuid, 'Mixed Berry Cheesecake', 'تشيزكيك مكس توت', 'Pastries', 25, 20, '🍰')
  ) as v(id, name, name_ar, category, price, stock, emoji)
  on conflict (id) do update set
    name = excluded.name,
    name_ar = excluded.name_ar,
    category = excluded.category,
    price = excluded.price,
    emoji = excluded.emoji,
    active = true
  where public.products.business_id = _business_id;

  insert into public.pos_settings (
    business_id, vat_rate, item_discounts, payment_options,
    special_requests, store_details, currency, updated_at
  )
  values (
    _business_id, 15, false, array['Cash', 'Card', 'mada'], '[]'::jsonb,
    jsonb_build_object(
      'name', 'Reminder Coffee Shop',
      'owner', '',
      'logo', '',
      'address', 'Said Ibn Amer, Al Nakheel, Riyadh 12394, Saudi Arabia',
      'contact', '056 352 0830',
      'instagram', '@reminder_cafe'
    ),
    'SAR', now()
  )
  on conflict (business_id) do update set
    vat_rate = 15,
    payment_options = array['Cash', 'Card', 'mada'],
    store_details = public.pos_settings.store_details || jsonb_build_object(
      'name', 'Reminder Coffee Shop',
      'address', 'Said Ibn Amer, Al Nakheel, Riyadh 12394, Saudi Arabia',
      'contact', '056 352 0830',
      'instagram', '@reminder_cafe'
    ),
    currency = 'SAR',
    updated_at = now();

  update public.businesses set currency = 'SAR' where id = _business_id;

  -- Advance the sync revision so other devices pull the new catalog.
  insert into public.pos_sync_state (business_id, revision)
  values (_business_id, 0)
  on conflict (business_id) do nothing;

  update public.pos_sync_state
  set revision = revision + 1
  where business_id = _business_id
  returning revision into _revision;

  insert into public.pos_sync_operations (business_id, operation_id, revision)
  values (_business_id, 'reminder-menu-seed-' || _revision::text, _revision)
  on conflict (business_id, operation_id) do nothing;

  raise notice 'Reminder menu loaded into business % at revision %', _business_id, _revision;
end $$;

-- Verify: expect 32 menu products (+ any pre-existing test product)
select category, count(*) as items, min(price) as min_sar, max(price) as max_sar
from public.products
where business_id = (select id from public.businesses where name = 'Reminder' order by created_at limit 1)
  and active
group by category
order by category;
