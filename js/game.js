/* =========================================================================
   game.js — NITRO RUSH 3D. Scene, chase camera, physics (ported from the
   2.5D build), rivals, race logic, bloom pipeline and the frame loop.

   Simulation space: cars live on the track ribbon as (s, lateral) where
   s = distance along the centreline in metres and lateral is in units of
   ROAD_HALF (-1..1 = on the tarmac). track.worldPos maps that to 3D.
   ========================================================================= */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { buildTrack, ROAD_HALF } from './track.js';
import { CARS, RIVAL_COLORS, buildCar } from './cars.js';
import { createHud, fmtTime as hudFmt } from './hud.js';
import Sound from './audio.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;

/* ------------------------------------------------------------ renderer */
const glCanvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, 1, 0.3, 2600);

/* ---- sky: big gradient dome + sun sprite ---- */
{
  const skyGeo = new THREE.SphereGeometry(2200, 24, 12);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color(0x131a4a) },
      mid: { value: new THREE.Color(0x7b2f6b) },
      bot: { value: new THREE.Color(0xff8b4a) }
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 top; uniform vec3 mid; uniform vec3 bot;
      varying vec3 vPos;
      void main() {
        float h = clamp(normalize(vPos).y * 1.6 + 0.28, 0.0, 1.0);
        vec3 c = h < 0.5 ? mix(bot, mid, h * 2.0) : mix(mid, top, (h - 0.5) * 2.0);
        gl_FragColor = vec4(c, 1.0);
      }`
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.frustumCulled = false;
  scene.add(sky);

  const sunC = document.createElement('canvas');
  sunC.width = sunC.height = 256;
  const sc = sunC.getContext('2d');
  const g = sc.createRadialGradient(128, 128, 8, 128, 128, 126);
  g.addColorStop(0, 'rgba(255,240,200,1)');
  g.addColorStop(0.25, 'rgba(255,210,130,0.85)');
  g.addColorStop(0.6, 'rgba(255,150,80,0.25)');
  g.addColorStop(1, 'rgba(255,140,60,0)');
  sc.fillStyle = g;
  sc.fillRect(0, 0, 256, 256);
  const sunTex = new THREE.CanvasTexture(sunC);
  sunTex.colorSpace = THREE.SRGBColorSpace;
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunTex, transparent: true, depthWrite: false
  }));
  sun.scale.set(520, 520, 1);
  sun.position.set(-1500, 130, -900);
  scene.add(sun);
}

scene.fog = new THREE.Fog(0xd98a5a, 220, 1500);

/* ---- lights ---- */
const hemi = new THREE.HemisphereLight(0xcfd8ff, 0xb98a52, 0.75);
scene.add(hemi);
const sunLight = new THREE.DirectionalLight(0xffd9a8, 1.9);
sunLight.position.set(-0.55, 0.5, -0.35);
scene.add(sunLight);

/* ---- post: bloom for neon/nitro ---- */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.6, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* --------------------------------------------------------------- track */
const track = buildTrack(scene, renderer);

/* ------------------------------------------------------------ constants */
const UPK = 1 / 3.6;           // m/s per km/h
const LAPS = 3;
const RIVAL_N = 7;
const NITRO_MAX = 3;
const CAR_HALF_L = 0.30;       // car length ~half, in units of s-metres for collisions
const GRID_NAMES = ['RAZOR', 'KESTREL', 'NOVA', 'HALCYON', 'DRIFTER', 'ONYX', 'MERIDIAN'];

/* ---------------------------------------------------------------- input */
const keys = {};
const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'throttle', KeyW: 'throttle', ArrowDown: 'brake', KeyS: 'brake',
  ShiftLeft: 'drift', ShiftRight: 'drift', KeyK: 'drift',
  Space: 'nitro', KeyL: 'nitro'
};
const touch = { left: false, right: false, drift: false, nitro: false };
let isTouch = false;
let muted = false;

window.addEventListener('keydown', (e) => {
  Sound.resume();
  if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); }
  if (e.code === 'Enter' || e.code === 'NumpadEnter') { onConfirm(); e.preventDefault(); }
  if (e.code === 'Escape' || e.code === 'KeyP') { onBack(); e.preventDefault(); }
  if (e.code === 'KeyM') { muted = !muted; Sound.setMuted(muted); }
  if (e.code === 'KeyR' && (game.phase === 'race' || game.phase === 'paused')) startRace();
  if (game.phase === 'garage') {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') { switchCar(-1); }
    if (e.code === 'ArrowRight' || e.code === 'KeyD') { switchCar(1); }
  }
});
window.addEventListener('keyup', (e) => {
  if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = false; e.preventDefault(); }
});
window.addEventListener('blur', () => { for (const k of Object.keys(keys)) keys[k] = false; });

function touchZones(x, y, W, H) {
  const z = {};
  if (y > H * 0.55) {
    if (x < W * 0.22) z.left = true;
    else if (x < W * 0.44) z.right = true;
    else if (x > W * 0.78) z.nitro = true;
    else if (x > W * 0.56) z.drift = true;
  }
  return z;
}
function handleTouch(e) {
  isTouch = true;
  Sound.resume();
  e.preventDefault();
  touch.left = touch.right = touch.drift = touch.nitro = false;
  const { W, H } = hud.size;
  for (let i = 0; i < e.touches.length; i++) {
    const t = e.touches[i];
    const z = touchZones(t.clientX, t.clientY, W, H);
    if (z.left) touch.left = true;
    if (z.right) touch.right = true;
    if (z.drift) touch.drift = true;
    if (z.nitro) touch.nitro = true;
  }
}
document.body.addEventListener('touchstart', (e) => {
  if (game.phase !== 'race') { isTouch = true; Sound.resume(); onConfirm(); e.preventDefault(); return; }
  handleTouch(e);
}, { passive: false });
document.body.addEventListener('touchmove', handleTouch, { passive: false });
document.body.addEventListener('touchend', handleTouch, { passive: false });
document.body.addEventListener('touchcancel', handleTouch, { passive: false });
document.body.addEventListener('mousedown', () => {
  Sound.resume();
  if (game.phase !== 'race') onConfirm();
});

const input = () => ({
  left: !!(keys.left || touch.left),
  right: !!(keys.right || touch.right),
  throttle: !!(keys.throttle || isTouch),
  brake: !!keys.brake,
  drift: !!(keys.drift || touch.drift),
  nitro: !!(keys.nitro || touch.nitro)
});

/* ----------------------------------------------------------- game state */
const game = { phase: 'title', carIndex: 0, t: 0, countdown: 0, lastCount: 4, result: null };

let best = (() => {
  try { return parseFloat(localStorage.getItem('nitrorush3d.best')) || null; } catch { return null; }
})();
const saveBest = (v) => { best = v; try { localStorage.setItem('nitrorush3d.best', String(v)); } catch {} };

const toasts = [];
function toast(text, sub, color) {
  toasts.push({ text, sub: sub || '', color: color || '#00e5ff', t: 0, life: 1.5 });
  if (toasts.length > 4) toasts.shift();
}

/* ---- player ---- */
let player = null;
let playerCar = null;      // buildCar api

function newPlayer(def) {
  return {
    def,
    maxSpeed: def.top * UPK,          // m/s
    speed: 0, kmh: 0,
    s: 8, x: 0,                       // s metres along track; x lateral (-1..1 road)
    dist: 0,                          // odometer for wheel spin
    yaw: 0, roll: 0,
    lap: 1, lapStart: 0, bestLap: null,
    air: null, airY: 0,
    drift: 0, nitro: 1.0, nitroOn: false,
    knockdowns: 0, stunts: 0, topSpeed: 0,
    finished: false, finishTime: null
  };
}

/* ---- rivals ---- */
let rivals = [];

function buildRivalState() {
  for (const r of rivals) scene.remove(r.car.group);
  rivals = [];
  for (let i = 0; i < RIVAL_N; i++) {
    const def = CARS[i % CARS.length];
    const car = buildCar(def, RIVAL_COLORS[i % RIVAL_COLORS.length]);
    scene.add(car.group);
    const base = player.maxSpeed * (0.78 + (i % 3) * 0.04);
    rivals.push({
      def, car,
      name: GRID_NAMES[i % GRID_NAMES.length],
      color: '#' + RIVAL_COLORS[i % RIVAL_COLORS.length].toString(16).padStart(6, '0'),
      s: 26 + i * 14,
      x: [-0.55, 0, 0.55][i % 3],
      speed: base * 0.4, base,
      lap: 1, wreck: 0, spin: 0, near: false,
      finished: false, finishTime: null,
      dist: 0
    });
  }
}

function startRace() {
  if (playerCar) scene.remove(playerCar.group);
  player = newPlayer(CARS[game.carIndex]);
  playerCar = buildCar(player.def);
  scene.add(playerCar.group);
  buildRivalState();
  toasts.length = 0;
  game.t = 0;
  game.countdown = 3.4;
  game.lastCount = 4;
  game.phase = 'countdown';
  game.result = null;
  shake = 0;
  Sound.resume();
  snapCamera();
}

function switchCar(dir) {
  game.carIndex = (game.carIndex + CARS.length + dir) % CARS.length;
  Sound.click();
  showGarageCar();
}

/* garage display car */
let garageCar = null;
function showGarageCar() {
  if (garageCar) { scene.remove(garageCar.group); garageCar = null; }
  garageCar = buildCar(CARS[game.carIndex]);
  const S = track.sampleAt(30);
  garageCar.group.position.copy(S.pos).addScaledVector(new THREE.Vector3(0, 1, 0), 0.1);
  garageCar.group.lookAt(new THREE.Vector3().copy(S.pos).add(S.tan));
  scene.add(garageCar.group);
}
function hideGarageCar() {
  if (garageCar) { scene.remove(garageCar.group); garageCar = null; }
}

/* ------------------------------------------------------------- physics */
let shake = 0;

function updatePlayer(dt) {
  const p = player;
  const inp = input();
  const S = track.sampleAt(p.s);
  const curvature = S.curvature;                     // rad / m, +ve = left turn
  let speedPct = p.speed / p.maxSpeed;
  const steerDir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  const airborne = !!p.air;
  const onBoost = track.isBoost(p.s) && Math.abs(p.x) < 0.7 && !airborne;

  /* ---- nitro ---- */
  const wantNitro = inp.nitro && p.nitro > 0.02;
  if (wantNitro && !p.nitroOn) Sound.nitro();
  p.nitroOn = wantNitro;
  if (p.nitroOn) p.nitro = Math.max(0, p.nitro - 1.15 * dt);

  /* ---- longitudinal ---- */
  const accelRate = p.maxSpeed / (3.4 - 1.9 * p.def.accel);
  const brakeRate = -p.maxSpeed / 1.0;
  const coast = -p.maxSpeed / 5.5;
  const maxNow = p.maxSpeed * (p.nitroOn ? 1.30 : 1) * (onBoost ? 1.10 : 1);

  if (airborne) p.speed += coast * 0.25 * dt;
  else if (inp.throttle) p.speed += accelRate * (p.nitroOn ? 1.9 : 1) * (onBoost ? 1.5 : 1) * dt;
  else if (inp.brake) p.speed += brakeRate * dt;
  else p.speed += coast * dt;

  /* ---- off-road ---- */
  const offRoad = Math.abs(p.x) > 1 && !airborne;
  if (offRoad) {
    const limit = p.maxSpeed / 2.6;
    if (p.speed > limit) p.speed += (-p.maxSpeed / 1.1) * dt;
  }
  p.speed = clamp(p.speed, 0, maxNow);
  speedPct = p.speed / p.maxSpeed;
  p.kmh = p.speed / UPK;
  p.topSpeed = Math.max(p.topSpeed, p.kmh);
  p.dist += p.speed * dt;

  /* ---- drift ---- */
  const canDrift = inp.drift && steerDir !== 0 && speedPct > 0.32 && !airborne;
  p.drift = clamp(p.drift + (canDrift ? dt * 3.2 : -dt * 4.5), 0, 1);
  if (p.drift > 0.25) p.nitro = Math.min(NITRO_MAX, p.nitro + 0.5 * p.drift * dt);

  /* ---- steering (lateral, in road-half units) ---- */
  const dx = dt * 1.8 * (0.35 + 0.65 * speedPct) * (0.65 + 0.35 * p.def.grip);
  if (steerDir !== 0 && !airborne) p.x += steerDir * dx * (1 + p.drift * 0.75);
  // centrifugal: curvature * speed^2 pushes you to the outside of the bend
  const centri = curvature * p.speed * p.speed * 0.0021;
  if (!airborne) p.x -= centri * (1 - p.drift * 0.55) * dt * 60 / 60;
  p.x = clamp(p.x, -2.6, 2.6);
  p.yaw = lerp(p.yaw, steerDir * (0.10 + 0.38 * p.drift), dt * 8);

  /* ---- ramps / air ---- */
  const prevS = p.s;
  p.s += p.speed * dt;
  if (p.lapWrap === undefined) p.lapWrap = false;

  if (!airborne) {
    const ramp = track.rampAt(p.s, prevS);
    if (ramp && speedPct > 0.42 && Math.abs(p.x) <= 1.05) {
      p.air = { t: 0, dur: 0.6 + speedPct * 0.9, rolls: 0 };
      p.roll = 0;
      Sound.stunt();
      toast('AIRBORNE', '', '#ffd23f');
    }
  }
  if (p.air) {
    p.air.t += dt;
    const q = p.air.t / p.air.dur;
    p.airY = Math.sin(Math.PI * clamp(q, 0, 1)) * (2.2 + speedPct * 7.5);
    if (steerDir !== 0) {
      p.roll += dt * TAU * 1.05 * steerDir;
      p.air.rolls = Math.abs(p.roll) / TAU;
    }
    if (q >= 1) {
      const rolls = Math.floor(p.air.rolls);
      const reward = 0.45 + rolls * 0.8;
      p.nitro = Math.min(NITRO_MAX, p.nitro + reward);
      if (rolls >= 1) {
        p.stunts += rolls;
        toast('BARREL ROLL x' + rolls, '+' + Math.round(reward * 33) + ' NITRO', '#ffd23f');
      } else {
        toast('BIG AIR', '+' + Math.round(reward * 33) + ' NITRO', '#00e5ff');
      }
      Sound.land();
      shake = Math.max(shake, 0.4);
      p.air = null; p.airY = 0; p.roll = 0;
    }
  }

  /* ---- boost pad pickup ---- */
  if (onBoost) {
    p.nitro = Math.min(NITRO_MAX, p.nitro + 0.85 * dt);
    if (Math.random() < 0.2) Sound.pad();
  }

  /* ---- lap logic ---- */
  if (p.s >= track.length) {
    p.s -= track.length;
    const lapTime = game.t - p.lapStart;
    p.lapStart = game.t;
    if (p.bestLap == null || lapTime < p.bestLap) {
      p.bestLap = lapTime;
      if (best == null || lapTime < best) { saveBest(lapTime); toast('NEW RECORD', hudFmt(lapTime), '#ffd23f'); }
      else toast('BEST LAP', hudFmt(lapTime), '#00e5ff');
    }
    p.lap++;
    if (p.lap > LAPS) {
      p.finished = true;
      p.finishTime = game.t;
      finishRace();
      return;
    }
    Sound.beep(false);
  }
}

function updateRivals(dt) {
  const p = player;
  for (const r of rivals) {
    if (r.wreck > 0) {
      r.wreck -= dt;
      r.spin += dt * 7;
      r.speed = lerp(r.speed, r.base * 0.25, dt * 2);
      if (r.wreck <= 0) { r.spin = 0; r.car.setWreck(false); }
    } else {
      const gap = (p.lap * track.length + p.s) - (r.lap * track.length + r.s);
      const target = r.base * (1 + clamp(gap / (track.length * 0.6), -0.12, 0.18));
      r.speed = lerp(r.speed, target, dt * 0.8);

      // steer: follow the road, avoid the player and each other
      let steer = 0;
      const aheadOfPlayer = r.s - p.s;
      if (aheadOfPlayer > -6 && aheadOfPlayer < 30 && r.speed > p.speed * 0.8) {
        if (Math.abs(r.x - p.x) < 0.5) steer = r.x > p.x ? 0.5 : -0.5;
      }
      for (const o of rivals) {
        if (o === r) continue;
        const d = o.s - r.s;
        if (d > 0 && d < 22 && Math.abs(o.x - r.x) < 0.45 && r.speed > o.speed) {
          steer = o.x > r.x ? -0.6 : 0.6;
        }
      }
      if (r.x < -0.75) steer = Math.max(steer, 0.4);
      if (r.x > 0.75) steer = Math.min(steer, -0.4);
      r.x = clamp(r.x + steer * dt, -0.92, 0.92);
    }

    r.dist += r.speed * dt;
    r.s += r.speed * dt;
    if (r.s >= track.length) {
      r.s -= track.length;
      r.lap++;
      if (r.lap > LAPS && !r.finished) { r.finished = true; r.finishTime = game.t; }
    }
  }
}

function updateCollisions() {
  const p = player;
  if (p.air) return;
  const speedPct = p.speed / p.maxSpeed;

  for (const r of rivals) {
    if (r.wreck > 0) continue;
    let ds = r.s - p.s;
    if (ds > track.length / 2) ds -= track.length;
    if (ds < -track.length / 2) ds += track.length;
    if (Math.abs(ds) > 5.2 || Math.abs(r.x - p.x) > CAR_HALF_L) continue;
    if (p.speed <= r.speed * 0.9) continue;

    if (p.nitroOn || speedPct > 0.86) {
      r.wreck = 2.6;
      r.speed = r.base * 0.25;
      r.car.setWreck(true);
      p.knockdowns++;
      p.nitro = Math.min(NITRO_MAX, p.nitro + 1);
      p.speed *= 0.97;
      Sound.knockdown();
      shake = Math.max(shake, 0.6);
      toast('KNOCKDOWN', r.name + ' WRECKED', '#ff2e63');
    } else {
      p.speed = Math.min(p.speed, r.speed * 0.72);
      p.s = r.s - 5.4;
      if (p.s < 0) p.s += track.length;
      Sound.crash(0.9);
      shake = Math.max(shake, 0.42);
      toast('CRASH', '', '#ff6b35');
    }
    return;
  }

  // near miss
  for (const r of rivals) {
    let ds = r.s - p.s;
    if (ds > track.length / 2) ds -= track.length;
    if (Math.abs(ds) < 6 && !r.near && speedPct > 0.55) {
      const d = Math.abs(p.x - r.x);
      if (d > CAR_HALF_L && d < 0.75) {
        r.near = true;
        p.nitro = Math.min(NITRO_MAX, p.nitro + 0.3);
        toast('NEAR MISS', '+10 NITRO', '#8ac926');
      }
    } else if (Math.abs(ds) > 14) {
      r.near = false;
    }
  }
}

function playerRank() {
  const prog = player.lap * track.length + player.s;
  let rank = 1;
  for (const r of rivals) if (r.lap * track.length + r.s > prog) rank++;
  return rank;
}

function finishRace() {
  game.phase = 'results';
  game.result = {
    rank: playerRank(),
    time: player.finishTime,
    bestLap: player.bestLap,
    knockdowns: player.knockdowns,
    stunts: player.stunts,
    topSpeed: Math.round(player.topSpeed)
  };
  Sound.engine(0, 0, 0, true);
  Sound.beep(true);
}

/* ---------------------------------------------------- object placement */
const UPv = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

function placeCar(api, s, x, airY, roll, yaw, drift) {
  const g = api.group;
  track.worldPos(s, x, 0.02 + (airY || 0), g.position);
  const ahead = track.worldPos(s + 4, x - (yaw || 0) * 0.6, 0.02 + (airY || 0), tmpA);
  g.up.set(0, 1, 0);
  g.lookAt(ahead);
  if (roll) g.rotateZ(roll);
  else if (drift) g.rotateY(-drift * 0.35 * Math.sign(yaw || 1));
  api.shadow.visible = !airY || airY < 0.5;
}

// visual height: ride the ramp wedge, and fall at a plausible rate rather
// than teleporting down after the crest
function visY(entity, s, arcY, dt) {
  const target = Math.max(track.rampLift(s), arcY || 0);
  if (entity._visY === undefined) entity._visY = target;
  if (target >= entity._visY) entity._visY = target;
  else entity._visY = Math.max(target, entity._visY - 22 * dt);
  return entity._visY;
}

function updateScene(dt) {
  const p = player;

  const py = visY(p, p.s, p.airY, dt);
  placeCar(playerCar, p.s, p.x, py, p.air ? p.roll : 0, p.yaw, p.drift);
  playerCar.spinWheels(p.dist);
  playerCar.setBrake(input().brake);
  playerCar.setNitro(p.nitroOn, game.t);

  for (const r of rivals) {
    const ry = visY(r, r.s, 0, dt);
    placeCar(r.car, r.s, r.x, ry, r.wreck > 0 ? r.spin : 0, 0, 0);
    r.car.spinWheels(r.dist);
  }

  track.update(game.t);
  bloom.strength = p.nitroOn ? 0.9 : 0.55;
}

/* ------------------------------------------------------------- camera */
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();

function desiredCamera(out, lookOut) {
  const p = player;
  const speedPct = p.speed / p.maxSpeed;
  const lift = p._visY || 0;
  const back = 11 + speedPct * 3.5;
  const height = 4.2 + speedPct * 0.8 + lift * 0.6;
  track.worldPos(p.s - back, p.x * 0.55, height, out);
  track.worldPos(p.s + 14 + speedPct * 16, p.x * 0.3, 1.4 + lift * 0.5, lookOut);
}

function snapCamera() {
  desiredCamera(camPos, camLook);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}

function updateCamera(dt) {
  desiredCamera(tmpA, tmpB);
  const k = 1 - Math.pow(0.0001, dt);     // frame-rate independent smoothing
  camPos.lerp(tmpA, k);
  camLook.lerp(tmpB, k);
  camera.position.copy(camPos);
  if (shake > 0) {
    camera.position.x += (Math.random() - 0.5) * shake * 0.5;
    camera.position.y += (Math.random() - 0.5) * shake * 0.35;
  }
  camera.lookAt(camLook);
  const p = player;
  camera.fov = 72 + (p.nitroOn ? 10 : 0) + (p.speed / p.maxSpeed) * 6;
  camera.updateProjectionMatrix();
}

/* menu flyby camera */
let flybyS = 0;
function updateMenuCamera(dt) {
  flybyS += dt * 26;
  const s = flybyS % track.length;
  track.worldPos(s, -1.7, 7, tmpA);
  track.worldPos(s + 34, 0, 1.5, tmpB);
  camera.position.lerp(tmpA, 1 - Math.pow(0.001, dt));
  camera.lookAt(tmpB);
  camera.fov = 66;
  camera.updateProjectionMatrix();
}

/* ------------------------------------------------------------ actions */
function onConfirm() {
  Sound.resume();
  if (game.phase === 'title') { game.phase = 'garage'; showGarageCar(); Sound.click(); }
  else if (game.phase === 'garage') { hideGarageCar(); startRace(); Sound.click(); }
  else if (game.phase === 'paused') { game.phase = 'race'; }
  else if (game.phase === 'results') { startRace(); }
}
function onBack() {
  if (game.phase === 'race') { game.phase = 'paused'; Sound.engine(0, 0, 0, true); }
  else if (game.phase === 'paused') { game.phase = 'garage'; showGarageCar(); }
  else if (game.phase === 'results') { game.phase = 'garage'; showGarageCar(); }
  else if (game.phase === 'garage') { hideGarageCar(); game.phase = 'title'; }
}

/* ---------------------------------------------------------------- HUD */
const hud = createHud(document.getElementById('hud'));

function hudState() {
  const p = player || { speed: 0, maxSpeed: 1, kmh: 0, nitro: 0, nitroOn: false, lap: 1, bestLap: null };
  return {
    phase: game.phase,
    t: game.t,
    countdown: game.countdown,
    player: p,
    nitroMax: NITRO_MAX,
    laps: LAPS,
    rank: player ? playerRank() : 1,
    rivalCount: RIVAL_N,
    ladder: rivals.map(r => ({ pct: r.s / track.length, color: r.color })),
    playerPct: player ? player.s / track.length : 0,
    toasts,
    best,
    result: game.result,
    muted,
    isTouch,
    touch,
    car: CARS[game.carIndex],
    carIndex: game.carIndex,
    carCount: CARS.length
  };
}

/* --------------------------------------------------------------- resize */
function resize() {
  const w = Math.max(480, window.innerWidth);
  const h = Math.max(320, window.innerHeight);
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  hud.resize();
}
window.addEventListener('resize', resize);
resize();

/* ----------------------------------------------------------------- loop */
function update(dt) {
  game.t += dt;
  if (shake > 0) shake = Math.max(0, shake - dt * 1.8);

  if (game.phase === 'countdown') {
    game.countdown -= dt;
    const n = Math.ceil(game.countdown);
    if (n < game.lastCount) {
      game.lastCount = n;
      Sound.beep(n <= 0);
    }
    if (game.countdown <= 0) {
      game.phase = 'race';
      game.t = 0;
      player.lapStart = 0;
    }
    Sound.engine(0.25 + 0.1 * Math.sin(game.t * 9), 0.2, 0, false);
    updateScene(dt);
    updateCamera(dt);
    return;
  }

  if (game.phase === 'race') {
    updatePlayer(dt);
    if (game.phase === 'race' || game.phase === 'results') {
      updateRivals(dt);
      if (game.phase === 'race') updateCollisions();
      updateScene(dt);
      updateCamera(dt);
      const p = player;
      const speedPct = p.speed / p.maxSpeed;
      Sound.engine(clamp(speedPct * (p.nitroOn ? 1.15 : 1), 0, 1.2),
        input().throttle ? 1 : 0.35, p.drift, false);
      for (const ts of toasts) ts.t += dt;
      while (toasts.length && toasts[0].t > toasts[0].life) toasts.shift();
    }
    return;
  }

  if (game.phase === 'results' || game.phase === 'paused') {
    updateScene(0);
    Sound.engine(0, 0, 0, true);
    return;
  }

  // title / garage — slow flyby of the circuit
  updateMenuCamera(dt);
  Sound.engine(0, 0, 0, true);
}

let last = 0, acc = 0;
const STEP = 1 / 60;

function frame(now) {
  const dt = Math.min(0.25, (now - last) / 1000 || 0);
  last = now;
  acc += dt;
  let guard = 0;
  while (acc >= STEP && guard < 8) {
    if (game.phase !== 'paused') update(STEP);
    acc -= STEP;
    guard++;
  }
  if (acc > STEP * 8) acc = 0;

  composer.render();
  hud.draw(hudState());
  requestAnimationFrame(frame);
}

/* ----------------------------------------------------------------- boot */
if (new URLSearchParams(location.search).has('dev')) {
  // debug hook for automated testing: ?dev exposes live sim state
  window.__dbg = {
    get game() { return game; },
    get player() { return player; },
    get rivals() { return rivals; },
    get track() { return { length: track.length }; },
    rank: playerRank
  };
}
document.getElementById('boot').classList.add('gone');
requestAnimationFrame(frame);
