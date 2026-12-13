/* ATMOS // MV LIVE — stations and Open-Meteo requests, shared by the live page and the GitHub Action (Node).
   The Action saves both answers to data/live.json every 30 minutes, so visitors (many share one IP behind
   Maldivian mobile networks) do not each spend Open-Meteo's free daily allowance. */
(function (root) {
  'use strict';
  const ST = [
    ['Dhidhdhoo', 'Haa Alif', 6.887, 73.114], ['Funadhoo', 'Shaviyani', 6.150, 73.290], ['Eydhafushi', 'Baa', 5.103, 73.070],
    ['Malé', 'Kaafu', 4.1755, 73.5093], ['Felidhoo', 'Vaavu', 3.472, 73.546], ['Kudahuvadhoo', 'Dhaalu', 2.671, 72.894],
    ['Fonadhoo', 'Laamu', 1.833, 73.502], ['Thinadhoo', 'Gaafu Dhaalu', 0.530, 72.996], ['Fuvahmulah', 'Gnaviyani', -0.298, 73.424], ['Addu City', 'Seenu', -0.693, 73.155]
  ].map(([name, atoll, lat, lon]) => ({ name, atoll, lat, lon }));
  const SEA = [['Northern atolls', 6.40, 73.60], ['Off Malé', 4.10, 73.62], ['Southern atolls', 0.20, 73.60]].map(([name, lat, lon]) => ({ name, lat, lon }));
  // The island tour: every atoll capital, north to south (Malé for Kaafu)
  const TOUR = [
    ['Dhidhdhoo', 'Haa Alif', 6.887, 73.114], ['Kulhudhuffushi', 'Haa Dhaalu', 6.622, 73.070], ['Funadhoo', 'Shaviyani', 6.150, 73.290],
    ['Manadhoo', 'Noonu', 5.767, 73.410], ['Ungoofaaru', 'Raa', 5.668, 73.030], ['Naifaru', 'Lhaviyani', 5.443, 73.365], ['Eydhafushi', 'Baa', 5.103, 73.070],
    ['Malé', 'Kaafu', 4.1755, 73.5093], ['Rasdhoo', 'Alif Alif', 4.263, 72.991], ['Mahibadhoo', 'Alif Dhaal', 3.783, 72.968], ['Felidhoo', 'Vaavu', 3.472, 73.546],
    ['Nilandhoo', 'Faafu', 3.057, 72.890], ['Muli', 'Meemu', 2.917, 73.567], ['Kudahuvadhoo', 'Dhaalu', 2.671, 72.894], ['Veymandoo', 'Thaa', 2.188, 73.095],
    ['Fonadhoo', 'Laamu', 1.833, 73.502], ['Villingili', 'Gaafu Alif', 0.757, 73.435], ['Thinadhoo', 'Gaafu Dhaalu', 0.530, 72.996],
    ['Fuvahmulah', 'Gnaviyani', -0.298, 73.424], ['Addu City', 'Seenu', -0.693, 73.155]
  ].map(([name, atoll, lat, lon]) => ({ name, atoll, lat, lon }));
  const ll = L => `latitude=${L.map(p => p.lat).join(',')}&longitude=${L.map(p => p.lon).join(',')}`;
  const wxURL = () => `https://api.open-meteo.com/v1/forecast?${ll(ST)}&timezone=Indian%2FMaldives&wind_speed_unit=kn&forecast_days=8&forecast_hours=30&timeformat=unixtime` +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day,uv_index' +
    '&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,sunrise,sunset,uv_index_max';
  const seaURL = () => `https://marine-api.open-meteo.com/v1/marine?${ll(SEA)}&timezone=Indian%2FMaldives&forecast_days=3&timeformat=unixtime` +
    '&current=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,sea_surface_temperature&daily=wave_height_max';
  const tourURL = () => `https://api.open-meteo.com/v1/forecast?${ll(TOUR)}&timezone=Indian%2FMaldives&wind_speed_unit=kn&forecast_days=1&timeformat=unixtime` +
    '&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day' +
    '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max';
  const api = { ST, SEA, TOUR, wxURL, seaURL, tourURL };
  root.ATMOS_LIVE_SRC = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
