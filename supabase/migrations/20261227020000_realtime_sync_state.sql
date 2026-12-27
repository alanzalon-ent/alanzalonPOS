-- Alanzalon POS: make pos_sync_state realtime events carry the full row.
-- Without replica identity full, UPDATE events only include the primary key
-- (business_id), so other devices never see the new revision and do not
-- refresh. Safe to re-run.

alter table public.pos_sync_state replica identity full;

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
  null;
end $$;
