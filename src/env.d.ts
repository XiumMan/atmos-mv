/// <reference types="vite/client" />

declare module 'virtual:legacy/dashboard';
declare module 'virtual:legacy/live';
declare module 'virtual:atmos-config' { const cfg: Record<string, any>; export default cfg; }

interface ImportMetaEnv {
  /** Public folder of the Supabase Storage bucket the data refresh writes to, ending in a slash. */
  readonly VITE_DATA_URL?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv }

interface Window {
  ATMOS_DATA?: { get(name: string, maxAge?: number): Promise<Record<string, unknown> | null>; sources: string[] };
  ATMOS_CFG?: Record<string, any>;
  ATMOS_MAPLIBRE?: Promise<void> | null;
  maplibregl?: unknown;
}
