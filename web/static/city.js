// tokencity: a small 3D city that shows what your Mac does for every token.
// Storage port = SSD, oil tank farm = RAM, pipeline = memory bandwidth,
// compute district = GPU, delivery van = token, Ollama API gate -> the app that asked.
import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';

const $ = id => document.getElementById(id);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
// ?timescale=0.25 slows the whole city down (used to record smooth demo GIFs)
const TS = clamp(+new URLSearchParams(location.search).get('timescale') || 1, 0.05, 4);
const clock = () => performance.now() * TS;
const f1 = v => (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toString();

// ---------------------------------------------------------------- state
const S = {
  mac: null, live: { gpuUtil: 0, memUsedGB: 0, swapUsedGB: 0 },
  files: [], loaded: [], info: {},
  active: null, pending: null, dest: 'cli',
  phase: 'idle', t: 0,
  tps: 0, lastTok: 0, queue: 0, p: 0, laps: 0, speed: 1,
  promptTok: 0, gen: 0, swap0: null, text: '',
};

// ---------------------------------------------------------------- renderer
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xffd7b5);
const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 400);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.maxPolarAngle = 1.35; controls.minDistance = 8; controls.maxDistance = 110;
scene.add(new THREE.HemisphereLight(0xfff6e5, 0x7a6a9a, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 2.0);
sun.position.set(-14, 30, 18); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 24, bottom: -24, far: 120 });
scene.add(sun);

// ---------------------------------------------------------------- toon helpers
const grad = (() => { const t = new THREE.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
const toon = (c, o = {}) => new THREE.MeshToonMaterial({ color: c, gradientMap: grad, ...o });
const INK = 0x23203a;
const inkMat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
function mesh(geo, c, { outline = 0.05, shadow = true, mat } = {}) {
  const m = new THREE.Mesh(geo, mat || toon(c));
  m.castShadow = shadow; m.receiveShadow = true;
  if (outline) { const o = new THREE.Mesh(geo, inkMat); o.scale.setScalar(1 + outline); m.add(o); }
  return m;
}
const box = (w, h, d, c, o) => mesh(new THREE.BoxGeometry(w, h, d), c, o);
const cyl = (r, h, c, o) => mesh(new THREE.CylinderGeometry(r, r, h, 28), c, o);
function signTex(title, sub, bg) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = sub ? 160 : 112; const g = cv.getContext('2d');
  g.fillStyle = bg; g.strokeStyle = '#23203a'; g.lineWidth = 10;
  g.beginPath(); g.roundRect(6, 6, 500, cv.height - 12, 28); g.fill(); g.stroke();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '700 54px ui-rounded, system-ui, sans-serif'; g.fillText(title, 256, sub ? 76 : 74);
  if (sub) { g.font = '600 34px ui-rounded, system-ui, sans-serif'; g.globalAlpha = 0.85; g.fillText(sub, 256, 126); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return [t, cv.height / 512];
}
function sign(parent, title, sub, bg, x, y, z, w = 2.4) {
  w *= 1.75; y += 0.6;
  const [t, ar] = signTex(title, sub, bg);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false }));
  s.scale.set(w, w * ar, 1); s.position.set(x, y, z); parent.add(s); return s;
}
const hoverables = [];
const tip = (obj, fn) => { obj.userData.tip = fn; hoverables.push(obj); return obj; };

// ---------------------------------------------------------------- layout
const RX = 5.6;                       // compute district
const GATE = [RX + 5.6, 0.9], HUB = [RX + 9.4, 0.9];
const DESTS = {
  cli:   { name: 'Terminal', sub: 'ollama run', color: 0x2f2b45, screen: '>_', pos: [RX + 13.2, -3.4] },
  chat:  { name: 'Chat app', sub: 'web UI', color: 0x3f7fe0, screen: '…', pos: [RX + 14.6, 1.0] },
  agent: { name: 'Coding agent', sub: 'IDE · agents', color: 0x35b5a5, screen: '{ }', pos: [RX + 13.2, 5.4] },
  app:   { name: 'Your app', sub: 'API', color: 0xff8a4c, screen: '</>', pos: [RX + 9.4, 6.2] },
};
const FARM_R = -2;

// ---------------------------------------------------------------- static city
const city = new THREE.Group(); scene.add(city);
const water = new THREE.Mesh(new THREE.CircleGeometry(200, 48), toon(0x7cc4e8)); water.rotation.x = -Math.PI / 2; water.position.y = -0.55; city.add(water);
(() => {
  const x0 = -26, x1 = RX + 18.5, z0 = -8.5, z1 = 9.5;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d');
  g.fillStyle = '#bfe3a0'; g.fillRect(0, 0, 64, 64); g.strokeStyle = 'rgba(35,32,58,.12)'; g.lineWidth = 2; g.strokeRect(1, 1, 62, 62);
  const tex = new THREE.CanvasTexture(cv); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set((x1 - x0) / 2, (z1 - z0) / 2); tex.colorSpace = THREE.SRGBColorSpace;
  const side = toon(0x9b7a55);
  const board = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.6, z1 - z0), [side, side, new THREE.MeshToonMaterial({ map: tex, gradientMap: grad }), side, side, side]);
  board.position.set((x0 + x1) / 2, -0.3, (z0 + z1) / 2); board.receiveShadow = true; city.add(board);
  const edge = new THREE.Mesh(board.geometry, inkMat); edge.scale.set(1.004, 1.03, 1.01); edge.position.copy(board.position); city.add(edge);
  // distant skyline: quiet silhouettes
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const skyMat = new THREE.MeshBasicMaterial({ color: 0xa9bcd6 });
  for (let x = x0 - 14; x < x1 + 14; x += 2.4 + rnd() * 2) { const h = 2 + rnd() * 5; const b = new THREE.Mesh(new THREE.BoxGeometry(2 + rnd() * 1.6, h, 1.5), skyMat); b.position.set(x, h / 2 - 0.6, -42 - rnd() * 6); city.add(b); }
  // trees at the edges
  [[x0 + 1.5, -7], [x0 + 3, 8.2], [RX - 4, -7.2], [RX + 1, 8], [x1 - 1.5, -7], [x1 - 1.5, 8.6], [RX + 3.5, -6.4], [-12, 8.2], [-7, -7.2]].forEach(([x, z]) => {
    const t = cyl(0.12, 0.6, 0x6b4f3a, { outline: 0 }); t.position.set(x, 0.3, z); city.add(t);
    const c = mesh(new THREE.IcosahedronGeometry(0.6, 0), 0x5fae5a); c.position.set(x, 1, z); city.add(c);
  });
  // clouds
  city.userData.clouds = [];
  for (let i = 0; i < 5; i++) {
    const cl = new THREE.Group(); cl.position.set(x0 + rnd() * (x1 - x0), 10 + rnd() * 3, -6 + rnd() * 10); city.add(cl);
    for (let j = 0; j < 3; j++) { const p = mesh(new THREE.IcosahedronGeometry(0.75 + rnd() * 0.4, 1), 0xffffff, { shadow: false }); p.position.set(j * 0.85 - 0.85, rnd() * 0.3, 0); cl.add(p); }
    cl.userData.v = 0.2 + rnd() * 0.3; city.userData.clouds.push(cl);
  }
})();

// compute district: towers whose windows light up with GPU work
const winMat = new THREE.MeshToonMaterial({ color: 0xffe28a, gradientMap: grad, emissive: 0xffc23d, emissiveIntensity: 0.15 });
const compute = new THREE.Group(); city.add(compute);
const plaza = box(5.4, 0.12, 4.4, 0x6b7390, { outline: 0.01 }); plaza.position.set(RX, 0.06, 0); compute.add(plaza);
[3.2, 4.6, 2.6, 3.8, 5.6, 3.0, 2.4, 3.4, 2.8].forEach((h, i) => {
  const b = box(1.05, h, 0.95, [0x5b6b8c, 0x6f7fa3, 0x8a7fb0][i % 3]); b.position.set(RX - 1.5 + (i % 3) * 1.5, h / 2, -1.3 + Math.floor(i / 3) * 1.3); compute.add(b);
  for (let y = 0.45; y < h - 0.2; y += 0.55) { const st = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.16, 0.98), winMat); st.position.y = y - h / 2; b.add(st); }
});
sign(compute, 'Compute', 'GPU', '#8a7fb0', RX, 7.2, 0, 2.2);
tip(compute, () => ['GPU · compute district', `Does the math. ${Math.round(S.live.gpuUtil)}% busy. Reading your prompt is limited here; writing the answer is limited by the pipe.`]);

// roads, API gate, roundabout, apps
const roadMat = toon(0x4a4f63);
function road(parent, a, b, w = 1.2) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
  const r = new THREE.Mesh(new THREE.BoxGeometry(L + w, 0.05, w), roadMat); r.receiveShadow = true;
  r.position.set((a[0] + b[0]) / 2, 0.03, (a[1] + b[1]) / 2); r.rotation.y = -Math.atan2(dz, dx); parent.add(r);
}
road(city, [RX + 2.3, 0.9], HUB);
const hubM = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.06, 32), roadMat); hubM.position.set(HUB[0], 0.035, HUB[1]); city.add(hubM);
const isle = cyl(0.55, 0.14, 0x8fc27a, { outline: 0.03 }); isle.position.set(HUB[0], 0.1, HUB[1]); city.add(isle);
const gate = new THREE.Group(); gate.position.set(GATE[0], 0, GATE[1]); city.add(gate);
const booth = box(0.9, 1.2, 0.8, 0xfff6e5); booth.position.set(0, 0.6, -1.15); gate.add(booth);
const bRoof = box(1.1, 0.14, 1.0, 0xe5484d, { outline: 0.03 }); bRoof.position.set(0, 1.27, -1.15); gate.add(bRoof);
const arm = new THREE.Group(); arm.position.set(0, 0.75, -0.7); gate.add(arm);
const bar = box(0.1, 0.1, 1.5, 0xe5484d, { outline: 0.02 }); bar.position.z = 0.75; arm.add(bar);
sign(city, 'Ollama API', ':11434', '#e5484d', GATE[0], 2.4, GATE[1] - 1.15, 2.0);
tip(gate, () => ['Ollama API gate', 'Every app gets its tokens through this one door, so the speed is the same for all of them.']);
const front = p => Math.abs(p[1] - HUB[1]) < 1.5 ? [p[0] - 1.4, p[1]] : [p[0], p[1] + (p[1] > HUB[1] ? -1.15 : 1.15)];
function screenTex(txt, fg) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 160; const g = cv.getContext('2d');
  g.fillStyle = '#10142c'; g.fillRect(0, 0, 256, 160); g.fillStyle = fg; g.textAlign = 'center'; g.font = '700 84px ui-monospace, Menlo, monospace'; g.fillText(txt, 128, 110);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const destObjs = {};
Object.entries(DESTS).forEach(([id, d]) => {
  road(city, HUB, front(d.pos));
  const g = new THREE.Group(); g.position.set(d.pos[0], 0, d.pos[1]); city.add(g);
  const body = box(2.0, 1.5, 1.6, d.color); body.position.y = 0.75; g.add(body);
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTex(d.screen, '#8fe6ff') });
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.8), screenMat); scr.position.set(0, 0.85, 0.81); g.add(scr);
  const roof = box(2.2, 0.16, 1.8, 0xdfe3ee, { outline: 0.03 }); roof.position.y = 1.58; g.add(roof);
  sign(city, d.name, d.sub, '#' + d.color.toString(16).padStart(6, '0'), d.pos[0], 2.6, d.pos[1], 2.2);
  tip(g, () => [d.name, id === S.dest ? 'Tokens are being delivered here.' : 'Tokens come here when this kind of app asks.']);
  destObjs[id] = { g, roof, screenMat, d };
});
// an image tool needs its own image model: no road from here
(() => {
  const g = new THREE.Group(); g.position.set(RX + 9.4, 0, -4.2); city.add(g);
  const b = box(2.0, 1.3, 1.6, 0xb8b3c8); b.position.y = 0.65; g.add(b);
  for (let z = 0.9; z < 3.2; z += 0.6) { const d = box(0.5, 0.04, 0.3, 0xb8b3c8, { outline: 0, shadow: false }); d.position.set(0, 0.04, z); g.add(d); }
  sign(city, 'Image tool', 'other model', '#8b86a0', RX + 9.4, 2.3, -4.2, 2.0);
  tip(g, () => ['Image tool', 'No road: a text model only writes text. Pictures need a separate image model, its own refinery.']);
})();
// van routes: compute -> gate -> roundabout -> app
const vanPaths = {};
for (const [id, d] of Object.entries(DESTS)) {
  const ang = Math.atan2(d.pos[1] - HUB[1], d.pos[0] - HUB[0]);
  const pts = [[RX + 2.3, 0.9], [GATE[0] - 1.2, 0.9], [GATE[0] + 1, 0.9], [HUB[0] - 1.35, 0.9],
    [HUB[0] + Math.cos(ang) * 1.0 - 0.3, HUB[1] + Math.sin(ang) * 1.0 + (Math.abs(Math.sin(ang)) > 0.5 ? 0 : -0.5)],
    [HUB[0] + Math.cos(ang) * 1.6, HUB[1] + Math.sin(ang) * 1.6], front(d.pos)];
  const c = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  let best = 1e9, gu = 0.3; for (let i = 0; i <= 100; i++) { const q = c.getPointAt(i / 100), dd = Math.hypot(q.x - GATE[0], q.z - GATE[1]); if (dd < best) { best = dd; gu = i / 100; } }
  vanPaths[id] = { c, len: c.getLength(), gateU: gu };
}

// ---------------------------------------------------------------- dynamic: port, farm, tanks, pipes
let dyn = null, D = {};
const tankMat = () => toon(0x35b5a5, { emissive: 0xffc83d, emissiveIntensity: 0 });
function infoOf(name) { return S.info[name] || {}; }
function modelGB(name) {
  const l = S.loaded.find(m => m.name === name); if (l) return l.sizeGB;
  const f = S.files.find(m => m.name === name); return f ? f.sizeGB : 9;
}
function bytesPerToken(name) { const i = infoOf(name); return (S.loaded.find(m => m.name === name)?.sizeGB || modelGB(name)) * (i.activeRatio || 1); }
function ctxOf(name) { return S.loaded.find(m => m.name === name)?.ctx || 4096; }
function kvGB(name) { const i = infoOf(name); return i.kvBytesPerTk ? i.kvBytesPerTk * ctxOf(name) / 1e9 : 0.3; }

function disposeDyn() {
  if (!dyn) return; scene.remove(dyn);
  dyn.traverse(o => { o.geometry?.dispose?.(); });
  for (let i = hoverables.length - 1; i >= 0; i--) if (hoverables[i].userData.dyn) hoverables.splice(i, 1);
  dyn = null;
}
let sig = '';
function rebuild() {
  const names = S.loaded.map(m => m.name);
  if (S.pending && !names.includes(S.pending)) names.push(S.pending);
  const s = [S.mac?.chip, S.mac?.ramGB, S.mac?.bwGBs, S.files.map(f => f.name).join(','), names.join(','), S.active, Object.keys(S.info).join(',')].join('|');
  if (s === sig) return; sig = s;
  disposeDyn(); dyn = new THREE.Group(); scene.add(dyn); D = { tanks: {} };
  const ram = S.mac?.ramGB || 24, bw = S.mac?.bwGBs || 200;
  const dtip = (o, fn) => { o.userData.dyn = true; return tip(o, fn); };

  // storage port
  const PX = -19;
  const yard = box(7.6, 0.08, 6.4, 0x8a94a8, { outline: 0, shadow: false }); yard.position.set(PX, 0.05, -0.4); dyn.add(yard);
  const wh = box(3.6, 1.9, 2.4, 0xb9c2d4); wh.position.set(PX + 1, 0.95, -2.2); dyn.add(wh);
  const rf = mesh(new THREE.CylinderGeometry(1.2, 1.2, 3.6, 20, 1, false, 0, Math.PI), 0x6b7390, { outline: 0.04 }); rf.rotation.set(0, Math.PI / 2, Math.PI / 2); rf.position.set(PX + 1, 1.9, -2.2); dyn.add(rf);
  [[-1.6, 0.3], [-1.6, 2.0], [1.6, 0.3], [1.6, 2.0]].forEach(([dx, z]) => { const l = box(0.14, 3.2, 0.14, 0xffc83d, { outline: 0.02 }); l.position.set(PX + dx, 1.6, z); dyn.add(l); });
  [0.3, 2.0].forEach(z => { const bm = box(3.4, 0.18, 0.18, 0xffc83d, { outline: 0.02 }); bm.position.set(PX, 3.2, z); dyn.add(bm); });
  D.trolley = box(0.5, 0.25, 1.9, 0xd28e05, { outline: 0.02 }); D.trolley.position.set(PX, 3.3, 1.15); dyn.add(D.trolley);
  sign(dyn, 'Storage', 'SSD', '#6b7390', PX + 1, 4.4, -2.2, 2.0);
  dtip(wh, () => ['SSD · storage port', `${S.files.length} model files on disk. A model is read from here once per load, not per token.`]);
  D.crates = {};
  S.files.slice(0, 8).forEach((f, i) => {
    const h = 0.5 * Math.max(1, Math.round(f.sizeGB / 3)), on = f.name === (S.active || S.pending);
    const c = box(1.1, h, 0.8, 0, { mat: toon(on ? 0x35b5a5 : 0x9aa5ab, { emissive: 0xffc83d, emissiveIntensity: on ? 0.35 : 0 }) });
    c.position.set(PX - 2.2 + (i % 4) * 1.45, h / 2 + 0.09, 1.15 + Math.floor(i / 4) * 1.5); dyn.add(c);
    for (let y = 0.5; y < h - 0.1; y += 0.5) { const ln = box(1.14, 0.05, 0.84, INK, { outline: 0, shadow: false }); ln.position.y = y - h / 2; c.add(ln); }
    dtip(c, () => [f.name, `${f1(f.sizeGB)} GB file on the SSD.`]);
    D.crates[f.name] = c;
  });

  // memory land, sized by RAM
  const landW = clamp(7.5 + Math.log2(ram / 24) * 2.2, 6.5, 14), landD = clamp(7 + Math.log2(ram / 24), 6.5, 10);
  const cx = FARM_R - landW / 2; D.farm = { cx, landW, landD };
  const land = box(landW, 0.08, landD, 0xd9d4c7, { outline: 0, shadow: false }); land.position.set(cx, 0.05, 0.3); dyn.add(land);
  D.fenceMat = toon(0x8a6b4f);
  const rail = (w, d, x, z) => { const r = box(w, 0.12, d, 0, { mat: D.fenceMat, outline: 0.02 }); r.position.set(x, 0.55, z); dyn.add(r); };
  rail(landW, 0.12, cx, 0.3 - landD / 2); rail(landW, 0.12, cx, 0.3 + landD / 2); rail(0.12, landD, cx - landW / 2, 0.3); rail(0.12, landD, FARM_R, 0.3);
  sign(dyn, 'Memory', `${Math.round(ram)} GB RAM`, '#35b5a5', cx, 3.9, 0.3 - landD / 2, 2.2);
  dtip(land, () => ['RAM · oil tank farm', `${f1(S.live.memUsedGB)} of ${Math.round(ram)} GB used. The GPU may use about ${Math.round(S.mac?.gpuLimitGB || ram * 0.66)} GB.`]);
  // road port -> farm, and the tanker
  road(dyn, [PX + 3, 3.4], [cx - landW / 2 - 0.3, 3.4]);
  D.roadA = PX + 3.2; D.roadB = cx - landW / 2 - 1.3;
  const truck = new THREE.Group(); dyn.add(truck); D.truck = truck;
  D.cargoMat = toon(0x9aa5ab);
  const tk = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.2, 6, 16), D.cargoMat); tk.rotation.z = Math.PI / 2; tk.position.set(-0.3, 0.85, 0); tk.castShadow = true;
  const tko = new THREE.Mesh(tk.geometry, inkMat); tko.scale.setScalar(1.07); tk.add(tko); truck.add(tk);
  const cab = box(0.75, 0.75, 0.9, 0xff8a4c, { outline: 0.04 }); cab.position.set(0.95, 0.7, 0); truck.add(cab);
  truck.position.set(D.roadA, 0, 3.4);
  dtip(truck, () => ['Tanker', 'Brings a model file from the SSD into RAM when it loads.']);

  // macOS + apps tank
  D.os = cyl(0.75, 1, 0x9aa5ab); D.os.geometry.translate(0, 0.5, 0); D.os.position.set(cx - landW / 2 + 1.2, 0.09, -1.9); dyn.add(D.os);
  dtip(D.os, () => ['macOS + apps', `About ${f1(appsGB())} GB. Shares the same land, so models get what is left.`]);

  // model tanks, right to left
  let x = FARM_R - 2.1;
  names.forEach(n => {
    const i = infoOf(n), gb = modelGB(n), g = new THREE.Group(); dyn.add(g);
    const T = { g, parts: [], h: 0 };
    if (i.experts > 0) {
      const h = clamp(gb * 0.09, 1, 2.2), r = 0.36, gap = 0.9;
      g.position.set(x - 0.9, 0.09, -0.4);
      for (let k = 0; k < 16; k++) { const t = cyl(r, h, 0, { mat: tankMat() }); t.geometry.translate(0, h / 2, 0); t.position.set((k % 4 - 1.5) * gap, 0, (Math.floor(k / 4) - 1.5) * gap); g.add(t); T.parts.push(t); }
      T.h = h; T.moe = true; T.outlet = new THREE.Vector3(x + 0.6, 1.0, -0.4); x -= 4;
    } else {
      const h = clamp(gb * 0.32, 0.8, 6), r = 1.3;
      g.position.set(x, 0.09, -0.4);
      const body = cyl(r, h, 0, { mat: tankMat() }); body.geometry.translate(0, h / 2, 0); g.add(body); T.parts.push(body);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.07, 0.09, 10, 48), new THREE.MeshBasicMaterial({ color: 0xffc83d }));
      ring.rotation.x = Math.PI / 2; ring.visible = false; g.add(ring); T.ring = ring;
      T.h = h; T.outlet = new THREE.Vector3(x + r, 1.1, -0.4); x -= 3.1;
    }
    dtip(g, () => { const a = i.activeRatio < 1; return [n, `${f1(gb)} GB of weights. ${a ? `Mixture of experts: about ${f1(bytesPerToken(n))} GB is read per token.` : 'Every token reads all of it.'}`]; });
    D.tanks[n] = T;
  });
  // KV cache: the context window
  const act = S.active || names[0];
  const kvH = clamp(kvGB(act) * 0.9, 0.5, 3.5);
  const kvx = FARM_R - 1.3, kvz = 2.5;
  const kvGeo = new THREE.CylinderGeometry(0.56, 0.56, kvH, 24); kvGeo.translate(0, kvH / 2, 0);
  D.kv = mesh(kvGeo, 0x9b8cf0, { outline: 0 }); D.kv.position.set(kvx, 0.1, kvz); D.kv.scale.y = 0.001; dyn.add(D.kv);
  const shellGeo = new THREE.CylinderGeometry(0.68, 0.68, kvH + 0.1, 24, 1, true); shellGeo.translate(0, (kvH + 0.1) / 2, 0);
  const shell = new THREE.Mesh(shellGeo, new THREE.MeshToonMaterial({ color: 0xc4baf7, gradientMap: grad, transparent: true, opacity: 0.35, side: THREE.DoubleSide })); shell.position.set(kvx, 0.09, kvz); dyn.add(shell);
  [0.1, kvH + 0.2].forEach(y => { const rim = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.05, 8, 32), inkMat); rim.rotation.x = Math.PI / 2; rim.position.set(kvx, y, kvz); dyn.add(rim); });
  dtip(shell, () => ['KV cache · context window', `${ctxOf(act)} tokens reserved (~${f1(kvGB(act))} GB). Each token adds a small note here, and every lap reads all notes.`]);
  D.kvH = kvH;

  // pipes, thickness by bandwidth
  const pr = 0.14 + bw / 2600, inlet = new THREE.Vector3(RX - 2.2, 1.5, -0.4);
  const o = D.tanks[act]?.outlet || new THREE.Vector3(FARM_R - 0.8, 1.1, -0.4);
  const supply = new THREE.CatmullRomCurve3([o.clone(), new THREE.Vector3(o.x + 0.8, 2.6, -0.5), new THREE.Vector3(inlet.x - 1, 2.6, -0.5), inlet]);
  const kvRead = new THREE.CatmullRomCurve3([new THREE.Vector3(kvx + 0.5, 0.7, kvz), new THREE.Vector3(kvx + 1.8, 2.0, 2.0), new THREE.Vector3(inlet.x - 1.6, 2.0, 0.5), new THREE.Vector3(RX - 2.1, 1.1, 0.15)]);
  const note = new THREE.CatmullRomCurve3([new THREE.Vector3(RX - 2.1, 0.7, 1.0), new THREE.Vector3(RX - 3.4, 1.4, 1.9), new THREE.Vector3(kvx + 1.3, kvH + 1.2, kvz), new THREE.Vector3(kvx, kvH + 0.25, kvz)]);
  const glass = c => new THREE.MeshToonMaterial({ color: c, gradientMap: grad, transparent: true, opacity: 0.55 });
  const tube = (curve, color, r, tipFn) => {
    const t = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, r, 14), glass(color)); dyn.add(t);
    dyn.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 64, r * 1.12 + 0.03, 14), inkMat));
    if (tipFn) dtip(t, tipFn);
  };
  tube(supply, 0x7aa9f0, pr, () => ['Memory pipe', `${Math.round(bw)} GB/s max. The answer's speed limit: ${f1(bw / Math.max(0.1, bytesPerToken(act)))} tok/s for this model.`]);
  tube(kvRead, 0xc4baf7, Math.max(0.1, pr * 0.55), () => ['KV read pipe', 'Every lap also reads the whole context. Longer chats, longer train, slower laps.']);
  tube(note, 0xc4baf7, Math.max(0.07, pr * 0.3), () => ['Note pipe', `Each new token saves a tiny note (~${Math.round((infoOf(act).kvBytesPerTk || 160e3) / 1e3)} KB) back to the KV cache.`]);
  const flow = (curve, color, n, r) => { const im = new THREE.InstancedMesh(new THREE.SphereGeometry(r, 10, 8), new THREE.MeshBasicMaterial({ color }), n); dyn.add(im); return { im, curve, n }; };
  D.flows = [flow(supply, 0x8fe6ff, 30, pr * 0.7), flow(kvRead, 0x7a62e8, 16, Math.max(0.12, pr * 0.5)), flow(note, 0x9b8cf0, 3, Math.max(0.1, pr * 0.42))];
  // overflow puddle
  D.puddle = new THREE.Mesh(new THREE.CircleGeometry(1.4, 32), toon(0x9b8cf0)); D.puddle.rotation.x = -Math.PI / 2; D.puddle.position.set(FARM_R + 0.7, 0.1, 3.2); D.puddle.scale.setScalar(0.01); dyn.add(D.puddle);
}
function appsGB() { return Math.max(0.5, S.live.memUsedGB - S.loaded.reduce((a, m) => a + m.sizeGB, 0)); }

// ---------------------------------------------------------------- vans
const vanBody = new THREE.BoxGeometry(0.75, 0.38, 0.42), vanCab = new THREE.BoxGeometry(0.28, 0.3, 0.4), wheel = new THREE.CylinderGeometry(0.1, 0.1, 0.46, 12);
const vanMat = toon(0xffc83d), cabMat = toon(0xfff6e5), wheelMat = new THREE.MeshBasicMaterial({ color: INK });
const vans = [];
function spawnVan() {
  if (vans.length > 40) return;
  const v = new THREE.Group();
  const b = mesh(vanBody, 0, { mat: vanMat, outline: 0.06 }); b.position.y = 0.34; v.add(b);
  const c = mesh(vanCab, 0, { mat: cabMat, outline: 0.06 }); c.position.set(0.5, 0.3, 0); v.add(c);
  [-0.22, 0.42].forEach(x => { const w = new THREE.Mesh(wheel, wheelMat); w.rotation.x = Math.PI / 2; w.position.set(x, 0.1, 0); v.add(w); });
  v.userData = { u: 0, dest: S.dest }; scene.add(v); vans.push(v);
}

// ---------------------------------------------------------------- events
function setPhase(ph) { if (S.phase === 'load' && ph !== 'load') S.truckBack = clock() / 1000; S.phase = ph; S.t = 0; }
function onHW(e) {
  S.mac = e.mac; S.live = e.live; S.files = e.files || []; S.loaded = e.loaded || [];
  if (S.pending && S.loaded.some(m => m.name === S.pending)) { S.active = S.pending; S.pending = null; if (S.phase === 'load') setPhase('prefill'); }
  if (!S.active || !S.loaded.some(m => m.name === S.active)) S.active = S.loaded[0]?.name || null;
  rebuild(); fillModelPicker();
}
function onStart(e) {
  S.dest = e.dest in DESTS ? e.dest : 'app';
  S.gen = 0; S.queue = 0; S.p = 0; S.text = ''; S.swap0 = S.live.swapUsedGB; S.promptTok = 0;
  if (S.loaded.some(m => m.name === e.model)) { S.active = e.model; setPhase('prefill'); }
  else { S.pending = e.model; setPhase('load'); }
  rebuild();
}
function onToken(e) {
  const now = clock() / 1000;
  if (S.phase === 'load' || S.phase === 'prefill') { if (S.pending) { S.active = S.pending; S.pending = null; rebuild(); } setPhase('decode'); }
  const dt = now - S.lastTok; S.lastTok = now;
  if (dt > 0 && dt < 2) S.tps = S.tps ? S.tps * 0.85 + (1 / dt) * 0.15 : 1 / dt;
  S.queue++; S.gen++;
  S.text = (S.text + e.text).slice(-400);
}
function onDone(e) {
  if (e.decodeTps) S.tps = e.decodeTps;
  if (e.promptTokens) S.promptTok = e.promptTokens;
  S.doneAt = clock();
  if (S.phase !== 'decode') setPhase(S.queue ? 'decode' : 'idle');
  S.finished = true;
}
function onModel(e) { S.info[e.info.name] = e.info; rebuild(); }
function handle(e) {
  if (e.type === 'hw') onHW(e);
  else if (e.type === 'model') onModel(e);
  else if (e.type === 'start') { S.finished = false; onStart(e); }
  else if (e.type === 'token') onToken(e);
  else if (e.type === 'done') onDone(e);
}

// live connection, or a replay of a measured run when there is no server (GitHub Pages)
let gotAny = false, demo = false;
try {
  const es = new EventSource('tc/events');
  es.onmessage = m => { gotAny = true; handle(JSON.parse(m.data)); };
  es.onerror = () => { if (!gotAny) { es.close(); startDemo(); } };
} catch { startDemo(); }
setTimeout(() => { if (!gotAny) startDemo(); }, 2500);

function startDemo() {
  if (demo) return; demo = true; $('demo').hidden = false; $('ask').hidden = true;
  // measured on an M5 Pro with 24 GB (see the blog post): qwen3:14b at 2k context
  const mac = { chip: 'Apple M5 Pro', ramGB: 24, bwGBs: 307, gpuLimitGB: 16 };
  const files = [{ name: 'qwen3:14b', sizeGB: 9.3 }, { name: 'qwen3:30b-a3b', sizeGB: 18.6 }];
  handle({ type: 'model', info: { name: 'qwen3:14b', activeRatio: 1, kvBytesPerTk: 163840, experts: 0 } });
  const words = 'Memory bandwidth is how fast the chip can read the model from RAM. For every token, a dense model reads all of its weights once, so tokens per second is roughly bandwidth divided by model size. '.split(/(?=\s)/);
  const dests = ['cli', 'chat', 'agent', 'app'];
  let loaded = false, run = 0;
  const hw = (gpu, extra = 0) => handle({ type: 'hw', mac, files, live: { gpuUtil: gpu, memUsedGB: 4 + (loaded ? 9.3 : 0) + extra, swapUsedGB: 0 }, loaded: loaded ? [{ name: 'qwen3:14b', sizeGB: 9.3, vramGB: 9.3, ctx: 2048 }] : [] });
  const wait = ms => new Promise(r => setTimeout(r, ms / TS));
  hw(3);
  (async () => {
    for (;;) {
      await wait(2500);
      handle({ type: 'start', id: ++run, model: 'qwen3:14b', dest: dests[run % 4] });
      if (!loaded) { await wait(2200); loaded = true; }
      hw(97); await wait(2900);
      const n = Math.round(140 * Math.max(0.2, S.speed));
      for (let i = 0; i < n; i++) { handle({ type: 'token', id: run, text: words[i % words.length] }); await wait(1000 / 27.4); }
      handle({ type: 'done', id: run, tokens: n, decodeTps: 27.4, prefillTps: 561, ttftS: 2.9, promptTokens: 1536 });
      while (S.queue > 0) await wait(300);
      hw(3);
      await wait(3000);
    }
  })();
}

// ---------------------------------------------------------------- controls
document.querySelectorAll('[data-speed]').forEach(b => b.addEventListener('click', () => {
  S.speed = +b.dataset.speed;
  document.querySelectorAll('[data-speed]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
}));
let wide = false;
function storyView() { const k = camera.aspect < 1.2 ? 1.5 : 1; controls.target.set(0.5, 0.5, 1); camera.position.set(-3, 22 * k, 33 * k); }
function cityView() { controls.target.set(0.5, 0, 0); camera.position.set(-10, 42, 46); }
$('view').addEventListener('click', () => { wide = !wide; wide ? cityView() : storyView(); $('view').textContent = wide ? 'Story' : 'City'; });
function fillModelPicker() {
  if (demo) return; $('ask').hidden = false;
  const sel = $('model'), names = S.files.map(f => f.name), cur = sel.value || S.active;
  if (sel.dataset.names === names.join(',')) return; sel.dataset.names = names.join(',');
  sel.replaceChildren(...names.map(n => new Option(n, n)));
  if (cur && names.includes(cur)) sel.value = cur;
}
$('ask').addEventListener('submit', async e => {
  e.preventDefault();
  const model = $('model').value, prompt = $('q').value.trim(); if (!model || !prompt) return;
  const r = await fetch('api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Tokencity-Client': 'tokencity-ui' }, body: JSON.stringify({ model, prompt, stream: true }) });
  const rd = r.body.getReader(); while (!(await rd.read()).done) { /* tokens arrive through the event stream */ }
});

// hover tips
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), tipEl = $('tip');
canvas.addEventListener('pointermove', e => {
  mouse.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(hoverables, true)[0];
  let o = hit?.object; while (o && !o.userData.tip) o = o.parent;
  if (!o) { tipEl.style.display = 'none'; return; }
  const [t, d] = o.userData.tip();
  tipEl.replaceChildren(Object.assign(document.createElement('b'), { textContent: t }), document.createTextNode(d));
  tipEl.style.display = 'block';
  tipEl.style.left = Math.min(innerWidth - 270, e.clientX + 14) + 'px'; tipEl.style.top = Math.min(innerHeight - 90, e.clientY + 14) + 'px';
});
canvas.addEventListener('pointerleave', () => { tipEl.style.display = 'none'; });

function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 1 ? 55 : 38; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize(); storyView();

// ---------------------------------------------------------------- HUD
function hud(rate, vanEvery) {
  const m = S.mac; if (!m) return;
  $('mac').innerHTML = `${m.chip.replace('Apple ', '')}<small>${Math.round(m.ramGB)} GB · ${Math.round(m.bwGBs)} GB/s</small>`;
  const ph = $('phase'); ph.className = 'chip phase ' + S.phase;
  ph.textContent = { idle: S.active ? 'ready' : 'idle', load: 'loading model', prefill: 'reading prompt', decode: S.finished && S.speed < 1 ? `replaying · ${S.queue} left` : 'writing' }[S.phase];
  const act = S.active || S.pending, bpt = act ? bytesPerToken(act) : 0, writing = S.phase === 'decode' && S.tps > 0;
  $('tps').innerHTML = `${writing || S.finished ? f1(S.tps) : '–'}<small>tok/s</small>`;
  $('gbt').innerHTML = `${act ? f1(bpt) : '–'}<small>GB / token</small>`;
  const gbs = writing ? S.tps * bpt : 0;
  $('pipe').innerHTML = `${writing ? Math.round(gbs) + ' GB/s' : '–'}<small>${writing ? Math.round(100 * gbs / m.bwGBs) + '% of pipe' : 'pipe'}</small>`;
  $('gpu').innerHTML = `${Math.round(S.live.gpuUtil)}%<small>GPU</small>`;
  $('ram').innerHTML = `${f1(S.live.memUsedGB)} / ${Math.round(m.ramGB)}<small>GB RAM</small>`;
  const sw = S.swap0 != null && S.live.swapUsedGB - S.swap0 > 0.2; $('swap').hidden = !sw;
  if (sw) $('swap').textContent = `swapping +${f1(S.live.swapUsedGB - S.swap0)} GB`;
  $('vanx').hidden = vanEvery <= 1; $('vanx').textContent = `1 van = ${vanEvery} tokens`;
  $('ticker').innerHTML = ''; if (S.text) { const sp = document.createElement('span'); sp.textContent = S.text.replace(/\s+/g, ' ').slice(-140); $('ticker').append(sp); }
}

// ---------------------------------------------------------------- frame
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const mtx = new THREE.Matrix4(); let last = clock(), flash = 0, noteT = 1, hudT = 0;
function lapDone(vanEvery) {
  S.laps++; flash = 1; noteT = 0;
  if (S.laps % vanEvery === 0) spawnVan();
}
function frame(raw) {
  const now = raw * TS;
  const dt = Math.min(0.05, (now - last) / 1000); last = now; S.t += dt;
  const anim = !reduce.matches;
  const act = S.active || S.pending, T = D.tanks?.[act];
  // lap clock: one lap per token, slowed by the speed setting
  const rate = Math.max(0.3, (S.tps || 20) * S.speed), vanEvery = rate > 4 ? Math.ceil(rate / 4) : 1;
  let lp = 0;
  if (S.phase === 'decode') {
    if (S.queue > 0) { S.p += dt * rate; while (S.p >= 1 && S.queue > 0) { S.p -= 1; S.queue--; lapDone(vanEvery); } }
    if (S.queue === 0) { S.p = 0; if (S.finished) setPhase('idle'); }
    lp = S.p;
  }
  const fast = rate > 6;
  // load: tanker drives from the SSD, the new tank rises
  if (D.truck) {
    const loading = S.phase === 'load', ts = now / 1000;
    let d = 0;
    if (loading) d = clamp(S.t / 2.2);
    else if (S.truckBack) { d = 1 - clamp((ts - S.truckBack) / 1.5); if (d <= 0) S.truckBack = 0; }
    const e = d * d * (3 - 2 * d);
    D.truck.position.x = D.roadA + (D.roadB - D.roadA) * e;
    D.cargoMat.color.set(loading ? 0x35b5a5 : 0x9aa5ab);
    if (D.trolley && act && D.crates[act]) D.trolley.position.x += (D.crates[act].position.x - D.trolley.position.x) * Math.min(1, dt * 4);
  }
  for (const [n, t] of Object.entries(D.tanks || {})) {
    const f = n === S.pending && S.phase === 'load' ? clamp((S.t - 1.6) / 1.2) : (S.loaded.some(m => m.name === n) || n === S.active ? 1 : 0);
    t.parts.forEach(p => { p.scale.y = Math.max(0.001, f); });
  }
  // stage 1: read the tank
  if (T) {
    if (T.ring) { T.ring.visible = S.phase === 'decode' && S.queue > 0 && !fast; T.ring.position.y = T.h * (1 - clamp(lp / 0.3)); }
    const lit = S.phase === 'decode' ? (fast ? 0.5 : 0.8 * (1 - clamp(lp / 0.3))) : 0;
    T.parts.forEach((p, i) => { p.material.emissiveIntensity = T.moe ? (S.phase === 'decode' && (i * 7 + S.laps * 3) % 16 < 2 ? 0.9 : 0) : lit; });
  }
  // stage 2: fuel and notes run down the pipes
  if (D.flows) {
    const moving = S.phase === 'decode' && S.queue > 0, calm = S.phase === 'prefill';
    D.flows.forEach((f, fi) => {
      for (let i = 0; i < f.n; i++) {
        let u, on = true;
        if (fi === 2) { u = clamp(noteT - i * 0.06); on = noteT < 1.2 && u > 0 && u < 1; }
        else if (calm || fast) { u = ((i / f.n) + now / 1000 * (calm ? 0.08 : 0.9)) % 1; on = calm ? i % 3 === 0 : moving; }
        else { const head = clamp(lp / 0.5) * 1.4, L = fi === 0 ? 0.4 : 0.25; u = head - (i / f.n) * L; on = moving && u > 0 && u < 1; }
        const sc = on ? 1 : 0.001;
        mtx.makeScale(sc, sc, sc).setPosition(f.curve.getPointAt(clamp(u))); f.im.setMatrixAt(i, mtx);
      }
      f.im.instanceMatrix.needsUpdate = true;
    });
  }
  noteT += dt * Math.min(3, rate * 1.5);
  // stage 3: towers light up with GPU work, and flash for each token
  flash = Math.max(0, flash - dt * (fast ? 8 : 3));
  winMat.emissiveIntensity = 0.15 + S.live.gpuUtil / 100 * 1.4 + (S.phase === 'prefill' ? 0.8 : 0) + flash * 1.6;
  // KV cache fills with the prompt's notes, then one more per token
  if (D.kv) {
    const ctx = ctxOf(act); let lvl = 0.04;
    if (S.phase === 'prefill') lvl = 0.05 + 0.6 * (1 - Math.exp(-S.t / 2));
    else if (S.phase === 'decode' || S.finished) lvl = clamp(((S.promptTok || ctx * 0.6) + S.laps) / ctx, 0.1, 1);
    D.kv.scale.y += (Math.max(0.001, lvl) - D.kv.scale.y) * Math.min(1, dt * 4);
  }
  if (D.os && S.mac) D.os.scale.y = clamp(appsGB() * 0.35, 0.3, 3);
  // overflow: memory ran out, swap is busy
  const over = S.swap0 != null && S.live.swapUsedGB - S.swap0 > 0.2;
  if (D.fenceMat) D.fenceMat.color.set(over ? 0xe5484d : 0x8a6b4f);
  if (D.puddle) D.puddle.scale.setScalar(over ? 1 + (anim ? 0.05 * Math.sin(now / 300) : 0) : 0.01);
  // stage 4: vans deliver to the app that asked
  for (let i = vans.length - 1; i >= 0; i--) {
    const v = vans[i], P = vanPaths[v.userData.dest];
    v.userData.u += dt * (anim ? Math.max(1.6, Math.min(6, rate * 0.8)) : 30) / P.len;
    if (v.userData.u >= 1) { scene.remove(v); vans.splice(i, 1); destObjs[v.userData.dest].pulse = 1; continue; }
    const p = P.c.getPointAt(v.userData.u), tg = P.c.getTangentAt(v.userData.u);
    v.position.set(p.x, 0, p.z); v.rotation.y = Math.atan2(-tg.z, tg.x);
  }
  const near = vans.some(v => Math.abs(v.userData.u - vanPaths[v.userData.dest].gateU) < 0.06);
  arm.rotation.x += ((near ? -1.3 : 0) - arm.rotation.x) * Math.min(1, dt * 10);
  for (const [id, o] of Object.entries(destObjs)) {
    o.pulse = Math.max(0, (o.pulse || 0) - dt * 3); o.g.scale.setScalar(1 + 0.08 * o.pulse);
    o.roof.material.color.set(id === S.dest && S.phase !== 'idle' ? 0xffc83d : 0xdfe3ee);
  }
  if (anim) city.userData.clouds.forEach(cl => { cl.position.x += cl.userData.v * dt; if (cl.position.x > RX + 24) cl.position.x = -32; });
  hudT -= dt; if (hudT <= 0) { hud(rate, vanEvery); hudT = 0.2; }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
