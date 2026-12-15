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
| `moon` | The moon tonight as a globe lit for its real phase (NASA moon map), how much is lit, its age, the next moonrise and moonset, the next four main phases, and the Islamic date. All calculated with SunCalc for `tv.moon_place` (default home); the Islamic date is calculated (Umm al-Qura) and the official month starts with the sighting, so it can differ by a day |
| `trop` | Tropical watch (GDACS and IMD) |

`?scene=<id>` on `live.html` pins one screen.

### TV scene settings (`atmos_settings` key `tv`)

| Key | What it changes |
|---|---|
| `island3d` | 3D island view on the tour: `enabled`, `tilt_deg`, `perspective`, `scale`, `orbit_deg`, `tilt_ms`, `zoom_out` (how far the camera pulls back over the island, in map zoom levels; 1 = twice as wide), `cloud_scale`, `spread`, `clouds_path` (cloud pictures rendered in Blender by `scripts/blender/clouds.py`) |
| `island3d.diorama` | The raised island model built from each island's satellite picture: `enabled`, `zoom` (picture detail, 15), `radius_km` (area read around the capital), `trees_tv` / `trees_phone` and `buildings_tv` / `buildings_phone` (how many are drawn), `height_x` (height exaggeration), `shore_m` (shore height in metres), `tree_m`, `zoom_in_max` / `zoom_out_max` (how far the camera may move to fit the island), `trees_path` (palm and tree pictures rendered in Blender by `scripts/blender/trees.py`). Buildings and trees stand where the picture shows roofs and green, but their heights, shapes and wall colours are stylised. `waves` (shore swell rings and open-sea crests that move with the wind), `wave_reach` (how far out the rings start, share of the screen), `wind_arrow` and `arrow_size` (the floating 3D wind arrow), `name_size` (the island name in 3D, share of the screen), `shore_min_cells` (smallest piece of land that gets a shore and wave rings, in picture cells, 40, so reef specks stay flat). The capital's pin is moved to the nearest land in the picture if the listed spot is in the water; `?diag` shows by how many metres, so a wrong spot in `atmos_places` shows up. |
| `island3d.fair_clouds` | `true`: clear and partly cloudy stops use the loose fair-weather clouds (`fw1`–`fw4`) instead of the rounder heaps |
| `overview_regions`, `regions` | `true` (default): over the whole country the map is labelled by part of the country, each with a bracket beside its atolls, instead of every atoll name. `regions` lists them: `name`, `min_lat`, `max_lat` (default Northern from 5.0°N, Central 2.6° to 5.0°N, Southern below 2.6°N) |
| `overview_imagery`, `overview_enhance` | `true` (default): the whole-country view uses the satellite imagery (not the dark map), brightened so the atolls stand out |
| `leader_labels`, `labels_zoom` | With `overview_regions` off: atoll names stand in two columns, left and right in turn, on lines to their pins. Labels fade out between the two map zooms in `labels_zoom` ([8.2, 9.2]) |
| `overview_hold_ms`, `overview_push`, `overview_pins` | The opening map of the whole country stays `overview_hold_ms` (4500) before the flight starts, drifting slowly in by `overview_push` (0.14) of a zoom level. It shows no dots; `overview_pins: true` brings back a dot for every atoll capital |
| `tile_check`, `tile_even`, `tile_even_from`, `tile_even_max`, `tile_whole` | Satellite tiles on the tour: `tile_check` (true) skips Esri's grey "no imagery yet" squares and shows the level above instead; `tile_even` (true) evens each close-up tile's colour against the wider picture from zoom `tile_even_from` (12), within the gains in `tile_even_max` ([0.78, 1.3]); `tile_whole` (true) keeps showing one sharpness level until the next one has loaded for the whole view, so tiles don't pop in one by one |
| `island3d.shadow_scale`, `island3d.shadow_alpha` | Cloud shadows: the cloud's own outline flattened onto the map, this share of the cloud's size (0.85) and this dark (0.36) |
| `island3d.diorama.footprint`, `floors_small`, `night_light`, `roof_texture` | Buildings: roof size as a share of the picture cell (0.46), how tall small houses get (1.4), how much light the island keeps at night (0.66, matched by the map around it), and `roof_texture` (true) puts the satellite picture's own roof on each building |
| `swell_reduced_speed`, `swell_min_drawn_m` | The swell cut-away keeps moving at this share of its speed when the device asks for reduced motion (0.5; 0 stops it), and draws the swell at least this high (0.9 m a side) so small swells still show; the label gives the true height |
| `moon_real_sky`, `moon_place`, `moon_earthshine`, `moon_relief`, `moon_contrast`, `space_hd_px`, `sun_whiten`, `sun_boost`, `sun_disc_ratio` | Moon and sun in the 3D island sky: `moon_real_sky` (true) shows the moon only while it is above the horizon at `moon_place` ([lat, lon], default home), lit for its real phase; `moon_earthshine` (0.09) how faint the dark side is; `moon_relief` (0.6) how strongly NASA's height map shades craters, rims and mountains (0 = flat; drawn deeper than the real moon so it reads on a screen, and softer at full moon); `moon_contrast` (1.15) the moon map's contrast (1 = as NASA made it); `space_hd_px` the moon map's width on TVs (2048, phones 1024); the sun picture is lifted towards white-gold by `sun_whiten` (0.65) and `sun_boost` (0.45); `sun_disc_ratio` (0.941) is the sun's size in the SDO picture. The pictures are fetched at build time: NASA's CGI Moon Kit colour map and LOLA height map (NASA's Scientific Visualization Studio) and the latest SDO/HMI picture (courtesy of NASA/SDO and the AIA, EVE, and HMI science teams), all public domain. If NASA can't be reached during a build, each picture is retried, then copied from the GitHub Pages site and then the live Vercel site; the TV also tries the GitHub Pages copy if this site's copy is missing. Only with none of these is a plain moon or sun drawn |
| `city` | Malé and Hulhumalé drawn from the real city model at the Malé stop: `enabled`, `hold_ms`, `height_x`, `tree_scale`, `roofs`, `roof_zoom`, `first`, `second`, `glide`, `glide_from`, `glide_to`, `fit`, `labels`. See `docs/CITY3D.md` for what each does and what is measured or stylised |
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

## Fishing (`supabase/migrations/20261215000000_atmos_fishing.sql`)

The Supabase Edge Function `fishing` (`supabase/functions/fishing`) writes `fishing.json` to the public bucket. The
dashboard's **Fishing** tab (`js/10-fishing.js`) and the TV's fishing scene (`js/live-fish.js`) read it.

What is official and what is an estimate are kept apart:

- **FAD positions are official.** They are copied from the Ministry of Fisheries and Ocean Resources' published FAD
  lists (PDF, read once a day). Each position is checked against the half-degree square in its FAD code; a position
  that does not fit is left out and listed in `atmos_fishing_sources.last_detail.rejected`.
- **Area ratings are an estimate**, not a catch forecast. Each half-degree square is scored from forecast waves and
  wind (Open-Meteo) and satellite water colour (NOAA chlorophyll, shallow reef water masked with ETOPO depths).

| Table | What it holds |
|---|---|
| `atmos_fishing_sources` | Each data source: address, `config`, licence, credit (`attribution`), `official`, `enabled`, and the result of its last run (`last_ok`, `last_error`, `last_rows`, `last_detail`) |
| `atmos_fishing_spots` | The spots. Rows copied from the ministry have `official = true`. A spot added by hand gets `manual = true` and is never changed by the copy. A FAD that drops off the ministry's list is switched off (`active = false`), not deleted |

Any change to either table rebuilds `fishing.json` within seconds (trigger `atmos_fishing_changed`).

Schedules (pg_cron, calling `atmos_fishing_run(part)`): `atmos-fishing-sync` once a day reads the ministry lists;
`atmos-fishing-conditions` every 3 hours refreshes sea, wind and water colour. To read the lists again now:
`update atmos_fishing_sources set last_ok = null where id = 'mofa_fad'; select atmos_fishing_run('sync');`

### Fishing settings (`atmos_settings` key `fishing`)

| Key | What it does |
|---|---|
| `enabled` | `false` stops the function |
| `file` | Name of the file in the bucket (`fishing.json`) |
| `grid` | `box` [west, south, east, north] and `cell_deg` (0.5, the ministry's own squares) |
| `thresholds` | `wave_ok_m`, `wave_no_m`, `wind_ok_kt`, `wind_no_kt`, `gust_no_kt`: calm enough, and too rough |
| `weights` | How much the sea (`sea`) and the water colour (`chl`) count in the score |
| `ratings`, `rating_labels`, `rating_colors` | Score needed for good and fair; the words and colours shown |
| `top_n`, `top_max_km` | How many best areas to list, and how far from an atoll's capital they may be (60 km) |
| `daylight_h`, `days` | Hours of the day used for the days ahead, and how many days |
| `kinds` | Label and colour for each kind of spot (`fad_tuna`, `fad_sport` …) |
| `seasons`, `moon_note`, `note` | Season text by month, the moon line, and the note shown under the list |
| `sync_every_h`, `conditions_every_h`, `chl_every_h` | Least time between runs |
| `tv` | The TV scene: `list` (rows shown), `map_image` (satellite picture address), `tour` (the flight to each best area: `overview_s`, `fly_s`, `stop_s` seconds, `zoom_deg` height of the close view in degrees, `stops`; `false` keeps the whole-country view). Keep the scene's `seconds` in `atmos_tv_scenes` at least `overview_s + stops × (fly_s + stop_s) + fly_s` (30 now) |

The TV scene is the row `fish` in `atmos_tv_scenes`.

Sources and licences: the ministry's FAD lists carry no open licence and are credited and linked; Open-Meteo is
CC BY 4.0; NOAA CoastWatch chlorophyll and ETOPO are US government public domain; the satellite picture under the
TV map is Esri World Imagery, credited on screen. Global Fishing Watch (`gfw`, switched off) needs an API token from
an account.
