// 54 guns, sab unlocked
const BASES = [
  { type: 'Pistol', names: ['Spark','Flicker','Viper-9','Glint','Pocket Nova','Stinger','Ember','Quickdraw'], dmg: 14, rate: 4, range: 20, mag: 12, reload: 1.0, spread: 1.2, pellets: 1, color: 0x4de6ff },
  { type: 'SMG', names: ['Buzzsaw','Hornet','Rattler','Swarm','Jitter','Whiplash','Static','Frenzy'], dmg: 8, rate: 11, range: 15, mag: 35, reload: 1.4, spread: 3.0, pellets: 1, color: 0xffd933 },
  { type: 'Rifle', names: ['Pulse-R','Ranger','Vanguard','Striker','Halo','Comet','Sentinel','Raptor'], dmg: 16, rate: 7, range: 30, mag: 30, reload: 1.6, spread: 1.5, pellets: 1, color: 0x33ff80 },
  { type: 'Shotgun', names: ['Thunderclap','Scatter','Breaker','Roar','Doorman','Avalanche'], dmg: 9, rate: 1.3, range: 10, mag: 6, reload: 2.0, spread: 9, pellets: 8, color: 0xff731a },
  { type: 'Sniper', names: ['Longshot','Hawkeye','Needle','Farsight','Silent Moon','Zenith'], dmg: 80, rate: 0.8, range: 60, mag: 5, reload: 2.4, spread: 0.1, pellets: 1, color: 0x9966ff },
  { type: 'Heavy', names: ['Inferno','Grinder','Bulldozer','Earthquake','Juggernaut'], dmg: 9, rate: 15, range: 20, mag: 100, reload: 3.5, spread: 4.0, pellets: 1, color: 0xff4040 },
  { type: 'Launcher', names: ['Boomstick','Nova','Meteor','Firecracker','Supernova'], dmg: 60, rate: 0.7, range: 25, mag: 3, reload: 2.8, spread: 1.0, pellets: 1, special: 'explode', radius: 1.5, color: 0xff9900 },
  { type: 'Laser', names: ['Sunray','Prism','Solar Lance','Aurora'], dmg: 4, rate: 25, range: 25, mag: 120, reload: 2.2, spread: 0.2, pellets: 1, color: 0xff4de6 },
];
const lerp = (a, b, t) => a + (b - a) * t;

export const GUNS = [];
for (const b of BASES) {
  b.names.forEach((name, i) => {
    const t = b.names.length > 1 ? i / (b.names.length - 1) : 0;
    GUNS.push({
      name, type: b.type,
      damage: Math.round(b.dmg * lerp(0.85, 1.35, t)),
      fireRate: b.rate * lerp(1.15, 0.85, t),
      range: b.range * lerp(0.9, 1.25, (i * 37 % 10) / 9),
      magazine: Math.max(1, Math.round(b.mag * lerp(0.9, 1.2, (i * 53 % 10) / 9))),
      reloadTime: b.reload * lerp(0.9, 1.15, t),
      spread: b.spread, pellets: b.pellets,
      special: b.special || null, radius: (b.radius || 0) * lerp(1, 1.4, t),
      color: b.color,
    });
  });
}
GUNS.push({ name: 'Freeze Ray', type: 'Special', damage: 6, fireRate: 8, range: 18, magazine: 40, reloadTime: 2, spread: 1, pellets: 1, special: 'freeze', color: 0x99f2ff });
GUNS.push({ name: 'Bouncer', type: 'Special', damage: 18, fireRate: 3, range: 20, magazine: 12, reloadTime: 1.8, spread: 1, pellets: 1, special: 'chain', radius: 3, color: 0x66ff66 });
GUNS.push({ name: 'Chain Zap', type: 'Special', damage: 14, fireRate: 4, range: 18, magazine: 15, reloadTime: 2, spread: 0.5, pellets: 1, special: 'chain', radius: 4, color: 0x80b3ff });
GUNS.push({ name: 'Black Hole', type: 'Special', damage: 90, fireRate: 0.4, range: 20, magazine: 2, reloadTime: 3.5, spread: 0.5, pellets: 1, special: 'explode', radius: 2.8, color: 0x8c33ff });
