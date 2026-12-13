/* ATMOS // MV dashboard entry. The app itself is the classic scripts in js/, joined in order into one module by vite.config.ts. */
import './data';
import '../css/app.css';
window.ATMOS_MAPLIBRE = import('./maplibre').then(() => undefined);
import 'virtual:legacy/dashboard';
