/// <reference types="vite/client" />

declare module 'virtual:legacy/dashboard';
declare module 'virtual:legacy/live';

interface ImportMetaEnv {
  /** Public folder of the Supabase Storage bucket the data refresh writes to, ending in a slash. */
  readonly VITE_DATA_URL?: string;
  /** A second copy of the same files, e.g. the GitHub Pages site's data/ folder, ending in a slash. */
  readonly VITE_DATA_MIRROR?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv }

interface Window {
  ATMOS_DATA?: { get(name: string, maxAge?: number): Promise<Record<string, unknown> | null>; sources: string[] };
  ATMOS_MAPLIBRE?: Promise<void> | null;
  maplibregl?: unknown;
}
