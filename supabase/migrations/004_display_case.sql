-- 2026-12-09: display case size (shelves × cards per shelf).
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run more than once.
alter table binders add column if not exists layout jsonb;  -- e.g. {"rows": 3, "cols": 4}
