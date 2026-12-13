/* ATMOS // MV LIVE — background music, generated in the browser with the Web Audio API.
   An original, endlessly varied smooth-jazz loop (electric piano, bass, soft drums, pad, vibes).
   No audio files, no samples: every note is synthesised here, so there is nothing to license.
   This music code and its output are dedicated to the public domain (CC0 1.0).

   API: LiveMusic.start()  starts (must follow a tap: browsers block audio until then)
        LiveMusic.setOn(b) fades the music in or out
        LiveMusic.on       true while audible                                            */
'use strict';
const LiveMusic = (() => {
  let ctx = null, master = null, bus = null, verb = null, timer = null, on = false;
  const BPM = 84, BEAT = 60 / BPM, BAR = BEAT * 4, LOOK = 0.25;
  let nextBar = 0, barN = 0, seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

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
  let noiseBuf = null;
  function noise() { const s = ctx.createBufferSource(); s.buffer = noiseBuf; return s; }

  function env(g, t, a, peak, d, sus, r, end) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * sus), t + a + d);
    g.gain.setValueAtTime(Math.max(0.0001, peak * sus), end);
    g.gain.exponentialRampToValueAtTime(0.0001, end + r);
  }

  // Electric piano: two-operator FM, soft bell attack, gentle tremolo
  function epiano(m, t, dur, vel) {
    const f = mtof(m), car = ctx.createOscillator(), mod = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain(), pan = ctx.createStereoPanner();
    car.type = 'sine'; mod.type = 'sine'; car.frequency.value = f; mod.frequency.value = f * 1;
    mg.gain.setValueAtTime(f * 1.8 * vel, t); mg.gain.exponentialRampToValueAtTime(f * 0.15, t + 0.9);
    mod.connect(mg); mg.connect(car.frequency); car.connect(g); g.connect(pan); pan.connect(bus); pan.pan.value = (m - 62) / 40;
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
  const clampI = (v, a, b) => Math.max(a, Math.min(b, v));

  function tick() {
    while (nextBar < ctx.currentTime + LOOK + BAR) { scheduleBar(nextBar); nextBar += BAR; }
  }

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    master = ctx.createGain(); master.gain.value = 0.0001;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
    const warm = ctx.createBiquadFilter(); warm.type = 'lowshelf'; warm.frequency.value = 220; warm.gain.value = 2;
    bus = ctx.createGain(); bus.gain.value = 0.9;
    verb = ctx.createConvolver(); verb.buffer = impulse(2.6, 2.4); const vg = ctx.createGain(); vg.gain.value = 0.32;
    bus.connect(warm); verb.connect(vg); vg.connect(warm); warm.connect(comp); comp.connect(master); master.connect(ctx.destination);
    seed = 1 + Math.floor(Math.random() * 1e6);
  }

  return {
    get on() { return on; },
    start() {
      if (!ctx) build();
      if (ctx.state === 'suspended') ctx.resume();
      if (!timer) { nextBar = ctx.currentTime + 0.15; timer = setInterval(tick, 100); tick(); }
      this.setOn(true);
    },
    setOn(b) {
      if (!ctx) { if (b) this.start(); return; }
      on = !!b; const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), t);
      master.gain.exponentialRampToValueAtTime(on ? 0.55 : 0.0001, t + (on ? 2.5 : 0.8));
      if (on && ctx.state === 'suspended') ctx.resume();
      if (!on) setTimeout(() => { if (!on && ctx.state === 'running') ctx.suspend(); }, 1000);   // no work while muted
    }
  };
})();
