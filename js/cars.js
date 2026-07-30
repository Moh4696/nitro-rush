/* =========================================================================
   cars.js — catalogue + procedurally built low-poly car meshes.
   The body is an extruded side silhouette, so it reads as a car rather
   than a box. Nose points down +Z, which is what Object3D.lookAt aims.
   ========================================================================= */
import * as THREE from 'three';

export const CARS = [
  { id: 'viper', name: 'VIPER GT', maker: 'KARST', top: 322, accel: 0.58, grip: 0.74, nitro: 0.60,
    body: 0xe33d3d, accent: 0xffd23f, profile: 'coupe' },
  { id: 'azure', name: 'AZURE S', maker: 'NAKAMURA', top: 348, accel: 0.50, grip: 0.88, nitro: 0.72,
    body: 0x22b7f2, accent: 0xffffff, profile: 'wedge' },
  { id: 'onyx', name: 'ONYX RS', maker: 'VOSS', top: 368, accel: 0.74, grip: 0.64, nitro: 0.88,
    body: 0xf5c400, accent: 0x1b1b1b, profile: 'hyper' }
];

export const RIVAL_COLORS = [0xff2e63, 0x00d9ff, 0x8ac926, 0xc77dff, 0xff8fab, 0xff6b35, 0xf1f3f6];

const WIDTH = 2.0;
const WHEEL_R = 0.37;

const PROFILES = {
  coupe: { roof: 1.30, roofBack: -0.52, roofFront: 0.42, nose: 0.58, tail: 0.64 },
  wedge: { roof: 1.20, roofBack: -0.40, roofFront: 0.50, nose: 0.48, tail: 0.60 },
  hyper: { roof: 1.12, roofBack: -0.30, roofFront: 0.58, nose: 0.42, tail: 0.56 }
};

function bodyShape(kind) {
  const p = PROFILES[kind] || PROFILES.coupe;
  const s = new THREE.Shape();
  s.moveTo(-2.30, 0.24);
  s.lineTo(-2.36, p.tail);
  s.lineTo(-1.95, 0.80);
  s.lineTo(-0.95, 0.84);
  s.lineTo(p.roofBack, p.roof);
  s.lineTo(p.roofFront, p.roof);
  s.lineTo(0.95, 0.86);
  s.lineTo(1.92, 0.74);
  s.lineTo(2.30, p.nose);
  s.lineTo(2.32, 0.24);
  s.closePath();
  return s;
}

function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.65)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let SHADOW_TEX = null;

export function buildCar(def, colorOverride) {
  const group = new THREE.Group();
  const colour = colorOverride != null ? colorOverride : def.body;

  /* ---- body ---- */
  const shape = bodyShape(def.profile);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: WIDTH, bevelEnabled: true,
    bevelThickness: 0.06, bevelSize: 0.07, bevelSegments: 2
  });
  geo.translate(0, 0, -WIDTH / 2);
  // +X (nose) becomes +Z: Object3D.lookAt aims local +Z at the target
  geo.rotateY(-Math.PI / 2);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: colour, roughness: 0.34, metalness: 0.55
  });
  const body = new THREE.Mesh(geo, bodyMat);
  group.add(body);

  /* ---- cabin glass ---- */
  const glassGeo = new THREE.BoxGeometry(WIDTH * 0.82, 0.44, 1.55);
  const glass = new THREE.Mesh(glassGeo, new THREE.MeshStandardMaterial({
    color: 0x0b1119, roughness: 0.12, metalness: 0.85
  }));
  glass.position.set(0, 1.06, -0.08);
  group.add(glass);

  /* ---- accent stripe ---- */
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.04, 4.3),
    new THREE.MeshStandardMaterial({ color: def.accent, roughness: 0.4, metalness: 0.3 })
  );
  stripe.position.set(0, 0.88, 0);
  group.add(stripe);

  /* ---- wheels ---- */
  const wheelGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.30, 16);
  wheelGeo.rotateZ(Math.PI / 2);       // axle along X
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x101319, roughness: 0.85 });
  const rimGeo = new THREE.CylinderGeometry(WHEEL_R * 0.55, WHEEL_R * 0.55, 0.32, 12);
  rimGeo.rotateZ(Math.PI / 2);
  const rimMat = new THREE.MeshStandardMaterial({
    color: def.accent, roughness: 0.35, metalness: 0.8
  });
  const wheels = [];
  for (const [wx, wz] of [[-1, 1.40], [1, 1.40], [-1, -1.40], [1, -1.40]]) {
    const w = new THREE.Group();
    const tyre = new THREE.Mesh(wheelGeo, wheelMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    w.add(tyre); w.add(rim);
    w.position.set(wx * (WIDTH / 2 + 0.03), WHEEL_R, wz);
    group.add(w);
    wheels.push(w);
  }

  /* ---- spoiler ---- */
  if (def.profile !== 'coupe') {
    const sp = new THREE.Mesh(
      new THREE.BoxGeometry(WIDTH * 0.96, 0.09, 0.46),
      new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.5, metalness: 0.4 })
    );
    sp.position.set(0, 1.06, -2.02);
    group.add(sp);
    for (const sx of [-0.62, 0.62]) {
      const leg = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.28, 0.16),
        new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.5 })
      );
      leg.position.set(sx, 0.9, -2.02);
      group.add(leg);
    }
  }

  /* ---- lights ---- */
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xff2b2b, emissive: 0xff1414, emissiveIntensity: 1.6, roughness: 0.4
  });
  const tails = [];
  for (const tx of [-0.62, 0.62]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.15, 0.12), tailMat);
    t.position.set(tx, 0.72, -2.3);
    group.add(t);
    tails.push(t);
  }
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xeaf6ff, emissive: 0xbfe6ff, emissiveIntensity: 1.5, roughness: 0.3
  });
  for (const hx of [-0.66, 0.66]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.1), headMat);
    h.position.set(hx, 0.62, 2.3);
    group.add(h);
  }

  /* ---- nitro flames ---- */
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x7fd4ff, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  const flames = [];
  for (const fx of [-0.5, 0.5]) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.5, 10), flameMat);
    f.rotation.x = -Math.PI / 2;       // cone +Y -> -Z: points backwards
    f.position.set(fx, 0.42, -2.65);
    f.visible = false;
    group.add(f);
    flames.push(f);
  }

  /* ---- contact shadow ---- */
  if (!SHADOW_TEX) SHADOW_TEX = shadowTexture();
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 5.6),
    new THREE.MeshBasicMaterial({
      map: SHADOW_TEX, transparent: true, depthWrite: false, opacity: 0.9
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.04;
  group.add(shadow);

  const api = {
    group, wheels, flames, shadow, bodyMat, tailMat,
    setBrake(on) {
      tailMat.emissiveIntensity = on ? 4.5 : 1.4;
    },
    setNitro(on, t) {
      for (let i = 0; i < flames.length; i++) {
        flames[i].visible = on;
        if (on) {
          const w = 0.75 + Math.random() * 0.55;
          flames[i].scale.set(w, 1 + Math.random() * 0.5, w);
        }
      }
    },
    setWreck(on) {
      bodyMat.color.setHex(on ? 0x4a3a30 : colour);
      bodyMat.roughness = on ? 0.9 : 0.34;
    },
    spinWheels(dist) {
      const a = dist / WHEEL_R;
      for (const w of wheels) w.rotation.x = a;
    }
  };
  return api;
}
