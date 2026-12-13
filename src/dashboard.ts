/* ATMOS // MV dashboard entry. The settings load first (src/config.ts), then the app: the classic scripts in js/,
   joined in order into one module by vite.config.ts. */
import './data';
import '../css/app.css';
import { ready } from './config';
window.ATMOS_MAPLIBRE = import('./maplibre').then(() => undefined);
ready.then(() => import('virtual:legacy/dashboard'));
