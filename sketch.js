// Ink Bloom — press and hold to let ink bloom across wet paper.
// p5.js global mode. See DESIGN.md for the design intent.

// ---------------- settings ----------------
const INKS = [
  { name: 'Sumi black', rgb: [28, 26, 30] },
  { name: 'Indigo',     rgb: [32, 52, 110] },
  { name: 'Vermilion',  rgb: [196, 54, 38] },
  { name: 'Moss',       rgb: [62, 96, 58] },
];
const UNDO_LIMIT = 12;
const DRAG_THRESHOLD = 6;   // px moved before a hold becomes a drag
const POOL_DELAY = 220;     // ms paused mid-drag before ink starts to pool
const WET_FRAMES = 70;      // frames ink keeps spreading after release

// ---------------- state ----------------
let paperTex;               // paper background (drawn once)
let ink;                    // transparent layer the ink builds up on
let blooms = [];            // active Bloom objects
let undoStack = [];
let inkIndex = 0;
let holdBloom = null;       // the bloom currently under the finger
let hasInteracted = false;
let calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const pointer = {
  down: false, id: null,
  startX: 0, startY: 0, x: 0, y: 0,
  lastMoveTime: 0, mode: 'idle',   // 'idle' | 'hold' | 'drag'
  brushW: 10, viaKeyboard: false,
};

const tilt = { on: false, x: 0, y: 0, baseBeta: null, baseGamma: null };

// ---------------- Bloom class ----------------
class Bloom {
  constructor(x, y, rgb, startR = 4) {
    this.x = x;
    this.y = y;
    this.rgb = rgb;
    this.r = startR;
    this.maxR = min(width, height) * 0.32;
    this.growth = this.maxR / 80;   // bigger screens grow faster, so timing feels the same
    this.holding = true;
    this.wetFrames = 0;
    this.seed = random(1000);
    this.age = 0;
    this.alive = true;
  }

  release() {
    this.holding = false;
    this.wetFrames = calm ? 20 : WET_FRAMES;
  }

  update() {
    this.age++;
    const room = max(1 - this.r / this.maxR, 0.02); // slows down as it nears full size
    if (this.holding) {
      this.r += this.growth * room;
    } else if (this.wetFrames > 0) {
      const fade = this.wetFrames / WET_FRAMES;
      this.r += this.growth * 0.45 * fade * room;
      this.wetFrames--;
    } else {
      this.alive = false;
    }
    if (tilt.on && !calm) {           // wet ink drifts downhill
      this.x += tilt.x * 0.9;
      this.y += tilt.y * 0.9;
    }
    this.r = min(this.r, this.maxR);
  }

  // Many faint layers build up: dense centre, soft spreading edge.
  draw(g) {
    const [r, gr, b] = this.rgb;
    const spread = this.r / this.maxR;          // 0 at the start, 1 at full size
    // Ink thins out as it spreads: early layers are dense, later ones faint.
    const wash = 1.2 + 6 * pow(1 - spread, 2);

    g.noStroke();
    g.fill(r, gr, b, wash);
    this.blob(g, this.r, 0.45);

    if (spread < 0.35) {                        // concentrated core while fresh
      g.fill(r, gr, b, 6);
      this.blob(g, this.r * 0.6, 0.3);
    }

    if (this.age % 4 === 0) {                   // darker drying edge, like watercolour
      g.noFill();
      g.stroke(r, gr, b, 9);
      g.strokeWeight(1);
      this.blob(g, this.r, 0.45);
    }
  }

  blob(g, rad, rough) {
    const n = 64;
    const t = this.age * 0.006;
    g.beginShape();
    for (let i = 0; i < n; i++) {
      const a = (TWO_PI * i) / n;
      const nx = cos(a), ny = sin(a);
      // two layers of noise: big lobes plus small feathery edges
      const big = noise(this.seed + nx * 1.2 + 5, this.seed + ny * 1.2 + 5, t);
      const fine = noise(this.seed + nx * 4 + 50, this.seed + ny * 4 + 50, t * 2);
      const k = big * 0.75 + fine * 0.25;
      const rr = rad * (1 - rough / 2 + rough * k);
      g.vertex(this.x + nx * rr, this.y + ny * rr);
    }
    g.endShape(CLOSE);
  }
}

// ---------------- p5 ----------------
function setup() {
  pixelDensity(min(2, displayDensity()));
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('stage');
  makePaper();
  ink = createGraphics(width, height);

  const el = c.elt;
  el.addEventListener('pointerdown', onPointerDown);
  el.addEventListener('pointermove', onPointerMove);
  el.addEventListener('pointerup', onPointerUp);
  el.addEventListener('pointercancel', onPointerUp);
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  setupUI();
}

function draw() {
  // Pause mid-drag → ink pools where the brush stopped
  if (pointer.down && pointer.mode === 'drag' && !holdBloom &&
      millis() - pointer.lastMoveTime > POOL_DELAY) {
    startBloom(pointer.x, pointer.y, pointer.brushW / 2);
  }

  for (const b of blooms) {
    b.update();
    b.draw(ink);
  }
  blooms = blooms.filter((b) => b.alive);

  image(paperTex, 0, 0, width, height);
  image(ink, 0, 0, width, height);
}

function windowResized() {
  const old = ink;
  resizeCanvas(windowWidth, windowHeight);
  makePaper();
  ink = createGraphics(width, height);
  ink.image(old, 0, 0, old.width, old.height); // keep the painting, unscaled
  old.remove();
}

// Cream paper with grain and faint fibres
function makePaper() {
  if (paperTex) paperTex.remove();
  paperTex = createGraphics(width, height);
  paperTex.background(246, 240, 228);
  paperTex.noStroke();
  const dots = (width * height) / 40;
  for (let i = 0; i < dots; i++) {
    paperTex.fill(120, 100, 70, random(4, 14));
    paperTex.rect(random(width), random(height), 1, 1);
  }
  paperTex.noFill();
  for (let i = 0; i < (width * height) / 9000; i++) {
    const x = random(width), y = random(height), a = random(TWO_PI), l = random(6, 22);
    paperTex.stroke(150, 125, 90, 10);
    paperTex.strokeWeight(0.6);
    paperTex.line(x, y, x + cos(a) * l, y + sin(a) * l);
  }
}

// ---------------- painting ----------------
function startBloom(x, y, startR) {
  holdBloom = new Bloom(x, y, INKS[inkIndex].rgb, startR);
  blooms.push(holdBloom);
}

function releaseBloom() {
  if (holdBloom) holdBloom.release();
  holdBloom = null;
}

// Slow = thick, fast = thin, like a real brush
function brush(x0, y0, x1, y1) {
  const d = dist(x0, y0, x1, y1);
  const scale = min(width, height) / 500;
  const target = constrain(map(d, 0, 40, 16, 3), 3, 16) * max(scale, 0.8);
  pointer.brushW = lerp(pointer.brushW, target, 0.25);
  const w = pointer.brushW;
  const [r, g, b] = INKS[inkIndex].rgb;
  const steps = max(1, floor(d / 2));
  ink.noStroke();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = lerp(x0, x1, t), y = lerp(y0, y1, t);
    for (let j = 0; j < 3; j++) {
      ink.fill(r, g, b, 22);
      ink.circle(x + random(-1, 1) * w * 0.15, y + random(-1, 1) * w * 0.15, w * random(0.7, 1.05));
    }
  }
}

function beginStroke(x, y) {
  pushUndo();
  pointer.down = true;
  pointer.mode = 'hold';
  pointer.startX = pointer.x = x;
  pointer.startY = pointer.y = y;
  pointer.lastMoveTime = millis();
  pointer.brushW = 10;
  startBloom(x, y, 4);
  if (navigator.vibrate) navigator.vibrate(8);
  if (!hasInteracted) {
    hasInteracted = true;
    document.getElementById('hint').classList.add('gone');
  }
}

function endStroke() {
  releaseBloom();
  pointer.down = false;
  pointer.id = null;
  pointer.mode = 'idle';
  pointer.viaKeyboard = false;
}

// ---------------- pointer input (mouse, touch, pen) ----------------
function onPointerDown(e) {
  if (pointer.down) return;            // one finger at a time
  e.preventDefault();
  e.target.setPointerCapture(e.pointerId);
  pointer.id = e.pointerId;
  beginStroke(e.offsetX, e.offsetY);
}

function onPointerMove(e) {
  if (!pointer.down || e.pointerId !== pointer.id) return;
  const x = e.offsetX, y = e.offsetY;

  if (pointer.mode === 'hold' &&
      dist(x, y, pointer.startX, pointer.startY) > DRAG_THRESHOLD) {
    pointer.mode = 'drag';
    releaseBloom();
  }
  if (pointer.mode === 'drag') {
    if (holdBloom && dist(x, y, holdBloom.x, holdBloom.y) > 4) releaseBloom();
    brush(pointer.x, pointer.y, x, y);
    pointer.lastMoveTime = millis();
  }
  pointer.x = x;
  pointer.y = y;
}

function onPointerUp(e) {
  if (e.pointerId !== pointer.id) return;
  endStroke();
}

// ---------------- keyboard ----------------
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.repeat && !pointer.down) {
    e.preventDefault();
    const inside = mouseX > 0 && mouseX < width && mouseY > 0 && mouseY < height;
    beginStroke(inside ? mouseX : width / 2, inside ? mouseY : height / 2);
    pointer.viaKeyboard = true;
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
  } else if (e.key === 's' || e.key === 'S') {
    saveImage();
  } else if (['1', '2', '3', '4'].includes(e.key)) {
    setInk(Number(e.key) - 1);
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && pointer.viaKeyboard) endStroke();
});

// ---------------- undo / clear / save ----------------
function pushUndo() {
  undoStack.push({ img: ink.get(), w: ink.width, h: ink.height });
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
}

function undo() {
  const snap = undoStack.pop();
  if (!snap) return announce('Nothing to undo');
  blooms = [];
  holdBloom = null;
  ink.clear();
  ink.image(snap.img, 0, 0, snap.w, snap.h);
  announce('Undone');
}

function clearPaper() {
  pushUndo();
  blooms = [];
  holdBloom = null;
  ink.clear();
  announce('Paper cleared. Undo to bring it back.');
}

function saveImage() {
  saveCanvas('ink-bloom', 'png');
  announce('Saved as image');
}

// ---------------- tilt (phones) ----------------
async function toggleTilt(btn) {
  if (tilt.on) {
    tilt.on = false;
    window.removeEventListener('deviceorientation', onOrient);
    btn.setAttribute('aria-pressed', 'false');
    return announce('Tilt off');
  }
  // iPhone/iPad: must ask permission from a tap
  if (typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function') {
    try {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res !== 'granted') return announce('Tilt needs motion permission');
    } catch (err) {
      return announce('Tilt is not available');
    }
  }
  tilt.baseBeta = tilt.baseGamma = null;   // calibrate to how they hold the phone now
  window.addEventListener('deviceorientation', onOrient);
  tilt.on = true;
  btn.setAttribute('aria-pressed', 'true');
  announce(calm ? 'Tilt on (turn off Calm to see drift)' : 'Tilt on: wet ink drifts downhill');
}

function onOrient(e) {
  if (e.beta == null || e.gamma == null) return;
  if (tilt.baseBeta === null) { tilt.baseBeta = e.beta; tilt.baseGamma = e.gamma; }
  let x = constrain((e.gamma - tilt.baseGamma) / 25, -1, 1);
  let y = constrain((e.beta - tilt.baseBeta) / 25, -1, 1);
  // Rotate for landscape screens
  const angle = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  if (angle === 90)                       [x, y] = [y, -x];
  else if (angle === -90 || angle === 270) [x, y] = [-y, x];
  else if (angle === 180)                 [x, y] = [-x, -y];
  tilt.x = x;
  tilt.y = y;
}

// ---------------- UI ----------------
function setInk(i) {
  inkIndex = i;
  document.querySelectorAll('.swatch').forEach((s) =>
    s.setAttribute('aria-pressed', String(Number(s.dataset.ink) === i)));
  announce('Ink: ' + INKS[i].name);
}

function setupUI() {
  document.querySelectorAll('.swatch').forEach((s) =>
    s.addEventListener('click', () => setInk(Number(s.dataset.ink))));
  document.getElementById('undoBtn').addEventListener('click', undo);
  document.getElementById('clearBtn').addEventListener('click', clearPaper);
  document.getElementById('saveBtn').addEventListener('click', saveImage);

  const calmBtn = document.getElementById('calmBtn');
  calmBtn.setAttribute('aria-pressed', String(calm));
  calmBtn.addEventListener('click', () => {
    calm = !calm;
    calmBtn.setAttribute('aria-pressed', String(calm));
    announce(calm ? 'Calm mode on' : 'Calm mode off');
  });

  // Only offer Tilt on touch devices that report motion
  const tiltBtn = document.getElementById('tiltBtn');
  if ('DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches) {
    tiltBtn.hidden = false;
    tiltBtn.addEventListener('click', () => toggleTilt(tiltBtn));
  }
}

function announce(msg) {
  const s = document.getElementById('status');
  s.textContent = '';
  setTimeout(() => { s.textContent = msg; }, 30);
}
