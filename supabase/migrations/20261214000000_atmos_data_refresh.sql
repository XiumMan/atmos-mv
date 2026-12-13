-- ATMOS // MV — public Storage bucket for the prepared data files, and the schedule that refreshes them.
--
-- Before this runs, store your project's URL once (SQL editor):
--   select vault.create_secret('https://YOUR-PROJECT-REF.supabase.co', 'atmos_project_url');
-- The Edge Function "refresh" must be deployed (supabase functions deploy refresh).

-- 1. A public bucket: anyone can read the JSON files, only the service role (the function) can write them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('atmos', 'atmos', true, 20971520, array['application/json'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 2. Scheduling: pg_cron starts the jobs, pg_net makes the HTTP call to the function.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.atmos_refresh(part text)
returns bigint
language sql
security definer
set search_path = public, extensions
as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'atmos_project_url' limit 1)
           || '/functions/v1/refresh?part=' || part,
    headers := jsonb_build_object('content-type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 140000
  );
$$;
revoke all on function public.atmos_refresh(text) from public, anon, authenticated;

-- Forecasts, sea state and the GDACS storm list every 5 minutes; news every 15 minutes.
select cron.unschedule(jobname) from cron.job where jobname in ('atmos-refresh-fast', 'atmos-refresh-news');
select cron.schedule('atmos-refresh-fast', '*/5 * * * *', $$ select public.atmos_refresh('fast') $$);
select cron.schedule('atmos-refresh-news', '2-59/15 * * * *', $$ select public.atmos_refresh('news') $$);
