# ATMOS // MV

**Live site: https://xiumman.github.io/atmos-mv/**

**Unofficial** keyless OSINT dashboard for Cyclone Kaani and Maldives weather: official IMD bulletin history, storm track and ETA to Malé, forecast layers (rain, wind, gusts, pressure, waves…), a Malé-centred radar scope, an animated infrared loop, 3D Greater Malé wind, storm cameras and a live news feed.

> Not a warning service. Alerts and safety advice come from the Maldives Meteorological Service, NDMA and island councils. Emergency: 119 police · 102 ambulance · 118 fire · 191 coast guard.

## ATMOS MV LIVE (weather channel)

**https://xiumman.github.io/atmos-mv/live.html** (also `#live` or `?live` on the main link, the **LIVE TV** button on desktop and **LIVE** in the phone map tools)

A full-screen, auto-cycling weather channel for phones, laptops and TVs: Malé now, across the atolls (10 stations, Haa Alif to Addu), a 6-hour Himawari-9 infrared loop, wind and sea, the next 24 hours, the 7-day outlook and a tropical watch (GDACS and IMD). A lower third names each scene, and a ticker carries alerts worked out from the forecast (gusts, heavy rain, rough seas, tropical systems), Maldivian headlines from `data/feeds.json` and the unofficial notice.

- **Controls:** ← → scenes, Space pause, M music, F full screen. `?scene=sat` (or `now`, `atolls`, `sea`, `h24`, `week`, `trop`) pins one scene; `?autoplay` starts without the tune-in screen (music still needs a tap or key press, browsers require it).
- **Data:** `data/live.json` (Open-Meteo forecast for 10 stations and marine for 3 areas, refreshed by the Action every 30 min, so visitors behind a shared mobile IP do not each use up Open-Meteo's free limit; the page asks Open-Meteo directly only if that file is missing or over 75 minutes old), GIBS imagery every 20 min, GDACS, IMD and news from the other data files every 15 min.
- **Song:** `js/live-song.js` loops `audio/envaguvee_loop.mp3` (Envaguvee, Zero Degree Atoll, supplied by the site owner) from the moment you tap Start the channel. `?song=off` uses the built-in tune (`js/live-music.js`), which also plays if the file can't.
- **Dhivehi font:** Mv Eamaan XP (Aminath Eamaan), `fonts/MvEamaanXP.otf`, supplied by the site owner; Noto Sans Thaana is the fallback.
- **Built-in music:** `js/live-music.js` composes an original smooth-jazz loop in the browser with the Web Audio API. There are no audio files or samples, so there is nothing to license; the code and its output are dedicated to the public domain (CC0 1.0).
- **Files:** `live.html`, `css/live.css`, `js/live-src.js` (stations and requests, shared with the Action), `js/live.js`, `js/live-music.js`.

## How it works

The page is static (GitHub Pages). A GitHub Action prepares the data on GitHub's servers every 30 minutes and deploys it next to the app:

| File | What | Refresh |
|---|---|---|
| `data/bulletins.json` | IMD national bulletins + RSMC New Delhi advisories for the storm, PDFs parsed (centre, intensity, forecast table) | every 30 min |
| `data/gdacs.json` | GDACS active cyclones and their geometry | every 30 min |
| `data/live.json` | ATMOS MV LIVE: Open-Meteo forecast for 10 stations and sea state for 3 areas | every 30 min |
| `data/grid.json` | Open-Meteo forecast grids (wind, gusts, pressure, rain, temperature, cloud, humidity, CAPE, waves) | every ~6 h |

Every visitor then reads the same prepared files: no CORS proxies, no per-visitor load on IMD or Open-Meteo. If a file is missing or stale, the app falls back to live requests, paced under Open-Meteo's free limits (600 location-calls a minute, 10,000 a day per network).

## Layout

```
index.html            markup
css/app.css           styles
js/imd-parse.js       IMD archive + bulletin parser (shared by the browser and the Action)
js/01-core.js         helpers, places, storm data, state, ETA maths
js/02-map.js          MapLibre map, storm layers, model tracks
js/03-weather.js      forecast grids, colour layers, cyclones, wind particles
js/04-panels.js       Greater Malé, charts, atoll forecast, rain detector, watchlist
js/05-loop-feed.js    satellite / radar loop player, live feed
js/06-history.js      track, audit log, official bulletins, cameras
js/07-modes.js        storm FX, storm / 3D modes, radar scope
js/08-ui.js           tabs, bottom sheet, calculator, boot
scripts/build.cjs     builds _site/ and refreshes data/
scripts/serve.cjs     local preview server
.github/workflows/deploy.yml
```

The `js/` files are still classic scripts that share top-level names. For production, Vite joins them in order into one module per page (`vite.config.ts`, `src/dashboard.ts`, `src/live.ts`), hashes the assets and loads the map library (`src/maplibre.ts`) only when the map starts. `src/data.ts` reads the data files from Supabase Storage first (`VITE_DATA_URL`), then `data/`, then the GitHub Pages copy (`VITE_DATA_MIRROR`). The classic build (`npm run build:static`) still works and is the fallback in the Action.

```
src/                  Vite entries, data client, types
vite.config.ts        joins the classic scripts per page, copies icons, manifest and sw.js
vercel.json           Vercel: static Vite build into _site/, cache headers
supabase/             Edge Function `refresh`, pg_cron migration (data every 5 and 15 minutes)
```

## Run locally

```
npm install
npm run dev           # Vite dev server (data from the GitHub Pages mirror)
npm run build:web     # Vite build into _site/ (what Vercel runs)
npm run build         # classic build that also fetches data into _site/data (~4 min: grid requests are paced)
npm run serve
```

Open it over `http://localhost`, not as a file: browsers block the service worker and some data when a page is opened from disk.

## Deploy (GitHub Pages)

1. Settings › Pages › Build and deployment › Source: **GitHub Actions**.
2. Push to `main` (or run the workflow by hand under Actions). The site appears at `https://<user>.github.io/atmos-mv/`.
3. Scheduled runs keep the data fresh. GitHub pauses scheduled workflows after 60 days without commits to the repository.

## Sources and credits

- **Official storm data:** India Meteorological Department / RSMC New Delhi (public bulletin archive), GDACS (UN / European Commission).
- **Weather:** Open-Meteo (free tier, non-commercial use), NASA GIBS (Himawari IR, IMERG, GHRSST, VIIRS), RainViewer.
- **Maps:** EOX Sentinel-2 cloudless (non-commercial use with credit), OpenFreeMap / OpenStreetMap contributors, Esri World Imagery.
- **Cameras:** kaani.io (by Dhiraagu), linked with credit; no video is re-hosted.
- **News and social:** GDELT, Google News, SunOnline, Bluesky, Mastodon.

The radar scope is *simulated* from forecast-model rain and wind (Marshall–Palmer Z = 200 R^1.6 for dBZ); it is not a weather-radar feed.

Before any commercial use (ads, subscriptions, a paid app), get a paid Open-Meteo plan, check EOX and Esri tile licences, and get written permission from kaani.io / Dhiraagu for camera embeds.


## Hosting on Vercel with data from Supabase

The site can run on Vercel (static Vite build) with the frequently changing data made by Supabase. GitHub Pages keeps working the whole time and stays the data mirror.

**Supabase** (`supabase/`): the Edge Function `refresh` writes `live.json` and `gdacs.json` every 5 minutes and `feeds.json` every 15 minutes to the public Storage bucket `atmos`; `pg_cron` calls it (`supabase/migrations/`). The heavier files (bulletins, forecast grids, islands) still come from the GitHub Action, which also uploads them to the same bucket when the `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` repository secrets exist.

```
supabase login
supabase link --project-ref YOUR-PROJECT-REF
supabase functions deploy refresh --no-verify-jwt
supabase db push
# then in the SQL editor:
select vault.create_secret('https://YOUR-PROJECT-REF.supabase.co', 'atmos_project_url');
```

**Set up (Dec 2026):** Supabase project `atmos-mv` (ref `prtoreekxhmvtqpycynu`, Singapore) has the bucket, the schedule, the
vault entry and the `refresh` function. Vercel project `atmos-mv` (https://atmos-mv.vercel.app) builds every push to `main`
and has `VITE_DATA_URL` (the bucket) and `VITE_DATA_MIRROR` (`https://xiumman.github.io/atmos-mv/data/`, for the files only the
Action makes). After changing `js/live-src.js` or `js/latest-src.js`, copy them to `supabase/functions/_shared/` and redeploy `refresh`.

**Vercel:** import the repository (settings come from `vercel.json`) and add the environment variable
`VITE_DATA_URL = https://YOUR-PROJECT-REF.supabase.co/storage/v1/object/public/atmos/`. Add the same value as a GitHub repository variable `VITE_DATA_URL` if the GitHub Pages copy should read from Supabase too.

`supabase/functions/_shared/live-src.js` is a copy of `js/live-src.js`; the Action warns when they differ.
