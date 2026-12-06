(() => {
'use strict';

/* ───────────────────────── Edit me ───────────────────────── */
const CONFIG = {
  title: 'Leap of Love',
  couple: 'Jenny & Caleb',
  // Face photos: drop square images at these paths. A PNG with a transparent
  // background (head cut out) is drawn as-is; anything else is cropped to a circle.
  // If a file is missing, a cartoon placeholder face is drawn instead.
  players: {
    // chin: fraction of the image height where the chin is (1 = the image ends at the chin).
    jenny: { name: 'Jenny', role: 'bride', face: 'assets/jenny.png', chin: 0.742 },
    caleb: { name: 'Caleb', role: 'groom', face: 'assets/caleb.png' },
  },
  // Shared leaderboard: the Firebase Realtime Database URL
  // (e.g. 'https://your-project-default-rtdb.firebaseio.com'). Leave '' to turn it off.
  leaderboard: { url: 'https://leap-of-love-2f1f30-default-rtdb.asia-southeast1.firebasedatabase.app' },
  // [score, banner text] — shown once as the player climbs past each score.
  milestones: [
    [100, 'Save the date!'],
    [250, 'Something borrowed…'],
    [450, 'Something blue…'],
    [700, 'Here comes the bride!'],
    [1000, 'I do!'],
    [1300, 'Just married!'],
    [1600, 'Happily ever after'],
    [1900, 'Honeymoon unlocked!'],
    [2200, 'Level up: year one'],
    [2500, 'New Game+'],
    [2800, 'Combo ×10 years!'],
    [3100, 'Silver anniversary!'],
    [3400, 'Golden anniversary!'],
    [3700, 'World record pace?!'],
    [4000, 'Diamond anniversary!'],
    [4300, 'The cake is a lie'],
    [4650, 'Legendary spouse'],
    [5000, 'Okay, go dance now'],
  ],
  // [minimum score, game-over message] — the last matching line wins.
  endings: [
    [0, 'Cold feet!'],
    [50, 'Tripped down the aisle'],
    [150, 'Only here for the cake'],
    [300, 'Blaming the open bar?'],
    [450, 'Plus-one energy'],
    [600, 'Dance floor legend'],
    [900, 'Happily ever after!'],
    [1200, 'GG, well played'],
    [1500, 'Carried the whole wedding'],
    [1900, 'Certified tryhard'],
    [2300, 'Touch grass. Or cake.'],
    [2700, 'Speedran the marriage'],
    [3100, 'Go talk to your table!'],
    [3500, 'Did you even eat dinner?'],
    [4000, 'Final boss of the reception'],
    [4500, 'The DJ is asking for you'],
    [5000, 'You win. Put the phone down.'],
  ],
};
/* ─────────────────────────────────────────────────────────── */

const W = 400;                 // world width in game units; height follows the screen
const GRAVITY = 1800, JUMP_V = 820, SPRING_V = 1400, ROCKET_V = 1050, ROCKET_TIME = 2.2;
const MOVE = 430, MAX_FALL = 1300, FOOT = 15, STEP = 1 / 120, RING_PTS = 20;
const DEMO = new URLSearchParams(location.search).has('demo');

const $ = (id) => document.getElementById(id);
const stage = $('stage'), canvas = $('c'), ctx = canvas.getContext('2d');
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

let H = 700, scale = 1, dpr = 1;
let state = 'menu';            // menu | playing | dying | over
let who = store.get('leap-who', 'jenny');
if (!CONFIG.players[who]) who = Object.keys(CONFIG.players)[0];
let best = +store.get('leap-best', 0) || 0;
let muted = store.get('leap-muted', '0') === '1';
let player, platforms, items, hazards, particles;
let camY, genY, lastSolidY, afterVanish, height, rings, rocketT, msIdx, time = 0, score = 0;

/* ───────────────────────── Faces ───────────────────────── */
const faces = {};
for (const [id, cfg] of Object.entries(CONFIG.players)) {
  const img = new Image();
  img.onload = () => { faces[id] = { img, cutout: hasTransparency(img) }; };
  img.onerror = () => {};
  img.src = cfg.face;
}
function hasTransparency(img) {
  try {
    const c = document.createElement('canvas'); c.width = c.height = 16;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data;
    return d[3] < 20 && d[15 * 4 + 3] < 20;   // both top corners see-through
  } catch { return false; }
}

/* ───────────────────────── Sound ───────────────────────── */
let actx = null;
function initAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC) actx = new AC();
}
function beep(f0, f1, dur, type = 'sine', vol = 0.12, delay = 0) {
  if (!actx || muted) return;
  const t = actx.currentTime + delay, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  jump: () => beep(430, 740, 0.12, 'sine', 0.1),
  spring: () => beep(480, 1400, 0.32, 'triangle', 0.14),
  ring: () => { beep(1320, 0, 0.12, 'sine', 0.1); beep(1760, 0, 0.28, 'sine', 0.1, 0.08); },
  crack: () => beep(220, 70, 0.16, 'square', 0.05),
  pop: () => { beep(160, 900, 0.1, 'square', 0.08); beep(900, 1500, 0.5, 'sawtooth', 0.04, 0.08); },
  stomp: () => beep(300, 900, 0.15, 'triangle', 0.12),
  hit: () => beep(400, 90, 0.4, 'sawtooth', 0.08),
  over: () => { beep(520, 0, 0.18, 'sine', 0.1); beep(390, 0, 0.18, 'sine', 0.1, 0.16); beep(260, 0, 0.4, 'sine', 0.1, 0.32); },
  cheer: () => [523, 659, 784, 1047].forEach((f, i) => beep(f, 0, 0.22, 'triangle', 0.1, i * 0.09)),
};

/* ───────────────────────── Input ───────────────────────── */
const pointers = new Map();
let keyL = false, keyR = false, tilt = 0, tiltOn = false;

stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button, input, .scroll')) return;
  const r = stage.getBoundingClientRect();
  pointers.set(e.pointerId, e.clientX < r.left + r.width / 2 ? -1 : 1);
});
stage.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  const r = stage.getBoundingClientRect();
  pointers.set(e.pointerId, e.clientX < r.left + r.width / 2 ? -1 : 1);
});
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
  window.addEventListener(ev, (e) => pointers.delete(e.pointerId));
}
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') { if (e.key === 'Enter') $('play').click(); return; }
  if (!$('board').classList.contains('hidden')) return;
  if (e.key === 'ArrowLeft' || e.key === 'a') keyL = true;
  if (e.key === 'ArrowRight' || e.key === 'd') keyR = true;
  if ((e.key === ' ' || e.key === 'Enter') && state === 'menu' && !$('menu').classList.contains('hidden')) $('play').click();
  else if ((e.key === ' ' || e.key === 'Enter') && state === 'over' && !$('over').classList.contains('hidden')) $('again').click();
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowLeft' || e.key === 'a') keyL = false;
  if (e.key === 'ArrowRight' || e.key === 'd') keyR = false;
});
// Stop the page scrolling / zooming / rubber-banding under the game.
document.addEventListener('touchmove', (e) => { if (!e.target.closest('.scroll')) e.preventDefault(); }, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => e.preventDefault());

function onTilt(e) {
  if (e.gamma == null) return;
  const t = clamp(e.gamma / 22, -1, 1);
  tilt = Math.abs(t) < 0.07 ? 0 : t;
}
// iOS only grants motion access from inside a tap handler (and only over https).
async function enableTilt() {
  if (tiltOn || typeof DeviceOrientationEvent === 'undefined') return;
  try {
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res !== 'granted') return;
    }
    window.addEventListener('deviceorientation', onTilt);
    tiltOn = true;
  } catch { /* touch controls still work */ }
}
function inputDir() {
  if (DEMO) return demoDir();
  let touch = 0;
  for (const d of pointers.values()) touch = d;
  if (touch) return touch;
  if (keyL !== keyR) return keyL ? -1 : 1;
  return tilt;
}
function demoDir() {
  // Auto-play for testing (?demo): aim for the next platform we could land on.
  let target = null;
  const rising = player.vy < 0, apex = player.y - (player.vy * player.vy) / (2 * GRAVITY);
  for (const pl of platforms) {
    if (pl.gone || pl.type === 'fragile') continue;
    if (rising ? pl.y < apex + 15 || pl.y > player.y : pl.y < player.y) continue;
    if (!target || pl.y < target.y) target = pl;
  }
  if (!target) return 0;
  const dx = target.x + target.w / 2 - player.x;
  return Math.abs(dx) < 8 ? 0 : Math.sign(dx);
}

/* ───────────────────────── World ───────────────────────── */
function makePlat(x, y, type, w) {
  return { x, y, w, type, vx: 0, gone: false, bouquet: false, bx: 0, bt: 0 };
}
function reset() {
  platforms = []; items = []; hazards = []; particles = [];
  player = { x: W / 2, y: 0, vx: 0, vy: 0, squash: 0, spin: 0 };
  camY = -H * 0.72; height = 0; rings = 0; rocketT = 0; msIdx = 0; score = 0;
  platforms.push(makePlat(W / 2 - 50, 0, 'normal', 100));
  genY = 0; lastSolidY = 0; afterVanish = false;
  generate();
  updateHud();
}
function generate() {
  while (genY > camY - H) {
    const d = Math.min(1, -genY / 28000);          // difficulty 0 → 1
    const early = -genY < 700;
    let gap = early ? rand(55, 78) : rand(52 + 48 * d, 88 + 62 * d);   // always < jump height (~187)
    // A one-bounce platform may already be used up, so the solid platforms on
    // either side of it must still be within a single jump of each other.
    if (afterVanish) gap = Math.min(gap, 172 - (lastSolidY - genY));
    genY -= gap;
    const w = 70 - 10 * d;
    const x = rand(6, W - w - 6);
    let type = 'normal';
    const r = Math.random();
    if (!early) {
      if (r < 0.06 + 0.24 * d) type = 'moving';
      else if (r < 0.06 + 0.46 * d && !afterVanish && gap <= 110) type = 'vanish';
    }
    afterVanish = type === 'vanish';
    if (!afterVanish) lastSolidY = genY;
    const pl = makePlat(x, genY, type, w);
    if (type === 'moving') pl.vx = (Math.random() < 0.5 ? -1 : 1) * rand(50, 90 + 60 * d);
    platforms.push(pl);

    if (type === 'normal' && !early) {
      const q = Math.random();
      if (q < 0.07) { pl.bouquet = true; pl.bx = rand(16, w - 16); }
      else if (q < 0.085 && -genY > 1500) items.push({ type: 'bubbly', x: x + w / 2, y: genY - 36 });
      else if (q < 0.27) items.push({ type: 'ring', x: x + w / 2, y: genY - 46 });
    }
    // Decoy biscuit platforms crumble — they're extras, never the only way up.
    if (!early && gap > 80 && Math.random() < 0.12 + 0.15 * d) {
      platforms.push(makePlat(rand(6, W - w - 6), genY + gap / 2, 'fragile', w));
    }
    if (-genY > 3500 && Math.random() < 0.035 + 0.06 * d) {
      hazards.push({ x: rand(0, W - 64), y: genY - 104, w: 64, h: 34, vx: pick([-1, 1]) * rand(30, 70), dead: false });
    }
  }
}
function burst(x, y, n, kind, colors, speed = 170) {
  for (let i = 0; i < n && particles.length < 160; i++) {
    particles.push({
      x, y, vx: rand(-1, 1) * speed, vy: rand(-1.3, -0.1) * speed, life: 0, max: rand(0.5, 1.0),
      kind, color: pick(colors), size: rand(4, 8), rot: rand(0, 6.28), vr: rand(-6, 6),
    });
  }
}
const PINKS = ['#f8b4c4', '#e8839b', '#ffd6de', '#fff'];

function step(dt) {
  time += dt;
  const p = player;
  const alive = state === 'playing';

  p.vx += ((alive ? inputDir() : 0) * MOVE - p.vx) * Math.min(1, dt * 10);
  if (rocketT > 0 && alive) {
    rocketT -= dt;
    p.vy = -ROCKET_V;
    if (particles.length < 160) {
      particles.push({ x: p.x + rand(-5, 5), y: p.y + 6, vx: rand(-50, 50), vy: rand(150, 320), life: 0, max: rand(0.3, 0.6), kind: 'foam', color: '#fff', size: rand(3, 7), rot: 0, vr: 0 });
    }
  } else {
    p.vy = Math.min(p.vy + GRAVITY * dt, MAX_FALL);
  }
  const prevY = p.y;
  p.x += p.vx * dt; p.y += p.vy * dt;
  if (p.x < 0) p.x += W; else if (p.x > W) p.x -= W;
  p.squash = Math.max(0, p.squash - dt * 5);
  if (!alive) p.spin += dt * 9;

  for (const pl of platforms) {
    if (pl.vx) {
      pl.x += pl.vx * dt;
      if (pl.x < 4) { pl.x = 4; pl.vx = Math.abs(pl.vx); }
      if (pl.x + pl.w > W - 4) { pl.x = W - 4 - pl.w; pl.vx = -Math.abs(pl.vx); }
    }
    if (pl.bt > 0) pl.bt -= dt;
  }

  if (alive && p.vy > 0) {
    for (const pl of platforms) {
      if (pl.gone || prevY > pl.y || p.y < pl.y) continue;
      if (p.x + FOOT < pl.x || p.x - FOOT > pl.x + pl.w) continue;
      if (pl.type === 'fragile') {
        pl.gone = true; sfx.crack();
        burst(pl.x + pl.w / 2, pl.y + 6, 9, 'crumb', ['#e8c9a0', '#d4a878', '#b98d5a'], 120);
        continue;
      }
      p.y = pl.y; p.squash = 1;
      if (pl.bouquet && Math.abs(p.x - (pl.x + pl.bx)) < 24) {
        p.vy = -SPRING_V; pl.bt = 0.3; sfx.spring();
        burst(pl.x + pl.bx, pl.y - 14, 12, 'petal', PINKS, 220);
      } else {
        p.vy = -JUMP_V; sfx.jump();
      }
      if (pl.type === 'vanish') {
        pl.gone = true;
        burst(pl.x + pl.w / 2, pl.y + 4, 8, 'heart', PINKS, 130);
      }
      break;
    }
  }

  if (alive) {
    for (const it of items) {
      if (it.got || Math.hypot(it.x - p.x, it.y - (p.y - 38)) > 38) continue;
      it.got = true;
      if (it.type === 'ring') {
        rings++; sfx.ring();
        burst(it.x, it.y, 7, 'spark', ['#f6d77a', '#fff', '#e9b949'], 140);
      } else {
        rocketT = ROCKET_TIME; sfx.pop();
      }
    }
    for (const h of hazards) {
      if (h.dead) continue;
      h.x += h.vx * dt;
      if (h.x < 0) { h.x = 0; h.vx = Math.abs(h.vx); }
      if (h.x + h.w > W) { h.x = W - h.w; h.vx = -Math.abs(h.vx); }
      if (p.x + 13 < h.x + 8 || p.x - 13 > h.x + h.w - 8 || p.y - 4 < h.y + 4 || p.y - 74 > h.y + h.h - 4) continue;
      if (rocketT > 0 || (p.vy > 0 && prevY <= h.y + 14)) {
        h.dead = true; sfx.stomp();
        burst(h.x + h.w / 2, h.y + h.h / 2, 12, 'heart', PINKS, 200);
        if (rocketT <= 0) { p.vy = -JUMP_V; p.squash = 1; }
      } else {
        state = 'dying'; p.vy = -380; rocketT = 0; sfx.hit();
        if (navigator.vibrate) navigator.vibrate(120);
      }
    }
  }

  camY = Math.min(camY, p.y - H * 0.45);
  height = Math.max(height, -p.y);
  const newScore = Math.floor(height / 10) + rings * RING_PTS;
  if (newScore !== score) { score = newScore; updateHud(); }
  while (msIdx < CONFIG.milestones.length && score >= CONFIG.milestones[msIdx][0]) {
    showBanner(CONFIG.milestones[msIdx][1]); msIdx++;
    burst(p.x, p.y - 40, 16, 'heart', PINKS, 260);
  }

  generate();
  const floor = camY + H + 120;
  platforms = platforms.filter((o) => o.y < floor && !o.gone);
  items = items.filter((o) => o.y < floor && !o.got);
  hazards = hazards.filter((o) => o.y < floor && !o.dead);

  for (const q of particles) {
    q.life += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.rot += q.vr * dt;
    q.vy += (q.kind === 'foam' ? 200 : 500) * dt;
  }
  particles = particles.filter((q) => q.life < q.max);

  if (p.y - 90 > camY + H) gameOver();
}

/* ───────────────────────── Drawing ───────────────────────── */
function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function heartPath(g, x, y, s) {
  g.beginPath();
  g.moveTo(x, y + s * 0.7);
  g.bezierCurveTo(x - s * 1.3, y - s * 0.2, x - s * 0.6, y - s * 1.1, x, y - s * 0.35);
  g.bezierCurveTo(x + s * 0.6, y - s * 1.1, x + s * 1.3, y - s * 0.2, x, y + s * 0.7);
  g.closePath();
}
function cloudPath(g, x, y, w, h) {
  g.beginPath();
  g.arc(x + w * 0.28, y + h * 0.62, h * 0.38, 0, 6.3);
  g.arc(x + w * 0.5, y + h * 0.42, h * 0.46, 0, 6.3);
  g.arc(x + w * 0.74, y + h * 0.6, h * 0.36, 0, 6.3);
  g.rect(x + w * 0.24, y + h * 0.6, w * 0.54, h * 0.38);
}

const SKY = [
  [0, [191, 227, 245], [253, 232, 236]],
  [500, [255, 205, 170], [255, 228, 236]],
  [1100, [150, 130, 200], [250, 185, 200]],
  [1900, [28, 34, 82], [110, 80, 145]],
];
function skyAt(s) {
  let i = 0;
  while (i < SKY.length - 2 && s > SKY[i + 1][0]) i++;
  const a = SKY[i], b = SKY[i + 1], t = clamp((s - a[0]) / (b[0] - a[0]), 0, 1);
  const mix = (u, v) => `rgb(${u.map((c, k) => Math.round(c + (v[k] - c) * t)).join(',')})`;
  return [mix(a[1], b[1]), mix(a[2], b[2])];
}
function drawBackground(g) {
  const s = height / 10, [top, bot] = skyAt(s);
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, top); grad.addColorStop(1, bot);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);

  const night = clamp((s - 1100) / 800, 0, 1);
  if (night > 0) {
    g.fillStyle = '#fff';
    for (let i = 0; i < 46; i++) {
      const sx = hash(i) * W, sy = (hash(i + 99) * H + -camY * 0.04) % H;
      g.globalAlpha = night * (0.45 + 0.4 * Math.sin(time * 2 + i * 1.7));
      g.beginPath(); g.arc(sx, sy, 0.8 + hash(i + 7) * 1.3, 0, 6.3); g.fill();
    }
  }
  // Drifting parallax clouds.
  const off = -camY * 0.35, k0 = Math.floor((off - 160) / 230), k1 = Math.ceil((off + H + 160) / 230);
  g.fillStyle = '#fff'; g.globalAlpha = 0.55 - night * 0.4;
  for (let k = k0; k <= k1; k++) {
    const cw = 90 + hash(k + 3) * 70;
    const cx = ((hash(k) * (W + 160) + time * (4 + hash(k + 5) * 6)) % (W + 160)) - 130;
    cloudPath(g, cx, H - 140 - k * 230 + off, cw, cw * 0.5); g.fill();
  }
  g.globalAlpha = 1;
}

function drawPlatform(g, pl) {
  const { x, y, w } = pl, h = 16;
  g.fillStyle = 'rgba(91,58,74,.10)'; rr(g, x + 2, y + 4, w, h, 8); g.fill();
  if (pl.type === 'normal') {            // cake tier with pink icing
    g.fillStyle = '#fff7ef'; rr(g, x, y, w, h, 8); g.fill();
    g.fillStyle = '#f8b4c4'; rr(g, x, y, w, 8, 6); g.fill();
    for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(x + w * (0.16 + i * 0.23), y + 8, 4.2, 0, Math.PI); g.fill(); }
    g.fillStyle = '#fff'; g.globalAlpha = 0.7;
    rr(g, x + 8, y + 2, w * 0.3, 2, 1); g.fill(); g.globalAlpha = 1;
  } else if (pl.type === 'moving') {     // leafy garland that slides
    g.fillStyle = '#a9c9a4'; rr(g, x, y, w, h, 8); g.fill();
    g.fillStyle = '#86ad84';
    for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(x + w * (0.16 + i * 0.23), y + 8, 6, 3, i % 2 ? 0.5 : -0.5, 0, 6.3); g.fill(); }
    g.fillStyle = '#fff';
    for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(x + w * (0.27 + i * 0.23), y + 5, 2, 0, 6.3); g.fill(); }
  } else if (pl.type === 'vanish') {     // one-bounce heart cloud
    g.fillStyle = 'rgba(255,255,255,.88)'; rr(g, x, y, w, h, 8); g.fill();
    g.strokeStyle = '#f8b4c4'; g.lineWidth = 2; g.setLineDash([5, 4]); rr(g, x + 1, y + 1, w - 2, h - 2, 7); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#e8839b'; heartPath(g, x + w / 2, y + 8, 5); g.fill();
  } else {                               // crumbly biscuit
    g.fillStyle = '#e8c9a0'; rr(g, x, y, w, h, 8); g.fill();
    g.strokeStyle = '#b98d5a'; g.lineWidth = 1.6; g.beginPath();
    g.moveTo(x + w * 0.45, y); g.lineTo(x + w * 0.52, y + 6); g.lineTo(x + w * 0.44, y + 10); g.lineTo(x + w * 0.5, y + h); g.stroke();
    g.fillStyle = '#b98d5a';
    for (const f of [0.18, 0.3, 0.7, 0.84]) { g.beginPath(); g.arc(x + w * f, y + 8, 1.4, 0, 6.3); g.fill(); }
  }
  if (pl.bouquet) {
    g.save(); g.translate(x + pl.bx, y);
    const sq = pl.bt > 0 ? 1 + Math.sin((pl.bt / 0.3) * Math.PI) * 0.5 : 1;
    g.scale(1 / Math.sqrt(sq), sq);
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(-3, 0); g.lineTo(3, 0); g.lineTo(9, -12); g.lineTo(-9, -12); g.closePath(); g.fill();
    g.fillStyle = '#86ad84'; g.beginPath(); g.ellipse(-11, -13, 6, 3, 0.6, 0, 6.3); g.ellipse(11, -13, 6, 3, -0.6, 0, 6.3); g.fill();
    for (const [fx, fy, c] of [[-7, -16, '#f8b4c4'], [7, -16, '#ffd6de'], [0, -21, '#e8839b']]) {
      g.fillStyle = c; g.beginPath(); g.arc(fx, fy, 6.5, 0, 6.3); g.fill();
      g.fillStyle = '#f6d77a'; g.beginPath(); g.arc(fx, fy, 2, 0, 6.3); g.fill();
    }
    g.restore();
  }
}
function drawBottle(g, x, y, rot, s = 1) {
  g.save(); g.translate(x, y); g.rotate(rot); g.scale(s, s);
  g.fillStyle = '#3f7d5a'; rr(g, -7, -6, 14, 24, 5); g.fill();
  g.beginPath(); g.moveTo(-7, -2); g.quadraticCurveTo(-3, -12, -3, -18); g.lineTo(3, -18); g.quadraticCurveTo(3, -12, 7, -2); g.fill();
  g.fillStyle = '#e9c46a'; rr(g, -3.5, -25, 7, 10, 2); g.fill();
  g.fillStyle = '#fff6e0'; rr(g, -5, 3, 10, 9, 2); g.fill();
  g.restore();
}
function drawItem(g, it) {
  const bob = Math.sin(time * 3 + it.x) * 3;
  if (it.type === 'ring') {
    g.strokeStyle = '#e9b949'; g.lineWidth = 3.5; g.beginPath(); g.arc(it.x, it.y + bob, 9, 0, 6.3); g.stroke();
    g.fillStyle = '#c8f0fa'; g.strokeStyle = '#fff'; g.lineWidth = 1.2; g.beginPath();
    g.moveTo(it.x - 5.5, it.y + bob - 12); g.lineTo(it.x, it.y + bob - 19); g.lineTo(it.x + 5.5, it.y + bob - 12); g.lineTo(it.x, it.y + bob - 6.5);
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.globalAlpha = 0.5 + 0.5 * Math.sin(time * 6 + it.y);
    g.beginPath(); g.arc(it.x + 9, it.y + bob - 16, 1.8, 0, 6.3); g.fill(); g.globalAlpha = 1;
  } else {
    g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.arc(it.x, it.y + bob, 20, 0, 6.3); g.fill();
    drawBottle(g, it.x, it.y + bob + 4, 0.3, 1.1);
  }
}
function drawHazard(g, h) {
  g.fillStyle = '#9aa3b5'; cloudPath(g, h.x, h.y, h.w, h.h); g.fill();
  const cx = h.x + h.w / 2, cy = h.y + h.h * 0.62;
  g.strokeStyle = '#4a5165'; g.lineWidth = 2; g.lineCap = 'round'; g.beginPath();
  g.moveTo(cx - 13, cy - 7); g.lineTo(cx - 5, cy - 4); g.moveTo(cx + 13, cy - 7); g.lineTo(cx + 5, cy - 4); g.stroke();
  g.fillStyle = '#4a5165'; g.beginPath(); g.arc(cx - 8, cy, 2.2, 0, 6.3); g.arc(cx + 8, cy, 2.2, 0, 6.3); g.fill();
  g.beginPath(); g.arc(cx, cy + 8, 4, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
  g.fillStyle = '#8ec5ea';
  for (let i = 0; i < 3; i++) {
    const t = (time * 1.4 + i * 0.33) % 1;
    g.globalAlpha = 1 - t; g.beginPath(); g.ellipse(h.x + h.w * (0.3 + i * 0.2), h.y + h.h + 4 + t * 26, 1.8, 3.6, 0, 0, 6.3); g.fill();
  }
  g.globalAlpha = 1;
}

/** Draws a bobble-head bride / groom with feet at (x, y). */
function drawCharacter(g, id, x, y, o = {}) {
  const { s = 1, lean = 0, squash = 0, up = false, rot = 0 } = o;
  const role = CONFIG.players[id].role, SKIN = '#f7d6bf', HY = -58, R = 24;
  g.save(); g.translate(x, y); g.rotate(rot);
  g.scale(s * (1 + squash * 0.18), s * (1 - squash * 0.18)); g.rotate(lean);
  g.lineCap = 'round';

  if (role === 'bride') {
    g.fillStyle = 'rgba(255,255,255,.72)'; g.strokeStyle = 'rgba(243,196,208,.9)'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(0, -84); g.quadraticCurveTo(-40, -52, -29, -8); g.lineTo(29, -8); g.quadraticCurveTo(40, -52, 0, -84); g.fill(); g.stroke();
    g.strokeStyle = SKIN; g.lineWidth = 5; g.beginPath();
    g.moveTo(-9, -36); g.lineTo(-19, up ? -47 : -24); g.moveTo(9, -36); g.lineTo(19, up ? -47 : -24); g.stroke();
    g.fillStyle = '#fff'; g.strokeStyle = '#f2c4d0'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(-9, -32); g.quadraticCurveTo(-21, -22, -24, -4); g.quadraticCurveTo(0, 3, 24, -4); g.quadraticCurveTo(21, -22, 9, -32); g.closePath(); g.fill(); g.stroke();
    rr(g, -10, -42, 20, 14, 5); g.fill(); g.stroke();
    g.strokeStyle = '#e8839b'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(-9.5, -29.5); g.lineTo(9.5, -29.5); g.stroke();
  } else {
    g.fillStyle = '#23253a'; rr(g, -10, -12, 8, 12, 3); g.fill(); rr(g, 2, -12, 8, 12, 3); g.fill();
    g.strokeStyle = '#2f3247'; g.lineWidth = 6; g.beginPath();
    g.moveTo(-12, -35); g.lineTo(-21, up ? -47 : -22); g.moveTo(12, -35); g.lineTo(21, up ? -47 : -22); g.stroke();
    g.fillStyle = SKIN; g.beginPath(); g.arc(-21, up ? -48 : -21, 3.4, 0, 6.3); g.arc(21, up ? -48 : -21, 3.4, 0, 6.3); g.fill();
    g.fillStyle = '#2f3247'; rr(g, -14, -42, 28, 33, 8); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(-6, -42); g.lineTo(6, -42); g.lineTo(0, -24); g.closePath(); g.fill();
    g.fillStyle = '#e8839b'; g.beginPath(); g.moveTo(0, -33); g.lineTo(-7, -37); g.lineTo(-7, -29); g.closePath(); g.moveTo(0, -33); g.lineTo(7, -37); g.lineTo(7, -29); g.closePath(); g.fill();
  }

  const face = faces[id];
  if (face && face.cutout) {
    // `chin` says how far down the image the chin sits, so hair below it can hang over the body.
    const headH = R * 2.9, hh = headH / (CONFIG.players[id].chin || 1), ww = hh * (face.img.width / face.img.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(face.img, -ww / 2, HY + R + 5 - headH, ww, hh);
  } else if (face) {
    const { img } = face, side = Math.min(img.width, img.height);
    g.save(); g.beginPath(); g.arc(0, HY, R, 0, 6.3); g.clip();
    g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, -R, HY - R, R * 2, R * 2);
    g.restore();
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(0, HY, R, 0, 6.3); g.stroke();
  } else {
    const HAIR = role === 'bride' ? '#4a3228' : '#2b2118';
    if (role === 'bride') { g.fillStyle = HAIR; g.beginPath(); g.ellipse(0, HY + 5, R + 3, R + 7, 0, 0, 6.3); g.fill(); }
    g.fillStyle = SKIN; g.beginPath(); g.arc(0, HY, R, 0, 6.3); g.fill();
    g.save(); g.beginPath(); g.arc(0, HY, R, 0, 6.3); g.clip();
    g.fillStyle = HAIR; g.beginPath();
    if (role === 'bride') g.ellipse(-7, HY - 25, 28, 17, -0.25, 0, 6.3); else g.ellipse(0, HY - 23, 30, 16, 0, 0, 6.3);
    g.fill(); g.restore();
    g.fillStyle = '#3a2a2a'; g.beginPath(); g.arc(-8, HY + 3, 2.6, 0, 6.3); g.arc(8, HY + 3, 2.6, 0, 6.3); g.fill();
    g.fillStyle = 'rgba(240,120,140,.45)'; g.beginPath(); g.arc(-14, HY + 10, 4.2, 0, 6.3); g.arc(14, HY + 10, 4.2, 0, 6.3); g.fill();
    g.strokeStyle = '#3a2a2a'; g.lineWidth = 2; g.beginPath(); g.arc(0, HY + 7, 6, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
    if (role === 'bride') {
      for (const [fx, fy] of [[15, HY - 17], [20, HY - 10], [10, HY - 22]]) {
        g.fillStyle = '#ffd6de'; g.beginPath(); g.arc(fx, fy, 4.4, 0, 6.3); g.fill();
        g.fillStyle = '#f6d77a'; g.beginPath(); g.arc(fx, fy, 1.5, 0, 6.3); g.fill();
      }
    }
  }
  g.restore();
}

function drawPlayer(g, x) {
  const p = player;
  if (rocketT > 0) drawBottle(g, x, p.y - 2, Math.PI, 1.5);
  drawCharacter(g, who, x, p.y, {
    lean: clamp(p.vx / MOVE, -1, 1) * 0.16, squash: p.squash, up: p.vy < -80,
    rot: state === 'dying' ? p.spin : 0,
  });
}
function render() {
  const g = ctx;
  g.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
  drawBackground(g);
  g.save(); g.translate(0, -camY);
  const top = camY - 60, bottom = camY + H + 60;
  for (const pl of platforms) if (pl.y > top && pl.y < bottom) drawPlatform(g, pl);
  for (const it of items) if (it.y > top && it.y < bottom) drawItem(g, it);
  for (const h of hazards) if (h.y > top - 40 && h.y < bottom) drawHazard(g, h);
  drawPlayer(g, player.x);
  if (player.x < 40) drawPlayer(g, player.x + W); else if (player.x > W - 40) drawPlayer(g, player.x - W);
  for (const q of particles) {
    g.globalAlpha = 1 - q.life / q.max; g.fillStyle = q.color;
    if (q.kind === 'heart') { heartPath(g, q.x, q.y, q.size); g.fill(); }
    else if (q.kind === 'petal') { g.beginPath(); g.ellipse(q.x, q.y, q.size, q.size * 0.5, q.rot, 0, 6.3); g.fill(); }
    else if (q.kind === 'crumb') { g.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size * 0.7); }
    else { g.beginPath(); g.arc(q.x, q.y, q.size * 0.5, 0, 6.3); g.fill(); }
  }
  g.globalAlpha = 1;
  g.restore();
}

/* ───────────────────────── Leaderboard ───────────────────────── */
const LB_URL = (CONFIG.leaderboard.url || '').replace(/\/+$/, '');
let playerName = store.get('leap-name', '');
let playerId = store.get('leap-id', '');
if (!playerId) {
  playerId = window.crypto && crypto.randomUUID ? crypto.randomUUID() : `p${Date.now()}${Math.random().toString(36).slice(2)}`;
  store.set('leap-id', playerId);
}
// One entry per phone: we only ever send that phone's best score.
async function sendBest() {
  if (!LB_URL || !playerName || best <= 0) return;
  const stamp = `${best}|${playerName}`;
  if (store.get('leap-sent', '') === stamp) return;
  const res = await fetch(`${LB_URL}/scores/${playerId}.json`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: playerName, score: best, who, t: Date.now() }),
  });
  if (res.ok) store.set('leap-sent', stamp);
}
async function fetchBoard() {
  const res = await fetch(`${LB_URL}/scores.json`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`leaderboard ${res.status}`);
  const data = (await res.json()) || {};
  return Object.entries(data)
    .filter(([, v]) => v && typeof v.score === 'number' && typeof v.name === 'string')
    .map(([id, v]) => ({ id, name: v.name, score: v.score, who: v.who, t: v.t || 0 }))
    .sort((a, b) => b.score - a.score || a.t - b.t);
}
function renderBoard(el, entries, top) {
  el.textContent = '';
  const mine = entries.findIndex((e) => e.id === playerId);
  const rows = entries.slice(0, top).map((e, i) => [e, i]);
  if (mine >= top) rows.push(null, [entries[mine], mine]);
  for (const row of rows) {
    const d = document.createElement('div');
    if (!row) { d.className = 'dots'; d.textContent = '⋯'; el.append(d); continue; }
    const [e, i] = row, role = CONFIG.players[e.who] && CONFIG.players[e.who].role;
    d.className = e.id === playerId ? 'entry me' : 'entry';
    for (const [cls, text] of [['rk', i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1], ['nm', `${role === 'groom' ? '🤵' : '👰'} ${e.name}`], ['sc', e.score]]) {
      const sp = document.createElement('span'); sp.className = cls; sp.textContent = text; d.append(sp);
    }
    el.append(d);
  }
}
async function showOverBoard() {
  if (!LB_URL) return;
  const el = $('overBoard');
  el.classList.remove('hidden'); el.textContent = 'Loading leaderboard…';
  try { await sendBest(); } catch { /* retried after the next game */ }
  try {
    const entries = await fetchBoard();
    if (state === 'over') renderBoard(el, entries, 3);
  } catch { el.textContent = 'Leaderboard unavailable right now'; }
}
async function openBoard() {
  $('board').classList.remove('hidden');
  $('boardList').textContent = ''; $('boardStatus').textContent = 'Loading…';
  try {
    const entries = await fetchBoard();
    renderBoard($('boardList'), entries, 50);
    $('boardStatus').textContent = entries.length ? `${entries.length} player${entries.length === 1 ? '' : 's'} so far` : 'No scores yet — be the first!';
  } catch { $('boardStatus').textContent = "Couldn't load the leaderboard. Check your connection."; }
}
function setupLeaderboardUi() {
  if (!LB_URL) return;
  const input = $('nameInput');
  input.value = playerName;
  for (const id of ['nameInput', 'openBoard', 'overOpenBoard']) $(id).classList.remove('hidden');
  input.addEventListener('input', () => { playerName = input.value.trim().slice(0, 16); store.set('leap-name', playerName); });
  // Keep the name box in view above the keyboard, and undo any page shift once it closes.
  input.addEventListener('focus', () => setTimeout(() => input.scrollIntoView({ block: 'center' }), 300));
  input.addEventListener('blur', () => { window.scrollTo(0, 0); stage.scrollTop = 0; $('menu').scrollTop = 0; });
  $('openBoard').addEventListener('click', openBoard);
  $('overOpenBoard').addEventListener('click', openBoard);
  $('closeBoard').addEventListener('click', () => $('board').classList.add('hidden'));
}

/* ───────────────────────── UI ───────────────────────── */
const previews = [];
function buildMenu() {
  $('title').textContent = CONFIG.title;
  $('coupleName').textContent = CONFIG.couple;
  document.title = `${CONFIG.title} · ${CONFIG.couple}`;
  for (const [id, cfg] of Object.entries(CONFIG.players)) {
    const b = document.createElement('button');
    b.className = 'pick'; b.dataset.id = id;
    const c = document.createElement('canvas');
    c.width = 208; c.height = 248;
    b.append(c, document.createTextNode(cfg.name));
    b.addEventListener('click', () => { who = id; store.set('leap-who', id); markPick(); initAudio(); sfx.jump(); });
    $('picks').append(b);
    previews.push({ id, c, g: c.getContext('2d') });
  }
  markPick();
}
function markPick() {
  for (const b of document.querySelectorAll('.pick')) b.classList.toggle('sel', b.dataset.id === who);
  $('menuBest').textContent = best ? `Your best: ${best}` : '';
}
function drawPreviews() {
  for (const { id, c, g } of previews) {
    g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, c.width, c.height);
    const sel = id === who, hop = sel ? Math.abs(Math.sin(time * 4)) * 10 : 0;
    drawCharacter(g, id, 52, 120 - hop, { s: 1.05, up: sel && hop > 4 });
  }
}
function updateHud() {
  $('score').textContent = score;
  $('ringsHud').textContent = `💍 ${rings}`;
}
function showBanner(text) {
  const b = $('banner');
  b.textContent = text; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  sfx.cheer();
}
function setMuteIcon() { $('mute').textContent = muted ? '🔇' : '🔊'; }

async function start() {
  initAudio();
  await enableTilt();
  reset();
  player.vy = -JUMP_V;
  $('menu').classList.add('hidden'); $('over').classList.add('hidden'); $('hud').classList.remove('hidden');
  state = 'playing';
}
function gameOver() {
  if (state === 'over') return;
  state = 'over'; sfx.over();
  const isBest = score > best;
  if (isBest) { best = score; store.set('leap-best', best); }
  let msg = CONFIG.endings[0][1];
  for (const [min, text] of CONFIG.endings) if (score >= min) msg = text;
  $('overMsg').textContent = msg;
  $('overScore').textContent = score;
  $('overDetail').textContent = `💍 ${rings} ring${rings === 1 ? '' : 's'} · Best ${best}`;
  $('newBest').classList.toggle('hidden', !isBest || score === 0);
  $('overBoard').classList.add('hidden');
  showOverBoard();
  setTimeout(() => { if (state === 'over') $('over').classList.remove('hidden'); }, 450);
}

$('play').addEventListener('click', () => {
  const input = $('nameInput');
  if (LB_URL && !playerName) {          // need a name to go on the leaderboard
    input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake'); input.focus();
    return;
  }
  input.blur();
  start();
});
$('again').addEventListener('click', start);
$('switch').addEventListener('click', () => {
  state = 'menu'; markPick();
  $('over').classList.add('hidden'); $('hud').classList.add('hidden'); $('menu').classList.remove('hidden');
});
$('mute').addEventListener('click', () => { muted = !muted; store.set('leap-muted', muted ? '1' : '0'); setMuteIcon(); });

/* ───────────────────────── Loop ───────────────────────── */
function resize() {
  const r = stage.getBoundingClientRect();
  if (!r.width || !r.height) return;
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  scale = r.width / W; H = r.height / scale;
  canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
}
// "Turn your phone upright" notice. This reads the phone's real orientation: the
// page's own shape is no guide, because an open keyboard makes it wider than tall.
function checkRotate() {
  const type = screen.orientation && screen.orientation.type;
  const sideways = type ? type.startsWith('landscape') : Math.abs(window.orientation || 0) === 90;
  const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
  $('rotate').classList.toggle('show', sideways && phone);
}
window.addEventListener('resize', () => { resize(); checkRotate(); });
window.addEventListener('orientationchange', () => { resize(); checkRotate(); });
if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', checkRotate);

let last = 0, acc = 0;
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
  if (state === 'playing' || state === 'dying') {
    acc += dt;
    while (acc >= STEP) { step(STEP); acc -= STEP; if (state === 'over') break; }
  } else {
    time += dt;
    if (state === 'menu') drawPreviews();
  }
  render();
  requestAnimationFrame(frame);
}

resize();
checkRotate();
buildMenu();
setupLeaderboardUi();
setMuteIcon();
reset();
if (DEMO) start();
requestAnimationFrame(frame);
})();
