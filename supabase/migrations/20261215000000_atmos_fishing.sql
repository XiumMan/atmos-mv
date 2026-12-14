-- ATMOS // MV — fishing spots and the sources behind them.
-- Two tables, the fishing settings, the TV screen, and the schedule for the Edge Function "fishing".
--   atmos_fishing_sources  where each piece of fishing data comes from, its address, licence and credit, on/off,
--                          and how the last read went
--   atmos_fishing_spots    the spots on the map: official FAD positions copied from the Ministry of Fisheries lists
--                          (official = true), and any spot you add by hand (manual = true; the copy never changes it)
-- Everyone can read both (public facts); only the service role (the function, or you in the dashboard) can change them.

create table if not exists public.atmos_fishing_sources (
  id text primary key,
  name text not null,
  kind text not null,                 -- fad_list | marine | wind | chlorophyll | bathymetry | reference | effort
  url text,                           -- the address the function reads ({lat} {lon} {n} {s} {w} {e} {stride} are filled in)
  page text,                          -- the page to credit and link to
  config jsonb not null default '{}', -- options for this source
  licence text,
  attribution text,
  official boolean not null default false,
  enabled boolean not null default true,
  sort int not null default 0,
  notes text,
  last_ok timestamptz,
  last_error text,
  last_rows int,
  last_detail jsonb
);

create table if not exists public.atmos_fishing_spots (
  id bigint generated always as identity primary key,
  source_id text references public.atmos_fishing_sources(id) on delete set null,
  code text not null,                 -- the ministry's FAD code, e.g. 01-01D08B, or your own name for a manual spot
  kind text not null,                 -- fad_tuna | fad_sport | spot
  name text,
  name_raw text,                      -- the name column as it came out of the PDF (old Thaana font, not readable yet)
  lat double precision not null,
  lon double precision not null,
  cell text,                          -- the half-degree square, e.g. 08B
  distance text,                      -- the distance column as printed in the list (unit not readable)
  deployed_on date,
  position_note text,                 -- how the position was read, when there was any doubt
  official boolean not null default false,
  manual boolean not null default false,
  active boolean not null default true,
  notes text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  unique (source_id, code)
);
create index if not exists atmos_fishing_spots_active on public.atmos_fishing_spots (active, kind);

do $$ declare t text; begin
  foreach t in array array['atmos_fishing_sources','atmos_fishing_spots'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "public read" on public.%I', t);
    execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
  end loop;
end $$;

-- calling the function (same pattern as atmos_refresh)
create or replace function public.atmos_fishing_run(part text)
returns bigint
language sql
security definer
set search_path = public, extensions
as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'atmos_project_url' limit 1)
           || '/functions/v1/fishing?part=' || part,
    headers := jsonb_build_object('content-type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 140000
  );
$$;
revoke all on function public.atmos_fishing_run(text) from public, anon, authenticated;

-- editing a spot rebuilds fishing.json a few seconds later
create or replace function public.atmos_fishing_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.atmos_fishing_run('build'); return null; end $$;
revoke all on function public.atmos_fishing_changed() from public, anon, authenticated;
drop trigger if exists atmos_fishing_changed on public.atmos_fishing_spots;
create trigger atmos_fishing_changed after insert or update or delete on public.atmos_fishing_spots
  for each statement execute function public.atmos_fishing_changed();

-- the ministry's lists once a day (03:20 Malé time), sea, wind and chlorophyll every 3 hours
select cron.unschedule(jobname) from cron.job where jobname in ('atmos-fishing-sync', 'atmos-fishing-conditions');
select cron.schedule('atmos-fishing-sync', '20 22 * * *', $$ select public.atmos_fishing_run('sync') $$);
select cron.schedule('atmos-fishing-conditions', '40 */3 * * *', $$ select public.atmos_fishing_run('conditions') $$);

-- ---------- starting rows (existing rows are left as they are) ----------
insert into public.atmos_fishing_sources (id, name, kind, url, page, config, licence, attribution, official, enabled, sort, notes) values
('mofa_fad', 'Ministry of Fisheries and Ocean Resources: FAD position lists', 'fad_list',
  'https://fisheries.gov.mv/fad', 'https://fisheries.gov.mv/fad',
  '{"lists": {"D": "fad_tuna", "V": "fad_sport"}, "link_pattern": "kadhu[^/]*\\.pdf$", "max_files": 6, "min_rows": 20}',
  'Published by the Ministry; no open licence stated (all rights reserved). Shown with credit and a link to the Ministry''s page.',
  'FAD positions: Ministry of Fisheries and Ocean Resources, Maldives', true, true, 10,
  'Two PDF lists: tuna (pole-and-line) FADs and sport FADs. Each position is checked against the half-degree square in its FAD code; a position that does not fit is left out and listed in last_detail.'),
('open_meteo_marine', 'Open-Meteo Marine: waves, sea temperature, currents', 'marine',
  'https://marine-api.open-meteo.com/v1/marine?latitude={lat}&longitude={lon}&hourly=wave_height,swell_wave_height,sea_surface_temperature,ocean_current_velocity,ocean_current_direction&forecast_days=3&timeformat=unixtime&timezone=GMT',
  'https://open-meteo.com/en/docs/marine-weather-api', '{}', 'CC BY 4.0', 'Weather data by Open-Meteo.com', false, true, 20, 'Model forecast for the middle of each half-degree square.'),
('open_meteo_wind', 'Open-Meteo: wind and gusts', 'wind',
  'https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m&wind_speed_unit=kn&forecast_days=3&timeformat=unixtime&timezone=GMT',
  'https://open-meteo.com/', '{}', 'CC BY 4.0', 'Weather data by Open-Meteo.com', false, true, 30, null),
('noaa_chl', 'NOAA CoastWatch: chlorophyll from satellites (gap-filled, daily)', 'chlorophyll',
  'https://coastwatch.pfeg.noaa.gov/erddap/griddap/noaacwNPPN20S3ASCIDINEOF2kmDaily.csv?chlor_a%5B(last)%5D%5B(0.0)%5D%5B({n}):{stride}:({s})%5D%5B({w}):{stride}:({e})%5D',
  'https://coastwatch.pfeg.noaa.gov/erddap/griddap/noaacwNPPN20S3ASCIDINEOF2kmDaily.html',
  '{"stride": 3, "min_depth_m": -200, "min_pixels": 4}', 'Public domain (NOAA, CC0 1.0)', 'Chlorophyll: NOAA CoastWatch, VIIRS and OLCI, DINEOF gap-filled', false, true, 40,
  'Greener water means more plankton, the start of the food chain that bait fish and tuna follow. The science-quality data run a few weeks behind. Water shallower than min_depth_m is left out, because reefs and lagoons look green from space.'),
('etopo', 'NOAA ETOPO1 sea depths (to mask reefs and lagoons)', 'bathymetry',
  'https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.csv?altitude%5B({s}):3:({n})%5D%5B({w}):3:({e})%5D',
  'https://coastwatch.pfeg.noaa.gov/erddap/info/etopo180/index.html', '{"step": 0.05}', 'Public domain (NOAA NCEI)', 'Depths: NOAA ETOPO1', false, true, 50, 'Read once and kept.'),
('ref_ime', 'Su, Wijeratne and Pattiaratchi (2021), Monsoon influence on the island mass effect around the Maldives and Sri Lanka, Frontiers in Marine Science 8:645672', 'reference',
  null, 'https://www.frontiersin.org/articles/10.3389/fmars.2021.645672/full', '{}', 'CC BY 4.0', null, false, true, 90,
  'Richer (greener) water sits downstream of the atolls: on the west side in the north-east monsoon and the east side in the south-west monsoon.'),
('ref_fad', 'Use of anchored FADs in the Maldives (IOTC-2019-WPTT21-58)', 'reference',
  null, 'https://iotc.org/sites/default/files/documents/2019/10/IOTC-2019-WPTT21-58.pdf', '{}', null, null, false, true, 91,
  'About 50 to 56 anchored FADs in about 2,000 m of water, about 12 nautical miles off the atoll reef, visited by fishers almost daily.'),
('ref_bait', 'Anderson, The Maldivian tuna livebait fishery: status and trends (FAO)', 'reference',
  null, 'https://www.fao.org/4/x5623e/x5623e0k.htm', '{}', null, null, false, true, 92,
  'Livebait catches were best on moonless nights.'),
('gfw', 'Global Fishing Watch: fishing effort seen from ships'' tracking signals', 'effort',
  'https://gateway.api.globalfishingwatch.org/v3/4wings/report', 'https://globalfishingwatch.org/our-apis/', '{}', 'CC BY-NC 4.0', 'Global Fishing Watch', false, false, 95,
  'Not used yet: needs a free API token from a Global Fishing Watch account. Many Maldivian boats carry no tracking signal, so it would show only part of the fleet.')
on conflict (id) do nothing;

insert into public.atmos_settings (key, value) values ('fishing', $j${
  "enabled": true,
  "file": "fishing.json",
  "grid": { "box": [72.0, -1.0, 74.5, 8.0], "cell_deg": 0.5 },
  "conditions_every_h": 3, "sync_every_h": 20, "chl_every_h": 20,
  "daylight_h": [6, 18], "days": 3, "top_n": 5, "near_kind": "atoll",
  "thresholds": { "wave_ok_m": 1.25, "wave_no_m": 2.5, "wind_ok_kt": 12, "wind_no_kt": 22, "gust_no_kt": 30 },
  "weights": { "sea": 0.5, "chl": 0.5 },
  "ratings": { "good": 70, "fair": 50 },
  "rating_labels": { "good": "Good", "fair": "Fair", "poor": "Poor", "rough": "Too rough" },
  "rating_colors": { "good": "#34d399", "fair": "#fbbf24", "poor": "#94a3b8", "rough": "#f87171" },
  "kinds": {
    "fad_tuna": { "label": "Tuna FAD", "color": "#38bdf8", "note": "Anchored FADs for pole-and-line and other tuna fishing, mostly about 12 nautical miles off the reef in deep water" },
    "fad_sport": { "label": "Sport FAD", "color": "#f472b6", "note": "FADs on the Ministry's sport fishing list" },
    "spot": { "label": "Spot", "color": "#facc15", "note": "Added by hand" }
  },
  "seasons": [
    { "months": [12, 1, 2, 3, 4], "name": "North-east monsoon (Iruvai)", "side": "west", "text": "In the north-east monsoon the greener, richer water usually lies on the west side of the atolls, downstream of the current." },
    { "months": [5, 6, 7, 8, 9, 10], "name": "South-west monsoon (Hulhangu)", "side": "east", "text": "In the south-west monsoon the greener, richer water usually lies on the east side of the atolls, downstream of the current." },
    { "months": [11], "name": "Change of monsoon", "side": null, "text": "The monsoon is turning, so the richer side of the atolls can be either." }
  ],
  "moon_note": "Dark, moonless nights were when livebait catches were best. The moon is not part of the area ratings.",
  "note": "FAD positions are the Ministry of Fisheries' published lists. The area ratings are an estimate from forecast waves and wind and from satellite chlorophyll, not a catch forecast. Check the sea and weather warnings before going out.",
  "tv": { "list": 5, "map_image": "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?bbox={w},{s},{e},{n}&bboxSR=4326&imageSR=4326&size={wpx},{hpx}&format=jpg&f=image", "map_credit": "Imagery: Esri, Maxar, Earthstar Geographics" }
}$j$::jsonb) on conflict (key) do nothing;

insert into public.atmos_tv_scenes (id, title, sub, tag, seconds, sort, enabled)
values ('fish', 'Fishing', 'FADs and where the sea looks best', 'FISH', 18, 95, false)
on conflict (id) do nothing;
