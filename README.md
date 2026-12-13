# ATMOS // MV

**Live site: https://atmos-mv.vercel.app** (backup copy: https://xiumman.github.io/atmos-mv/)

**Unofficial** keyless OSINT dashboard for Cyclone Kaani and Maldives weather: official IMD bulletin history, storm track and ETA to Malé, forecast layers (rain, wind, gusts, pressure, waves…), a Malé-centred radar scope, an animated infrared loop, 3D Greater Malé wind, storm cameras and a live news feed.

> Not a warning service. Alerts and safety advice come from the Maldives Meteorological Service, NDMA and island councils. The emergency numbers the app shows are kept in Supabase (`atmos_emergency`).

## ATMOS MV LIVE (weather channel)

**https://atmos-mv.vercel.app/live.html** (also the **LIVE TV** button on the dashboard)

A full-screen, auto-cycling weather channel for phones, laptops and TVs. The screens, their order and how long each
one stays are set in Supabase (`atmos_tv_scenes`), see [docs/CONFIG.md](docs/CONFIG.md). Out of the box it shows the
home island now, a fly-over of the islands, the atolls, wind, swell, tide, airport reports, the Himawari infrared
loop, sea state, the next 24 hours, the 7-day outlook, the nakaiy and the tropical watch. Wind, swell, tide and nakaiy
are split screens: an animation or chart on one side, readable figures on the other.

- **Tide** is a model estimate from Open-Meteo Marine (`sea_level_height_msl`), not official tide tables.
- **Controls:** ← → screens, Space pause, M music, F full screen. `?scene=wind` (or any screen id) pins one screen;
  `?autoplay` starts without the tune-in screen (music still needs a tap or key press, browsers require it).
- **Song:** the file named in the `music` setting (`audio/envaguvee_loop.mp3`, Envaguvee, Zero Degree Atoll, supplied by the
  site owner). The song name is not shown on screen. `?song=off` uses the built-in tune (`js/live-music.js`, made in the
  browser, CC0), which also plays if the file can't.
- **Dhivehi font:** Mv Eamaan XP (Aminath Eamaan), `fonts/MvEamaanXP.otf`, supplied by the site owner; Noto Sans Thaana is the fallback.

## How it works

```
Vercel (static site)  ──reads──▶  Supabase Storage, public bucket "atmos"
                                    ▲
                                    │ writes
Supabase pg_cron ──calls──▶  Edge Function "refresh"  ──reads──▶  Supabase tables (settings)
                                                      ──fetches─▶ IMD, GDACS, Open-Meteo, NASA, news
```

| File in the bucket | What | Refresh |
|---|---|---|
| `config.json` | every setting and list the app uses, built from the Supabase tables | on every table change, and every 15 min |
| `live.json`, `latest.json` | Open-Meteo forecast for the stations and hubs, sea state, marine and tide, METARs | every 5 min (each source keeps its own interval from `models.refresh_minutes`) |
| `gdacs.json` | GDACS active cyclones and their geometry | every 5 min |
| `feeds.json` | Maldivian news and social posts | every 15 min |
| `bulletins.json` | IMD national bulletins and RSMC New Delhi advisories, PDFs parsed | every 15 min |
| `grid.json` | Open-Meteo forecast grids for the map layers | kept 6 h |
| `islands.json` | island outlines for the map | kept for days |

Every visitor reads the same prepared files, so there is no per-visitor load on IMD or Open-Meteo. If a file is
missing or stale, the app asks the source directly, paced under Open-Meteo's free limits.

GitHub only holds the code. The old GitHub data job is retired: nothing in the app reads data from GitHub Pages.
`.github/workflows/deploy.yml` still builds a backup copy of the site to GitHub Pages on every push, and that copy
reads the same Supabase files.

## Layout

```
index.html, live.html   markup
css/                    styles
src/config.ts           loads config.json (Supabase, then the last copy, then the built-in copy)
src/data.ts             reads the data files from Supabase Storage
src/dashboard.ts, src/live.ts   page entries
js/01-core.js … 09-replay.js     dashboard (classic scripts, joined per page by vite.config.ts)
js/live-src.js, latest-src.js, imd-parse.js   shared by the browser and the Edge Function
js/live.js, live-song.js, live-music.js        TV channel
supabase/functions/refresh/   Edge Function (data and config.json)
supabase/functions/_shared/   copies of the shared js/ files for the function
supabase/migrations/          tables, schedule
supabase/seed/atmos-config.json   starting settings
docs/CONFIG.md          what each setting does and how to change it
vercel.json             Vercel build and cache headers
```

## Run locally

```
npm install
npm run dev           # Vite dev server, data from Supabase
npm run build:web     # build into _site/ (what Vercel runs)
npm run serve
```

`.env` holds `VITE_DATA_URL`, the public bucket address. It is not a secret.

## Sources and credits

- **Official storm data:** India Meteorological Department / RSMC New Delhi (public bulletin archive), GDACS (UN / European Commission).
- **Weather:** Open-Meteo (free tier, non-commercial use), NASA GIBS (Himawari IR, IMERG, GHRSST, VIIRS), RainViewer.
- **Maps:** EOX Sentinel-2 cloudless (non-commercial use with credit), OpenFreeMap / OpenStreetMap contributors, Esri World Imagery.
- **Cameras:** kaani.io (by Dhiraagu), linked with credit; no video is re-hosted.
- **News and social:** GDELT, Google News, SunOnline, Bluesky, Mastodon.

The radar scope is *simulated* from forecast-model rain and wind (Marshall–Palmer Z = 200 R^1.6 for dBZ); it is not a weather-radar feed.

Before any commercial use (ads, subscriptions, a paid app), get a paid Open-Meteo plan, check EOX and Esri tile licences, and get written permission from kaani.io / Dhiraagu for camera embeds.


## Hosting

**Supabase** project `atmos-mv` (ref `prtoreekxhmvtqpycynu`, Singapore, free plan) has the public bucket `atmos`, the
`refresh` function, the vault entry `atmos_project_url` and two `pg_cron` jobs that call `public.atmos_refresh(part)`:
`fast` every 5 minutes and `news` every 15 minutes (news also rebuilds `config.json`, bulletins, grids and islands when they
are due).

```
supabase link --project-ref prtoreekxhmvtqpycynu
supabase functions deploy refresh --no-verify-jwt
supabase db push
```

After changing `js/live-src.js`, `js/latest-src.js` or `js/imd-parse.js`, copy them to `supabase/functions/_shared/`
and redeploy `refresh`; the GitHub workflow warns when they differ.

**Vercel** project `atmos-mv` builds every push to `main` (settings in `vercel.json`) with one environment variable,
`VITE_DATA_URL = https://prtoreekxhmvtqpycynu.supabase.co/storage/v1/object/public/atmos/`. No Supabase key is needed:
the site only reads public files.
