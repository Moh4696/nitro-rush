/* =========================================================================
   hud.js — 2D overlay: speedometer, nitro bottles, standings, toasts and
   the menu / countdown / results screens. Drawn on a canvas above the
   WebGL view so the 3D scene shows through as a live backdrop.
   ========================================================================= */

const TAU = Math.PI * 2;

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

function roundRect(c, x, y, w, h, r) {
  r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

export function fmtTime(s) {
  if (s == null || !isFinite(s)) return '--:--.--';
  const m = Math.floor(s / 60), sec = Math.floor(s - m * 60), h = Math.floor((s % 1) * 100);
  return (m < 10 ? '0' : '') + m + ':' + (sec < 10 ? '0' : '') + sec + '.' + (h < 10 ? '0' : '') + h;
}

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function createHud(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 1280, H = 720, S = 1, DPR = 1;

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(480, window.innerWidth);
    H = Math.max(320, window.innerHeight);
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    S = H / 720;
  }

  const font = (size, weight = 700, italic = false) =>
    `${italic ? 'italic ' : ''}${weight} ${Math.round(size * S)}px -apple-system, "Helvetica Neue", Arial, sans-serif`;

  /* ------------------------------------------------------ speedometer */
  function drawSpeedo(st) {
    const p = st.player;
    const cx = W - 130 * S, cy = H - 105 * S, r = 82 * S;
    const pct = clamp(p.speed / (p.maxSpeed * 1.3), 0, 1);
    const a0 = Math.PI * 0.78, a1 = Math.PI * 2.22;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.13)';
    ctx.lineWidth = 9 * S;
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, a1); ctx.stroke();

    const grad = ctx.createLinearGradient(cx - r, cy, cx + r, cy);
    grad.addColorStop(0, '#00e5ff');
    grad.addColorStop(0.6, '#4aa8ff');
    grad.addColorStop(1, p.nitroOn ? '#ffd23f' : '#ff2e63');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 9 * S;
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, a0 + (a1 - a0) * pct); ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 2 * S;
    for (let i = 0; i <= 10; i++) {
      const a = a0 + (a1 - a0) * (i / 10);
      const r0 = r - 15 * S, r1 = r - 8 * S;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.font = font(44, 800, true);
    ctx.fillText(String(Math.round(p.kmh)), cx, cy - 2 * S);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = font(13, 700);
    ctx.fillText('KM/H', cx, cy + 28 * S);
    const gear = 1 + Math.min(5, Math.floor(pct * 6));
    ctx.fillStyle = p.nitroOn ? '#ffd23f' : 'rgba(255,255,255,0.8)';
    ctx.font = font(16, 800, true);
    ctx.fillText('GEAR ' + gear, cx, cy + 52 * S);
    ctx.restore();
  }

  /* ------------------------------------------------------ nitro gauge */
  function drawNitro(st) {
    const p = st.player;
    const x = 26 * S, y = H - 62 * S, w = 300 * S, h = 26 * S;
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = font(13, 800);
    ctx.textAlign = 'left';
    ctx.fillText('NITRO', x, y - 10 * S);

    const cellW = (w - 8 * S) / st.nitroMax;
    for (let i = 0; i < st.nitroMax; i++) {
      const cx = x + i * (cellW + 4 * S);
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      roundRect(ctx, cx, y, cellW, h, 5 * S); ctx.fill();
      const fill = clamp(p.nitro - i, 0, 1);
      if (fill > 0) {
        const g = ctx.createLinearGradient(cx, 0, cx + cellW, 0);
        if (p.nitroOn) { g.addColorStop(0, '#ffd23f'); g.addColorStop(1, '#ff8a00'); }
        else { g.addColorStop(0, '#00e5ff'); g.addColorStop(1, '#6a5cff'); }
        ctx.fillStyle = g;
        ctx.save();
        roundRect(ctx, cx, y, cellW, h, 5 * S); ctx.clip();
        ctx.fillRect(cx, y, cellW * fill, h);
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.5 * S;
      roundRect(ctx, cx, y, cellW, h, 5 * S); ctx.stroke();
    }

    if (p.nitro >= 1 && !p.nitroOn) {
      ctx.fillStyle = `rgba(255,255,255,${(0.35 + 0.35 * Math.sin(st.t * 6)).toFixed(2)})`;
      ctx.font = font(12, 700);
      ctx.textAlign = 'right';
      ctx.fillText(st.isTouch ? 'TAP NITRO' : 'SPACE TO BOOST', x + w, y - 10 * S);
    }
    ctx.restore();
  }

  /* --------------------------------------------------------- race HUD */
  function drawRaceHud(st) {
    const p = st.player;
    ctx.save();
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = 'rgba(8,12,22,0.72)';
    roundRect(ctx, 20 * S, 18 * S, 196 * S, 76 * S, 12 * S); ctx.fill();
    ctx.strokeStyle = 'rgba(0,229,255,0.35)'; ctx.lineWidth = 1.5 * S;
    roundRect(ctx, 20 * S, 18 * S, 196 * S, 76 * S, 12 * S); ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = font(11, 800);
    ctx.fillText('POSITION', 36 * S, 44 * S);
    ctx.fillText('LAP', 140 * S, 44 * S);

    ctx.fillStyle = '#00e5ff'; ctx.font = font(34, 800, true);
    ctx.fillText(String(st.rank), 36 * S, 80 * S);
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = font(16, 700);
    ctx.fillText('/' + (st.rivalCount + 1), 62 * S, 80 * S);

    ctx.fillStyle = '#fff'; ctx.font = font(26, 800, true);
    ctx.fillText(Math.min(p.lap, st.laps) + '/' + st.laps, 140 * S, 80 * S);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff'; ctx.font = font(34, 800, true);
    ctx.fillText(fmtTime(st.phase === 'results' && st.result ? st.result.time : st.t), W / 2, 52 * S);
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = font(12, 700);
    ctx.fillText('BEST ' + fmtTime(p.bestLap != null ? p.bestLap : st.best), W / 2, 72 * S);

    // lap ladder
    const lx = W / 2 - 160 * S, lw = 320 * S, ly = 86 * S;
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    roundRect(ctx, lx, ly, lw, 5 * S, 3 * S); ctx.fill();
    for (const r of st.ladder) {
      ctx.fillStyle = r.color;
      ctx.fillRect(lx + lw * r.pct - 2 * S, ly - 3 * S, 4 * S, 11 * S);
    }
    ctx.fillStyle = '#ffffff';
    const pp = lx + lw * st.playerPct;
    ctx.beginPath();
    ctx.moveTo(pp, ly - 8 * S); ctx.lineTo(pp + 6 * S, ly + 2 * S); ctx.lineTo(pp - 6 * S, ly + 2 * S);
    ctx.closePath(); ctx.fill();

    drawSpeedo(st);
    drawNitro(st);

    ctx.textAlign = 'center';
    for (let i = 0; i < st.toasts.length; i++) {
      const ts = st.toasts[i];
      const k = ts.t / ts.life;
      const a = k < 0.15 ? k / 0.15 : (k > 0.75 ? (1 - k) / 0.25 : 1);
      const yy = H * 0.28 + i * 46 * S - k * 18 * S;
      ctx.globalAlpha = clamp(a, 0, 1);
      ctx.fillStyle = ts.color;
      ctx.font = font(30, 800, true);
      ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = 8 * S;
      ctx.fillText(ts.text, W / 2, yy);
      if (ts.sub) {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.font = font(15, 700);
        ctx.fillText(ts.sub, W / 2, yy + 20 * S);
      }
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
    }

    if (st.isTouch) drawTouchPads(st);
    ctx.restore();
  }

  function drawTouchPads(st) {
    const y = H * 0.78, r = 42 * S;
    const pad = (cx, label, on) => {
      ctx.fillStyle = on ? 'rgba(0,229,255,0.35)' : 'rgba(255,255,255,0.10)';
      ctx.beginPath(); ctx.arc(cx, y, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 2 * S; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = font(14, 800);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, y);
      ctx.textBaseline = 'alphabetic';
    };
    pad(W * 0.11, '<', st.touch.left);
    pad(W * 0.33, '>', st.touch.right);
    pad(W * 0.67, 'DRIFT', st.touch.drift);
    pad(W * 0.89, 'NITRO', st.touch.nitro);
  }

  /* ----------------------------------------------------------- screens */
  function scrim(alpha) {
    ctx.fillStyle = `rgba(4,7,14,${alpha})`;
    ctx.fillRect(0, 0, W, H);
  }

  function panel(x, y, w, h) {
    ctx.fillStyle = 'rgba(6,10,20,0.82)';
    roundRect(ctx, x, y, w, h, 16 * S); ctx.fill();
    ctx.strokeStyle = 'rgba(0,229,255,0.3)'; ctx.lineWidth = 1.5 * S;
    roundRect(ctx, x, y, w, h, 16 * S); ctx.stroke();
  }

  function drawTitle(st) {
    // gradient wash so the logo reads over the live 3D flyby
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(4,7,20,0.85)');
    g.addColorStop(0.55, 'rgba(6,10,26,0.35)');
    g.addColorStop(1, 'rgba(4,6,14,0.8)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#00e5ff'; ctx.font = font(15, 800);
    ctx.fillText('A R C A D E   S T R E E T   R A C I N G', W / 2, H * 0.24);

    ctx.font = font(84, 800, true);
    const g1 = ctx.createLinearGradient(0, H * 0.28, 0, H * 0.42);
    g1.addColorStop(0, '#ffffff'); g1.addColorStop(1, '#9fd8ff');
    ctx.fillStyle = g1;
    ctx.shadowColor = 'rgba(0,229,255,0.55)'; ctx.shadowBlur = 30 * S;
    ctx.fillText('NITRO', W / 2, H * 0.38);
    const g2 = ctx.createLinearGradient(0, H * 0.40, 0, H * 0.54);
    g2.addColorStop(0, '#ffd23f'); g2.addColorStop(1, '#ff2e63');
    ctx.fillStyle = g2;
    ctx.shadowColor = 'rgba(255,46,99,0.55)';
    ctx.fillText('RUSH 3D', W / 2, H * 0.51);
    ctx.shadowBlur = 0;

    ctx.fillStyle = 'rgba(255,255,255,0.62)'; ctx.font = font(14, 700);
    ctx.fillText('3 LAPS  ·  7 RIVALS  ·  NITRO · DRIFT · BARREL ROLLS', W / 2, H * 0.58);

    const pulse = 0.55 + 0.45 * Math.sin(st.t * 3.5);
    ctx.fillStyle = `rgba(255,255,255,${pulse.toFixed(2)})`;
    ctx.font = font(20, 800, true);
    ctx.fillText(st.isTouch ? 'TAP TO START' : 'PRESS ENTER', W / 2, H * 0.72);

    if (st.best != null) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = font(13, 700);
      ctx.fillText('BEST LAP  ' + fmtTime(st.best), W / 2, H * 0.79);
    }
  }

  function statBar(x, y, w, label, value) {
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = font(11, 800);
    ctx.fillText(label, x, y - 6 * S);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(ctx, x, y, w, 8 * S, 4 * S); ctx.fill();
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, '#00e5ff'); g.addColorStop(1, '#ff2e63');
    ctx.fillStyle = g;
    roundRect(ctx, x, y, w * clamp(value, 0, 1), 8 * S, 4 * S); ctx.fill();
  }

  function drawGarage(st) {
    const car = st.car;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(4,7,20,0.8)');
    g.addColorStop(0.5, 'rgba(6,10,26,0.15)');
    g.addColorStop(1, 'rgba(4,6,14,0.85)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = font(13, 800);
    ctx.fillText('SELECT YOUR CAR', W / 2, H * 0.12);

    ctx.fillStyle = '#fff'; ctx.font = font(50, 800, true);
    ctx.fillText(car.name, W / 2, H * 0.21);
    ctx.fillStyle = '#ffd23f'; ctx.font = font(14, 800);
    ctx.fillText(car.maker, W / 2, H * 0.255);

    const bw = 210 * S, bx = W / 2 - bw / 2, by = H * 0.66;
    statBar(bx, by, bw, 'TOP SPEED  ' + car.top + ' KM/H', (car.top - 280) / 110);
    statBar(bx, by + 34 * S, bw, 'ACCELERATION', car.accel);
    statBar(bx, by + 68 * S, bw, 'HANDLING', car.grip);
    statBar(bx, by + 102 * S, bw, 'NITRO', car.nitro);

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = font(40, 800);
    ctx.fillText('<', W / 2 - 280 * S, H * 0.45);
    ctx.fillText('>', W / 2 + 280 * S, H * 0.45);

    for (let i = 0; i < st.carCount; i++) {
      ctx.fillStyle = i === st.carIndex ? '#00e5ff' : 'rgba(255,255,255,0.25)';
      ctx.beginPath();
      ctx.arc(W / 2 + (i - (st.carCount - 1) / 2) * 20 * S, H * 0.88, 4.5 * S, 0, TAU);
      ctx.fill();
    }

    const pulse = 0.55 + 0.45 * Math.sin(st.t * 3.5);
    ctx.fillStyle = `rgba(255,255,255,${pulse.toFixed(2)})`;
    ctx.font = font(16, 800, true);
    ctx.fillText(st.isTouch ? 'TAP TO RACE' : '< >  CHOOSE      ENTER  RACE', W / 2, H * 0.945);
  }

  function drawCountdown(st) {
    const n = Math.ceil(st.countdown);
    const label = n > 0 ? String(n) : 'GO!';
    const frac = st.countdown - Math.floor(st.countdown);
    const scale = 1 + (1 - frac) * 0.5;
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.translate(W / 2, H * 0.42);
    ctx.scale(scale, scale);
    ctx.fillStyle = n > 0 ? '#fff' : '#8ac926';
    ctx.font = font(110, 800, true);
    ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 20 * S;
    ctx.fillText(label, 0, 0);
    ctx.restore();

    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = font(15, 800);
    ctx.fillText('CORAL BAY CIRCUIT  ·  ' + st.laps + ' LAPS', W / 2, H * 0.56);
  }

  function drawPause(st) {
    scrim(0.72);
    panel(W / 2 - 170 * S, H / 2 - 110 * S, 340 * S, 220 * S);
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff'; ctx.font = font(38, 800, true);
    ctx.fillText('PAUSED', W / 2, H / 2 - 50 * S);
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = font(15, 700);
    ctx.fillText('ENTER — resume', W / 2, H / 2 - 4 * S);
    ctx.fillText('R — restart race', W / 2, H / 2 + 24 * S);
    ctx.fillText('ESC — back to garage', W / 2, H / 2 + 52 * S);
    ctx.fillText('M — ' + (st.muted ? 'unmute' : 'mute'), W / 2, H / 2 + 80 * S);
  }

  function drawResults(st) {
    const r = st.result;
    scrim(0.8);
    panel(W / 2 - 240 * S, H * 0.16, 480 * S, H * 0.68);
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = r.rank === 1 ? '#ffd23f' : '#00e5ff';
    ctx.font = font(18, 800);
    ctx.fillText(r.rank === 1 ? 'RACE WON' : 'RACE COMPLETE', W / 2, H * 0.25);

    ctx.fillStyle = '#fff'; ctx.font = font(72, 800, true);
    ctx.fillText(ordinal(r.rank), W / 2, H * 0.38);

    const rows = [
      ['TOTAL TIME', fmtTime(r.time)],
      ['BEST LAP', fmtTime(r.bestLap)],
      ['TOP SPEED', r.topSpeed + ' KM/H'],
      ['KNOCKDOWNS', String(r.knockdowns)],
      ['BARREL ROLLS', String(r.stunts)]
    ];
    let y = H * 0.46;
    for (const [k, v] of rows) {
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = font(14, 700);
      ctx.fillText(k, W / 2 - 180 * S, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#fff'; ctx.font = font(16, 800, true);
      ctx.fillText(v, W / 2 + 180 * S, y);
      y += 34 * S;
    }

    const pulse = 0.55 + 0.45 * Math.sin(st.t * 3.5);
    ctx.textAlign = 'center';
    ctx.fillStyle = `rgba(255,255,255,${pulse.toFixed(2)})`;
    ctx.font = font(16, 800, true);
    ctx.fillText(st.isTouch ? 'TAP TO RACE AGAIN' : 'ENTER — race again      ESC — garage', W / 2, H * 0.79);
  }

  function draw(st) {
    ctx.clearRect(0, 0, W, H);
    switch (st.phase) {
      case 'title': drawTitle(st); break;
      case 'garage': drawGarage(st); break;
      case 'countdown': drawRaceHud(st); drawCountdown(st); break;
      case 'race': drawRaceHud(st); break;
      case 'paused': drawRaceHud(st); drawPause(st); break;
      case 'results': drawRaceHud(st); drawResults(st); break;
    }
  }

  resize();
  return { resize, draw, get size() { return { W, H, S }; } };
}
