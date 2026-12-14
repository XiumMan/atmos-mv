# ATMOS // MV settings

Nothing the app shows is fixed in the code any more. Islands, stations, airports, the TV scenes and their timings,
alert thresholds, ticker notes, emergency numbers, news sources, data source addresses and the nakaiy calendar all
live in Supabase and reach the app as one public file:

```
https://prtoreekxhmvtqpycynu.supabase.co/storage/v1/object/public/atmos/config.json
```

The dashboard and the TV channel read it when they start (`src/config.ts`). The `refresh` Edge Function reads it too,
so the stations it asks Open-Meteo about are the same ones the app shows.

## Where the values come from

1. **Supabase tables** (below). Edit them in the Supabase Table Editor or with SQL. Any change asks the function for a
   new `config.json` a few seconds later; open pages pick it up the next time they load.
2. **Starting settings**, `supabase/seed/atmos-config.json`, used only while the tables don't exist. The site publishes
   a copy at `/atmos-seed.json` for the function to read.
3. **A copy built into the site**, used only when Supabase can't be reached at all. The build takes it from Supabase
   (`VITE_DATA_URL` + `config.json`), or from the starting settings when Supabase isn't reachable at build time.
   The browser also keeps the last `config.json` it read, so a short outage changes nothing.

## Tables (`supabase/migrations/20261214120000_atmos_config.sql`)

| Table | What it holds |
|---|---|
| `atmos_settings` | One row per group, `value` is JSON: `app` (name, time zone and its label), `home` (the home island), `marine`, `storm` (current storm name, watch boxes, how fresh an IMD fix must be), `alerts` (thresholds for dashboard, TV and ticker alerts), `models`, `grids`, `sources` (every data and map address), `news` (keywords, limits), `tv` (welcome text, notes, timings, map boxes), `music` (the song file) |
| `atmos_places` | Every place, by `kind`: `station` (TV and forecast stations), `sea` (sea-state points), `hub`, `airport` (with `icao` for METARs), `tour` (the TV fly-over stops, in order), `atoll`, `rain`, `greater_male`, `camera`, `webcam`. Untick `active` to hide one; `sort` sets the order |
| `atmos_news_sources` | News outlets, social searches and links for the feed |
| `atmos_emergency` | Emergency numbers shown in the footer, on the TV welcome card and in the ticker |
| `atmos_tv_scenes` | The TV channel's screens: `id`, `title`, `sub`, `seconds`, `tag`, `sort`, `enabled`. Untick `enabled` to drop a screen, change `sort` to reorder |
| `atmos_ticker` | The notes that run along the bottom of the TV between the weather lines |
| `atmos_nakaiy` | The 27 nakaiy with start and end dates, monsoon, usual weather and source |

Everyone can read these tables (they are public facts). Only the service role, which means the function or you in the
Supabase dashboard, can change them. No key that can write is ever sent to the browser or to Vercel.

### Examples

```sql
-- change the title on the TV welcome card
update atmos_settings set value = jsonb_set(value, '{intro,title}', '"Welcome to ATMOS MV TV"') where key = 'tv';
-- hold each island on the TV fly-over for 6 seconds on a TV
update atmos_settings set value = jsonb_set(value, '{tour_hold_ms_tv}', '6000') where key = 'tv';
-- make the tide screen last 20 seconds, and switch the METAR screen off
update atmos_tv_scenes set seconds = 20 where id = 'tide';
update atmos_tv_scenes set enabled = false where id = 'metar';
-- add an island to the fly-over
insert into atmos_places (kind, code, name, atoll, lat, lon, sort) values ('tour', 'fuvahmulah', 'Fuvahmulah', 'Gnaviyani', -0.298, 73.424, 95);
```

To set up the tables on a new project, run the migration and then fill them once:

```sql
select public.atmos_seed('<paste supabase/seed/atmos-config.json here>'::jsonb);
select public.atmos_refresh('config');
```

## TV screens

| id | Screen |
|---|---|
| `now` | Home island now |
| `tour` | Fly-over of the islands in `atmos_places` kind `tour`; at each island the map tilts into a 3D view with clouds, sun, rain or thunder from its current weather |
| `atolls` | Stations across the atolls |
| `wind` | Full-screen infrared-camera wind scan that visits stations one by one, with knots, gusts and what the wind suits |
| `swell` | Animated swell, second swell and wind waves, with height, period and direction, and a 48-hour chart |
| `tide` | Sea level chart with the next highs and lows. **Model estimate** from Open-Meteo Marine (`sea_level_height_msl`), not official tide tables |
| `metar` | Airport reports for the airports in `atmos_places` |
| `sat` | Full-screen Himawari infrared loop panning north to south over the Maldives |
| `sea` | Sea state for each sea point |
| `h24`, `week` | Next 24 hours, 7-day outlook |
| `nakaiy` | The current nakaiy on a 27-part wheel, its dates, day count, monsoon and usual weather |
| `trop` | Tropical watch (GDACS and IMD) |

`?scene=<id>` on `live.html` pins one screen.

### TV scene settings (`atmos_settings` key `tv`)

| Key | What it changes |
|---|---|
| `island3d` | 3D island view on the tour: `enabled`, `tilt_deg`, `perspective`, `scale`, `orbit_deg`, `tilt_ms`, `zoom_out` (how far the camera pulls back over the island, in map zoom levels; 1 = twice as wide), `cloud_scale`, `spread`, `clouds_path` (cloud pictures rendered in Blender by `scripts/blender/clouds.py`) |
| `island3d.diorama` | The raised island model built from each island's satellite picture: `enabled`, `zoom` (picture detail, 15), `radius_km` (area read around the capital), `trees_tv` / `trees_phone` and `buildings_tv` / `buildings_phone` (how many are drawn), `height_x` (height exaggeration), `shore_m` (shore height in metres), `tree_m`, `zoom_in_max` / `zoom_out_max` (how far the camera may move to fit the island), `trees_path` (palm and tree pictures rendered in Blender by `scripts/blender/trees.py`). Buildings and trees stand where the picture shows roofs and green, but their heights, shapes and wall colours are stylised. `waves` (shore swell rings and open-sea crests that move with the wind), `wave_reach` (how far out the rings start, share of the screen), `wind_arrow` and `arrow_size` (the floating 3D wind arrow), `name_size` (the island name in 3D, share of the screen), `shore_min_cells` (smallest piece of land that gets a shore and wave rings, in picture cells, 40, so reef specks stay flat). The capital's pin is moved to the nearest land in the picture if the listed spot is in the water; `?diag` shows by how many metres, so a wrong spot in `atmos_places` shows up. |
| `island3d.fair_clouds` | `true`: clear and partly cloudy stops use the loose fair-weather clouds (`fw1`–`fw4`) instead of the rounder heaps |
| `leader_labels`, `labels_zoom` | Over the whole country, atoll names stand in two columns, left and right in turn, on lines to their pins; they fade out between the two map zooms in `labels_zoom` ([8.2, 9.2]) |
| `swell_cutaway`, `swell_height_x`, `swell_speed`, `shore_path` | The swell scene's 3D shore cut-away (rendered by `scripts/blender/shore.py`): on/off, how much taller than true the swell is drawn (1.4), how much faster than real time it moves (1.4), where the pictures are |
| `intro` | Switching the TV on (replaces the old welcome card): `enabled`, `title`, `ms` (length), `max_wait_ms` (longest wait for the weather), `sound` (offer “Tap anywhere for sound”), `sound_hint_ms` |
| `landscape_on_phones` | `true`: phones always show the channel in landscape; an upright phone shows it turned on its side (phone browsers can't lock the screen's orientation) |
| `landscape_max_px` | Screens whose short side is under this many pixels count as phones for `landscape_on_phones` (600) |
| `wind_ir` | Wind scan: `box` [west, south, east, north], `max_kt` (top of the colour scale), `max_targets`, `hold_ms_tv`, `hold_ms_phone`, `fly_ms`, `view_km`, `land_mix` |
| `wind_uses` | The activity chips on the wind card: each has `label`, optional `min`/`max` knots, `max_gust`, and `warn_above` with `warn` text |
| `satellite_full` | Satellite pan: `zoom`, `box`, `lon`, `north`, `south`, `view_deg_tv`, `view_deg_phone`, `frame_ms` |

## Nakaiy dates and sources

The nakaiy calendar is the traditional Maldivian calendar of 27 periods of about 13 to 14 days, tied to the monsoons
(Iruvai, the north-east monsoon, and Hulhangu, the south-west monsoon). The dates in `atmos_nakaiy` follow:

- Shahee Ilyas, *Nakaiy Nevi*, nakaiy list: https://shaheeilyas.com/nakaiynevi/list/
- Elysian Maldives, Nakaiy monsoon calendar: https://elysianmaldives.com/nakaiy-monsoon-calendar/
- Laamu Dive & Surf, "And what about the weather?": https://laamudiveandsurf.wordpress.com/and-what-about-the-weather/
- The classic reference these draw on: Hassan Ahmed Maniku, *Vanavaru 2: Nakaiy* (1989).

Dates differ by a day between sources, and the weather for each nakaiy is traditional knowledge, not a forecast.
