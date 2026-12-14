/* ATMOS MV LIVE (the TV page) entry. Settings first, then the channel. It never loads the dashboard's map library or scripts.
   On a phone the channel always plays in landscape: the page holds the channel in a frame turned on its side while the
   phone is upright, and straightens it when the phone is turned. Phone browsers (iPhone Safari above all) can't lock the
   screen's orientation from a web page, so turning the picture is the one way that works everywhere.
   Settings (atmos_settings key tv): landscape_on_phones (true), landscape_max_px (600, the phone's short side). */
import './data';
import '../css/live.css';
import { ready } from './config';

type Cfg = Record<string, any>;

function landscapeHost(cfg: Cfg): boolean {
  const Q = new URLSearchParams(location.search), tv = (cfg && cfg.tv) || {};
  if (Q.get('embed') === 'rot' || Q.has('portrait') || window.top !== window || tv.landscape_on_phones === false) return false;
  const short = Math.min(screen.width || innerWidth, screen.height || innerHeight);
  if (short >= (tv.landscape_max_px || 600) || !matchMedia('(pointer: coarse)').matches) return false;
  Q.set('embed', 'rot');
  document.documentElement.classList.add('rot-host');
  const host = document.createElement('div'), f = document.createElement('iframe');
  host.id = 'rotHost'; f.id = 'rotFrame'; f.title = 'ATMOS MV LIVE';
  f.setAttribute('allow', 'fullscreen; autoplay; screen-wake-lock');
  f.src = location.pathname + '?' + Q.toString() + location.hash;
  host.appendChild(f); document.body.appendChild(host);
  const fit = () => {
    const w = host.clientWidth, h = host.clientHeight, up = h > w;   // phone upright: turn the frame a quarter turn
    f.style.width = (up ? h : w) + 'px'; f.style.height = (up ? w : h) + 'px';
    f.style.transform = up ? `translate(${w}px,0) rotate(90deg)` : 'none';
  };
  fit();
  addEventListener('resize', fit);
  window.visualViewport?.addEventListener('resize', fit);
  addEventListener('orientationchange', () => setTimeout(fit, 250));
  // the channel's full-screen button: done here, on the whole page, where a phone allows it (not iPhone Safari)
  addEventListener('message', e => {
    if (e.origin !== location.origin || e.source !== f.contentWindow || !e.data || e.data.atmos !== 'fs') return;
    const d = document as any, el = d.documentElement;
    if (d.fullscreenElement || d.webkitFullscreenElement) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req && (d.fullscreenEnabled || d.webkitFullscreenEnabled)) {
      Promise.resolve(req.call(el))
        .then(() => { const o: any = screen.orientation; return o && o.lock ? o.lock('landscape') : null; })
        .catch(() => {}).finally(() => setTimeout(fit, 250));
    } else f.contentWindow!.postMessage({ atmos: 'fs-help' }, location.origin);
  });
  return true;
}

ready.then(cfg => { if (!landscapeHost(cfg)) return import('virtual:legacy/live'); });
