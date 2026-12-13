/* ATMOS MV LIVE (the TV page) entry. Settings first, then the channel. It never loads the dashboard's map library or scripts. */
import './data';
import '../css/live.css';
import { ready } from './config';
ready.then(() => import('virtual:legacy/live'));
