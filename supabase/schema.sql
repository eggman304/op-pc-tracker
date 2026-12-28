-- One Piece PC Tracker: database setup.
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run.
-- Safe to run more than once.

-- ---------- tables ----------
create table if not exists binders (
  id         text primary key,
  name       text not null,
  kind       text not null default 'binder' check (kind in ('binder','case','masterset')),
  sort       int  not null default 0,
  autofill   jsonb,
  created_at timestamptz not null default now()
);

-- Every One Piece single on TCGplayer, refreshed daily by the job.
create table if not exists catalog (
  product_id  int primary key,
  group_id    int,
  set_code    text,
  set_name    text,
  name        text,          -- full TCGplayer name, e.g. "Shanks (Alternate Art)"
  base_name   text,          -- name without the art tag, e.g. "Shanks"
  version     text,          -- "Standard", "Alternate Art", "Manga", "SP", ...
  number      text,
  rarity      text,
  presale     boolean default false,
  updated_at  timestamptz not null default now()
);
create index if not exists catalog_number_idx on catalog (number);
create index if not exists catalog_base_name_idx on catalog (lower(base_name));

create table if not exists cards (
  id          uuid primary key default gen_random_uuid(),
  binder_id   text not null references binders(id) on delete restrict,
  product_id  int,
  name        text not null,
  number      text,
  version     text,
  rarity      text,
  set_name    text,
  owned       boolean not null default false,
  auto        boolean not null default false,   -- added by masterset autofill
  buy_below   numeric,
  drop_pct    numeric,
  sort        int not null default 0,
  added_at    timestamptz not null default now()
);
create index if not exists cards_binder_idx on cards (binder_id);
create index if not exists cards_product_idx on cards (product_id);

-- Daily price history for the cards you track.
create table if not exists prices (
  product_id int  not null,
  d          date not null,
  market     numeric,
  low        numeric,
  primary key (product_id, d)
);

-- Whole One Piece singles market, one row per day.
-- value = total market value chained day to day over cards that existed both days,
-- so a new set coming out doesn't look like the market going up.
create table if not exists market (
  d         date primary key,
  value     numeric not null,
  raw_total numeric,
  singles   int,
  up        int,
  down      int
);

create table if not exists settings (
  id               int primary key default 1 check (id = 1),
  default_drop_pct numeric not null default 15,
  move_pct         numeric not null default 5
);

create table if not exists reports (
  d       date primary key,
  summary text,
  body    jsonb
);

-- ---------- helper functions ----------
create or replace function card_history(days int default 400)
returns table (product_id int, h jsonb)
language sql stable as $$
  select p.product_id,
         jsonb_agg(jsonb_build_array(p.d, p.market, p.low) order by p.d)
  from prices p
  where p.d >= current_date - days
    and p.product_id in (select c.product_id from cards c where c.product_id is not null)
  group by p.product_id
$$;

create or replace function history_counts()
returns table (product_id int, n bigint)
language sql stable as $$
  select product_id, count(*) from prices group by product_id
$$;

-- ---------- security: only signed-in users (just you) can read or write ----------
do $$
declare t text;
begin
  foreach t in array array['binders','catalog','cards','prices','market','settings','reports'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "signed in full access" on %I', t);
    execute format('create policy "signed in full access" on %I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- ---------- binder pages ----------
alter table cards   add column if not exists slot  int;   -- position in the binder: page = slot / 9, pocket = slot % 9
alter table binders add column if not exists pages int;
alter table binders add column if not exists layout jsonb;   -- display case size, e.g. {"rows": 3, "cols": 4}   -- page count you chose (the site keeps it even and at least 2)

create or replace function set_slots(ids uuid[], slots int[])
returns void language sql as $$
  update cards c set slot = s.slot
  from unnest(ids, slots) as s(id, slot)
  where c.id = s.id
$$;
grant execute on function set_slots(uuid[], int[]) to authenticated, service_role;
revoke execute on function set_slots(uuid[], int[]) from anon, public;

-- ---------- browse page ----------
alter table catalog add column if not exists color         text;     -- "Red" or "Red;Yellow"
alter table catalog add column if not exists card_type     text;     -- Leader, Character, Event, Stage
alter table catalog add column if not exists cost          int;
alter table catalog add column if not exists power         int;
alter table catalog add column if not exists counter       int;
alter table catalog add column if not exists life          int;
alter table catalog add column if not exists attribute     text;     -- Strike, Slash, Special, Wisdom, Ranged
alter table catalog add column if not exists subtypes      text;     -- "Straw Hat Crew;Supernovas"
alter table catalog add column if not exists description   text;     -- card text, plain
alter table catalog add column if not exists market        numeric;  -- today's market price
alter table catalog add column if not exists low           numeric;  -- today's lowest listing
alter table catalog add column if not exists set_published date;     -- when the set came out (for sorting)
create index if not exists catalog_market_idx on catalog (market);
create index if not exists catalog_set_idx    on catalog (set_code);
create index if not exists catalog_type_idx   on catalog (card_type);

-- Filter choices for the Browse page in one call.
create or replace function catalog_facets()
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'sets', (select coalesce(jsonb_agg(x order by x->>'published' desc nulls last, x->>'name'), '[]') from (
              select jsonb_build_object('code', set_code, 'name', set_name, 'published', max(set_published), 'count', count(*)) x
              from catalog group by set_code, set_name) s),
    'rarities',   (select coalesce(jsonb_agg(distinct rarity), '[]') from catalog where rarity is not null),
    'types',      (select coalesce(jsonb_agg(distinct card_type), '[]') from catalog where card_type is not null),
    'attributes', (select coalesce(jsonb_agg(distinct a), '[]') from catalog, unnest(string_to_array(attribute, ';')) a where attribute is not null),
    'colors',     (select coalesce(jsonb_agg(distinct c), '[]') from catalog, unnest(string_to_array(color, ';')) c where color is not null),
    'versions',   (select coalesce(jsonb_agg(distinct version), '[]') from catalog where version is not null)
  )
$$;
grant execute on function catalog_facets() to authenticated, service_role;
revoke execute on function catalog_facets() from anon, public;

-- ---------- table access for the API roles ----------
-- Newer Supabase projects don't grant these automatically for tables made in SQL.
-- Signed-in users (the website) and the service role (the daily job) get access; anonymous visitors get none.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on function card_history(int), history_counts() to authenticated, service_role;
revoke all on all tables in schema public from anon;
revoke execute on function card_history(int), history_counts() from anon, public;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;

-- ---------- starting data (copied from the Claude tracker) ----------
insert into settings (id, default_drop_pct, move_pct) values (1, 15, 5)
  on conflict (id) do nothing;

insert into binders (id, name, kind, sort, autofill) values
  ('leaders', 'Leader Masterset', 'masterset', 1,
     '{"rarity":"L","sets":"mainline","versions":["Standard","Alt art"]}'),
  ('pc',      'PC Binder',        'binder',    2, null),
  ('promos',  'Starter & Promo',  'binder',    3, null),
  ('case-1',  'Display Case 1',   'case',      4, null)
on conflict (id) do nothing;

insert into cards (binder_id, product_id, name, number, version, rarity, set_name, buy_below, added_at)
select 'pc', 680497, 'Bartholomew Kuma', 'OP12-119', 'Japanese Version 3rd Anniversary Set', 'SEC',
       'One Piece Promotion Cards', 30, '2026-12-07T16:15:21Z'
where not exists (select 1 from cards where product_id = 680497 and binder_id = 'pc');

insert into prices (product_id, d, market, low) values (680497, '2026-12-07', 36.38, 30)
  on conflict do nothing;

-- ---------- Custom card maker (same as migrations/006_custom_cards.sql) ----------

create table if not exists custom_cards (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default '',
  card_type   text not null default 'Character',  -- Leader, Character, Event, Stage, DON!!
  data        jsonb not null default '{}'::jsonb,  -- every field + art position + frame choice
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists custom_cards_updated_idx on custom_cards (updated_at desc);

alter table custom_cards enable row level security;
drop policy if exists "signed in full access" on custom_cards;
create policy "signed in full access" on custom_cards for all to authenticated using (true) with check (true);
grant select, insert, update, delete on custom_cards to authenticated, service_role;

-- Private storage bucket (only signed-in you can see the files). 8 MB per file.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('custom-cards', 'custom-cards', false, 8388608, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "custom cards read"   on storage.objects;
drop policy if exists "custom cards write"  on storage.objects;
drop policy if exists "custom cards update" on storage.objects;
drop policy if exists "custom cards delete" on storage.objects;
create policy "custom cards read"   on storage.objects for select to authenticated using (bucket_id = 'custom-cards');
create policy "custom cards write"  on storage.objects for insert to authenticated with check (bucket_id = 'custom-cards');
create policy "custom cards update" on storage.objects for update to authenticated using (bucket_id = 'custom-cards');
create policy "custom cards delete" on storage.objects for delete to authenticated using (bucket_id = 'custom-cards');
