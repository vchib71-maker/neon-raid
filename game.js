import * as THREE from 'three';
import { GUNS } from './guns.js?v=9';
import { initAudio, sfx } from './audio.js?v=9';
import { Net } from './net.js?v=9';

// ---------------- Settings ----------------
const BLOODS = [
  ['Pink', 0xff59b3], ['Red', 0xf21a1a], ['Dark Red', 0x73050d],
  ['Green', 0x33f240], ['Orange', 0xff8c0d], ['Black', 0x0d0d0d],
];
const S = {
  get blood() { return +(localStorage.nr_blood ?? 1); }, set blood(v) { localStorage.nr_blood = v; },
  get vib() { return (localStorage.nr_vib ?? '1') === '1'; }, set vib(v) { localStorage.nr_vib = v ? '1' : '0'; },
  get night() { return localStorage.nr_night === '1'; }, set night(v) { localStorage.nr_night = v ? '1' : '0'; },
};
const bloodColor = () => BLOODS[S.blood][1];
function vibrate(ms) { if (S.vib && navigator.vibrate) navigator.vibrate(ms); }

// ---------------- DOM ----------------
const $ = (id) => document.getElementById(id);
const hud = $('hud');
// Upar ek bada message (error ya info) jo hamesha dikhe
function toast(msg, bad = true) {
  const t = $('toast'); t.textContent = msg; t.className = bad ? 'bad' : ''; t.style.display = 'block';
  clearTimeout(toast.tm); toast.tm = setTimeout(() => t.style.display = 'none', 4500);
}
addEventListener('error', (e) => toast('Error: ' + e.message));
addEventListener('unhandledrejection', (e) => toast('Error: ' + (e.reason?.message || e.reason)));

// ---------------- Three.js ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 80);
scene.add(new THREE.HemisphereLight(0xffffff, 0x334466, 2));
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// Chamak (glow) texture
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.25, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
})();
function glow(color, size, opacity = 1) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, transparent: true, opacity, depthWrite: false }));
  sp.scale.setScalar(size); return sp;
}

// Haath me gun (screen pe neeche right)
scene.add(camera);
const gunModel = new THREE.Group();
const gunBodyMat = new THREE.MeshStandardMaterial({ color: 0x1a1f33, metalness: .6, roughness: .35 });
const gunGlowMat = new THREE.MeshBasicMaterial({ color: 0x33ff80 });
{
  const body = new THREE.Mesh(new THREE.BoxGeometry(.05, .06, .22), gunBodyMat);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.012, .016, .16, 12), gunBodyMat); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, .012, -.17);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(.052, .012, .2), gunGlowMat); stripe.position.y = .012;
  const tip = new THREE.Mesh(new THREE.TorusGeometry(.018, .005, 8, 16), gunGlowMat); tip.position.set(0, .012, -.25);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(.04, .09, .045), gunBodyMat); grip.position.set(0, -.065, .05); grip.rotation.x = .3;
  gunModel.add(body, barrel, stripe, tip, grip);
}
const muzzleGlow = glow(0x33ff80, .18, 0); muzzleGlow.position.set(0, .012, -.27); gunModel.add(muzzleGlow);
gunModel.scale.setScalar(.6); gunModel.visible = false; camera.add(gunModel);
const gunLight = new THREE.DirectionalLight(0xffffff, 1.5); gunLight.position.set(1, 2, 1); camera.add(gunLight);
let recoil = 0;

let practiceWorld = null;
let mode = null; // 'ar' | 'practice'
let floorY = null; // AR me mila floor ka height

// ---------------- Game state ----------------
const CLASSES = [
  { id: 'Assault', hp: 100, ability: 'RAGE', cd: 30, dur: 8, desc: 'Double fire rate for 8 sec' },
  { id: 'Tank', hp: 150, ability: 'SHIELD', cd: 35, dur: 5, desc: 'No damage for 5 sec' },
  { id: 'Sniper', hp: 80, ability: 'FOCUS', cd: 30, dur: 8, desc: 'Zoom + 2x damage for 8 sec' },
  { id: 'Medic', hp: 90, ability: 'HEAL', cd: 30, dur: 0, desc: 'Instantly heal +40 HP' },
  { id: 'Hacker', hp: 90, ability: 'JAMMER', cd: 40, dur: 6, desc: 'Enemies can\'t shoot for 6 sec' },
  { id: 'Scout', hp: 70, ability: 'GHOST', cd: 35, dur: 5, desc: 'Invisible to enemies for 5 sec' },
];
let cls = CLASSES[Math.min(+(localStorage.nr_class ?? 0), CLASSES.length - 1)];
const G = {
  hp: 100, maxHp: 100, dead: false, respawnAt: 0, shield: 0,
  abilityReady: 0, abilityUntil: 0, dblUntil: 0, infUntil: 0, streak: 0, strikeReady: false, walls: [], wallsLeft: 2, radarPings: [],
  score: 0, kills: 0, wave: 1, killsThisWave: 0,
  gun: Math.min(+(localStorage.nr_gun ?? 16), GUNS.length - 1),
  ammo: GUNS.map(g => g.magazine), reloadEnd: 0, nextShot: 0, trigger: false,
  drones: [], powerups: [], fx: [],
  nextSpawn: 0, nextPower: 0, started: 0, bannerUntil: 0,
};
const gun = () => GUNS[G.gun];
const now = () => performance.now() / 1000;

// World camera (AR me XR camera, practice me normal)
const camPos = new THREE.Vector3(), camDir = new THREE.Vector3(), camQuat = new THREE.Quaternion();
function updateCamPose() {
  const c = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
  c.getWorldPosition(camPos); c.getWorldQuaternion(camQuat);
  camDir.set(0, 0, -1).applyQuaternion(camQuat);
}

// ---------------- Effects ----------------
function beam(from, to, color, width = 0.012, life = 0.06) {
  const len = from.distanceTo(to);
  const geo = new THREE.CylinderGeometry(width, width * 0.6, len, 6, 1, true);
  geo.translate(0, len / 2, 0); geo.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 }));
  m.position.copy(from); m.lookAt(to);
  scene.add(m); G.fx.push({ obj: m, until: now() + life });
}
function splash(pos, color, count = 25, size = 0.05) {
  const geo = new THREE.BufferGeometry();
  const p = new Float32Array(count * 3), v = [];
  for (let i = 0; i < count; i++) {
    p.set([pos.x, pos.y, pos.z], i * 3);
    v.push(new THREE.Vector3(Math.random() - .5, Math.random() * .8, Math.random() - .5).normalize().multiplyScalar(1 + Math.random() * 2.5));
  }
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size: size * 1.6, map: glowTex, transparent: true, depthWrite: false, blending: color < 0x202020 ? THREE.NormalBlending : THREE.AdditiveBlending }));
  scene.add(pts); G.fx.push({ obj: pts, until: now() + 0.8, vel: v });
}
function explosion(pos, radius, color) {
  splash(pos, color, 60, 0.1); ring(pos, color, 2); sfx.boom();
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius / 2, 16, 12), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45 }));
  m.position.copy(pos); scene.add(m); G.fx.push({ obj: m, until: now() + 0.15 });
}
function ring(pos, color, size = 1) {
  const m = new THREE.Mesh(new THREE.RingGeometry(.05, .09, 32), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.position.copy(pos); m.lookAt(camPos); scene.add(m); G.fx.push({ obj: m, until: now() + .4, grow: 9 * size, fade: true });
  const g = glow(color, .8 * size); g.position.copy(pos); scene.add(g); G.fx.push({ obj: g, until: now() + .25, grow: 4 * size, fade: true });
}
function updateFx(dt) {
  const t = now();
  G.fx = G.fx.filter(f => {
    if (t > f.until) { scene.remove(f.obj); f.obj.geometry?.dispose(); return false; }
    if (f.grow) f.obj.scale.multiplyScalar(1 + f.grow * dt);
    if (f.fade) f.obj.material.opacity = Math.max(0, (f.until - t) / .4);
    if (f.vel) {
      const a = f.obj.geometry.attributes.position;
      f.vel.forEach((v, i) => { v.y -= 6 * dt; a.setXYZ(i, a.getX(i) + v.x * dt, a.getY(i) + v.y * dt, a.getZ(i) + v.z * dt); });
      a.needsUpdate = true;
    }
    return true;
  });
}

// ---------------- Drones ----------------
function makeDrone(pos, boss) {
  const color = boss ? 0xff3399 : 0x33e6ff;
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 12), new THREE.MeshBasicMaterial({ color }));
  const wingMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), .4) });
  for (const x of [-0.2, 0.2]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, 0.12), wingMat); w.position.x = x; g.add(w); }
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff0000 }));
  eye.position.z = 0.12; g.add(core, eye);
  const halo = glow(color, .7, .9); g.add(halo);
  const spin = new THREE.Mesh(new THREE.TorusGeometry(.2, .008, 8, 40), new THREE.MeshBasicMaterial({ color, blending: THREE.AdditiveBlending, transparent: true }));
  g.add(spin);
  const eyeGlow = glow(0xff2222, .18); eyeGlow.position.z = .13; g.add(eyeGlow);
  if (boss) g.scale.setScalar(2.2);
  g.position.copy(pos); scene.add(g);
  const d = { g, core, color, boss, anchor: pos.clone(), hp: boss ? 600 : 60, speed: boss ? .35 : .6, dmg: boss ? 15 : 8,
    hit: boss ? .6 : .5, seed: Math.random() * 100, nextShot: now() + 2 + Math.random() * 2, frozenUntil: 0, spin, halo, flashUntil: 0 };
  ring(pos, color, boss ? 3 : 1); if (boss) sfx.boss();
  g.userData.drone = d; G.drones.push(d); return d;
}
function pickSpawn(boss) {
  const fwd = camDir.clone(); fwd.y = 0; if (fwd.lengthSq() < .01) fwd.set(0, 0, -1); fwd.normalize();
  fwd.applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad((Math.random() - .5) * 120));
  const dist = boss ? 3.5 + Math.random() * 1.5 : 2 + Math.random() * 2;
  const p = camPos.clone().addScaledVector(fwd, dist);
  p.y = floorY !== null ? floorY + 0.9 + Math.random() * 0.7 : camPos.y + (Math.random() - .3) * .6;
  return p;
}
function updateDrones(dt) {
  const t = now();
  for (const d of G.drones) {
    const slow = t < d.frozenUntil ? .2 : 1;
    const k = (t + d.seed) * d.speed * slow;
    const target = d.anchor.clone().add(new THREE.Vector3(Math.sin(k * 1.3), Math.sin(k * 2.1) * .3, Math.cos(k * .9)).multiplyScalar(.8));
    d.g.position.lerp(target, Math.min(1, dt * 2 * slow));
    d.g.lookAt(camPos);
    d.core.material.color.set(t < d.flashUntil ? 0xffffff : t < d.frozenUntil ? 0xb3f2ff : d.color);
    d.spin.rotation.x += dt * 3; d.spin.rotation.y += dt * 2;
    d.halo.material.opacity = .6 + Math.sin(t * 6 + d.seed) * .3;
    const jammed = cls.id === 'Hacker' && t < G.abilityUntil;
    if (t >= d.nextShot && !G.dead && !jammed) {
      d.nextShot = t + (2.5 + Math.random() * 2) / slow;
      G.radarPings.push({ d, until: t + .6 });
      let hit = Math.random() < d.hit && !(cls.id === 'Scout' && t < G.abilityUntil);
      const wall = wallBetween(d.g.position, camPos);
      if (wall) { hit = false; beam(d.g.position.clone(), wall.point, 0xff2626, .02, .12); sfx.enemyShot(); hitWall(wall.w, wall.point); continue; }
      const aim = camPos.clone().add(hit ? new THREE.Vector3(0, -.15, 0) : new THREE.Vector3().randomDirection().multiplyScalar(.7));
      beam(d.g.position.clone(), aim, 0xff2626, .02, .12); sfx.enemyShot();
      if (hit) takeDamage(d.dmg);
    }
  }
  // spawn
  if (!MP.active && t > G.nextSpawn && G.drones.length < Math.min(2 + G.wave, 8) && (mode === 'practice' || floorY !== null || t - G.started > 10)) {
    G.nextSpawn = t + 2.5; makeDrone(pickSpawn(false), false);
  }
}
function damageDrone(d, amount, point) {
  if (d.hp <= 0) return;
  const t0 = now(); if (t0 < G.dblUntil) amount *= 2; if (cls.id === 'Sniper' && t0 < G.abilityUntil) amount *= 2;
  d.hp -= amount; d.flashUntil = now() + .06; splash(point, bloodColor(), 12, .035); hitMarker(false); sfx.hit();
  if (d.hp <= 0) {
    splash(d.g.position, bloodColor(), d.boss ? 120 : 45, d.boss ? .1 : .06); ring(d.g.position.clone(), d.color, d.boss ? 3 : 1.2); hitMarker(true); sfx.kill();
    scene.remove(d.g); G.drones = G.drones.filter(x => x !== d);
    G.kills++; G.score += d.boss ? 1000 : 100; G.killsThisWave++; G.streak++; addXP(d.boss ? 200 : 20);
    if (G.streak >= 5 && !G.strikeReady) { G.strikeReady = true; banner('AIRSTRIKE READY!'); sfx.wave(); }
    if (G.killsThisWave >= 4 + G.wave * 2) {
      G.killsThisWave = 0; G.wave++; banner('WAVE ' + G.wave); sfx.wave();
      if (G.wave % 5 === 0) { banner('BOSS INCOMING!'); makeDrone(pickSpawn(true), true); }
    }
  }
}

// ---------------- Player ----------------
function takeDamage(n, from = null) {
  if (G.dead) return;
  if (from) MP.lastHitBy = from;
  if (cls.id === 'Tank' && now() < G.abilityUntil) { hitMarkerBlock(); return; }
  if (G.shield > 0) { const a = Math.min(G.shield, n); G.shield -= a; n -= a; if (n <= 0) { sfx.hit(); return; } }
  G.streak = 0;
  G.hp = Math.max(0, G.hp - n);
  if (G.hp <= 0) { G.dead = true; G.respawnAt = now() + 5; G.trigger = false; vibrate(5000); sfx.death(); if (MP.active) MP.net.send(onKill({ t: 'kill', killer: MP.lastHitBy, victim: MP.net.id })); $('dead').classList.remove('hidden'); return; }
  vibrate(300); sfx.hurt(); $('dmg').style.opacity = .8;
}

// ---------------- Shooting ----------------
const ray = new THREE.Raycaster();
function tryFire() {
  const t = now(), g = gun();
  if (G.dead || G.reloadEnd || t < G.nextShot) return;
  if (G.ammo[G.gun] <= 0) { reload(); return; }
  const rage = cls.id === 'Assault' && t < G.abilityUntil ? 2 : 1;
  G.nextShot = t + 1 / (g.fireRate * rage); if (t >= G.infUntil) G.ammo[G.gun]--;
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQuat), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camQuat);
  const muzzle = camPos.clone().addScaledVector(right, .06).addScaledVector(up, -.08).addScaledVector(camDir, .15);
  const targets = G.drones.map(d => d.g).concat(MP.active ? enemyHitboxes() : []);
  for (let p = 0; p < g.pellets; p++) {
    const dir = camDir.clone().applyAxisAngle(up, THREE.MathUtils.degToRad((Math.random() * 2 - 1) * g.spread))
      .applyAxisAngle(right, THREE.MathUtils.degToRad((Math.random() * 2 - 1) * g.spread)).normalize();
    ray.set(camPos, dir); ray.far = g.range;
    const hit = ray.intersectObjects(targets, true)[0];
    let end = camPos.clone().addScaledVector(dir, g.range), drone = null;
    if (hit) {
      end = hit.point;
      if (hit.object.userData.player) { hitPlayer(hit.object.userData.player, g, end); beam(muzzle, end, g.color, .012, .06); continue; }
      let o = hit.object; while (o && !o.userData.drone) o = o.parent; drone = o?.userData.drone;
    }
    if (hit || g.special === 'explode') applyHit(g, drone, end);
    beam(muzzle, end, g.color, g.type === 'Sniper' ? .025 : .012, g.type === 'Laser' ? .04 : .06);
  }
  if (S.night) $('flash').style.opacity = .55;
  if (MP.active) MP.net.send({ t: 'shot', a: muzzle.toArray().map(r2), b: camPos.clone().addScaledVector(camDir, Math.min(g.range, 12)).toArray().map(r2), c: g.color });
  sfx.shoot(g.type); recoil = 1; muzzleGlow.material.color.set(g.color); gunGlowMat.color.set(g.color);
  if (['Shotgun', 'Sniper', 'Launcher'].includes(g.type)) vibrate(40);
  if (G.ammo[G.gun] <= 0) reload();
}
function applyHit(g, d, point) {
  if (g.special === 'explode') {
    explosion(point, g.radius, g.color);
    for (const o of [...G.drones]) { const dist = o.g.position.distanceTo(point); if (dist <= g.radius) damageDrone(o, g.damage * (1 - .5 * dist / g.radius), o.g.position); }
  } else if (g.special === 'freeze') { if (d) { d.frozenUntil = now() + 3; damageDrone(d, g.damage, point); } }
  else if (g.special === 'chain') {
    if (!d) return; damageDrone(d, g.damage, point);
    let next = null, best = g.radius;
    for (const o of G.drones) { if (o === d) continue; const dist = o.g.position.distanceTo(point); if (dist < best) { best = dist; next = o; } }
    if (next) { beam(point, next.g.position.clone(), g.color, .015, .12); damageDrone(next, g.damage * .7, next.g.position.clone()); }
  } else if (d) damageDrone(d, g.damage, point);
}
// AR cover walls
const wallMat = new THREE.MeshBasicMaterial({ color: 0x33f2ff, transparent: true, opacity: .28, side: THREE.DoubleSide, depthWrite: false });
const wallEdgeMat = new THREE.LineBasicMaterial({ color: 0x33f2ff });
function placeWall() {
  if (G.wallsLeft <= 0 || G.dead) { banner('NO WALLS LEFT'); return; }
  const fwd = camDir.clone(); fwd.y = 0; if (fwd.lengthSq() < .01) return; fwd.normalize();
  const geo = new THREE.PlaneGeometry(1.4, 1.6);
  const m = new THREE.Mesh(geo, wallMat.clone());
  m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), wallEdgeMat));
  m.position.copy(camPos).addScaledVector(fwd, 1.4);
  m.position.y = (floorY !== null ? floorY : camPos.y - 1.4) + .8;
  m.lookAt(camPos.x, m.position.y, camPos.z);
  scene.add(m); G.walls.push({ m, hp: 3 }); G.wallsLeft--; sfx.power(); banner('WALL PLACED (' + G.wallsLeft + ' left)');
}
const wallRay = new THREE.Raycaster();
function wallBetween(a, b) {
  if (!G.walls.length) return null;
  const dir = b.clone().sub(a), len = dir.length(); wallRay.set(a, dir.normalize()); wallRay.far = len;
  const h = wallRay.intersectObjects(G.walls.map(w => w.m), false)[0];
  return h ? { w: G.walls.find(w => w.m === h.object), point: h.point } : null;
}
function hitWall(w, point) {
  splash(point, 0x33f2ff, 15, .04); w.hp--; w.m.material.opacity = .1 + w.hp * .06;
  if (w.hp <= 0) { ring(w.m.position.clone(), 0x33f2ff, 1.5); scene.remove(w.m); G.walls = G.walls.filter(x => x !== w); banner('WALL DESTROYED'); }
}
// Airstrike: 5 kills bina mare
function airstrike() {
  if (!G.strikeReady || G.dead) return;
  G.strikeReady = false; G.streak = 0;
  ray.set(camPos, camDir); ray.far = 30;
  const h = ray.intersectObjects(G.drones.map(d => d.g), true)[0];
  const p = h ? h.point : camPos.clone().addScaledVector(camDir, 4);
  beam(p.clone().add(new THREE.Vector3(0, 8, 0)), p, 0xffaa00, .08, .3);
  setTimeout(() => {
    explosion(p, 3.5, 0xff8800); vibrate(400);
    for (const o of [...G.drones]) if (o.g.position.distanceTo(p) <= 3.5) damageDrone(o, 400, o.g.position.clone());
  }, 300);
  banner('AIRSTRIKE!');
}
// Class ability
function useAbility() {
  const t = now(); if (G.dead || t < G.abilityReady) return;
  G.abilityReady = t + cls.cd; G.abilityUntil = t + cls.dur;
  if (cls.id === 'Medic') { G.hp = Math.min(G.maxHp, G.hp + 40); ring(camPos.clone().addScaledVector(camDir, .6), 0x33ff66, 1); }
  if (cls.id === 'Tank') ring(camPos.clone().addScaledVector(camDir, .6), 0x33f2ff, 2);
  banner(cls.ability + '!'); sfx.power(); vibrate(100);
}
// XP aur level (phone me save)
function addXP(n) {
  const xp = +(localStorage.nr_xp || 0) + n; localStorage.nr_xp = xp;
  const lvl = Math.floor(Math.sqrt(xp / 50)) + 1;
  if (lvl > +(localStorage.nr_lvl || 1)) { localStorage.nr_lvl = lvl; banner('LEVEL UP! ' + lvl); sfx.wave(); }
  localStorage.nr_best = Math.max(+(localStorage.nr_best || 0), G.score);
}
// Radar
const radarCtx = () => $('radar').getContext('2d');
function drawRadar() {
  const c = radarCtx(), W = 120, R = 56, range = 8, t = now();
  c.clearRect(0, 0, W, W);
  c.fillStyle = 'rgba(0,20,40,.6)'; c.beginPath(); c.arc(60, 60, R, 0, 7); c.fill();
  c.strokeStyle = 'rgba(51,242,255,.5)'; c.lineWidth = 1.5; c.beginPath(); c.arc(60, 60, R, 0, 7); c.stroke();
  c.beginPath(); c.arc(60, 60, R / 2, 0, 7); c.stroke();
  c.fillStyle = '#33f2ff'; c.beginPath(); c.moveTo(60, 52); c.lineTo(55, 64); c.lineTo(65, 64); c.fill();
  if (cls.id === 'Hacker' && t < G.abilityUntil) { c.fillStyle = '#33f2ff'; c.font = 'bold 11px sans-serif'; c.fillText('JAMMED', 37, 100); }
  const yaw = Math.atan2(camDir.x, camDir.z);
  G.radarPings = G.radarPings.filter(p => p.until > t && G.drones.includes(p.d));
  for (const d of G.drones) {
    const dx = d.g.position.x - camPos.x, dz = d.g.position.z - camPos.z;
    const ang = Math.atan2(dx, dz) - yaw, dist = Math.min(range, Math.hypot(dx, dz)) / range * R;
    const x = 60 - Math.sin(ang) * dist, y = 60 - Math.cos(ang) * dist;
    const ping = G.radarPings.some(p => p.d === d);
    c.fillStyle = d.boss ? '#ff33aa' : '#ff3344'; c.beginPath(); c.arc(x, y, ping ? 6 : d.boss ? 5 : 3.5, 0, 7); c.fill();
  }
  if (MP.active) for (const pl of MP.players.values()) {
    if (!pl.avatar || pl.id === MP.net.id || pl.dead) continue;
    const enemy = isEnemy(pl.id); if (enemy && !(pl.pingUntil > t)) continue;
    const pp = pl.avatar.g.position, dx = pp.x - camPos.x, dz = pp.z - camPos.z;
    const ang = Math.atan2(dx, dz) - yaw, dist = Math.min(range, Math.hypot(dx, dz)) / range * R;
    c.fillStyle = enemy ? '#ff3344' : '#33ff66'; c.beginPath(); c.arc(60 - Math.sin(ang) * dist, 60 - Math.cos(ang) * dist, 5, 0, 7); c.fill();
  }
  for (const p of G.powerups) {
    const dx = p.m.position.x - camPos.x, dz = p.m.position.z - camPos.z;
    const ang = Math.atan2(dx, dz) - yaw, dist = Math.min(range, Math.hypot(dx, dz)) / range * R;
    c.fillStyle = '#ffd91a'; c.fillRect(60 - Math.sin(ang) * dist - 3, 60 - Math.cos(ang) * dist - 3, 6, 6);
  }
}
function hitMarkerBlock() { banner('SHIELD BLOCK'); sfx.hit(); }

function reload() { const g = gun(); if (!G.reloadEnd && G.ammo[G.gun] < g.magazine) { G.reloadEnd = now() + g.reloadTime; sfx.reload(); } }
function selectGun(i) { G.gun = (i + GUNS.length) % GUNS.length; G.reloadEnd = 0; localStorage.nr_gun = G.gun; gunGlowMat.color.set(gun().color); sfx.reload(); }

// ---------------- Power-ups ----------------
function spawnPower() {
  const kinds = [['+50 HP', 0x33ff4d], ['AMMO FULL', 0xffd91a], ['+30 SHIELD', 0xff33ff], ['DOUBLE DAMAGE 10s', 0xff3333], ['UNLIMITED AMMO 10s', 0x33aaff]];
  const k = Math.floor(Math.random() * kinds.length);
  const m = new THREE.Mesh(new THREE.BoxGeometry(.2, .2, .2), new THREE.MeshBasicMaterial({ color: kinds[k][1] }));
  const fwd = camDir.clone(); fwd.y = 0; fwd.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - .5) * 2.4);
  m.position.copy(camPos).addScaledVector(fwd, 1.5 + Math.random() * 1.5);
  m.position.y = floorY !== null ? floorY + .3 : camPos.y - 1;
  m.add(glow(kinds[k][1], .6)); scene.add(m); G.powerups.push({ m, k, label: kinds[k][0], born: now() });
}
function updatePowerups(dt) {
  const t = now();
  if (t > G.nextPower) { G.nextPower = t + 20 + Math.random() * 10; if (G.powerups.length < 2) spawnPower(); }
  G.powerups = G.powerups.filter(p => {
    p.m.rotation.y += dt * 1.5;
    const dx = camPos.x - p.m.position.x, dz = camPos.z - p.m.position.z;
    const near = Math.hypot(dx, dz) < (mode === 'practice' ? 2.5 : 1.0);
    if ((near && !G.dead) || t - p.born > 30) {
      if (near) {
        const t2 = now();
        if (p.k === 0) G.hp = Math.min(G.maxHp, G.hp + 50); else if (p.k === 1) { G.ammo[G.gun] = gun().magazine; G.reloadEnd = 0; } else if (p.k === 2) G.shield = Math.min(60, G.shield + 30); else if (p.k === 3) G.dblUntil = t2 + 10; else { G.infUntil = t2 + 10; G.ammo[G.gun] = gun().magazine; G.reloadEnd = 0; }
        banner(p.label); vibrate(80); sfx.power();
      }
      scene.remove(p.m); return false;
    }
    return true;
  });
}

// ---------------- HUD ----------------
let hitTimer = 0;
function hitMarker(kill) { const h = $('hitmark'); h.className = kill ? 'show kill' : 'show'; clearTimeout(hitTimer); hitTimer = setTimeout(() => h.className = '', kill ? 250 : 90); }
function banner(text) { $('banner').textContent = text; G.bannerUntil = now() + 2; }
function updateHud(dt) {
  const t = now(), g = gun();
  $('hpFill').style.width = (100 * G.hp / G.maxHp) + '%';
  $('shieldFill').style.width = (100 * G.shield / 60) + '%';
  const ab = $('ability'), left = G.abilityReady - t;
  ab.textContent = left > 0 ? cls.ability + ' ' + Math.ceil(left) : cls.ability; ab.classList.toggle('cool', left > 0); ab.classList.toggle('active', t < G.abilityUntil);
  $('strike').classList.toggle('hidden', !G.strikeReady);
  $('wallBtn').textContent = 'WALL x' + G.wallsLeft;
  const fx = []; if (t < G.dblUntil) fx.push('2x DAMAGE ' + Math.ceil(G.dblUntil - t)); if (t < G.infUntil) fx.push('UNLIMITED AMMO ' + Math.ceil(G.infUntil - t)); if (t < G.abilityUntil) fx.push(cls.ability + ' ' + Math.ceil(G.abilityUntil - t));
  $('effects').textContent = fx.join('  |  ');
  drawRadar();
  if (mode === 'practice') { const z = cls.id === 'Sniper' && t < G.abilityUntil ? 35 : 70; if (camera.fov !== z) { camera.fov = z; camera.updateProjectionMatrix(); } }
  $('hpFill').style.background = G.hp > 50 ? '#33ff66' : G.hp > 25 ? '#ffcc33' : '#ff3344';
  $('hpText').textContent = G.hp + ' HP' + (G.shield ? '  +' + G.shield : '');
  $('score').textContent = 'SCORE ' + G.score;
  $('wave').textContent = 'WAVE ' + G.wave + '  KILLS ' + G.kills;
  $('gunName').textContent = `${G.gun + 1}/${GUNS.length}  ${g.type} - ${g.name}`;
  $('ammo').textContent = t < G.infUntil ? '∞' : G.reloadEnd ? 'RELOADING ' + Math.round(100 * (1 - (G.reloadEnd - t) / g.reloadTime)) + '%' : `${G.ammo[G.gun]} / ${g.magazine}`;
  $('banner').style.display = t < G.bannerUntil ? 'block' : 'none';
  $('hint').style.display = (mode === 'ar' && floorY === null && t - G.started < 15) ? 'block' : 'none';
  for (const id of ['flash', 'dmg']) { const el = $(id); const o = +el.style.opacity || 0; if (o > 0) el.style.opacity = Math.max(0, o - dt * (id === 'flash' ? 10 : 2.5)); }
  if (G.dead) $('respawn').textContent = 'Respawning in ' + Math.ceil(G.respawnAt - t) + ' sec';
}

// ---------------- Controls ----------------
function hold(el) {
  const on = (e) => { e.preventDefault(); G.trigger = true; }, off = () => { G.trigger = false; };
  el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off);
  el.addEventListener('pointercancel', off); el.addEventListener('pointerleave', off);
}
hold($('fire')); hold($('fire2'));
$('reload').onclick = reload;
$('ability').onclick = useAbility;
$('strike').onclick = airstrike;
$('wallBtn').onclick = placeWall;
$('prev').onclick = () => selectGun(G.gun - 1);
$('next').onclick = () => selectGun(G.gun + 1);
// AR me button dabane pe "select" event na chale
hud.addEventListener('beforexrselect', (e) => e.preventDefault());

function renderSettings() {
  $('bloodLabel').textContent = 'Blood colour: ' + BLOODS[S.blood][0];
  [...$('bloods').children].forEach((b, i) => b.classList.toggle('on', i === S.blood));
  $('vib').textContent = 'Vibration: ' + (S.vib ? 'ON' : 'OFF');
  $('night').textContent = 'Night mode (green flash): ' + (S.night ? 'ON' : 'OFF');
}
BLOODS.forEach(([name, c], i) => {
  const b = document.createElement('button'); b.textContent = name;
  b.style.background = '#' + c.toString(16).padStart(6, '0'); b.style.color = (i === 2 || i === 5) ? '#fff' : '#000';
  b.onclick = () => { S.blood = i; renderSettings(); }; $('bloods').append(b);
});
$('vib').onclick = () => { S.vib = !S.vib; renderSettings(); vibrate(200); };
$('night').onclick = () => { S.night = !S.night; renderSettings(); };
$('btnSettings').onclick = () => { G.trigger = false; $('settings').classList.toggle('hidden'); };
$('closeSettings').onclick = () => $('settings').classList.add('hidden');
renderSettings();

function renderClasses() {
  const box = $('classes'); box.innerHTML = '';
  CLASSES.forEach((c, i) => {
    const b = document.createElement('button'); b.className = 'cls' + (c === cls ? ' on' : '');
    const n = document.createElement('b'); n.textContent = c.id;
    const d = document.createElement('small'); d.textContent = c.hp + ' HP · ' + c.ability;
    b.append(n, d); b.onclick = () => { cls = c; localStorage.nr_class = i; renderClasses(); };
    box.append(b);
  });
  $('classDesc').textContent = cls.ability + ': ' + cls.desc;
}
function renderProfile() {
  const xp = +(localStorage.nr_xp || 0), lvl = Math.floor(Math.sqrt(xp / 50)) + 1;
  $('profile').textContent = `Level ${lvl} · ${xp} XP · Best score ${localStorage.nr_best || 0}`;
}
renderClasses(); renderProfile();

// ---------------- AR (WebXR) ----------------
let hitSource = null;
async function checkAR() {
  const ok = navigator.xr && await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
  if (!ok) {
    $('btnAR').disabled = true; $('btnAR').style.opacity = .4;
    $('arNote').textContent = 'AR is not supported here. Open this link in Chrome on an Android phone (needs Google Play Services for AR).';
  }
}
checkAR();
// Phone pe laptop-wala practice button nahi dikhana
const isPhone = matchMedia('(pointer: coarse)').matches;
if (isPhone) { $('btnPractice').classList.add('hidden'); if (navigator.xr) $('btnReadyPr').classList.add('hidden'); }

async function startAR(noteEl, mp = false) {
  initAudio();
  try {
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay', 'local-floor'], domOverlay: { root: hud },
    });
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(session);
    const viewer = await session.requestReferenceSpace('viewer');
    hitSource = await session.requestHitTestSource({ space: viewer, offsetRay: new XRRay(new DOMPoint(0, 0, 0), new DOMPoint(0, -1, -0.5)) });
    session.addEventListener('end', () => { hitSource = null; exitGame(); });
    startGame('ar', mp);
  } catch (e) {
    noteEl.textContent = 'Could not start AR: ' + e.message;
  }
}
$('btnAR').onclick = () => startAR($('arNote'));
$('btnPractice').onclick = () => startGame('practice');
$('btnExit').onclick = () => { const s = renderer.xr.getSession(); if (s) s.end(); else exitGame(); };

function startGame(m, mp = false) {
  MP.active = mp; for (const id of ['lobby', 'ready', 'results']) $(id).classList.add('hidden');
  initAudio(); gunModel.visible = true; gunGlowMat.color.set(gun().color);
  mode = m; floorY = null;
  for (const w of G.walls) scene.remove(w.m);
  Object.assign(G, { maxHp: cls.hp, hp: cls.hp, shield: 0, abilityReady: 0, abilityUntil: 0, dblUntil: 0, infUntil: 0, streak: 0, strikeReady: false, walls: [], wallsLeft: 2, dead: false, score: 0, kills: 0, wave: 1, killsThisWave: 0, reloadEnd: 0, trigger: false, started: now(), nextSpawn: now() + 3, nextPower: now() + 15 });
  $('start').classList.add('hidden'); hud.classList.remove('hidden'); hud.classList.add('playing');
  if (m === 'practice' && document.documentElement.requestFullscreen && matchMedia('(pointer: coarse)').matches)
    document.documentElement.requestFullscreen().then(() => screen.orientation?.lock?.('landscape')).catch(() => {}); $('dead').classList.add('hidden');
  if (m === 'practice') {
    scene.background = new THREE.Color(0x05060f);
    practiceWorld = new THREE.Group();
    const grid = new THREE.GridHelper(60, 60, 0x33f2ff, 0x1a2a55); grid.position.y = -1.5; practiceWorld.add(grid);
    const sg = new THREE.BufferGeometry(), sp = [];
    for (let i = 0; i < 800; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(40 + Math.random() * 20); if (v.y < -2) v.y *= -1; sp.push(v.x, v.y, v.z); }
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    practiceWorld.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x99ccff, size: .25, map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    scene.fog = new THREE.Fog(0x05060f, 8, 45); scene.add(practiceWorld);
    floorY = -1.5; camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0, 'YXZ');
  } else { scene.background = null; scene.fog = null; }
  if (mode === 'practice' && mp) camera.position.set((Math.random() - .5) * 6, 0, (Math.random() - .5) * 6);
  if (mp) { MP.endAt = now() + MP.duration; G.nextSpawn = Infinity; banner(MP.mode === 'team' ? 'TEAM BATTLE!' : 'FREE FOR ALL!'); } else banner('WAVE 1');
  $('timer').classList.toggle('hidden', !mp);
}
function exitGame() {
  for (const d of G.drones) scene.remove(d.g); for (const p of G.powerups) scene.remove(p.m); for (const w of G.walls) scene.remove(w.m); G.walls = [];
  camera.fov = 70; camera.updateProjectionMatrix(); renderProfile();
  G.drones = []; G.powerups = [];
  if (practiceWorld) { scene.remove(practiceWorld); practiceWorld = null; scene.fog = null; }
  gunModel.visible = false;
  if (MP.active) { MP.active = false; clearAvatars(); if (MP.net) showScreen(MP.ended ? 'results' : 'lobby'); }
  mode = null; hud.classList.add('hidden'); hud.classList.remove('playing'); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); if (!MP.net) $('start').classList.remove('hidden'); $('settings').classList.add('hidden');
}

// Practice mode: ungli/mouse se ghumao
let drag = null;
renderer.domElement.addEventListener('pointerdown', (e) => { if (mode === 'practice') drag = { x: e.clientX, y: e.clientY }; });
addEventListener('pointerup', () => drag = null);
addEventListener('pointermove', (e) => {
  if (!drag || mode !== 'practice') return;
  camera.rotation.order = 'YXZ';
  camera.rotation.y -= (e.clientX - drag.x) * 0.005;
  camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x - (e.clientY - drag.y) * 0.005, -1.2, 1.2);
  drag = { x: e.clientX, y: e.clientY };
});
addEventListener('keydown', (e) => { if (e.code === 'Space') G.trigger = true; if (e.code === 'KeyR') reload(); });
addEventListener('keyup', (e) => { if (e.code === 'Space') G.trigger = false; });

// ---------------- Multiplayer ----------------
const MP = { net: null, active: false, mode: 'ffa', duration: 300, endAt: 0, players: new Map(), lastHitBy: null, ended: false, lastSend: 0 };
const r2 = (x) => Math.round(x * 100) / 100;
const TEAMC = { red: 0xff3344, blue: 0x3388ff, none: 0xffaa33 };
const myName = () => (localStorage.nr_name || 'Raider');
function showScreen(id) { for (const s of ['start', 'lobby', 'ready', 'results']) $(s).classList.toggle('hidden', s !== id); }
function me() { return MP.players.get(MP.net.id); }
function isEnemy(id) { const p = MP.players.get(id), m = me(); return MP.mode !== 'team' || !p || !m || p.team !== m.team; }

function nameTag(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.font = 'bold 34px sans-serif'; x.textAlign = 'center'; x.fillStyle = '#' + color.toString(16).padStart(6, '0');
  x.shadowColor = '#000'; x.shadowBlur = 6; x.fillText(text.slice(0, 16), 128, 44);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  sp.scale.set(.8, .2, 1); return sp;
}
function makeAvatar(p) {
  const color = TEAMC[MP.mode === 'team' ? p.team : 'none'];
  const g = new THREE.Group();
  const head = new THREE.Mesh(new THREE.SphereGeometry(.13, 16, 12), new THREE.MeshBasicMaterial({ color }));
  const body = new THREE.Mesh(new THREE.CylinderGeometry(.18, .14, .9, 14), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .45 }));
  body.position.y = -.65;
  const hitbox = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, 1.6, 8), new THREE.MeshBasicMaterial({ visible: false }));
  hitbox.position.y = -.6; hitbox.userData.player = p.id;
  const tag = nameTag(p.name, color); tag.position.y = .38;
  const hpBg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x000000, depthTest: false, transparent: true, opacity: .6 })); hpBg.scale.set(.5, .05, 1); hpBg.position.y = .25;
  const hp = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x33ff66, depthTest: false })); hp.scale.set(.5, .05, 1); hp.position.y = .25;
  g.add(head, body, hitbox, tag, hpBg, hp, glow(color, .9, .7));
  scene.add(g); p.avatar = { g, hitbox, hp, target: new THREE.Vector3() };
}
function clearAvatars() { for (const p of MP.players.values()) if (p.avatar) { scene.remove(p.avatar.g); p.avatar = null; } }
function enemyHitboxes() {
  const out = [];
  for (const p of MP.players.values()) if (p.avatar && p.id !== MP.net.id && !p.dead && isEnemy(p.id)) out.push(p.avatar.hitbox);
  return out;
}
function hitPlayer(id, g, point) {
  let dmg = g.damage; const t = now();
  if (t < G.dblUntil) dmg *= 2; if (cls.id === 'Sniper' && t < G.abilityUntil) dmg *= 2;
  splash(point, bloodColor(), 14, .04); hitMarker(false); sfx.hit();
  MP.net.sendTo(id, { t: 'hit', dmg: Math.round(dmg) });
}
function onKill(m) {
  const k = MP.players.get(m.killer), v = MP.players.get(m.victim);
  if (v) { v.deaths = (v.deaths || 0) + 1; }
  if (k && m.killer !== m.victim) { k.kills = (k.kills || 0) + 1; k.score = (k.score || 0) + 100; }
  if (m.killer === MP.net.id) { G.kills++; G.score += 100; hitMarker(true); sfx.kill(); addXP(30); }
  killFeed(`${k ? k.name : '?'}  ⟶  ${v ? v.name : '?'}`);
  return m;
}
const feed = [];
function killFeed(text) { feed.unshift(text); feed.length = Math.min(feed.length, 4); $('killfeed').innerHTML = ''; for (const f of feed) { const d = document.createElement('div'); d.textContent = f; $('killfeed').append(d); } }

function handleMsg(m) {
  switch (m.t) {
    case 'hello': if (MP.net.isHost) { MP.players.set(m.from, { id: m.from, name: m.name, team: m.team, cls: m.cls, kills: 0, deaths: 0, score: 0 }); broadcastLobby(); } break;
    case 'lobby':
      MP.mode = m.mode; MP.players = new Map(m.players.map(p => [p.id, { ...p, avatar: null }])); renderLobby(); break;
    case 'team': if (MP.net.isHost) { const p = MP.players.get(m.from); if (p) { p.team = m.team; broadcastLobby(); } } break;
    case 'start':
      MP.mode = m.mode; MP.duration = m.dur; MP.ended = false;
      for (const p of MP.players.values()) { p.kills = 0; p.deaths = 0; p.score = 0; p.dead = false; }
      showScreen('ready'); sfx.wave(); break;
    case 'state': {
      const p = MP.players.get(m.from); if (!p || !MP.active) break;
      if (!p.avatar) makeAvatar(p);
      p.avatar.target.fromArray(m.p); p.hpv = m.hp; p.dead = m.d;
      p.avatar.g.visible = !m.d && !m.g; p.avatar.hp.scale.x = .5 * Math.max(0, m.hp) / m.mh; break;
    }
    case 'shot': { const sp = MP.players.get(m.from); if (sp) sp.pingUntil = now() + 1; }
      if (MP.active) beam(new THREE.Vector3().fromArray(m.a), new THREE.Vector3().fromArray(m.b), m.c, .012, .07); break;
    case 'hit':
      if (!MP.active) break;
      if (MP.mode === 'team') { const a = MP.players.get(m.from); if (a && me() && a.team === me().team) break; }
      takeDamage(m.dmg, m.from); break;
    case 'kill': onKill(m); break;
    case 'bye': MP.players.delete(m.from); renderLobby(); break;
  }
}
function broadcastLobby() {
  const msg = { t: 'lobby', mode: MP.mode, players: [...MP.players.values()].map(({ avatar, ...p }) => p) };
  MP.net.send(msg); renderLobby();
}
function renderLobby() {
  $('lCode').textContent = MP.net.code;
  const link = location.origin + location.pathname + '?room=' + MP.net.code;
  $('lLink').textContent = link;
  const list = $('lPlayers'); list.innerHTML = '';
  for (const p of MP.players.values()) {
    const r = document.createElement('div'); r.className = 'prow ' + (MP.mode === 'team' ? p.team : '');
    const a = document.createElement('span'); a.textContent = p.name + (p.id === MP.net.id ? ' (you)' : '') + (p.id.startsWith('neonraid') ? ' ★' : '');
    const b = document.createElement('span'); b.textContent = p.cls || ''; r.append(a, b); list.append(r);
  }
  $('mFFA').classList.toggle('on', MP.mode === 'ffa'); $('mTeam').classList.toggle('on', MP.mode === 'team');
  const m = me(); $('tRed').classList.toggle('on', m?.team === 'red'); $('tBlue').classList.toggle('on', m?.team === 'blue');
  $('tRed').parentElement.classList.toggle('hidden', MP.mode !== 'team');
  $('btnStart').classList.toggle('hidden', !MP.net.isHost);
  $('mFFA').disabled = $('mTeam').disabled = !MP.net.isHost;
}
function validName() {
  const n = $('pname').value.trim();
  if (n.length < 8 || n.length > 20) { toast('Player name must be 8 to 20 characters (now ' + n.length + ').'); $('pname').classList.add('err'); $('pname').focus(); return null; }
  $('pname').classList.remove('err');
  localStorage.nr_name = n; return n;
}
function setupNet() {
  const net = new Net(); MP.net = net; MP.players = new Map();
  net.on.msg = handleMsg;
  net.on.leave = (id) => { if (net.isHost) { MP.players.delete(id); broadcastLobby(); } else if (!net.conns.size) { $('mpNote').textContent = 'Lost connection to the host.'; leaveRoom(); } };
  net.on.connect = () => { if (!net.isHost) net.send({ t: 'hello', name: myName(), team: 'red', cls: cls.id }); };
  return net;
}
function leaveRoom() {
  if (MP.net) { MP.net.send({ t: 'bye' }); setTimeout(() => { MP.net?.close(); MP.net = null; }, 200); }
  clearAvatars(); MP.players = new Map(); showScreen('start'); history.replaceState(null, '', location.pathname);
}
$('btnCreate').onclick = async () => {
  if (!validName()) return; initAudio();
  $('mpNote').textContent = 'Creating room...';
  try {
    const net = setupNet(); await net.create();
    MP.players.set(net.id, { id: net.id, name: myName(), team: 'red', cls: cls.id, kills: 0, deaths: 0, score: 0 });
    MP.mode = 'ffa'; $('mpNote').textContent = ''; showScreen('lobby'); broadcastLobby();
  } catch (e) { toast('Error: ' + e.message); $('mpNote').textContent = 'Error: ' + e.message; MP.net = null; }
};
$('btnJoin').onclick = async () => {
  if (!validName()) return; initAudio();
  const code = $('joinCode').value.trim().toUpperCase();
  if (code.length !== 6) { toast('Enter the 6-letter room code.'); return; }
  if (typeof Peer === 'undefined') { toast('Network files did not load. Check internet and refresh.'); return; }
  $('mpNote').textContent = 'Joining room...';
  try { const net = setupNet(); await net.join(code); $('mpNote').textContent = ''; showScreen('lobby'); renderLobby(); }
  catch (e) { toast(e.message); $('mpNote').textContent = e.message; MP.net?.close(); MP.net = null; }
};
$('btnShare').onclick = () => {
  const link = location.origin + location.pathname + '?room=' + MP.net.code;
  const text = `Play Neon Raid AR with me! Room code: ${MP.net.code}\n${link}`;
  if (navigator.share) navigator.share({ title: 'Neon Raid', text }).catch(() => {});
  else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
};
$('mFFA').onclick = () => { MP.mode = 'ffa'; broadcastLobby(); };
$('mTeam').onclick = () => {
  MP.mode = 'team'; let i = 0; for (const p of MP.players.values()) p.team = i++ % 2 ? 'blue' : 'red'; broadcastLobby();
};
function pickTeam(team) { const m = me(); if (!m) return; m.team = team; if (MP.net.isHost) broadcastLobby(); else { MP.net.send({ t: 'team', team }); renderLobby(); } }
$('tRed').onclick = () => pickTeam('red'); $('tBlue').onclick = () => pickTeam('blue');
$('btnStart').onclick = () => {
  if (MP.players.size < 2) { $('lLink').textContent = 'You need at least 2 players. Send an invite!'; return; }
  const msg = { t: 'start', mode: MP.mode, dur: 300 }; MP.net.send(msg); handleMsg({ ...msg, from: MP.net.id });
};
$('btnLeave').onclick = leaveRoom;
$('btnReadyAR').onclick = () => startAR($('btnReadyAR'), true);
$('btnReadyPr').onclick = () => { showScreen(null); startGame('practice', true); };
$('btnBackLobby').onclick = () => { MP.ended = false; showScreen('lobby'); renderLobby(); };
if (!navigator.xr) $('btnReadyAR').classList.add('hidden');

function updateMP(dt) {
  const t = now();
  if (t - MP.lastSend > .1) {
    MP.lastSend = t;
    const ghost = cls.id === 'Scout' && t < G.abilityUntil;
    MP.net.send({ t: 'state', p: camPos.toArray().map(r2), hp: G.hp, mh: G.maxHp, d: G.dead, g: ghost });
  }
  for (const p of MP.players.values()) if (p.avatar) { p.avatar.g.position.lerp(p.avatar.target, Math.min(1, dt * 12)); }
  const left = Math.max(0, MP.endAt - t);
  $('timer').textContent = Math.floor(left / 60) + ':' + String(Math.floor(left % 60)).padStart(2, '0');
  if (left <= 0 && !MP.ended) endMatch();
}
function endMatch() {
  MP.ended = true;
  const rows = [...MP.players.values()].sort((a, b) => (b.kills || 0) - (a.kills || 0));
  let title = 'MATCH OVER';
  if (MP.mode === 'team') {
    const sum = (tm) => rows.filter(p => p.team === tm).reduce((s, p) => s + (p.kills || 0), 0);
    const r = sum('red'), b = sum('blue'); title = r === b ? `DRAW ${r} - ${b}` : (r > b ? 'RED' : 'BLUE') + ` TEAM WINS  ${Math.max(r, b)} - ${Math.min(r, b)}`;
  } else if (rows[0]) title = rows[0].name + ' WINS!';
  $('rTitle').textContent = title;
  const tb = $('rTable'); tb.innerHTML = '';
  rows.forEach((p, i) => {
    const r = document.createElement('div'); r.className = 'prow ' + (MP.mode === 'team' ? p.team : '');
    const a = document.createElement('span'); a.textContent = `${i + 1}. ${p.name}`;
    const b = document.createElement('span'); b.textContent = `${p.kills || 0} kills / ${p.deaths || 0} deaths`;
    r.append(a, b); tb.append(r);
  });
  addXP(50);
  const s = renderer.xr.getSession(); if (s) s.end(); else exitGame();
}

// Laptop pe chalne ke liye WASD
const keys = {};
addEventListener('keydown', (e) => keys[e.code] = true); addEventListener('keyup', (e) => keys[e.code] = false);
function moveKeys(dt) {
  const f = new THREE.Vector3(camDir.x, 0, camDir.z).normalize(), r = new THREE.Vector3(-f.z, 0, f.x), v = new THREE.Vector3();
  if (keys.KeyW) v.add(f); if (keys.KeyS) v.sub(f); if (keys.KeyD) v.add(r); if (keys.KeyA) v.sub(r);
  if (v.lengthSq()) camera.position.addScaledVector(v.normalize(), dt * 2.5);
}

// Invite link se aaye to code pehle se bhara ho
const roomParam = new URLSearchParams(location.search).get('room');
if (roomParam) { $('joinCode').value = roomParam.toUpperCase(); $('mpNote').textContent = 'You got an invite! Enter your name and press JOIN.'; setTimeout(() => $('pname').scrollIntoView({ block: 'center' }), 300); }
$('pname').value = localStorage.nr_name || '';

// ---------------- Loop ----------------
let last = now();
renderer.setAnimationLoop((time, frame) => {
  const t = now(), dt = Math.min(.05, t - last); last = t;
  if (mode) {
    updateCamPose();
    if (frame && hitSource) {
      const res = frame.getHitTestResults(hitSource);
      if (res.length) {
        const pose = res[0].getPose(renderer.xr.getReferenceSpace());
        const y = pose.transform.position.y;
        if (y < camPos.y - 0.5) floorY = floorY === null ? y : Math.min(floorY, y); // sabse neeche wali surface = floor
      }
    }
    if (G.dead && t >= G.respawnAt) { G.dead = false; G.hp = G.maxHp; G.shield = 0; $('dead').classList.add('hidden'); if (navigator.vibrate) navigator.vibrate(0); }
    if (G.reloadEnd && t >= G.reloadEnd) { G.reloadEnd = 0; G.ammo[G.gun] = gun().magazine; }
    if (G.trigger) tryFire();
    recoil = Math.max(0, recoil - dt * 12);
    gunModel.position.set(.16, -.13 + (G.reloadEnd ? -.06 : 0), -.38 + recoil * .03); gunModel.rotation.x = recoil * .25;
    muzzleGlow.material.opacity = recoil;
    if (MP.active) updateMP(dt);
    if (mode === 'practice') moveKeys(dt);
    updateDrones(dt); updatePowerups(dt); updateFx(dt); updateHud(dt);
  }
  renderer.render(scene, camera);
});
if (location.hash === '#practice') startGame('practice');
