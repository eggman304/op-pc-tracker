-- 2026-12-18: card details for the Browse page (filters like TCGplayer's) and current prices.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run more than once.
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
