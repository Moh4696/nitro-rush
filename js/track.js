/* =========================================================================
   track.js — a closed 3D circuit: centreline spline, generated road
   geometry, canvas textures, ramps, boost pads and instanced scenery.
   ========================================================================= */
import * as THREE from 'three';

export const ROAD_HALF = 9;      // metres from centreline to road edge
const RUMBLE_W = 0.9;
const SHOULDER_W = 16;
const GROUND_W = 460;
const SAMPLES = 1800;

const UP = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;

/* ---------------------------------------------------------- textures */
function canvasTex(w, h, draw, repeatX, repeatY, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function roadTexture(repeatY) {
  return canvasTex(256, 512, (c, w, h) => {
    c.fillStyle = '#3c3f47';
    c.fillRect(0, 0, w, h);
    // asphalt speckle
    for (let i = 0; i < 5000; i++) {
      const v = 40 + Math.random() * 40;
      c.fillStyle = `rgba(${v},${v},${v + 6},${0.05 + Math.random() * 0.18})`;
      c.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    // solid edge lines
    c.fillStyle = 'rgba(245,245,235,0.85)';
    c.fillRect(10, 0, 5, h);
    c.fillRect(w - 15, 0, 5, h);
    // dashed lane separators (3 lanes => 2 separators)
    c.fillStyle = 'rgba(245,245,235,0.8)';
    for (const x of [w / 3 - 2, (2 * w) / 3 - 2]) {
      for (let y = 0; y < h; y += 128) c.fillRect(x, y, 4, 74);
    }
  }, 1, repeatY);
}

function rumbleTexture(repeatY) {
  return canvasTex(16, 64, (c, w, h) => {
    for (let i = 0; i < 4; i++) {
      c.fillStyle = i % 2 ? '#e8e8e8' : '#d63b3b';
      c.fillRect(0, (i * h) / 4, w, h / 4);
    }
  }, 1, repeatY);
}

function sandTexture(repeatX, repeatY) {
  return canvasTex(128, 128, (c, w, h) => {
    c.fillStyle = '#c8a166';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 3000; i++) {
      const v = Math.random();
      c.fillStyle = v > 0.5 ? 'rgba(216,180,120,0.5)' : 'rgba(160,124,72,0.35)';
      c.fillRect(Math.random() * w, Math.random() * h, 3, 3);
    }
  }, repeatX, repeatY);
}

function chevronTexture() {
  return canvasTex(128, 128, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = 'rgba(90,220,255,0.95)';
    for (let k = 0; k < 2; k++) {
      const y = k * 64;
      c.beginPath();
      c.moveTo(8, y + 52); c.lineTo(w / 2, y + 8); c.lineTo(w - 8, y + 52);
      c.lineTo(w - 8, y + 62); c.lineTo(w / 2, y + 18); c.lineTo(8, y + 62);
      c.closePath(); c.fill();
    }
  }, 1, 1);
}

function billboardTexture(bg, fg) {
  return canvasTex(256, 128, (c, w, h) => {
    c.fillStyle = bg; c.fillRect(0, 0, w, h);
    c.fillStyle = fg;
    c.fillRect(20, 22, w - 120, 20);
    c.fillRect(20, 54, w - 70, 30);
    c.globalAlpha = 0.6; c.fillRect(20, 96, w - 150, 12);
  }, 1, 1);
}

function standTexture() {
  return canvasTex(256, 128, (c, w, h) => {
    c.fillStyle = '#1c212b'; c.fillRect(0, 0, w, h);
    for (let r = 0; r < 5; r++) {
      c.fillStyle = r % 2 ? '#2b3240' : '#232936';
      c.fillRect(0, 18 + r * 22, w, 16);
      c.fillStyle = 'rgba(255,255,255,0.55)';
      for (let s = 0; s < 40; s++) {
        if (Math.random() > 0.5) continue;
        c.fillRect(4 + s * 6, 20 + r * 22, 4, 8);
      }
    }
    c.fillStyle = '#ff6b35'; c.fillRect(0, 0, w, 14);
  }, 1, 1);
}

/* ------------------------------------------------------ ribbon meshes */
function ribbon(samples, ds, a, b, yOff, uvLen, material) {
  const N = samples.length;
  const positions = [], uvs = [], indices = [];
  const L = new THREE.Vector3(), R = new THREE.Vector3();

  for (let i = 0; i <= N; i++) {
    const S = samples[i % N];
    const d = i * ds;
    L.copy(S.pos).addScaledVector(S.right, a).addScaledVector(UP, yOff);
    R.copy(S.pos).addScaledVector(S.right, b).addScaledVector(UP, yOff);
    positions.push(L.x, L.y, L.z, R.x, R.y, R.z);
    uvs.push(0, d / uvLen, 1, d / uvLen);
  }
  for (let i = 0; i < N; i++) {
    const o = i * 2;
    indices.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material);
  m.matrixAutoUpdate = false;
  return m;
}

/* ------------------------------------------------------------- props */
function makeProps() {
  const props = {};

  // palm
  {
    const trunk = new THREE.CylinderGeometry(0.22, 0.45, 9, 7);
    trunk.translate(0, 4.5, 0);
    const canopy = new THREE.ConeGeometry(3.4, 2.0, 7);
    canopy.translate(0, 9.4, 0);
    props.palm = [
      { geo: trunk, mat: new THREE.MeshStandardMaterial({ color: 0x6b5236, roughness: 0.95 }) },
      { geo: canopy, mat: new THREE.MeshStandardMaterial({ color: 0x2e9660, roughness: 0.8, flatShading: true }) }
    ];
  }

  // billboard
  {
    const post = new THREE.BoxGeometry(0.5, 7, 0.5);
    post.translate(0, 3.5, 0);
    const panel = new THREE.BoxGeometry(11, 5.4, 0.4);
    panel.translate(0, 9.6, 0);
    props.billboard = [
      { geo: post, mat: new THREE.MeshStandardMaterial({ color: 0x2b303a, roughness: 0.8 }) },
      { geo: panel, mat: new THREE.MeshStandardMaterial({
          map: billboardTexture('#7c2d12', '#ffd166'),
          emissive: 0xffa040, emissiveIntensity: 0.35, roughness: 0.7 }) }
    ];
  }

  // street lamp
  {
    const pole = new THREE.CylinderGeometry(0.16, 0.22, 11, 6);
    pole.translate(0, 5.5, 0);
    const head = new THREE.BoxGeometry(2.6, 0.4, 0.9);
    head.translate(1.1, 11, 0);
    props.lamp = [
      { geo: pole, mat: new THREE.MeshStandardMaterial({ color: 0x39404d, roughness: 0.7, metalness: 0.4 }) },
      { geo: head, mat: new THREE.MeshStandardMaterial({
          color: 0xffe6b0, emissive: 0xffcf80, emissiveIntensity: 2.4, roughness: 0.4 }) }
    ];
  }

  // rock
  {
    const rock = new THREE.IcosahedronGeometry(3.2, 0);
    rock.scale(1.3, 0.7, 1.1);
    rock.translate(0, 1.4, 0);
    props.rock = [
      { geo: rock, mat: new THREE.MeshStandardMaterial({ color: 0x9c7746, roughness: 1, flatShading: true }) }
    ];
  }

  // grandstand
  {
    const stand = new THREE.BoxGeometry(30, 9, 10);
    stand.translate(0, 4.5, 0);
    props.stand = [
      { geo: stand, mat: new THREE.MeshStandardMaterial({ map: standTexture(), roughness: 0.9 }) }
    ];
  }

  return props;
}

/* ========================================================== the track */
export function buildTrack(scene, renderer) {
  /* ---- centreline: a closed, wiggly, hilly circuit ---- */
  const ctrl = [];
  const RN = 24;
  for (let i = 0; i < RN; i++) {
    const a = (i / RN) * TAU;
    const r = 560 + 200 * Math.sin(a * 3) + 110 * Math.cos(a * 5 + 0.7);
    const y = 30 * Math.sin(a * 2 + 0.4) + 16 * Math.sin(a * 5);
    ctrl.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  const curve = new THREE.CatmullRomCurve3(ctrl, true, 'catmullrom', 0.5);
  curve.arcLengthDivisions = 6000;
  const length = curve.getLength();
  const ds = length / SAMPLES;

  /* ---- sample frames ---- */
  const samples = [];
  for (let i = 0; i < SAMPLES; i++) {
    const u = i / SAMPLES;
    const pos = curve.getPointAt(u);
    const tan = curve.getTangentAt(u).normalize();
    const right = new THREE.Vector3().crossVectors(tan, UP).normalize();
    samples.push({ pos, tan, right, curvature: 0 });
  }
  // signed curvature (rad per metre); +ve turns left (CCW seen from above)
  for (let i = 0; i < SAMPLES; i++) {
    const a = samples[i].tan, b = samples[(i + 1) % SAMPLES].tan;
    const turn = new THREE.Vector3().crossVectors(a, b).dot(UP);
    samples[i].curvature = Math.asin(THREE.MathUtils.clamp(turn, -1, 1)) / ds;
  }

  /* ---- lookup helpers ---- */
  const tmp = { pos: new THREE.Vector3(), tan: new THREE.Vector3(), right: new THREE.Vector3(), curvature: 0 };
  function sampleAt(s) {
    const f = ((s % length) + length) % length / ds;
    const i = Math.floor(f) % SAMPLES;
    const j = (i + 1) % SAMPLES;
    const t = f - Math.floor(f);
    const A = samples[i], B = samples[j];
    tmp.pos.lerpVectors(A.pos, B.pos, t);
    tmp.tan.lerpVectors(A.tan, B.tan, t).normalize();
    tmp.right.lerpVectors(A.right, B.right, t).normalize();
    tmp.curvature = A.curvature + (B.curvature - A.curvature) * t;
    return tmp;
  }
  function worldPos(s, lateral, height, out = new THREE.Vector3()) {
    const S = sampleAt(s);
    out.copy(S.pos).addScaledVector(S.right, lateral * ROAD_HALF).addScaledVector(UP, height);
    return out;
  }

  /* ---- features: ramps and boost pads on the straightest spots ---- */
  function flattestNear(uTarget, span = 0.03) {
    let bestS = uTarget * length, best = Infinity;
    for (let k = -20; k <= 20; k++) {
      const s = (uTarget + (k / 20) * span) * length;
      const c = Math.abs(sampleAt(s).curvature);
      if (c < best) { best = c; bestS = s; }
    }
    return bestS;
  }

  const ramps = [0.17, 0.53, 0.82].map(u => ({ s: flattestNear(u), len: 16, height: 2.6 }));
  const boosts = [[0.05, 0.085], [0.35, 0.385], [0.66, 0.695]]
    .map(([a, b]) => ({ s0: a * length, s1: b * length }));

  function isBoost(s) {
    const m = ((s % length) + length) % length;
    for (const b of boosts) if (m >= b.s0 && m <= b.s1) return true;
    return false;
  }
  function rampAt(s, prevS) {
    // did we cross a ramp lip this frame?
    const m = ((s % length) + length) % length;
    const p = ((prevS % length) + length) % length;
    for (const r of ramps) {
      const lip = r.s + r.len;
      if (p < lip && m >= lip) return r;
      if (p > m && (p < lip || m >= lip)) { /* wrapped */ }
    }
    return null;
  }

  /* ---- meshes ---- */
  const group = new THREE.Group();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const roadMap = roadTexture(length / 26);
  roadMap.anisotropy = maxAniso;
  const roadMat = new THREE.MeshStandardMaterial({ map: roadMap, roughness: 0.82, metalness: 0.05 });

  const rumbleMap = rumbleTexture(length / 3.2);
  rumbleMap.anisotropy = maxAniso;
  const rumbleMat = new THREE.MeshStandardMaterial({ map: rumbleMap, roughness: 0.75 });

  const sandMap = sandTexture(6, length / 24);
  sandMap.anisotropy = maxAniso;
  const sandMat = new THREE.MeshStandardMaterial({ map: sandMap, roughness: 1 });

  const sandFar = sandTexture(60, length / 12);
  sandFar.anisotropy = maxAniso;
  const sandFarMat = new THREE.MeshStandardMaterial({ map: sandFar, roughness: 1 });

  group.add(ribbon(samples, ds, -ROAD_HALF, ROAD_HALF, 0.02, 26, roadMat));
  group.add(ribbon(samples, ds, -ROAD_HALF - RUMBLE_W, -ROAD_HALF, 0.03, 3.2, rumbleMat));
  group.add(ribbon(samples, ds, ROAD_HALF, ROAD_HALF + RUMBLE_W, 0.03, 3.2, rumbleMat));
  group.add(ribbon(samples, ds, -ROAD_HALF - RUMBLE_W - SHOULDER_W, -ROAD_HALF - RUMBLE_W, -0.25, 24, sandMat));
  group.add(ribbon(samples, ds, ROAD_HALF + RUMBLE_W, ROAD_HALF + RUMBLE_W + SHOULDER_W, -0.25, 24, sandMat));
  group.add(ribbon(samples, ds, -GROUND_W, -ROAD_HALF - RUMBLE_W - SHOULDER_W, -1.6, 12, sandFarMat));
  group.add(ribbon(samples, ds, ROAD_HALF + RUMBLE_W + SHOULDER_W, GROUND_W, -1.6, 12, sandFarMat));

  /* ---- ramps ---- */
  // wedge built in local space: x across the road, +Z forward (lookAt aims
  // +Z along the tangent, exactly like the cars are placed)
  const rampMat = new THREE.MeshStandardMaterial({
    color: 0x30353f, roughness: 0.6, metalness: 0.25
  });
  const rampStripe = new THREE.MeshStandardMaterial({
    color: 0xf2c230, emissive: 0xf2a020, emissiveIntensity: 1.4, roughness: 0.5
  });
  function wedgeGeometry(halfW, len, h) {
    const g = new THREE.BufferGeometry();
    const v = [
      -halfW, 0, 0,   halfW, 0, 0,      // 0,1 front base
       halfW, h, len, -halfW, h, len,   // 2,3 top back edge
       halfW, 0, len, -halfW, 0, len    // 4,5 bottom back edge
    ];
    const idx = [
      0, 1, 2, 0, 2, 3,   // sloped top
      1, 4, 2,            // right side
      0, 3, 5,            // left side
      3, 2, 4, 3, 4, 5    // vertical back
    ];
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  for (const r of ramps) {
    const S = sampleAt(r.s);
    const mesh = new THREE.Mesh(wedgeGeometry(ROAD_HALF, r.len, r.height), rampMat);
    mesh.position.copy(S.pos).addScaledVector(UP, 0.03);
    mesh.lookAt(new THREE.Vector3().copy(mesh.position).add(S.tan));
    group.add(mesh);

    // glowing lip across the top edge
    const lip = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF * 2, 0.28, 0.6), rampStripe);
    const Sl = sampleAt(r.s + r.len);
    lip.position.copy(Sl.pos).addScaledVector(UP, r.height + 0.12);
    lip.lookAt(new THREE.Vector3().copy(lip.position).add(Sl.tan));
    group.add(lip);
  }

  function rampLift(s) {
    const m = ((s % length) + length) % length;
    for (const r of ramps) {
      if (m >= r.s && m <= r.s + r.len) return ((m - r.s) / r.len) * r.height;
    }
    return 0;
  }

  /* ---- boost pads ---- */
  const padTex = chevronTexture();
  const padMat = new THREE.MeshBasicMaterial({
    map: padTex, transparent: true, opacity: 0.9,
    depthWrite: false, blending: THREE.AdditiveBlending
  });
  const padMeshes = [];
  for (const b of boosts) {
    const segs = Math.max(2, Math.round((b.s1 - b.s0) / 6));
    for (let i = 0; i < segs; i++) {
      const s = b.s0 + ((b.s1 - b.s0) * i) / segs;
      const S = sampleAt(s);
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF * 1.1, 4.2), padMat);
      pad.position.copy(S.pos).addScaledVector(UP, 0.09);
      pad.lookAt(new THREE.Vector3().copy(S.pos).addScaledVector(UP, 0.09).add(S.tan));
      pad.rotateX(-Math.PI / 2);
      group.add(pad);
      padMeshes.push(pad);
    }
  }

  /* ---- scenery ---- */
  const props = makeProps();
  const placements = { palm: [], billboard: [], lamp: [], rock: [], stand: [] };
  const rngSeed = (() => { let s = 0xC0FFEE; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; })();

  for (let s = 0; s < length; s += 26) {
    const r = rngSeed();
    const side = rngSeed() > 0.5 ? 1 : -1;
    const S = sampleAt(s);
    let type = null, dist = 0;
    if (r < 0.34) { type = 'palm'; dist = 16 + rngSeed() * 26; }
    else if (r < 0.48) { type = 'lamp'; dist = 12.5; }
    else if (r < 0.60) { type = 'billboard'; dist = 22 + rngSeed() * 12; }
    else if (r < 0.78) { type = 'rock'; dist = 24 + rngSeed() * 60; }
    if (!type) continue;

    const p = new THREE.Vector3().copy(S.pos).addScaledVector(S.right, side * dist).addScaledVector(UP, -0.3);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    // flatten to the horizontal plane so props stand upright on slopes
    const look = new THREE.Vector3(S.tan.x, 0, S.tan.z).multiplyScalar(side);
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), look.normalize());
    const scl = 0.8 + rngSeed() * 0.6;
    m.compose(p, q, new THREE.Vector3(scl, scl, scl));
    placements[type].push(m);
  }
  // grandstands around the start line
  for (let k = 0; k < 6; k++) {
    const s = 40 + k * 34;
    const side = k % 2 ? 1 : -1;
    const S = sampleAt(s);
    const p = new THREE.Vector3().copy(S.pos).addScaledVector(S.right, side * 30).addScaledVector(UP, -0.3);
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(S.tan.x, 0, S.tan.z).multiplyScalar(side).normalize());
    placements.stand.push(new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)));
  }

  for (const key of Object.keys(placements)) {
    const list = placements[key];
    if (!list.length) continue;
    for (const part of props[key]) {
      const inst = new THREE.InstancedMesh(part.geo, part.mat, list.length);
      for (let i = 0; i < list.length; i++) inst.setMatrixAt(i, list[i]);
      inst.instanceMatrix.needsUpdate = true;
      inst.frustumCulled = false;
      group.add(inst);
    }
  }

  /* ---- start / finish gantry ---- */
  {
    const S = sampleAt(2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.6, metalness: 0.5 });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF * 2.6, 1.4, 1.0), mat);
    bar.position.copy(S.pos).addScaledVector(UP, 9);
    bar.lookAt(new THREE.Vector3().copy(S.pos).addScaledVector(UP, 9).add(S.tan));
    group.add(bar);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(1.1, 9, 1.1), mat);
      leg.position.copy(S.pos).addScaledVector(S.right, side * ROAD_HALF * 1.2).addScaledVector(UP, 4.5);
      group.add(leg);
    }
    // chequered line on the tarmac
    const chk = document.createElement('canvas');
    chk.width = 64; chk.height = 8;
    const cc = chk.getContext('2d');
    for (let i = 0; i < 16; i++) {
      cc.fillStyle = i % 2 ? '#101319' : '#f2f4f8';
      cc.fillRect(i * 4, 0, 4, 4);
      cc.fillStyle = i % 2 ? '#f2f4f8' : '#101319';
      cc.fillRect(i * 4, 4, 4, 4);
    }
    const ctex = new THREE.CanvasTexture(chk);
    ctex.colorSpace = THREE.SRGBColorSpace;
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(ROAD_HALF * 2, 3),
      new THREE.MeshStandardMaterial({ map: ctex, roughness: 0.8 })
    );
    line.position.copy(S.pos).addScaledVector(UP, 0.05);
    line.lookAt(new THREE.Vector3().copy(S.pos).addScaledVector(UP, 0.05).add(S.tan));
    line.rotateX(-Math.PI / 2);
    group.add(line);
  }

  scene.add(group);

  return {
    curve, length, samples, ds, ramps, boosts,
    sampleAt, worldPos, isBoost, rampAt, rampLift,
    update(t) {
      padTex.offset.y = (-t * 1.6) % 1;
    }
  };
}
