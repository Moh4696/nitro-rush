/* =========================================================================
   audio.js — synthesised engine / tyres / nitro / impacts. No audio files.
   ========================================================================= */

const A = { ctx: null, ready: false, muted: false, n: {} };

function noiseBuffer(ctx, secs) {
  const len = Math.floor(ctx.sampleRate * secs);
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

A.init = function () {
  if (A.ready) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  const ctx = new AC();
  A.ctx = ctx;

  const master = ctx.createGain();
  master.gain.value = 0.85;
  master.connect(ctx.destination);

  // engine — three detuned oscillators through a resonant low-pass
  const eg = ctx.createGain(); eg.gain.value = 0;
  const ef = ctx.createBiquadFilter();
  ef.type = 'lowpass'; ef.frequency.value = 1100; ef.Q.value = 5;
  eg.connect(ef); ef.connect(master);

  const oA = ctx.createOscillator(); oA.type = 'sawtooth';
  const oB = ctx.createOscillator(); oB.type = 'square';
  const oC = ctx.createOscillator(); oC.type = 'sawtooth';
  const gA = ctx.createGain(), gB = ctx.createGain(), gC = ctx.createGain();
  gA.gain.value = 0.5; gB.gain.value = 0.2; gC.gain.value = 0.28;
  oA.connect(gA); oB.connect(gB); oC.connect(gC);
  gA.connect(eg); gB.connect(eg); gC.connect(eg);
  oA.frequency.value = 70; oB.frequency.value = 35; oC.frequency.value = 141;
  oA.start(); oB.start(); oC.start();

  const nb = noiseBuffer(ctx, 2);

  const wind = ctx.createBufferSource(); wind.buffer = nb; wind.loop = true;
  const wf = ctx.createBiquadFilter();
  wf.type = 'bandpass'; wf.frequency.value = 700; wf.Q.value = 0.7;
  const wg = ctx.createGain(); wg.gain.value = 0;
  wind.connect(wf); wf.connect(wg); wg.connect(master); wind.start();

  const scr = ctx.createBufferSource(); scr.buffer = nb; scr.loop = true;
  const sf = ctx.createBiquadFilter();
  sf.type = 'bandpass'; sf.frequency.value = 2400; sf.Q.value = 8;
  const sg = ctx.createGain(); sg.gain.value = 0;
  scr.connect(sf); sf.connect(sg); sg.connect(master); scr.start();

  A.n = { master, eg, ef, oA, oB, oC, wg, wf, sg, sf, noise: nb };
  A.ready = true;
};

A.resume = function () {
  if (!A.ready) A.init();
  if (A.ctx && A.ctx.state === 'suspended') A.ctx.resume();
};

A.setMuted = function (m) {
  A.muted = m;
  if (A.n.master) A.n.master.gain.value = m ? 0 : 0.85;
};

A.engine = function (rpm, load, drift, silent) {
  if (!A.ready || A.muted) return;
  const n = A.n, t = A.ctx.currentTime, base = 46 + rpm * 215;
  n.oA.frequency.setTargetAtTime(base, t, 0.03);
  n.oB.frequency.setTargetAtTime(base * 0.5, t, 0.03);
  n.oC.frequency.setTargetAtTime(base * 2.01, t, 0.03);
  n.ef.frequency.setTargetAtTime(480 + rpm * 3100 + load * 900, t, 0.05);
  n.eg.gain.setTargetAtTime(silent ? 0 : (0.05 + 0.15 * load + 0.06 * rpm), t, 0.06);
  n.wg.gain.setTargetAtTime(silent ? 0 : 0.03 * rpm * rpm, t, 0.1);
  n.wf.frequency.setTargetAtTime(500 + rpm * 1800, t, 0.1);
  n.sg.gain.setTargetAtTime(0.09 * drift, t, 0.05);
  n.sf.frequency.setTargetAtTime(1800 + drift * 1500, t, 0.05);
};

function burst(o) {
  if (!A.ready || A.muted) return;
  const ctx = A.ctx, t = ctx.currentTime;
  const src = ctx.createBufferSource(); src.buffer = A.n.noise;
  const f = ctx.createBiquadFilter();
  f.type = o.type || 'bandpass';
  f.frequency.setValueAtTime(o.f0, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(40, o.f1), t + o.dur);
  f.Q.value = o.q || 1;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.gain, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(f); f.connect(g); g.connect(A.n.master);
  src.start(t); src.stop(t + o.dur + 0.05);
}

A.tone = function (freq, dur, type, gain) {
  if (!A.ready || A.muted) return;
  const ctx = A.ctx, t = ctx.currentTime;
  const o = ctx.createOscillator(); o.type = type || 'sine'; o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain || 0.2, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(A.n.master);
  o.start(t); o.stop(t + dur + 0.03);
};

A.nitro = () => burst({ f0: 280, f1: 5200, q: 1.2, gain: 0.38, dur: 0.85 });
A.crash = (p) => burst({ type: 'lowpass', f0: 900, f1: 90, gain: 0.45 * (p || 1), dur: 0.45 });
A.knockdown = () => { burst({ type: 'lowpass', f0: 1600, f1: 120, gain: 0.5, dur: 0.55 }); A.tone(140, 0.25, 'square', 0.16); };
A.land = () => burst({ type: 'lowpass', f0: 500, f1: 80, gain: 0.32, dur: 0.3 });
A.pad = () => A.tone(880, 0.09, 'triangle', 0.1);
A.beep = (hi) => A.tone(hi ? 880 : 440, hi ? 0.45 : 0.22, 'square', 0.15);
A.click = () => A.tone(620, 0.06, 'triangle', 0.09);
A.stunt = () => {
  A.tone(660, 0.1, 'triangle', 0.13);
  setTimeout(() => A.tone(990, 0.16, 'triangle', 0.13), 90);
};

export default A;
