/* ATMOS // MV LIVE — the chosen song, played through YouTube's official embedded player.
   No audio is copied or downloaded: the song streams from YouTube, inside YouTube's own player, which stays visible
   (YouTube's rules: an embedded player is at least 200 × 200 px and its picture is not hidden or separated from the sound).
   If the video can't be embedded, or YouTube doesn't load, the page falls back to the built-in tune (js/live-music.js).
   API: LiveSong.ready      true once the player can play
        LiveSong.failed     true if this video can't play here
        LiveSong.play()     call inside the tap that starts the channel
        LiveSong.setOn(b)   play or pause
        LiveSong.on, LiveSong.state  ('loading' | 'ready' | 'playing' | 'paused' | 'blocked' | 'error: …')
   Change the song: SONG below, or ?song=VIDEO_ID on the page address (?song=off uses the built-in tune). */
'use strict';
const LiveSong = (() => {
  const SONG = { id: 'VP3ShKVSqJ8', title: 'Envaguvee', by: 'Zero Degree Atoll · karaoke by Home Karaoke' };
  const q = new URLSearchParams(location.search).get('song');
  if (q && /^[\w-]{11}$/.test(q)) { SONG.id = q; SONG.title = 'Now playing'; SONG.by = 'YouTube'; }
  const off = q === 'off';
  let player = null, ready = false, failed = off, on = false, state = off ? 'error: off' : 'loading', want = false;
  const set = s => { state = s; try { window.dispatchEvent(new CustomEvent('livesong', { detail: s })); } catch (_) {} };
  const box = () => document.getElementById('ytBox');

  function build() {
    if (off || player) return;
    const host = document.getElementById('ytPlayer'); if (!host || !window.YT || !YT.Player) return;
    player = new YT.Player(host, {
      width: 200, height: 200, videoId: SONG.id,
      host: 'https://www.youtube-nocookie.com',
      playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, loop: 1, playlist: SONG.id, playsinline: 1, rel: 0, iv_load_policy: 3, origin: location.origin },
      events: {
        onReady: () => { ready = true; try { player.setVolume(70); } catch (_) {} set('ready'); if (want) api.play(); },
        onStateChange: e => {
          if (e.data === 1) { on = true; set('playing'); }
          else if (e.data === 2 && state === 'playing') set('paused');
          else if (e.data === -1 && want && state !== 'playing') setTimeout(() => { if (want && state !== 'playing' && !failed) set('blocked'); }, 2500);
        },
        onError: e => { failed = true; on = false; const c = e && e.data; set('error: ' + (c === 101 || c === 150 ? 'not embeddable' : c === 100 ? 'video unavailable' : 'youtube ' + c)); }
      }
    });
  }
  if (!off) {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { try { prev && prev(); } catch (_) {} build(); };
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.async = true;
    s.onerror = () => { failed = true; set('error: youtube did not load'); };
    document.head.appendChild(s);
    setTimeout(() => { if (!ready && !failed) { failed = true; set('error: youtube timed out'); } }, 15000);
    const label = () => { document.querySelectorAll('.ytTitle').forEach(e => { e.textContent = SONG.title; }); document.querySelectorAll('.ytBy').forEach(e => { e.textContent = SONG.by; }); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', label); else label();
  }

  const api = {
    song: SONG,
    get ready() { return ready; },
    get failed() { return failed; },
    get on() { return on || (want && !failed && state !== 'paused'); },
    get state() { return state; },
    play() {
      want = true; if (failed) return;
      const b = box(); if (b) b.classList.remove('hide');
      if (!ready) return;   // onReady plays it
      try { player.unMute(); player.playVideo(); } catch (e) { set('error: ' + (e && e.message || e)); }
    },
    setOn(b) {
      if (b) return this.play();
      want = false; on = false;
      try { player && player.pauseVideo(); } catch (_) {}
      set('paused');
    }
  };
  return api;
})();
