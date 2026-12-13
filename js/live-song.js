/* ATMOS // MV LIVE — the background song, looped. Which file plays comes from the configuration (music.song.src in
   atmos_settings), supplied by the site owner. If the file can't play, the page falls back to the built-in tune (js/live-music.js).
   API: LiveSong.failed     true if the file can't play here
        LiveSong.play()     call inside the tap that starts the channel (browsers only allow sound after a tap)
        LiveSong.setOn(b)   play or pause
        LiveSong.on, LiveSong.state  ('loading' | 'ready' | 'playing' | 'paused' | 'blocked' | 'error: …')
   ?song=off on the page address uses the built-in tune instead. */
'use strict';
const LiveSong = (() => {
  const SONG = Object.assign({ src: '' }, ((window.ATMOS_CFG || {}).music || {}).song);
  const off = !SONG.src || new URLSearchParams(location.search).get('song') === 'off';
  let failed = off, state = off ? 'error: off' : 'loading', want = false, a = null;
  const set = s => { state = s; try { window.dispatchEvent(new CustomEvent('livesong', { detail: s })); } catch (_) {} };
  const fail = why => { failed = true; set('error: ' + why); };

  function el() {
    if (a || off) return a;
    a = new Audio(); a.loop = true; a.preload = 'auto'; a.volume = 0.7; a.setAttribute('playsinline', '');
    a.addEventListener('canplaythrough', () => { if (state === 'loading') set('ready'); });
    a.addEventListener('playing', () => set('playing'));
    a.addEventListener('pause', () => { if (!want) set('paused'); });
    a.addEventListener('error', () => fail('file did not load'));
    a.src = SONG.src;
    return a;
  }
  if (!off) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', el); else el(); }

  return {
    song: SONG,
    get failed() { return failed; },
    get on() { return want && !failed && state !== 'paused'; },
    get state() { return state; },
    play() {
      want = true; if (failed) return;
      const p = el().play();
      if (p && p.catch) p.catch(e => { if (e && e.name === 'NotAllowedError') set('blocked'); else fail(e && e.name || 'play failed'); });
    },
    setOn(b) {
      if (b) return this.play();
      want = false; try { a && a.pause(); } catch (_) {} set('paused');
    }
  };
})();
