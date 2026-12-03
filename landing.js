// Ink Bloom landing page: soft ink blooms in the background,
// and a hold-to-begin button that teaches the main action.

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const INKS = [[28, 26, 30], [32, 52, 110], [196, 54, 38], [62, 96, 58]];

/* ================= background blooms ================= */
// Each frame is redrawn from scratch, so colours stay true and the page never fills up.
const bg = document.getElementById('inkBg');
const ctx = bg.getContext('2d');
let W = 0, H = 0, blooms = [], frame = 0;
const GROW = 420, LIFE = 900;   // frames to spread, total frames before it has faded

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  bg.width = W * dpr;
  bg.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (reduceMotion) drawStill();
}

function newBloom(age = 0) {
  // Keep blooms away from the centre so the text stays readable
  const maxR = Math.min(W, H) * (0.1 + Math.random() * 0.12);
  let x, y, tries = 0;
  do {
    x = Math.random() * W;
    y = Math.random() * H;
    tries++;
  } while (Math.hypot(x - W / 2, y - H * 0.45) - maxR < Math.min(W, H) * 0.3 && tries < 60);
  return {
    x, y, age, maxR,
    rgb: INKS[Math.random() < 0.5 ? 0 : 1 + Math.floor(Math.random() * 3)],
    phase: Array.from({ length: 3 }, () => Math.random() * Math.PI * 2),
  };
}

function blobPath(b, rad) {
  const n = 64;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (Math.PI * 2 * i) / n;
    const wobble =
      0.12 * Math.sin(a * 3 + b.phase[0] + b.age * 0.002) +
      0.07 * Math.sin(a * 5 + b.phase[1]) +
      0.035 * Math.sin(a * 11 + b.phase[2] + b.age * 0.006);
    const rr = rad * (1 + wobble);
    const px = b.x + Math.cos(a) * rr, py = b.y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawBloom(b) {
  const t = Math.min(b.age / GROW, 1);
  const rad = b.maxR * (1 - (1 - t) ** 3) + 2;          // fast start, gentle finish
  const fadeIn = Math.min(b.age / 30, 1);
  const fadeOut = 1 - Math.max(0, (b.age - GROW) / (LIFE - GROW));
  const o = 0.7 * fadeIn * fadeOut;                      // overall strength
  const [r, g, bl] = b.rgb;
  const grad = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, rad * 1.15);
  grad.addColorStop(0, `rgba(${r},${g},${bl},${0.55 * o})`);
  grad.addColorStop(0.35, `rgba(${r},${g},${bl},${0.32 * o})`);
  grad.addColorStop(0.8, `rgba(${r},${g},${bl},${0.14 * o})`);
  grad.addColorStop(1, `rgba(${r},${g},${bl},${0.06 * o})`);
  blobPath(b, rad);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = `rgba(${r},${g},${bl},${0.18 * o})`;   // drying edge
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function tick() {
  frame++;
  if (frame % 160 === 1 && blooms.length < 4) blooms.push(newBloom());
  ctx.clearRect(0, 0, W, H);
  for (const b of blooms) { b.age++; drawBloom(b); }
  blooms = blooms.filter((b) => b.age < LIFE);
  requestAnimationFrame(tick);
}

function drawStill() {
  // Reduced motion: one quiet composition, no animation
  ctx.clearRect(0, 0, W, H);
  for (let k = 0; k < 4; k++) drawBloom(newBloom(GROW));
}

resize();
window.addEventListener('resize', resize);
if (!reduceMotion) requestAnimationFrame(tick);

/* ================= hold to begin ================= */
const btn = document.getElementById('beginBtn');
const help = document.getElementById('beginHelp');
const flood = document.getElementById('flood');
const HOLD_MS = reduceMotion ? 500 : 1100;

let fill = 0, holding = false, last = 0, raf = null, done = false;

function setFill(v) {
  fill = v;
  // ease-out so it starts quickly and settles, like ink soaking in
  btn.style.setProperty('--fill', (1 - (1 - v) ** 2).toFixed(3));
}

function loop(t) {
  const dt = last ? t - last : 16;
  last = t;
  if (holding) {
    setFill(Math.min(1, fill + dt / HOLD_MS));
    if (fill >= 1) return enter();
  } else {
    setFill(Math.max(0, fill - dt / 400)); // ink recedes if you let go early
    if (fill <= 0) { raf = null; last = 0; return; }
  }
  raf = requestAnimationFrame(loop);
}

function startHold(x, y) {
  if (done) return;
  holding = true;
  btn.style.setProperty('--x', x + 'px');
  btn.style.setProperty('--y', y + 'px');
  help.textContent = 'Keep holding…';
  help.classList.remove('nudge');
  if (navigator.vibrate) navigator.vibrate(8);
  if (!raf) { last = 0; raf = requestAnimationFrame(loop); }
}

function stopHold() {
  if (!holding || done) return;
  holding = false;
  help.textContent = 'Almost! Press and keep holding until the ink fills the button.';
  help.classList.add('nudge');
  if (!raf) { last = 0; raf = requestAnimationFrame(loop); }
}

function enter() {
  done = true;
  holding = false;
  help.textContent = 'Opening the paper…';
  help.classList.remove('nudge');
  if (navigator.vibrate) navigator.vibrate([10, 40, 10]);
  const r = btn.getBoundingClientRect();
  flood.style.setProperty('--fx', r.left + r.width / 2 + 'px');
  flood.style.setProperty('--fy', r.top + r.height / 2 + 'px');
  requestAnimationFrame(() => flood.classList.add('go'));
  setTimeout(() => { window.location.href = 'app.html'; }, reduceMotion ? 50 : 550);
}

btn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  btn.setPointerCapture(e.pointerId);
  const r = btn.getBoundingClientRect();
  startHold(e.clientX - r.left, e.clientY - r.top);
});
btn.addEventListener('pointerup', stopHold);
btn.addEventListener('pointercancel', stopHold);
btn.addEventListener('contextmenu', (e) => e.preventDefault());

// Keyboard: hold Space or Enter on the focused button
btn.addEventListener('keydown', (e) => {
  if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
    e.preventDefault();
    startHold(btn.offsetWidth / 2, btn.offsetHeight / 2);
  }
});
btn.addEventListener('keyup', (e) => {
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); stopHold(); }
});
// A plain click (e.g. some screen readers) has no hold: send them straight in
btn.addEventListener('click', (e) => {
  if (e.detail === 0 && !done) enter();
});

// If someone comes back with the browser's Back button, reset the page
window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    done = false;
    setFill(0);
    flood.classList.remove('go');
    help.textContent = 'Press and keep holding, just like painting.';
  }
});
