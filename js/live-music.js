/* ATMOS // MV LIVE — background music, generated in the browser.
   An original smooth-jazz loop (electric piano, bass, soft drums, pad, vibes). No samples, nothing to license:
   every note is synthesised here. This music code and its output are dedicated to the public domain (CC0 1.0).

   How it plays: after the viewer taps, the loop is rendered once, offline (OfflineAudioContext), into a WAV
   and played by an ordinary <audio> element. That is what makes it reliable:
     - iPhones play an <audio> element even with the silent switch on; live Web Audio is muted by it,
     - phones do no synthesis while the channel runs (live synthesis crackled under load),
     - the end of the take is folded into its start, so the loop has no seam.
   API: LiveMusic.start()  call inside a tap (unlocks audio), then renders and plays
        LiveMusic.setOn(b) plays or pauses
        LiveMusic.on       true while playing or about to
        LiveMusic.state    'idle' | 'rendering' | 'playing' | 'paused' | 'error: …'                      */
'use strict';
const LiveMusic = (() => {
  let ctx = null, bus = null, verb = null, noiseBuf = null;
  const BPM = 84, BEAT = 60 / BPM, BAR = BEAT * 4, BARS = 24, TAIL = 3.5, RATE = 32000;
  let barN = 0, seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const clampI = (v, a, b) => Math.max(a, Math.min(b, v));

  // 8-bar form (MIDI notes). Each bar: bass root, chord voicing, scale for the melody.
  const FORM = [
    { b: 41, c: [57, 60, 64, 67, 69], s: [65, 67, 69, 72, 74, 76, 79] },   // Fmaj9
    { b: 40, c: [55, 59, 62, 64, 67], s: [64, 67, 69, 71, 74, 76, 79] },   // Em7
    { b: 38, c: [53, 57, 60, 64, 65], s: [62, 65, 67, 69, 72, 74, 77] },   // Dm9
    { b: 43, c: [53, 57, 60, 64, 65], s: [62, 65, 67, 69, 72, 74, 77] },   // G13sus
    { b: 46, c: [57, 60, 62, 65, 69], s: [62, 65, 67, 69, 70, 74, 77] },   // Bbmaj9 (#11 colour)
    { b: 45, c: [55, 60, 64, 67, 72], s: [64, 67, 69, 72, 74, 76, 79] },   // Am7
    { b: 38, c: [53, 57, 60, 64, 65], s: [62, 65, 67, 69, 72, 74, 77] },   // Dm9
    { b: 43, c: [53, 55, 59, 62, 65], s: [62, 65, 67, 71, 74, 77, 79] }    // G7sus → back to F
  ];

  function impulse(sec, decay) {
    const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
    return b;
  }
  function noise() { const s = ctx.createBufferSource(); s.buffer = noiseBuf; return s; }

  function env(g, t, a, peak, d, sus, r, end) {   // decay stops where the note ends, so release always comes last
    end = Math.max(end, t + a + 0.01);
    const dEnd = Math.min(t + a + d, end), lvl = Math.max(0.0001, peak * Math.pow(sus, (dEnd - t - a) / d));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(lvl, dEnd);
    if (end > dEnd) g.gain.setValueAtTime(lvl, end);
    g.gain.exponentialRampToValueAtTime(0.0001, end + r);
  }

  // Electric piano: two-operator FM, soft bell attack, gentle tremolo
  function epiano(m, t, dur, vel) {
    const f = mtof(m), car = ctx.createOscillator(), mod = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain(), pan = ctx.createStereoPanner();
    car.type = 'sine'; mod.type = 'sine'; car.frequency.value = f; mod.frequency.value = f * 1;
    mg.gain.setValueAtTime(f * 1.8 * vel, t); mg.gain.exponentialRampToValueAtTime(f * 0.15, t + 0.9);
    mod.connect(mg); mg.connect(car.frequency); car.connect(g); g.connect(pan); pan.connect(bus); if (pan.pan) pan.pan.value = (m - 62) / 40;
    env(g, t, 0.006, 0.12 * vel, 1.2, 0.35, 0.5, t + dur);
    car.start(t); mod.start(t); car.stop(t + dur + 0.6); mod.stop(t + dur + 0.6);
    const sv = ctx.createGain(); sv.gain.value = 0.35; g.connect(sv); sv.connect(verb);
  }
  function bass(m, t, dur) {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'triangle'; o2.type = 'sine'; o.frequency.value = mtof(m); o2.frequency.value = mtof(m - 12);
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(260, t + 0.25);
    o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(bus);
    env(g, t, 0.01, 0.32, 0.25, 0.55, 0.12, t + dur);
    o.start(t); o2.start(t); o.stop(t + dur + 0.2); o2.stop(t + dur + 0.2);
  }
  function pad(notes, t, dur) {
    const lp = ctx.createBiquadFilter(), g = ctx.createGain(); lp.type = 'lowpass'; lp.frequency.value = 1100; lp.Q.value = 0.4;
    lp.connect(g); g.connect(bus); const sv = ctx.createGain(); sv.gain.value = 0.8; g.connect(sv); sv.connect(verb);
    env(g, t, 1.2, 0.028, 0.5, 0.9, 1.4, t + dur - 0.6);
    notes.forEach(m => [-7, 7].forEach(dt => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = dt; o.connect(lp); o.start(t); o.stop(t + dur + 1); }));
  }
  function vibe(m, t, vel) {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), g2 = ctx.createGain(), trem = ctx.createOscillator(), tg = ctx.createGain();
    o.type = 'sine'; o2.type = 'sine'; o.frequency.value = mtof(m); o2.frequency.value = mtof(m) * 4.0;
    trem.frequency.value = 5.2; tg.gain.value = 0.25; trem.connect(tg);
    const out = ctx.createGain(); out.gain.value = 1; tg.connect(out.gain);
    o.connect(g); o2.connect(g2); g.connect(out); g2.connect(out); out.connect(bus); const sv = ctx.createGain(); sv.gain.value = 0.6; out.connect(sv); sv.connect(verb);
    env(g, t, 0.004, 0.09 * vel, 1.4, 0.2, 0.6, t + 0.9); env(g2, t, 0.002, 0.02 * vel, 0.15, 0.05, 0.1, t + 0.2);
    [o, o2, trem].forEach(x => { x.start(t); x.stop(t + 2.2); });
  }
  function kick(t, v = 1) {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine';
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(0.5 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + 0.32);
  }
  function snare(t, v = 1) {   // brushed rim: band-passed noise
    const n = noise(), bp = ctx.createBiquadFilter(), g = ctx.createGain(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 0.8;
    g.gain.setValueAtTime(0.16 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    n.connect(bp); bp.connect(g); g.connect(bus); const sv = ctx.createGain(); sv.gain.value = 0.3; g.connect(sv); sv.connect(verb); n.start(t); n.stop(t + 0.2);
  }
  function hat(t, v = 1, open = false) {
    const n = noise(), hp = ctx.createBiquadFilter(), g = ctx.createGain(); hp.type = 'highpass'; hp.frequency.value = 7500;
    g.gain.setValueAtTime(0.05 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + (open ? 0.22 : 0.05));
    n.connect(hp); hp.connect(g); g.connect(bus); n.start(t); n.stop(t + 0.25);
  }

  function scheduleBar(t) {
    const F = FORM[barN % FORM.length], next = FORM[(barN + 1) % FORM.length], sw = BEAT * 0.62;   // swung second 8th
    const eighth = (beat, second) => t + beat * BEAT + (second ? sw : 0);
    // drums: kick 1 and the "and" of 3, rim on 2 and 4, swung hats
    kick(t); kick(eighth(2, true), 0.7); if (rnd() < 0.35) kick(eighth(3, true), 0.45);
    snare(t + BEAT, 0.9); snare(t + 3 * BEAT, 1);
    for (let b = 0; b < 4; b++) { hat(eighth(b, false), 0.9); hat(eighth(b, true), 0.55, b === 3 && rnd() < 0.3); }
    // bass: root, fifth, approach note into the next bar
    bass(F.b, t, BEAT * 1.4); bass(F.b + 7, eighth(1, true), BEAT * 0.8); bass(F.b + 12, t + 2 * BEAT, BEAT * 0.9);
    const app = next.b + (rnd() < 0.5 ? -1 : 2); bass(app, eighth(3, true), BEAT * 0.4);
    // keys: anticipated comping with small variations
    const comp = rnd() < 0.5 ? [[0, false, 1.2], [1, true, 0.7], [3, false, 0.9]] : [[0, true, 0.9], [2, false, 1.1], [3, true, 0.5]];
    comp.forEach(([b, s, d]) => F.c.forEach((m, i) => epiano(m + (i === 4 && rnd() < 0.3 ? 2 : 0), eighth(b, s) + i * 0.008, BEAT * d, 0.75 + rnd() * 0.25)));
    if (barN % 2 === 0) pad(F.c.slice(0, 3).map(m => m - 12), t, BAR * 2);
    // vibes melody: phrases in bars 2-4 and 6-8 of each 8, rests elsewhere (call and answer)
    const pos = barN % 8;
    if (pos % 4 !== 0 || rnd() < 0.25) {
      let k = Math.floor(rnd() * F.s.length), n = 2 + Math.floor(rnd() * 4);
      const slots = [0, 1, 2, 3, 4, 5, 6, 7].filter(() => rnd() < 0.5).slice(0, n);
      slots.forEach(s => { k = clampI(k + Math.round((rnd() - 0.5) * 3), 0, F.s.length - 1); vibe(F.s[k] + 12, eighth(s >> 1, s & 1), 0.6 + rnd() * 0.4); });
    }
    barN++;
  }


  // Render the whole take offline, fold the tail into the start, return a WAV blob
  async function renderTake() {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) throw new Error('no OfflineAudioContext');
    const loopS = BARS * BAR, n = Math.ceil((loopS + TAIL) * RATE);
    ctx = new OAC(2, n, RATE);
    noiseBuf = ctx.createBuffer(1, RATE, RATE); const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
    const warm = ctx.createBiquadFilter(); warm.type = 'lowshelf'; warm.frequency.value = 220; warm.gain.value = 2;
    const out = ctx.createGain(); out.gain.value = 0.62;
    bus = ctx.createGain(); bus.gain.value = 0.9;
    verb = ctx.createConvolver(); verb.buffer = impulse(2.6, 2.4); const vg = ctx.createGain(); vg.gain.value = 0.32;
    bus.connect(warm); verb.connect(vg); vg.connect(warm); warm.connect(comp); comp.connect(out); out.connect(ctx.destination);
    seed = 1 + Math.floor(Math.random() * 1e6); barN = 0;
    for (let b = 0; b < BARS; b++) scheduleBar(b * BAR);
    const buf = await new Promise((ok, no) => {   // older Safari: event, not promise
      ctx.oncomplete = e => ok(e.renderedBuffer);
      const p = ctx.startRendering(); if (p && p.then) p.then(ok, no);
    });
    ctx = bus = verb = noiseBuf = null;
    const L = Math.round(loopS * RATE), chans = [buf.getChannelData(0), buf.getChannelData(1)];
    chans.forEach(d => { for (let i = L; i < d.length; i++) d[i - L] += d[i]; });
    return wav(chans, L);
  }
  function wav(chans, L) {
    const ab = new ArrayBuffer(44 + L * 4), v = new DataView(ab);
    const s = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    s(0, 'RIFF'); v.setUint32(4, 36 + L * 4, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
    v.setUint32(24, RATE, true); v.setUint32(28, RATE * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, L * 4, true);
    let peak = 0; chans.forEach(d => { for (let i = 0; i < L; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; } });
    const k = peak > 0.98 ? 0.98 / peak : 1;
    for (let i = 0, o = 44; i < L; i++) for (let c = 0; c < 2; c++, o += 2) v.setInt16(o, clampI(Math.round(chans[c][i] * k * 32767), -32768, 32767), true);
    return new Blob([ab], { type: 'audio/wav' });
  }
  // A short silent WAV, played inside the tap so the browser lets this element play later
  function silence() { const L = RATE / 10, z = new Float32Array(L); return URL.createObjectURL(wav([z, z], L)); }

  const el = new Audio(); el.loop = true; el.preload = 'auto'; el.setAttribute('playsinline', ''); el.setAttribute('aria-hidden', 'true');
  let on = false, state = 'idle', url = null, rendering = null;
  const set = s => { state = s; try { window.dispatchEvent(new CustomEvent('livemusic', { detail: s })); } catch (_) {} };
  const real = () => !!url && el.src === url;   // ignore events from the silent unlock clip
  el.addEventListener('playing', () => { if (real()) set('playing'); });
  el.addEventListener('pause', () => { if (real() && state === 'playing') set('paused'); });
  el.addEventListener('error', () => { if (real()) set('error: audio element ' + (el.error && el.error.code)); });

  function meta() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) {}   // Safari: ignore the silent switch
    try {
      if ('mediaSession' in navigator && window.MediaMetadata) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: 'ATMOS MV LIVE', artist: 'Maldives weather channel', album: 'Background music (CC0)' });
        navigator.mediaSession.setActionHandler('play', () => api.setOn(true));
        navigator.mediaSession.setActionHandler('pause', () => api.setOn(false));
      }
    } catch (_) {}
  }
  async function playReal() {
    if (!url) {
      if (!rendering) { set('rendering'); rendering = renderTake().then(b => { url = URL.createObjectURL(b); }); }
      try { await rendering; } catch (e) { rendering = null; set('error: ' + (e && e.message || e)); console.warn('[LIVE] music render', e); return; }
    }
    if (!on) return;
    if (el.src !== url) { el.src = url; el.loop = true; }
    try { await el.play(); } catch (e) { set('error: ' + (e && e.name || e)); console.warn('[LIVE] music play', e); }
  }

  const api = {
    get on() { return on; },
    get state() { return state; },
    start() {
      on = true; meta();
      if (!url) {   // unlock inside the tap: play a tenth of a second of silence on the same element
        el.src = silence(); el.loop = false;
        const p = el.play(); if (p && p.catch) p.catch(e => console.warn('[LIVE] music unlock', e));
      }
      playReal();
    },
    setOn(b) {
      if (b) return this.start();
      on = false; el.pause(); set('paused');
    }
  };
  return api;
})();
