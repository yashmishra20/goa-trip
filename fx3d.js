/* Goa '26 — real-time 3D moments (three.js, WebGL), drawn on a transparent
   click-through layer ON TOP of the page.
   • Cheers: two rigged, anatomically modelled human hands (W3C WebXR hand mesh,
     every finger joint posed around the glass) clink pint glasses. Physically lit
     glass, beer with a liquid surface that stays level and sloshes, foam head,
     rising bubbles, and 3D droplets that fly at the camera and splat on the screen.
   • Coins: real metal ₹ coins burst out of the screen (Budget).
   • Confetti: 3D paper confetti that flutters (Start button).
   Falls back to the 2D canvas version in fx.js if WebGL/modules aren't available. */
import * as THREE from "three";
import { GLTFLoader } from "./vendor/three/addons/GLTFLoader.js";
import { RoomEnvironment } from "./vendor/three/addons/RoomEnvironment.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = t => 1 - Math.pow(1 - t, 3);
const easeIn = t => t * t * t;
const easeOutBack = t => { const c = 1.5; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const rnd = (a, b) => a + Math.random() * (b - a);

/* ------------------------------------------------------------------ renderer */
let renderer, scene, camera, env, canvas, W = 0, H = 0;
function initRenderer() {
  canvas = document.createElement("canvas");
  canvas.className = "fx3d"; canvas.setAttribute("aria-hidden", "true");
  document.body.append(canvas);
  renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance", premultipliedAlpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.localClippingEnabled = true;
  scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;
  // swap in a real photographed environment (Poly Haven "Warm Bar", CC0) for true-to-life
  // reflections on the glass, beer and coins; the studio room above is the instant fallback
  import("./vendor/three/addons/RGBELoader.js").then(({ RGBELoader }) => new RGBELoader().load("vendor/env/warm_bar_512.hdr", hdr => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const real = pm.fromEquirectangular(hdr).texture; hdr.dispose(); pm.dispose();
    scene.environment = real; scene.environmentIntensity = 1.15; env = real;
  }, undefined, () => pm.dispose())).catch(() => pm.dispose());
  camera = new THREE.PerspectiveCamera(32, 1, 0.01, 20);
  // lights: warm key, cool fill, coloured club rims
  const key = new THREE.DirectionalLight(0xfff1dc, 2.6); key.position.set(-0.6, 1.0, 0.9); scene.add(key);
  const fill = new THREE.DirectionalLight(0xbcd8ff, 0.7); fill.position.set(0.8, 0.2, 0.6); scene.add(fill);
  const rimA = new THREE.DirectionalLight(0xff6a8f, 1.4); rimA.position.set(0.9, 0.6, -0.8); scene.add(rimA);
  const rimB = new THREE.DirectionalLight(0x6a5cff, 1.8); rimB.position.set(-0.9, 0.4, -0.8); scene.add(rimB);
  scene.add(new THREE.HemisphereLight(0xfff6ea, 0x2a1730, 0.35));
  resize(); addEventListener("resize", resize);
}
function resize() {
  if (!renderer) return;
  W = innerWidth; H = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, W < 760 ? 2 : 1.75));
  renderer.setSize(W, H, false);
  canvas.style.width = W + "px"; canvas.style.height = H + "px";
  camera.aspect = W / H;
  // keep ~0.34 m of world visible across, whatever the screen shape
  const vFov = THREE.MathUtils.degToRad(camera.fov), needW = W < 760 ? 0.27 : 0.42;
  const dist = Math.max(0.6, needW / (2 * Math.tan(vFov / 2) * camera.aspect));
  camera.position.set(0, 0.06, dist); camera.lookAt(0, 0.02, 0);
  camera.updateProjectionMatrix();
}

/* ------------------------------------------------------------------ textures */
function canvasTex(w, h, draw, color) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); if (color) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
let TEX = null;
function textures() {
  if (TEX) return TEX;
  TEX = {
    // condensation beads on the glass
    dew: canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = "#000"; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) { const x = Math.random() * w, y = Math.random() * h, r = Math.random() < 0.06 ? rnd(4, 8) : rnd(0.8, 3);
        const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r); gr.addColorStop(0, "#fff"); gr.addColorStop(1, "#000"); g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r, r * 1.15, 0, 0, Math.PI * 2); g.fill(); }
      for (let i = 0; i < 14; i++) { const x = Math.random() * w; g.strokeStyle = "rgba(255,255,255,.55)"; g.lineWidth = rnd(1.5, 3); g.beginPath(); g.moveTo(x, rnd(0, h * 0.5)); g.lineTo(x + rnd(-4, 4), rnd(h * 0.6, h)); g.stroke(); }
    }),
    // micro skin texture (pores / creases) as bump
    skin: canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = "#808080"; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? "0,0,0" : "255,255,255"},${rnd(0.03, 0.12)})`; g.fillRect(Math.random() * w, Math.random() * h, rnd(1, 2.5), rnd(1, 2.5)); }
      g.strokeStyle = "rgba(0,0,0,.12)"; for (let i = 0; i < 60; i++) { g.lineWidth = rnd(0.5, 1.5); g.beginPath(); const x = Math.random() * w, y = Math.random() * h; g.moveTo(x, y); g.quadraticCurveTo(x + rnd(-20, 20), y + rnd(-6, 6), x + rnd(-40, 40), y + rnd(-10, 10)); g.stroke(); }
    }),
    // woven fabric for sleeves
    weave: canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = "#808080"; g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 4) { g.fillStyle = "rgba(0,0,0,.18)"; g.fillRect(0, y, w, 1.5); }
      for (let x = 0; x < w; x += 4) { g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(x, 0, 1.5, h); }
    }),
    foam: canvasTex(512, 256, (g, w, h) => {
      g.fillStyle = "#fffaf0"; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) { const r = rnd(1, 6); g.strokeStyle = `rgba(200,170,120,${rnd(0.08, 0.3)})`; g.lineWidth = 0.8; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, r, 0, Math.PI * 2); g.stroke(); }
    }, true),
    coin: canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = "#808080"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#e6e6e6"; g.lineWidth = 8; g.beginPath(); g.arc(w / 2, h / 2, w * 0.43, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "#f2f2f2"; g.font = "bold 150px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("₹", w / 2, h / 2 + 8);
      g.strokeStyle = "#4a4a4a"; g.lineWidth = 3; g.beginPath(); g.arc(w / 2, h / 2, w * 0.47, 0, Math.PI * 2); g.stroke();
    })
  };
  TEX.dew.repeat.set(3, 1.4);
  TEX.skin.repeat.set(3, 3);
  TEX.weave.repeat.set(14, 10);
  return TEX;
}

/* ------------------------------------------------------------------ the pint */
// nonic pint glass, metres. y=0 base, rim at 0.15
const GLASS_H = 0.15;
const innerR = y => { const t = clamp(y / GLASS_H, 0, 1); return lerp(0.0265, 0.0385, t) + (t > 0.78 && t < 0.9 ? Math.sin((t - 0.78) / 0.12 * Math.PI) * 0.003 : 0); };
function glassGeometry() {
  const pts = [];
  pts.push(new THREE.Vector2(0.0001, 0.0085));
  for (let i = 0; i <= 40; i++) { const y = lerp(0.0085, GLASS_H - 0.0015, i / 40); pts.push(new THREE.Vector2(innerR(y), y)); }
  pts.push(new THREE.Vector2(innerR(GLASS_H) + 0.0012, GLASS_H));   // rounded rim
  for (let i = 40; i >= 0; i--) { const y = lerp(0, GLASS_H - 0.0015, i / 40); pts.push(new THREE.Vector2(innerR(y) + 0.0024, y)); }
  pts.push(new THREE.Vector2(0.0001, 0));
  return new THREE.LatheGeometry(pts, 96);
}
function beerGeometry() {
  const pts = [new THREE.Vector2(0.0001, 0.009)];
  for (let i = 0; i <= 40; i++) { const y = lerp(0.009, GLASS_H - 0.002, i / 40); pts.push(new THREE.Vector2(innerR(y) - 0.0006, y)); }
  pts.push(new THREE.Vector2(0.0001, GLASS_H - 0.002));
  return new THREE.LatheGeometry(pts, 72);
}
function foamGeometry() {
  // short cylinder with a bubbly, lumpy top
  const g = new THREE.CylinderGeometry(1, 1, 1, 72, 6, false);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
    if (y > 0.3) { const n = Math.sin(a * 7) * 0.06 + Math.sin(a * 17 + 1.3) * 0.04 + Math.sin(a * 31) * 0.02; p.setY(i, y + n + 0.25 * (1 - Math.hypot(x, z))); }
  }
  g.computeVertexNormals(); return g;
}

/* ------------------------------------------------------------------ hand rig */
const FINGERS = ["index-finger", "middle-finger", "ring-finger", "pinky-finger"];
const SEG = ["metacarpal", "phalanx-proximal", "phalanx-intermediate", "phalanx-distal", "tip"];
const THUMB = ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"];
let handGLB = null;
function loadHand() {
  if (handGLB) return handGLB;
  handGLB = new Promise((res, rej) => new GLTFLoader().load("vendor/models/hand-right.glb", g => res(g), undefined, rej));
  return handGLB;
}

// Forward kinematics over the flat WebXR bone list: re-chain each finger from its rest
// pose and add flexion (rotation about the joint's local X; negative = towards the palm).
function poseHand(root, flex) {
  const bones = {}; root.traverse(o => { if (o.isBone) bones[o.name] = o; });
  if (!root.userData.rest) { root.userData.rest = {}; for (const n in bones) root.userData.rest[n] = { p: bones[n].position.clone(), q: bones[n].quaternion.clone() }; }
  const R = root.userData.rest;
  const chain = (names, flexes, extra) => {
    let P = R[names[0]].p.clone(), Q = R[names[0]].q.clone();
    if (extra && extra[0]) Q.multiply(extra[0]);
    bones[names[0]].position.copy(P); bones[names[0]].quaternion.copy(Q);
    for (let k = 1; k < names.length; k++) {
      const a = R[names[k - 1]], b = R[names[k]];
      const qi = a.q.clone().invert();
      const relQ = qi.clone().multiply(b.q);
      const relP = b.p.clone().sub(a.p).applyQuaternion(qi);
      P = P.clone().add(relP.applyQuaternion(Q));
      Q = Q.clone().multiply(relQ);
      const f = flexes[k] || 0; if (f) Q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -f));
      if (extra && extra[k]) Q.multiply(extra[k]);
      bones[names[k]].position.copy(P); bones[names[k]].quaternion.copy(Q);
    }
  };
  FINGERS.forEach((f, i) => chain(SEG.map(s => `${f}-${s}`), [0, flex.mcp[i], flex.pip[i], flex.dip[i], 0],
    [null, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), flex.spread[i])]));
  const tq = new THREE.Quaternion().setFromEuler(new THREE.Euler(flex.thumb[0], flex.thumb[1], flex.thumb[2]));
  chain(THUMB, [0, flex.thumb[3], flex.thumb[4], 0], [tq]);
}

const GRIP = window.__GRIP || {
  mcp: [0.5, 0.52, 0.55, 0.6], pip: [0.75, 0.8, 0.8, 0.78], dip: [0.45, 0.5, 0.5, 0.45],
  spread: [0.04, 0.0, -0.04, -0.09],
  thumb: [0, -0.8, 0, 0.3, 0.4]
};

function skinMaterial(tone) {
  const T = textures();
  return new THREE.MeshPhysicalMaterial({
    color: tone, roughness: 0.5, metalness: 0, bumpMap: T.skin, bumpScale: 0.6,
    sheen: 0.35, sheenColor: new THREE.Color(0xff8a60), sheenRoughness: 0.6,
    clearcoat: 0.12, clearcoatRoughness: 0.55, specularIntensity: 0.55,
    emissive: new THREE.Color(0x2a0c04), emissiveIntensity: 0.08
  });
}

/* one complete rig: glass + beer + foam + bubbles + hand + forearm + sleeve.  mirror=-1 for the left hand */
async function buildRig(mirror, opts) {
  const T = textures();
  const rig = new THREE.Group();            // moved/rotated by the animation
  const body = new THREE.Group(); rig.add(body); // mirrored content
  body.scale.x = mirror;

  // glass
  const glass = new THREE.Mesh(glassGeometry(), new THREE.MeshPhysicalMaterial({
    color: 0xffffff, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.06,
    envMapIntensity: 1.1, specularIntensity: 1, ior: 1.5, clearcoat: 1, clearcoatRoughness: 0.02,
    bumpMap: T.dew, bumpScale: 0.35, side: THREE.DoubleSide, depthWrite: false
  }));
  glass.renderOrder = 3; body.add(glass);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(innerR(GLASS_H) + 0.0012, 0.0011, 10, 96), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, transparent: true, opacity: 0.6, envMapIntensity: 3 }));
  rim.rotation.x = Math.PI / 2; rim.position.y = GLASS_H; rim.renderOrder = 4; body.add(rim);

  // beer (clipped by a world-space plane that stays level → real liquid behaviour)
  const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  const beerMat = new THREE.MeshPhysicalMaterial({
    color: 0xb06400, roughness: 0.14, metalness: 0,
    emissive: new THREE.Color(0xd98a00), emissiveIntensity: 0.6, envMapIntensity: 0.6,
    clearcoat: 1, clearcoatRoughness: 0.05, specularIntensity: 0.6, clippingPlanes: [plane], side: THREE.FrontSide
  });
  beerMat.onBeforeCompile = sh => {
    // backlit-beer look: glowing core, deeper amber towards the edges and the bottom
    sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      float frn = 1.0 - abs(dot(normalize(vViewPosition), normal));
      float core = 1.0 - pow(frn, 1.6);
      diffuseColor.rgb *= mix(0.32, 1.15, core);
      totalEmissiveRadiance *= mix(0.25, 1.9, core);`);
  };
  const beer = new THREE.Mesh(beerGeometry(), beerMat); beer.renderOrder = 1; body.add(beer);

  // liquid surface + foam head (in world space, follow the plane)
  const foamMat = new THREE.MeshPhysicalMaterial({ color: 0xfff4e0, map: T.foam, roughness: 0.92, sheen: 1, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.8 });
  const foam = new THREE.Mesh(foamGeometry(), foamMat); foam.renderOrder = 2; scene.add(foam);

  // bubbles
  const nB = 70, bub = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshPhysicalMaterial({ color: 0xfff6d8, roughness: 0.05, transparent: true, opacity: 0.85, envMapIntensity: 2, clippingPlanes: [plane], emissive: 0xffd27a, emissiveIntensity: 0.35, depthTest: false }), nB);
  bub.renderOrder = 2; body.add(bub);
  const bubs = Array.from({ length: nB }, () => ({ a: rnd(-1.2, 1.2) + Math.PI / 2, r: rnd(0.2, 0.95), y: rnd(0.01, 0.14), v: rnd(0.02, 0.06), s: rnd(0.0004, 0.0011) }));

  // hand
  const gltf = await loadHand();
  const hand = gltf.scene.clone(true);
  // SkinnedMesh clone needs its own skeleton bound to the cloned bones
  const srcMesh = gltf.scene.getObjectByProperty("type", "SkinnedMesh"), mesh = hand.getObjectByProperty("type", "SkinnedMesh");
  if (srcMesh && mesh) {
    const bones = mesh.skeleton.bones.map(b => hand.getObjectByName(b.name));
    mesh.bind(new THREE.Skeleton(bones, srcMesh.skeleton.boneInverses.map(m => m.clone())), mesh.bindMatrix);
    mesh.material = skinMaterial(opts.skin); mesh.frustumCulled = false; mesh.renderOrder = 5;
  }
  poseHand(hand, GRIP);
  // Map hand space → glass space: glass axis = hand Z, back of hand (+X) faces the camera, arm runs out to +X.
  const handRoot = new THREE.Group(); handRoot.add(hand);
  const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0)); // hand X→X (back of hand outward), Y→+Z (arm toward camera), Z→-Y (index on top)
  handRoot.quaternion.setFromRotationMatrix(basis);
  const palm = new THREE.Vector3(0.031, -0.012, 0.012), gripR = innerR(0.07) + 0.0024;
  const target = new THREE.Vector3(palm.x - gripR - 0.011, palm.y, palm.z);      // glass axis point, in hand space
  const worldOfTarget = target.clone().applyQuaternion(handRoot.quaternion);
  handRoot.position.set(-worldOfTarget.x, 0.085 - worldOfTarget.y, -worldOfTarget.z);
  body.add(handRoot);

  // forearm + sleeve from the wrist, angled down and out to the screen corner
  const wristH = new THREE.Vector3(0.039, 0.05, 0.009).applyQuaternion(handRoot.quaternion).add(handRoot.position);
  const dir = new THREE.Vector3(0.32, -0.42, 0.85).normalize();
  const skinM = mesh ? mesh.material : skinMaterial(opts.skin);
  const armLen = 0.6;
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.0225, 0.034, armLen, 40, 1, false), skinM);
  arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().negate());
  arm.position.copy(wristH).addScaledVector(dir, armLen / 2 + 0.012); arm.renderOrder = 5; body.add(arm);
  const wristBall = new THREE.Mesh(new THREE.SphereGeometry(0.0232, 32, 16), skinM); wristBall.scale.set(0.92, 0.92, 0.75); wristBall.position.copy(wristH); wristBall.quaternion.copy(arm.quaternion); body.add(wristBall);
  const sleeveMat = new THREE.MeshPhysicalMaterial({ color: opts.sleeve, roughness: 0.95, sheen: 1, sheenColor: new THREE.Color(opts.sleeveSheen), sheenRoughness: 0.7, bumpMap: T.weave, bumpScale: 0.8 });
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.052, 0.5, 48, 1, false), sleeveMat);
  sleeve.quaternion.copy(arm.quaternion); sleeve.position.copy(wristH).addScaledVector(dir, 0.13 + 0.25); body.add(sleeve);
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.0045, 12, 48), sleeveMat); cuff.quaternion.copy(arm.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)); cuff.position.copy(wristH).addScaledVector(dir, 0.13); body.add(cuff);
  if (opts.watch) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.0045, 12, 48), new THREE.MeshPhysicalMaterial({ color: 0x151515, roughness: 0.35, metalness: 0.2 }));
    band.quaternion.copy(cuff.quaternion); band.position.copy(wristH).addScaledVector(dir, 0.035); band.scale.set(1, 0.85, 1); body.add(band);
  }

  rig.userData = { plane, foam, bub, bubs, body, slosh: 0, sv: 0, level: 0.118 };
  return rig;
}

/* per-frame liquid update for one rig */
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
function updateLiquid(rig, t, dt) {
  const u = rig.userData;
  u.sv += (-u.slosh * 85 - u.sv * 5.5) * dt; u.slosh += u.sv * dt;
  rig.updateMatrixWorld(true);
  const center = _v.set(0, u.level, 0).applyMatrix4(u.body.matrixWorld);
  const n = _n.set(Math.sin(u.slosh) * 0.9, -1, Math.sin(u.slosh * 0.6) * 0.3).normalize();   // world-down, plus wobble
  u.plane.setFromNormalAndCoplanarPoint(n, center);
  // foam disc sits on the plane
  const up = n.clone().negate(); const r = innerR(u.level) - 0.0008;
  u.foam.position.copy(center).addScaledVector(up, 0.009);
  u.foam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
  u.foam.scale.set(r, 0.018, r);
  // bubbles rise
  for (let i = 0; i < u.bubs.length; i++) {
    const b = u.bubs[i]; b.y += b.v * dt; if (b.y > u.level + 0.01) { b.y = 0.012; b.a = rnd(0, Math.PI * 2); }
    const rr = (innerR(b.y) - 0.002) * b.r;
    _m.compose(_s.set(Math.cos(b.a) * rr + Math.sin(t * 3 + i) * 0.0006, b.y, Math.sin(b.a) * rr), _q.identity(), new THREE.Vector3(b.s, b.s, b.s));
    u.bub.setMatrixAt(i, _m);
  }
  u.bub.instanceMatrix.needsUpdate = true;
}

/* ------------------------------------------------------------------ droplets that fly out of the screen */
let drops = null;
const MAXD = 420;
function ensureDrops() {
  if (drops) return drops;
  const beerD = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshPhysicalMaterial({ color: 0xf5b52a, roughness: 0.02, transparent: true, opacity: 0.72, emissive: 0xb36200, emissiveIntensity: 0.55, clearcoat: 1, clearcoatRoughness: 0, envMapIntensity: 3.2, ior: 1.33, specularIntensity: 1 }), MAXD);
  const foamD = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshPhysicalMaterial({ color: 0xfffaf0, roughness: 0.85, sheen: 1, sheenColor: new THREE.Color(0xffffff) }), 160);
  beerD.frustumCulled = foamD.frustumCulled = false; beerD.renderOrder = 6; foamD.renderOrder = 6;
  scene.add(beerD, foamD);
  drops = { beerD, foamD, list: [] };
  return drops;
}
function splash(origin, power) {
  const D = ensureDrops();
  for (let i = 0; i < 230; i++) {
    const foam = i % 4 === 0, toCam = Math.random() < 0.35;
    const a = rnd(0, Math.PI * 2), up = rnd(0.35, 1.05) * power;
    const v = new THREE.Vector3(Math.cos(a) * rnd(0.15, 0.7), up, toCam ? rnd(0.9, 2.2) * power : Math.sin(a) * rnd(0.1, 0.6));
    D.list.push({ foam, p: origin.clone().add(new THREE.Vector3(rnd(-0.01, 0.01), rnd(-0.004, 0.006), rnd(-0.01, 0.01))), v, r: foam ? rnd(0.0008, 0.0022) : rnd(0.0004, 0.0016) * (toCam ? 1.5 : 1), life: rnd(1.1, 2.0), wob: rnd(0, 9) });
  }
}
const _proj = new THREE.Vector3(), _dir = new THREE.Vector3(), _sc = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function stepDrops(dt) {
  if (!drops) return 0;
  const D = drops; let nb = 0, nf = 0;
  D.list = D.list.filter(d => {
    d.life -= dt; if (d.life <= 0) return false;
    d.v.y -= 2.4 * dt; d.v.multiplyScalar(1 - 0.35 * dt); d.p.addScaledVector(d.v, dt);
    // reached the "screen" → leave a wet splat on the glass of the screen (2D layer)
    if (d.p.z > camera.position.z - 0.06) {
      _proj.copy(d.p).project(camera);
      if (window.GoaSplat && Math.abs(_proj.x) < 1.1 && Math.abs(_proj.y) < 1.1) window.GoaSplat((_proj.x + 1) / 2 * W, (1 - _proj.y) / 2 * H, clamp(d.r * 5200, 6, 34), d.foam);
      return false;
    }
    const sp = d.v.length(), st = d.foam ? 1 : 1 + clamp(sp * 0.9, 0, 1.6);
    _dir.copy(d.v).normalize();
    _q.setFromUnitVectors(_up, _dir);
    const wob = 1 + Math.sin(d.wob += dt * 40) * 0.12;
    _sc.set(d.r * wob, d.r * st, d.r / wob);
    _m.compose(d.p, _q, _sc);
    if (d.foam) { if (nf < 160) D.foamD.setMatrixAt(nf++, _m); } else if (nb < MAXD) D.beerD.setMatrixAt(nb++, _m);
    return true;
  });
  D.beerD.count = nb; D.foamD.count = nf;
  D.beerD.instanceMatrix.needsUpdate = true; D.foamD.instanceMatrix.needsUpdate = true;
  return D.list.length;
}

/* ------------------------------------------------------------------ clink sound (WebAudio, only after a tap) */
let actx = null, userTapped = false;
addEventListener("pointerdown", () => { userTapped = true; }, { once: true, capture: true });
function clinkSound() {
  if (!userTapped) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const now = actx.currentTime, out = actx.createGain(); out.gain.value = 0.18; out.connect(actx.destination);
    [2793, 3520, 4186, 5274, 6645].forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain(); o.type = "sine"; o.frequency.value = f * (1 + rnd(-0.004, 0.004));
      g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.5 / (i + 1), now + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.5 + 0.35 / (i + 1));
      o.connect(g); g.connect(out); o.start(now); o.stop(now + 1);
    });
  } catch (e) {}
}

/* ------------------------------------------------------------------ main loop */
let raf = 0, last = 0, active = null, coins = null, confetti = null, rigs = null, rigsP = null;
function show(on) { canvas.style.opacity = on ? "1" : "0"; }
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
  let alive = false;
  if (active) alive = active(now, dt) || alive;
  alive = stepDrops(dt) > 0 || alive;
  if (coins) alive = coins(dt) || alive;
  if (confetti) alive = confetti(dt) || alive;
  renderer.render(scene, camera);
  if (alive) raf = requestAnimationFrame(loop); else { raf = 0; show(false); }
}
function kick() { show(true); if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }

/* ------------------------------------------------------------------ cheers */
function getRigs() {
  if (!rigsP) rigsP = Promise.all([
    buildRig(1, { skin: 0x7a4a2c, sleeve: 0xf1ece2, sleeveSheen: 0xffffff, watch: false }),   // right: linen shirt
    buildRig(-1, { skin: 0x6a3f26, sleeve: 0x2f4b70, sleeveSheen: 0x9bb6e0, watch: true })    // left: denim, watch
  ]).then(r => { rigs = r; return r; });
  return rigsP;
}
let cheersBusy = false;
async function cheers3D(debugT) {
  if (cheersBusy && debugT == null) return true;
  if (!renderer) initRenderer();
  const [R, L] = await getRigs();
  cheersBusy = true;
  scene.add(R, L); R.userData.foam.visible = L.userData.foam.visible = true;
  const t0 = performance.now();
  let hit = false;
  const TL = 0.2, IN = 0.7, HOLD = 1.45, OUT = 2.1;
  // rims meet: half-gap between glass axes
  const gap = GLASS_H * Math.sin(TL) + (innerR(GLASS_H) + 0.0024) * Math.cos(TL) + 0.0006;
  const baseY = W < 760 ? -0.115 : -0.105;
  const frame = (now, dt) => {
    const t = debugT != null ? debugT : (now - t0) / 1000;
    let x, tilt, y = baseY, z = 0;
    if (t < IN) { const k = easeOutBack(clamp(t / IN, 0, 1)); x = lerp(0.34, gap, k); tilt = lerp(-0.25, TL, easeOut(clamp(t / IN, 0, 1))); y = baseY - (1 - easeOut(clamp(t / IN, 0, 1))) * 0.12; z = (1 - k) * 0.05; }
    else if (t < HOLD) { const k = (t - IN) / (HOLD - IN), sh = Math.sin(k * Math.PI * 7) * (1 - k) * 0.0025; x = gap + Math.sin(k * Math.PI) * 0.004 + sh; tilt = TL + Math.sin(k * Math.PI) * 0.04; }
    else { const k = easeIn(clamp((t - HOLD) / (OUT - HOLD), 0, 1)); x = lerp(gap, 0.4, k); tilt = lerp(TL, -0.15, k); y = baseY - k * 0.14; }
    R.position.set(x, y, z); R.rotation.set(0, window.__YAW != null ? -window.__YAW : 0.6, tilt);
    L.position.set(-x, y, z); L.rotation.set(0, window.__YAW != null ? window.__YAW : -0.6, -tilt);
    if (!hit && t >= IN) {
      hit = true; if (debugT == null) { try { window.GoaHaptic && window.GoaHaptic([22, 40, 30]); } catch (e) {} clinkSound();
        document.documentElement.classList.add("clink"); setTimeout(() => document.documentElement.classList.remove("clink"), 420); }
      R.updateMatrixWorld(true); L.updateMatrixWorld(true);
      const a = new THREE.Vector3(0, GLASS_H, 0).applyMatrix4(R.userData.body.matrixWorld), b = new THREE.Vector3(0, GLASS_H, 0).applyMatrix4(L.userData.body.matrixWorld);
      splash(a.lerp(b, 0.5), 1);
      R.userData.sv += 4.5; L.userData.sv -= 4.5;
    }
    updateLiquid(R, t, dt); updateLiquid(L, t, dt);
    if (t > OUT + 0.05 && debugT == null) { scene.remove(R, L); R.userData.foam.visible = L.userData.foam.visible = false; cheersBusy = false; active = null; return false; }
    return true;
  };
  if (debugT != null) {
    // advance physics deterministically to debugT
    let tt = 0; const step = 1 / 60; const saved = debugT;
    while (tt <= saved) { debugT = tt; frame(0, step); stepDrops(step); tt += step; }
    show(true); renderer.render(scene, camera); return true;
  }
  active = frame; kick(); return true;
}

/* ------------------------------------------------------------------ ₹ coin burst */
function coinBurst(n) {
  if (!renderer) initRenderer();
  const T = textures();
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xe0b03a, metalness: 1, roughness: 0.22, envMapIntensity: 1.6 });
  const face = new THREE.MeshPhysicalMaterial({ color: 0xe8bb47, metalness: 1, roughness: 0.28, bumpMap: T.coin, bumpScale: 2.2, envMapIntensity: 1.6 });
  const geo = new THREE.CylinderGeometry(0.012, 0.012, 0.0022, 48);
  const list = [];
  for (let i = 0; i < (n || 46); i++) {
    const m = new THREE.Mesh(geo, [gold, face, face]); scene.add(m);
    list.push({ m, p: new THREE.Vector3(rnd(-0.04, 0.04), -0.2, rnd(-0.05, 0.05)), v: new THREE.Vector3(rnd(-0.35, 0.35), rnd(0.9, 1.5), rnd(0.2, 1.3)), w: new THREE.Vector3(rnd(-18, 18), rnd(-6, 6), rnd(-18, 18)), life: 2.6, delay: i * 0.012 });
  }
  const prev = coins;
  coins = dt => {
    const keep = prev ? prev(dt) : false;
    let alive = false;
    for (const c of list) {
      if (c.delay > 0) { c.delay -= dt; c.m.visible = false; alive = true; continue; }
      c.m.visible = true; c.life -= dt; if (c.life <= 0 || c.p.z > camera.position.z - 0.02) { c.m.visible = false; continue; }
      alive = true; c.v.y -= 1.6 * dt; c.p.addScaledVector(c.v, dt);
      c.m.position.copy(c.p); c.m.rotation.x += c.w.x * dt; c.m.rotation.y += c.w.y * dt; c.m.rotation.z += c.w.z * dt;
    }
    if (!alive) { list.forEach(c => scene.remove(c.m)); }
    return alive || keep;
  };
  kick();
}

/* ------------------------------------------------------------------ 3D paper confetti */
function confettiBurst(sx, sy) {
  if (!renderer) initRenderer();
  const cols = [0xff375f, 0xff9f0a, 0x30d158, 0x64d2ff, 0xbf5af2, 0xffd60a];
  const N = 220, mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.006, 0.011), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6, metalness: 0.1 }), N);
  mesh.frustumCulled = false; scene.add(mesh);
  const c = new THREE.Color();
  // start point from the click, on a plane in front of the camera
  const ndc = new THREE.Vector3((sx / W) * 2 - 1, -(sy / H) * 2 + 1, 0.5).unproject(camera), dir = ndc.sub(camera.position).normalize();
  const start = camera.position.clone().addScaledVector(dir, 0.45);
  const ps = Array.from({ length: N }, (_, i) => { mesh.setColorAt(i, c.setHex(cols[i % cols.length])); return { p: start.clone(), v: new THREE.Vector3(rnd(-0.6, 0.6), rnd(0.4, 1.3), rnd(-0.5, 0.3)), r: new THREE.Euler(rnd(0, 6), rnd(0, 6), rnd(0, 6)), w: new THREE.Vector3(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12)), ph: rnd(0, 9) }; });
  mesh.instanceColor.needsUpdate = true;
  let life = 3.2; const prev = confetti, q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  confetti = dt => {
    const keep = prev ? prev(dt) : false;
    life -= dt; if (life <= 0) { scene.remove(mesh); return keep; }
    ps.forEach((p, i) => {
      p.v.y -= 0.9 * dt; p.v.multiplyScalar(1 - 1.6 * dt);                       // air drag
      p.v.x += Math.sin(p.ph += dt * 6) * 0.02;                                   // flutter
      p.p.addScaledVector(p.v, dt); p.r.x += p.w.x * dt; p.r.y += p.w.y * dt; p.r.z += p.w.z * dt;
      _m.compose(p.p, q.setFromEuler(p.r), one); mesh.setMatrixAt(i, _m);
    });
    mesh.instanceMatrix.needsUpdate = true; return true;
  };
  kick();
}

/* ------------------------------------------------------------------ public API + triggers */
let ok = true;
try { const t = document.createElement("canvas"); ok = !!(t.getContext("webgl2") || t.getContext("webgl")); } catch (e) { ok = false; }
if (ok && !reduce) {
  window.GoaCheers3D = () => { cheers3D().catch(() => { window.GoaCheers3D = null; window.GoaCheers2D && window.GoaCheers2D(); }); return true; };
  window.GoaCoins3D = n => { try { coinBurst(n); } catch (e) {} };
  window.GoaConfetti3D = (x, y) => { try { confettiBurst(x, y); return true; } catch (e) { return false; } };
  window.GoaCheersDebug = t => cheers3D(t);
  // warm up the hand model + shaders before the Nightlife section so the clink is instant
  const warm = () => { try { if (!renderer) initRenderer(); getRigs().then(rs => { scene.add(...rs); show(false); renderer.compile(scene, camera); scene.remove(...rs); }).catch(() => {}); } catch (e) {} };
  const mapSec = document.getElementById("map") || document.getElementById("food");
  if (mapSec) new IntersectionObserver((es, o) => { if (es.some(e => e.isIntersecting)) { o.disconnect(); warm(); } }, { rootMargin: "400px 0px" }).observe(mapSec);
  (window.requestIdleCallback || (f => setTimeout(f, 2500)))(warm, { timeout: 6000 });
  const bud = document.getElementById("budget");
  if (bud) new IntersectionObserver((es, o) => { if (es.some(e => e.isIntersecting)) { o.disconnect(); coinBurst(46); } }, { rootMargin: "-40% 0px -45% 0px" }).observe(bud);
}
