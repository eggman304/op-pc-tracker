-- 2026-12-09: start the daily job from Supabase on time each morning.
-- GitHub's own schedule can run hours late or not at all, so pg_cron calls GitHub's API at 11:41 UTC
-- (6:41 AM Eastern in winter, 7:41 AM in summer) to start the "Daily price check" workflow.
-- Replace PASTE_GITHUB_TOKEN_HERE with a fine-grained GitHub token that has
-- "Actions: Read and write" on eggman304/op-pc-tracker only. It's stored encrypted in Supabase Vault.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Saves the token, or replaces it if one was saved before (safe to run again).
do $$
declare sid uuid;
begin
  select id into sid from vault.secrets where name = 'github_dispatch_token';
  if sid is null then
    perform vault.create_secret('PASTE_GITHUB_TOKEN_HERE', 'github_dispatch_token', 'Starts the daily price check workflow');
  else
    perform vault.update_secret(sid, 'PASTE_GITHUB_TOKEN_HERE');
  end if;
end $$;

select cron.schedule('op-daily-report', '41 11 * * *', $job$
  select net.http_post(
    url     := 'https://api.github.com/repos/eggman304/op-pc-tracker/actions/workflows/daily.yml/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'github_dispatch_token'),
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'op-pc-tracker'),
    body    := '{"ref":"main","inputs":{"auto":"true"}}'::jsonb
  );
$job$);

select jobname, schedule, active from cron.job;
