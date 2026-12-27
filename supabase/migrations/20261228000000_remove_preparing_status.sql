-- Alanzalon POS: remove the "Preparing" order status step.
-- Order flow is now 'Pending' -> 'Ready' -> 'Done'.
-- orders.status is plain text with no check constraint, and
-- commit_pos_changes does not validate status values, so no
-- constraint/RPC change is needed; this only normalizes existing
-- rows. Safe to re-run (idempotent).

update public.orders
set status = 'Pending'
where status = 'Preparing';
