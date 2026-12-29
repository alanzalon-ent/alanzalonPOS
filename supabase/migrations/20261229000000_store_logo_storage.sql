-- Alanzalon POS — store logo uploads (Supabase Storage)
--
-- Run once in Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Idempotent: safe to re-run.
--
-- Creates a PUBLIC bucket `store-assets` so the Cashier header and the
-- Bar / Kitchen / Customer displays can show the logo via a plain public
-- URL (stored in pos_settings.store_details -> 'logo', unchanged).
-- Anyone can read; only the owner/admin of a business can upload, replace,
-- or delete files under that business's folder: <business_id>/logo-...

insert into storage.buckets (id, name, public)
values ('store-assets', 'store-assets', true)
on conflict (id) do update set public = true;

-- Public read
drop policy if exists "store_assets_public_read" on storage.objects;
create policy "store_assets_public_read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'store-assets');

-- Owner/admin of the business named by the first path folder can write.
-- business_id is compared as text so a non-UUID folder cannot raise a
-- cast error; it simply matches no membership and is denied.
drop policy if exists "store_assets_owner_admin_insert" on storage.objects;
create policy "store_assets_owner_admin_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'store-assets'
    and exists (
      select 1 from public.business_members m
      where m.user_id = auth.uid()
        and m.role in ('owner', 'admin')
        and m.business_id::text = (storage.foldername(name))[1]
    )
  );

drop policy if exists "store_assets_owner_admin_update" on storage.objects;
create policy "store_assets_owner_admin_update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'store-assets'
    and exists (
      select 1 from public.business_members m
      where m.user_id = auth.uid()
        and m.role in ('owner', 'admin')
        and m.business_id::text = (storage.foldername(name))[1]
    )
  )
  with check (
    bucket_id = 'store-assets'
    and exists (
      select 1 from public.business_members m
      where m.user_id = auth.uid()
        and m.role in ('owner', 'admin')
        and m.business_id::text = (storage.foldername(name))[1]
    )
  );

drop policy if exists "store_assets_owner_admin_delete" on storage.objects;
create policy "store_assets_owner_admin_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'store-assets'
    and exists (
      select 1 from public.business_members m
      where m.user_id = auth.uid()
        and m.role in ('owner', 'admin')
        and m.business_id::text = (storage.foldername(name))[1]
    )
  );
