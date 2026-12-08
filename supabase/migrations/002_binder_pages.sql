-- 2026-12-08: binder pages (card positions + page counts).
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run more than once.
alter table cards   add column if not exists slot  int;   -- position in the binder: page = slot / 9, pocket = slot % 9
alter table binders add column if not exists pages int;   -- page count you chose (the site keeps it even and at least 2)

create or replace function set_slots(ids uuid[], slots int[])
returns void language sql as $$
  update cards c set slot = s.slot
  from unnest(ids, slots) as s(id, slot)
  where c.id = s.id
$$;
grant execute on function set_slots(uuid[], int[]) to authenticated, service_role;
revoke execute on function set_slots(uuid[], int[]) from anon, public;
