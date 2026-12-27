-- Alanzalon POS schema (standalone Supabase project, no Lovable)
-- Run once in Supabase Dashboard -> SQL Editor -> New query -> Run

create extension if not exists pgcrypto;

do $$ begin
  create type public.business_role as enum ('owner', 'admin', 'cashier', 'barista');
exception when duplicate_object then null; end $$;

create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  name_ar text,
  currency text not null default 'SAR',
  timezone text not null default 'Asia/Riyadh',
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table if not exists public.business_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.business_role not null,
  created_at timestamptz not null default now(),
  unique (business_id, user_id)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  name_ar text,
  category text not null default 'Coffee',
  price numeric not null default 0,
  stock integer not null default 0,
  barcode text,
  emoji text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  cashier_user_id uuid not null references auth.users (id),
  cashier_name text not null default '',
  currency text not null default 'SAR',
  opening_float numeric not null default 0,
  counted_cash numeric,
  discrepancy numeric,
  summary jsonb,
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  shift_id uuid references public.shifts (id),
  order_number integer not null,
  order_type text,
  pager_number text,
  lines jsonb not null default '[]'::jsonb,
  subtotal numeric not null default 0,
  discount numeric not null default 0,
  tax numeric not null default 0,
  tax_rate numeric,
  total numeric not null default 0,
  tendered numeric not null default 0,
  change numeric not null default 0,
  currency text not null default 'SAR',
  method text,
  payments jsonb,
  payment_status text not null default 'Paid',
  status text not null default 'pending',
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create table if not exists public.cash_drawer_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  shift_id uuid not null references public.shifts (id) on delete cascade,
  type text not null,
  amount numeric not null,
  reason text not null default '',
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table if not exists public.pos_settings (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  vat_rate numeric not null default 15,
  item_discounts boolean not null default false,
  payment_options text[] not null default array['Cash', 'Card'],
  special_requests jsonb not null default '[]'::jsonb,
  store_details jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.pos_sync_state (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  revision bigint not null default 0
);

create table if not exists public.pos_sync_operations (
  business_id uuid not null references public.businesses (id) on delete cascade,
  operation_id text not null,
  revision bigint not null,
  created_at timestamptz not null default now(),
  primary key (business_id, operation_id)
);

-- Helper: businesses the current user belongs to
create or replace function public.user_business_ids()
returns uuid[]
language sql stable security definer set search_path = public
as $$
  select coalesce(array_agg(business_id), array[]::uuid[])
  from public.business_members where user_id = auth.uid();
$$;

create or replace function public.user_business_ids_with(_roles public.business_role[])
returns uuid[]
language sql stable security definer set search_path = public
as $$
  select coalesce(array_agg(business_id), array[]::uuid[])
  from public.business_members where user_id = auth.uid() and role = any (_roles);
$$;

-- Create a business and make the caller its owner
create or replace function public.create_business(_name text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare _id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into public.businesses (name, created_by) values (_name, auth.uid()) returning id into _id;
  insert into public.business_members (business_id, user_id, role) values (_id, auth.uid(), 'owner');
  insert into public.pos_settings (business_id) values (_id);
  insert into public.pos_sync_state (business_id) values (_id);
  return _id;
end;
$$;

-- Row Level Security: members only
alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.products enable row level security;
alter table public.shifts enable row level security;
alter table public.orders enable row level security;
alter table public.cash_drawer_movements enable row level security;
alter table public.pos_settings enable row level security;
alter table public.pos_sync_state enable row level security;
alter table public.pos_sync_operations enable row level security;

drop policy if exists "members read businesses" on public.businesses;
create policy "members read businesses" on public.businesses
  for select using (id = any (public.user_business_ids()));
drop policy if exists "owners update businesses" on public.businesses;
create policy "owners update businesses" on public.businesses
  for update using (id = any (public.user_business_ids_with(array['owner', 'admin']::public.business_role[])));

drop policy if exists "members read memberships" on public.business_members;
create policy "members read memberships" on public.business_members
  for select using (business_id = any (public.user_business_ids()));

do $$
declare t text;
begin
  foreach t in array array['products', 'shifts', 'orders', 'cash_drawer_movements', 'pos_settings', 'pos_sync_state', 'pos_sync_operations']
  loop
    execute format('drop policy if exists "members all %1$s" on public.%1$I', t);
    execute format(
      'create policy "members all %1$s" on public.%1$I for all '
      || 'using (business_id = any (public.user_business_ids())) '
      || 'with check (business_id = any (public.user_business_ids()))', t);
  end loop;
end $$;

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.create_business(text) to authenticated;
grant execute on function public.user_business_ids() to authenticated;
grant execute on function public.user_business_ids_with(public.business_role[]) to authenticated;
