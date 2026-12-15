/* =====================================================================
   ATMOS MV as a phone app: installs to the home screen and opens full screen, like a native app.
   - Android / Chrome / Edge: the browser's own install prompt, offered from an "Install app" button
   - iPhone / iPad (Safari has no prompt): a short how-to, Share then Add to Home Screen
   - Once installed (standalone) none of this shows; body gets .standalone for the safe-area layout
   - Offline: a pill says so, because the weather on screen is then the last copy, not live
   ===================================================================== */
const APP = { prompt: null, standalone: matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true };
const APP_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function appInstallUI() {
  const can = !APP.standalone && (APP.prompt || APP_IOS);
  $('appInstallRow').classList.toggle('hide', !can);
  $('appInstalled').classList.toggle('hide', !APP.standalone);
  return can;
}
function appInstall() {
  if (APP.prompt) {
    const p = APP.prompt; APP.prompt = null; p.prompt();
    p.userChoice.then(c => { if (c && c.outcome === 'accepted') { toast('Installing ATMOS MV'); appHideBanner(true); } appInstallUI(); }).catch(() => {});
    return;
  }
  if (APP_IOS) { $('appIos').classList.remove('hide'); return; }
  toast('Use your browser menu: Install app, or Add to Home screen');
}
function appHideBanner(forGood) {
  $('appBanner').classList.add('hide');
  store.set('atmos_app_banner', forGood ? 'never' : Date.now());
}
function appMaybeBanner() {
  if (!isMobile() || !appInstallUI()) return;
  const seen = store.get('atmos_app_banner', 0);
  if (seen === 'never' || (seen && Date.now() - seen < 14 * 864e5)) return;   // dismissed: ask again in two weeks
  $('appBanner').classList.remove('hide');
}
function wireApp() {
  document.body.classList.toggle('standalone', APP.standalone);
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); APP.prompt = e; appInstallUI(); });
  addEventListener('appinstalled', () => { APP.prompt = null; appHideBanner(true); toast('ATMOS MV is on your home screen'); appInstallUI(); });
  $('appBannerGo').onclick = () => { appInstall(); if (!APP_IOS) appHideBanner(false); };
  $('appBannerX').onclick = () => appHideBanner(false);
  $('appInstallBtn').onclick = appInstall;
  $('appIosX').onclick = () => $('appIos').classList.add('hide');
  $('appIos').onclick = e => { if (e.target.id === 'appIos') $('appIos').classList.add('hide'); };
  $('appBannerHow').textContent = APP_IOS ? 'Tap Share, then Add to Home Screen' : 'Opens full screen, like a phone app';
  const net = () => { const off = !navigator.onLine; $('appOffline').classList.toggle('hide', !off); document.body.classList.toggle('offline', off); };
  addEventListener('online', () => { net(); refreshAll(false); toast('Back online · updating the weather'); });
  addEventListener('offline', net); net();
  appInstallUI();
  setTimeout(appMaybeBanner, 9000);   // after the first look at the map, not over it
}
safe(wireApp, 'app install');
