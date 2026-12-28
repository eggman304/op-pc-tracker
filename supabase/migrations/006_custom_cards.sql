-- 2026-12-28: Custom card maker — saved custom cards plus a private bucket for your uploaded art and frame templates.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run more than once.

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
