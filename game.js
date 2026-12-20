import * as THREE from 'three';
import { GUNS } from './guns.js';
import { initAudio, sfx } from './audio.js';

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
const G = {
  hp: 100, maxHp: 100, dead: false, respawnAt: 0,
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
    if (t >= d.nextShot && !G.dead) {
      d.nextShot = t + (2.5 + Math.random() * 2) / slow;
      const hit = Math.random() < d.hit;
      const aim = camPos.clone().add(hit ? new THREE.Vector3(0, -.15, 0) : new THREE.Vector3().randomDirection().multiplyScalar(.7));
      beam(d.g.position.clone(), aim, 0xff2626, .02, .12); sfx.enemyShot();
      if (hit) takeDamage(d.dmg);
    }
  }
  // spawn
  if (t > G.nextSpawn && G.drones.length < Math.min(2 + G.wave, 8) && (mode === 'practice' || floorY !== null || t - G.started > 10)) {
    G.nextSpawn = t + 2.5; makeDrone(pickSpawn(false), false);
  }
}
function damageDrone(d, amount, point) {
  if (d.hp <= 0) return;
  d.hp -= amount; d.flashUntil = now() + .06; splash(point, bloodColor(), 12, .035); hitMarker(false); sfx.hit();
  if (d.hp <= 0) {
    splash(d.g.position, bloodColor(), d.boss ? 120 : 45, d.boss ? .1 : .06); ring(d.g.position.clone(), d.color, d.boss ? 3 : 1.2); hitMarker(true); sfx.kill();
    scene.remove(d.g); G.drones = G.drones.filter(x => x !== d);
    G.kills++; G.score += d.boss ? 1000 : 100; G.killsThisWave++;
    if (G.killsThisWave >= 4 + G.wave * 2) {
      G.killsThisWave = 0; G.wave++; banner('WAVE ' + G.wave); sfx.wave();
      if (G.wave % 5 === 0) { banner('BOSS AA GAYA!'); makeDrone(pickSpawn(true), true); }
    }
  }
}

// ---------------- Player ----------------
function takeDamage(n) {
  if (G.dead) return;
  G.hp = Math.max(0, G.hp - n);
  if (G.hp <= 0) { G.dead = true; G.respawnAt = now() + 5; G.trigger = false; vibrate(5000); sfx.death(); $('dead').classList.remove('hidden'); return; }
  vibrate(300); sfx.hurt(); $('dmg').style.opacity = .8;
}

// ---------------- Shooting ----------------
const ray = new THREE.Raycaster();
function tryFire() {
  const t = now(), g = gun();
  if (G.dead || G.reloadEnd || t < G.nextShot) return;
  if (G.ammo[G.gun] <= 0) { reload(); return; }
  G.nextShot = t + 1 / g.fireRate; G.ammo[G.gun]--;
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQuat), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camQuat);
  const muzzle = camPos.clone().addScaledVector(right, .06).addScaledVector(up, -.08).addScaledVector(camDir, .15);
  const targets = G.drones.map(d => d.g);
  for (let p = 0; p < g.pellets; p++) {
    const dir = camDir.clone().applyAxisAngle(up, THREE.MathUtils.degToRad((Math.random() * 2 - 1) * g.spread))
      .applyAxisAngle(right, THREE.MathUtils.degToRad((Math.random() * 2 - 1) * g.spread)).normalize();
    ray.set(camPos, dir); ray.far = g.range;
    const hit = ray.intersectObjects(targets, true)[0];
    let end = camPos.clone().addScaledVector(dir, g.range), drone = null;
    if (hit) { end = hit.point; let o = hit.object; while (o && !o.userData.drone) o = o.parent; drone = o?.userData.drone; }
    if (hit || g.special === 'explode') applyHit(g, drone, end);
    beam(muzzle, end, g.color, g.type === 'Sniper' ? .025 : .012, g.type === 'Laser' ? .04 : .06);
  }
  if (S.night) $('flash').style.opacity = .55;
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
function reload() { const g = gun(); if (!G.reloadEnd && G.ammo[G.gun] < g.magazine) { G.reloadEnd = now() + g.reloadTime; sfx.reload(); } }
function selectGun(i) { G.gun = (i + GUNS.length) % GUNS.length; G.reloadEnd = 0; localStorage.nr_gun = G.gun; gunGlowMat.color.set(gun().color); sfx.reload(); }

// ---------------- Power-ups ----------------
function spawnPower() {
  const kinds = [['+50 HP', 0x33ff4d], ['AMMO FULL', 0xffd91a], ['+30 SHIELD', 0xff33ff]];
  const k = Math.floor(Math.random() * 3);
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
        if (p.k === 0) G.hp = Math.min(G.maxHp, G.hp + 50); else if (p.k === 1) { G.ammo[G.gun] = gun().magazine; G.reloadEnd = 0; } else G.hp = Math.min(G.maxHp, G.hp + 30);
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
  $('hpFill').style.width = G.hp + '%';
  $('hpFill').style.background = G.hp > 50 ? '#33ff66' : G.hp > 25 ? '#ffcc33' : '#ff3344';
  $('hpText').textContent = G.hp + ' HP';
  $('score').textContent = 'SCORE ' + G.score;
  $('wave').textContent = 'WAVE ' + G.wave + '  KILLS ' + G.kills;
  $('gunName').textContent = `${G.gun + 1}/${GUNS.length}  ${g.type} - ${g.name}`;
  $('ammo').textContent = G.reloadEnd ? 'RELOADING ' + Math.round(100 * (1 - (G.reloadEnd - t) / g.reloadTime)) + '%' : `${G.ammo[G.gun]} / ${g.magazine}`;
  $('banner').style.display = t < G.bannerUntil ? 'block' : 'none';
  $('hint').style.display = (mode === 'ar' && floorY === null && t - G.started < 15) ? 'block' : 'none';
  for (const id of ['flash', 'dmg']) { const el = $(id); const o = +el.style.opacity || 0; if (o > 0) el.style.opacity = Math.max(0, o - dt * (id === 'flash' ? 10 : 2.5)); }
  if (G.dead) $('respawn').textContent = 'Respawn ' + Math.ceil(G.respawnAt - t) + ' sec me';
}

// ---------------- Controls ----------------
function hold(el) {
  const on = (e) => { e.preventDefault(); G.trigger = true; }, off = () => { G.trigger = false; };
  el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off);
  el.addEventListener('pointercancel', off); el.addEventListener('pointerleave', off);
}
hold($('fire')); hold($('fire2'));
$('reload').onclick = reload;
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

// ---------------- AR (WebXR) ----------------
let hitSource = null;
async function checkAR() {
  const ok = navigator.xr && await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
  if (!ok) {
    $('btnAR').disabled = true; $('btnAR').style.opacity = .4;
    $('arNote').textContent = 'Is device/browser pe AR nahi chalta. Android phone pe Chrome me kholo (Google Play Services for AR chahiye). Abhi practice mode chala sakte ho.';
  }
}
checkAR();

$('btnAR').onclick = async () => {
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
    startGame('ar');
  } catch (e) {
    $('arNote').textContent = 'AR start nahi hua: ' + e.message;
  }
};
$('btnPractice').onclick = () => startGame('practice');
$('btnExit').onclick = () => { const s = renderer.xr.getSession(); if (s) s.end(); else exitGame(); };

function startGame(m) {
  initAudio(); gunModel.visible = true; gunGlowMat.color.set(gun().color);
  mode = m; floorY = null;
  Object.assign(G, { hp: 100, dead: false, score: 0, kills: 0, wave: 1, killsThisWave: 0, reloadEnd: 0, trigger: false, started: now(), nextSpawn: now() + 3, nextPower: now() + 15 });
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
  banner('WAVE 1');
}
function exitGame() {
  for (const d of G.drones) scene.remove(d.g); for (const p of G.powerups) scene.remove(p.m);
  G.drones = []; G.powerups = [];
  if (practiceWorld) { scene.remove(practiceWorld); practiceWorld = null; scene.fog = null; }
  gunModel.visible = false;
  mode = null; hud.classList.add('hidden'); hud.classList.remove('playing'); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); $('start').classList.remove('hidden'); $('settings').classList.add('hidden');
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
    if (G.dead && t >= G.respawnAt) { G.dead = false; G.hp = G.maxHp; $('dead').classList.add('hidden'); if (navigator.vibrate) navigator.vibrate(0); }
    if (G.reloadEnd && t >= G.reloadEnd) { G.reloadEnd = 0; G.ammo[G.gun] = gun().magazine; }
    if (G.trigger) tryFire();
    recoil = Math.max(0, recoil - dt * 12);
    gunModel.position.set(.16, -.13 + (G.reloadEnd ? -.06 : 0), -.38 + recoil * .03); gunModel.rotation.x = recoil * .25;
    muzzleGlow.material.opacity = recoil;
    updateDrones(dt); updatePowerups(dt); updateFx(dt); updateHud(dt);
  }
  renderer.render(scene, camera);
});
if (location.hash === '#practice') startGame('practice');
