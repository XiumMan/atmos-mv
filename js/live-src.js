/* ATMOS // MV LIVE — stations and Open-Meteo requests, shared by the live page (browser) and the Supabase function (Deno).
   Every place and address comes from the configuration (config.json, built from the Supabase tables atmos_places and
   atmos_settings): make(cfg) returns the lists and the request builders. In the browser, ATMOS_LIVE_SRC is made from
   window.ATMOS_CFG, which src/config.ts loads before any of the app's scripts run. */
(function (root) {
  'use strict';
  function make(cfg) {
    const P = (cfg && cfg.places) || {}, SRC = (cfg && cfg.sources) || {}, TZ = encodeURIComponent((cfg && cfg.app && cfg.app.tz) || 'UTC');
    const pick = (k, f) => (P[k] || []).map(f);
    const ST = pick('station', s => ({ code: s.code, name: s.name, atoll: s.atoll || '', lat: s.lat, lon: s.lon }));
    const SEA = pick('sea', s => ({ code: s.code, name: s.name, lat: s.lat, lon: s.lon }));
    const HUBS = pick('hub', (h, i) => ({ code: h.code, name: h.name, region: h.region || '', lat: h.lat, lon: h.lon, icao: h.icao || '', sea: h.sea != null ? h.sea : i }));
    const AIRPORTS = pick('airport', a => ({ icao: a.icao || String(a.code).toUpperCase(), name: a.name, lat: a.lat, lon: a.lon }));
    const TOUR = pick('tour', s => ({ code: s.code, name: s.name, atoll: s.atoll || '', lat: s.lat, lon: s.lon }));
    const home = (cfg && cfg.home) || ST[0] || { lat: 0, lon: 0 };
    // the station that is the home point (Malé): its forecast drives the main scenes
    let HOME = ST.findIndex(s => s.code === home.code); if (HOME < 0) HOME = ST.findIndex(s => Math.abs(s.lat - home.lat) < .02 && Math.abs(s.lon - home.lon) < .02); if (HOME < 0) HOME = 0;
    const ll = L => `latitude=${L.map(p => p.lat).join(',')}&longitude=${L.map(p => p.lon).join(',')}`;
    const OM = SRC.open_meteo, OMM = SRC.open_meteo_marine;
    const wxURL = () => `${OM}?${ll(ST)}&timezone=${TZ}&wind_speed_unit=kn&forecast_days=8&forecast_hours=30&timeformat=unixtime` +
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day,uv_index' +
      '&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,sunrise,sunset,uv_index_max';
    const seaURL = () => `${OMM}?${ll(SEA)}&timezone=${TZ}&forecast_days=3&timeformat=unixtime` +
      '&current=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,sea_surface_temperature&daily=wave_height_max';
    // hourly sea series for the wind, swell and tide scenes: yesterday to two days ahead (sea level is a model estimate, not a tide table)
    const marineURL = () => `${OMM}?${ll(SEA)}&timezone=${TZ}&past_days=1&forecast_days=3&timeformat=unixtime` +
      '&hourly=sea_level_height_msl,wave_height,swell_wave_height,swell_wave_period,swell_wave_direction,secondary_swell_wave_height,secondary_swell_wave_period,secondary_swell_wave_direction,wind_wave_height,wind_wave_direction';
    const tourURL = () => `${OM}?${ll(TOUR)}&timezone=${TZ}&wind_speed_unit=kn&forecast_days=1&timeformat=unixtime` +
      '&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max';
    const hubURL = () => `${OM}?${ll(HUBS)}&timezone=${TZ}&wind_speed_unit=kn&forecast_days=1&timeformat=unixtime` +
      '&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day&daily=wind_gusts_10m_max,precipitation_sum';
    // aviationweather.gov (NOAA): server side only, it sends no CORS headers
    const metarURL = () => `${SRC.metar}?ids=${AIRPORTS.map(a => a.icao).join(',')}&format=json&hours=3`;
    return { ST, SEA, TOUR, HUBS, AIRPORTS, HOME, wxURL, seaURL, marineURL, tourURL, hubURL, metarURL };
  }
  const api = { make };
  root.ATMOS_LIVE_SRC = root.ATMOS_CFG ? Object.assign(make(root.ATMOS_CFG), api) : api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
