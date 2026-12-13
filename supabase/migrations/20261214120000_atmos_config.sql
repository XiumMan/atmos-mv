-- ATMOS // MV — every list and setting the app uses, in tables you can edit (Table Editor or SQL).
-- The Edge Function "refresh" (part=config) turns them into one public file, atmos/config.json, which the dashboard,
-- the TV channel and the function itself read. Any edit to these tables asks for a new config.json straight away.
-- See docs/CONFIG.md for what each table and setting does.

create table if not exists public.atmos_settings (
  key text primary key,
  value jsonb not null,
  note text,
  updated_at timestamptz not null default now()
);
create table if not exists public.atmos_places (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('station','sea','hub','airport','tour','atoll','rain','greater_male','camera','webcam')),
  code text not null,
  name text not null,
  label text,
  atoll text,
  region text,
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  icao text,
  extra jsonb not null default '{}'::jsonb,
  sort int not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (kind, code)
);
create table if not exists public.atmos_news_sources (
  id text primary key,
  name text not null,
  lang text not null default 'en',
  kind text not null check (kind in ('outlet','social','google','link')),
  category text,
  urls text[],
  query text,
  icon text,
  take_all boolean not null default false,
  sort int not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
create table if not exists public.atmos_emergency (
  id bigint generated always as identity primary key,
  label text not null,
  number text not null,
  sort int not null default 0,
  active boolean not null default true
);
create table if not exists public.atmos_nakaiy (
  n int primary key check (n between 1 and 27),
  name text not null,
  name_dv text,
  start_month int not null check (start_month between 1 and 12),
  start_day int not null check (start_day between 1 and 31),
  end_month int not null check (end_month between 1 and 12),
  end_day int not null check (end_day between 1 and 31),
  monsoon text,
  weather text,
  source text
);
create table if not exists public.atmos_tv_scenes (
  id text primary key,
  title text not null,
  sub text,
  tag text,
  seconds int not null default 12,
  sort int not null default 0,
  enabled boolean not null default true
);
create table if not exists public.atmos_ticker (
  id bigint generated always as identity primary key,
  kind text not null default 'note' check (kind in ('note','now','alert','ok','news')),
  text text not null,
  sort int not null default 0,
  active boolean not null default true
);

-- Public facts only: anyone may read, only the service role (the function, or you in the dashboard) may write.
do $$ declare t text; begin
  foreach t in array array['atmos_settings','atmos_places','atmos_news_sources','atmos_emergency','atmos_nakaiy','atmos_tv_scenes','atmos_ticker'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "public read" on public.%I', t);
    execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
  end loop;
end $$;

-- The whole configuration as one JSON document (what config.json holds).
create or replace function public.atmos_config()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with s as (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) v from atmos_settings),
  p as (
    select kind, jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', code, 'code', code, 'name', name, 'label', label, 'atoll', atoll,
             'region', region, 'lat', lat, 'lon', lon, 'icao', icao)) || extra order by sort, id) items
    from atmos_places where active group by kind
  ),
  n as (
    select kind, jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', id, 'name', name, 'lang', lang, 'category', category, 'urls', to_jsonb(urls),
             'query', query, 'icon', icon, 'take_all', take_all)) order by sort, id) items
    from atmos_news_sources where active group by kind
  )
  select (select v from s)
    || jsonb_build_object(
      'v', 1,
      'at', (extract(epoch from now()) * 1000)::bigint,
      'places', coalesce((select jsonb_object_agg(kind, items) from p), '{}'::jsonb),
      'news', coalesce((select v -> 'news' from s), '{}'::jsonb)
              || coalesce((select jsonb_object_agg(case kind when 'outlet' then 'outlets' when 'link' then 'links' else kind end, items) from n), '{}'::jsonb),
      'tv', coalesce((select v -> 'tv' from s), '{}'::jsonb)
              || jsonb_build_object('scenes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'sub', sub, 'tag', tag, 'seconds', seconds) order by sort, id) from atmos_tv_scenes where enabled), '[]'::jsonb)),
      'nakaiy', coalesce((select v -> 'nakaiy' from s), '{}'::jsonb)
              || jsonb_build_object('list', coalesce((select jsonb_agg(jsonb_build_object('n', n, 'name', name, 'name_dv', name_dv, 'start', jsonb_build_array(start_month, start_day),
                   'end', jsonb_build_array(end_month, end_day), 'monsoon', monsoon, 'weather', weather) order by n) from atmos_nakaiy), '[]'::jsonb)),
      'ticker', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'text', text) order by sort, id) from atmos_ticker where active), '[]'::jsonb),
      'emergency', coalesce((select jsonb_agg(jsonb_build_object('label', label, 'number', number) order by sort, id) from atmos_emergency where active), '[]'::jsonb)
    );
$$;
revoke all on function public.atmos_config() from public, anon, authenticated;
grant execute on function public.atmos_config() to service_role;

-- Any change to these tables asks the function for a fresh config.json (a few seconds later).
create or replace function public.atmos_config_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$ begin perform public.atmos_refresh('config'); return null; end $$;
revoke all on function public.atmos_config_changed() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['atmos_settings','atmos_places','atmos_news_sources','atmos_emergency','atmos_nakaiy','atmos_tv_scenes','atmos_ticker'] loop
    execute format('drop trigger if exists atmos_config_changed on public.%I', t);
    execute format('create trigger atmos_config_changed after insert or update or delete on public.%I for each statement execute function public.atmos_config_changed()', t);
  end loop;
end $$;


-- ---------- seed ----------
-- public.atmos_seed(doc) fills empty tables from a document shaped like config.json, the values the app had built in
-- until now (supabase/seed/atmos-config.json in the repo). Rows that already exist are left as they are.
create or replace function public.atmos_seed(doc jsonb)
returns text
language plpgsql
security invoker
set search_path = public
as $f$
declare k text; r jsonb; i int;
begin
  foreach k in array array['app','home','marine','storm','alerts','models','grids','sources','music'] loop
    if doc ? k then insert into atmos_settings (key, value) values (k, doc -> k) on conflict (key) do nothing; end if;
  end loop;
  insert into atmos_settings (key, value) values ('tv', (doc -> 'tv') - 'scenes') on conflict (key) do nothing;
  insert into atmos_settings (key, value) values ('news', (doc -> 'news') - array['outlets','social','google','links']) on conflict (key) do nothing;
  insert into atmos_settings (key, value) values ('nakaiy', (doc -> 'nakaiy') - 'list') on conflict (key) do nothing;
  for k in select jsonb_object_keys(doc -> 'places') loop
    i := 0;
    for r in select * from jsonb_array_elements(doc -> 'places' -> k) loop
      i := i + 10;
      insert into atmos_places (kind, code, name, label, atoll, region, lat, lon, icao, extra, sort)
      values (k, coalesce(r ->> 'code', r ->> 'id'), r ->> 'name', r ->> 'label', r ->> 'atoll', r ->> 'region', (r ->> 'lat')::float8, (r ->> 'lon')::float8, r ->> 'icao',
              r - array['code','id','name','label','atoll','region','lat','lon','icao'], i)
      on conflict (kind, code) do nothing;
    end loop;
  end loop;
  i := 0;
  for r in select x from jsonb_array_elements(coalesce(doc -> 'news' -> 'outlets', '[]') || coalesce(doc -> 'news' -> 'social', '[]') || coalesce(doc -> 'news' -> 'google', '[]') || coalesce(doc -> 'news' -> 'links', '[]')) x loop
    i := i + 10;
    insert into atmos_news_sources (id, name, lang, kind, category, urls, query, icon, take_all, sort)
    values (r ->> 'id', r ->> 'name', coalesce(r ->> 'lang', 'en'), r ->> 'kind', r ->> 'category',
            case when r ? 'urls' then array(select jsonb_array_elements_text(r -> 'urls')) end, r ->> 'query', r ->> 'icon', coalesce((r ->> 'take_all')::bool, false), i)
    on conflict (id) do nothing;
  end loop;
  if not exists (select 1 from atmos_emergency) then
    insert into atmos_emergency (label, number, sort) select x ->> 'label', x ->> 'number', (x ->> 'sort')::int from jsonb_array_elements(doc -> 'emergency') x;
  end if;
  if not exists (select 1 from atmos_ticker) then
    insert into atmos_ticker (kind, text, sort) select x ->> 'kind', x ->> 'text', (x ->> 'sort')::int from jsonb_array_elements(doc -> 'ticker') x;
  end if;
  insert into atmos_nakaiy (n, name, name_dv, start_month, start_day, end_month, end_day, monsoon, weather, source)
  select (x ->> 'n')::int, x ->> 'name', x ->> 'name_dv', (x -> 'start' ->> 0)::int, (x -> 'start' ->> 1)::int, (x -> 'end' ->> 0)::int, (x -> 'end' ->> 1)::int,
         x ->> 'monsoon', x ->> 'weather', x ->> 'source'
  from jsonb_array_elements(doc -> 'nakaiy' -> 'list') x on conflict (n) do nothing;
  insert into atmos_tv_scenes (id, title, sub, tag, seconds, sort, enabled)
  select x ->> 'id', x ->> 'title', x ->> 'sub', x ->> 'tag', (x ->> 'seconds')::int, coalesce((x ->> 'sort')::int, 0), coalesce((x ->> 'enabled')::bool, true)
  from jsonb_array_elements(doc -> 'tv' -> 'scenes') x on conflict (id) do nothing;
  return 'seeded';
end $f$;
revoke all on function public.atmos_seed(jsonb) from public, anon, authenticated;


-- ---------- schedule for the files that used to come from the GitHub Action ----------
select cron.unschedule(jobname) from cron.job where jobname in ('atmos-refresh-config', 'atmos-refresh-bulletins', 'atmos-refresh-grid', 'atmos-refresh-islands');
select cron.schedule('atmos-refresh-config', '7 * * * *', $$ select public.atmos_refresh('config') $$);
select cron.schedule('atmos-refresh-bulletins', '4,34 * * * *', $$ select public.atmos_refresh('bulletins') $$);
select cron.schedule('atmos-refresh-grid', '9,24,39,54 * * * *', $$ select public.atmos_refresh('grid') $$);
select cron.schedule('atmos-refresh-islands', '41 */3 * * *', $$ select public.atmos_refresh('islands') $$);

