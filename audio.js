// Saari awaazein code se banti hain (koi file download nahi)
let ctx = null, master = null;
export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
}
function noiseBuf(sec) {
  const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
function tone({ type = 'square', f1, f2, dur, vol = 0.3, delay = 0 }) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function noise({ dur, vol = 0.3, freq = 1200, q = 1, delay = 0 }) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf(dur); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(master); s.start(t);
}
export const sfx = {
  shoot(type) {
    switch (type) {
      case 'Pistol': tone({ f1: 1400, f2: 300, dur: .09, vol: .18 }); break;
      case 'SMG': tone({ f1: 1800, f2: 500, dur: .05, vol: .12 }); break;
      case 'Rifle': tone({ type: 'sawtooth', f1: 1100, f2: 180, dur: .1, vol: .16 }); noise({ dur: .05, vol: .1, freq: 3000 }); break;
      case 'Shotgun': noise({ dur: .25, vol: .45, freq: 600, q: .7 }); tone({ type: 'sawtooth', f1: 300, f2: 60, dur: .2, vol: .2 }); break;
      case 'Sniper': tone({ type: 'sawtooth', f1: 2600, f2: 90, dur: .35, vol: .25 }); noise({ dur: .3, vol: .25, freq: 900 }); break;
      case 'Heavy': tone({ type: 'square', f1: 500, f2: 120, dur: .05, vol: .12 }); noise({ dur: .04, vol: .1, freq: 1500 }); break;
      case 'Launcher': tone({ type: 'sine', f1: 200, f2: 600, dur: .25, vol: .25 }); break;
      case 'Laser': tone({ type: 'sine', f1: 2200, f2: 2000, dur: .04, vol: .06 }); break;
      default: tone({ type: 'triangle', f1: 900, f2: 1800, dur: .15, vol: .2 });
    }
  },
  hit() { tone({ type: 'square', f1: 2400, f2: 1800, dur: .04, vol: .1 }); },
  kill() { tone({ type: 'square', f1: 600, f2: 1200, dur: .08, vol: .15 }); tone({ type: 'square', f1: 900, f2: 1800, dur: .1, vol: .15, delay: .08 }); noise({ dur: .3, vol: .3, freq: 500 }); },
  boom() { noise({ dur: .7, vol: .6, freq: 250, q: .5 }); tone({ type: 'sine', f1: 120, f2: 30, dur: .6, vol: .5 }); },
  hurt() { tone({ type: 'sawtooth', f1: 220, f2: 80, dur: .2, vol: .3 }); },
  death() { tone({ type: 'sawtooth', f1: 400, f2: 40, dur: 1.2, vol: .35 }); },
  reload() { tone({ type: 'square', f1: 300, f2: 250, dur: .06, vol: .1 }); tone({ type: 'square', f1: 500, f2: 450, dur: .06, vol: .1, delay: .15 }); },
  power() { [523, 659, 784, 1046].forEach((f, i) => tone({ type: 'triangle', f1: f, f2: f, dur: .12, vol: .18, delay: i * .07 })); },
  enemyShot() { tone({ type: 'sawtooth', f1: 700, f2: 200, dur: .15, vol: .08 }); },
  wave() { [392, 523, 659].forEach((f, i) => tone({ type: 'square', f1: f, f2: f, dur: .15, vol: .15, delay: i * .12 })); },
  boss() { tone({ type: 'sawtooth', f1: 80, f2: 60, dur: 1.5, vol: .4 }); tone({ type: 'sawtooth', f1: 120, f2: 90, dur: 1.5, vol: .3 }); },
};
