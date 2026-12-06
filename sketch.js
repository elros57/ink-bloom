// Ink Bloom — press and hold to let ink bloom across wet paper.
// p5.js global mode. See DESIGN.md for the design intent.
// Also uses sound.js (InkSound) and handsfree.js (HandsFree).

// ---------------- settings ----------------
const INKS = [
  { name: 'Sumi black', rgb: [28, 26, 30],  note: 130.81 },
  { name: 'Indigo',     rgb: [30, 72, 196], note: 146.83 },
  { name: 'Vermilion',  rgb: [222, 62, 40], note: 164.81 },
  { name: 'Moss',       rgb: [64, 132, 58], note: 196.0 },
  { name: 'Water',      water: true,        note: 220.0 },
  { name: 'Your colour', rgb: null, picked: true, note: 246.94 },  // picked from the camera
];
const UNDO_LIMIT = 12;
const DRAG_THRESHOLD = 6;   // px moved before a hold becomes a drag
const POOL_DELAY = 220;     // ms paused mid-drag before ink starts to pool
const WET_FRAMES = 70;      // frames ink keeps spreading after release

// ---------------- state ----------------
let paperTex;               // paper background (drawn once)
let ink;                    // the paper the ink builds up on (paper texture + ink)
let blooms = [];            // active Bloom objects
let undoStack = [];
let inkIndex = 0;
let holdBloom = null;       // the bloom currently under the finger
let hasInteracted = false;
let calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let cycleInks = false;      // hands-free option: next colour for each bloom

const sound = new InkSound();
let handsFree;              // created in setup (needs announce)
let picker;                 // camera colour picker (picker.js)

const pointer = {
  down: false, id: null,
  startX: 0, startY: 0, x: 0, y: 0,
  lastMoveTime: 0, mode: 'idle',   // 'idle' | 'hold' | 'drag'
  brushW: 10, source: null,        // 'touch' | 'keyboard' | 'handsfree'
};

// tilt.drift: wet ink drifts downhill. motionOn: the orientation listener is running.
const tilt = { drift: false, motionOn: false, x: 0, y: 0, baseBeta: null, baseGamma: null };

// ---------------- Bloom class ----------------
class Bloom {
  constructor(x, y, inkDef, startR = 4) {
    this.x = x;
    this.y = y;
    this.water = !!inkDef.water;
    this.rgb = inkDef.rgb;
    this.r = startR;
    this.maxR = min(width, height) * (this.water ? 0.24 : 0.32);
    this.growth = this.maxR / 80;   // bigger screens grow faster, so timing feels the same
    this.boost = 1;                 // hands-free modes can speed it up (louder breath, wider mouth)
    this.holding = true;
    this.wetFrames = 0;
    this.seed = random(1000);
    this.age = 0;
    this.alive = true;
  }

  get spread() { return this.r / this.maxR; }

  release() {
    this.holding = false;
    this.wetFrames = calm ? 20 : WET_FRAMES;
  }

  update() {
    this.age++;
    const room = max(1 - this.r / this.maxR, 0.02); // slows down as it nears full size
    if (this.holding) {
      this.r += this.growth * room * this.boost;
    } else if (this.wetFrames > 0) {
      const fade = this.wetFrames / WET_FRAMES;
      this.r += this.growth * 0.45 * fade * room;
      this.wetFrames--;
    } else {
      this.alive = false;
    }
    if (tilt.drift && !calm && !(handsFree && handsFree.mode === 'tilt')) {
      this.x += tilt.x * 0.9;       // wet ink drifts downhill
      this.y += tilt.y * 0.9;
    }
    this.r = min(this.r, this.maxR);
  }

  draw(g) {
    if (this.water) return this.soak(g);
    const [r, gr, b] = this.rgb;
    const spread = this.spread;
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

  // Water pushes the pigment outwards and lightens the middle,
  // leaving a darker rim, like a real watercolour "bloom".
  soak(g) {
    // Push pigment outwards (scale up slightly) and mix it back in
    waterMix(g, this.x, this.y, this.r, 1.035, 0, 0, 0.25);
    // Every few frames, lift a little pigment from the middle,
    // leaving the pushed pigment as a darker rim
    if (this.age % 6 !== 0) return;
    const ctx = g.drawingContext;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    const grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.r);
    grad.addColorStop(0, 'rgba(246,240,228,0.07)');
    grad.addColorStop(0.65, 'rgba(246,240,228,0.03)');
    grad.addColorStop(1, 'rgba(246,240,228,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(this.x - this.r, this.y - this.r, this.r * 2, this.r * 2);
    ctx.restore();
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

// Move ink that is already on the paper without adding any.
// Takes the area around (cx, cy), scales and shifts it, and blends it back in
// with weight k (strongest in the middle, fading to nothing at radius r):
//   new = old × (1 − k·w) + moved × k·w
// The paper layer is solid, so this simply pushes pigment around.
let waterTmp = null;
function waterMix(g, cx, cy, r, scale, dx, dy, k) {
  if (r < 2) return;
  const pd = g.pixelDensity();
  const R = Math.ceil(r * scale + Math.abs(dx) + Math.abs(dy) + 2);
  const size = Math.ceil(2 * R * pd);
  if (!waterTmp) waterTmp = document.createElement('canvas');
  if (waterTmp.width < size || waterTmp.height < size) { waterTmp.width = size; waterTmp.height = size; }
  const t = waterTmp.getContext('2d');

  // 1. moved copy, in a small canvas whose top-left is (cx − R, cy − R)
  t.setTransform(1, 0, 0, 1, 0, 0);
  t.globalCompositeOperation = 'source-over';
  t.clearRect(0, 0, waterTmp.width, waterTmp.height);
  t.setTransform(pd, 0, 0, pd, -(cx - R) * pd, -(cy - R) * pd);
  const x0 = Math.max(0, cx - r), y0 = Math.max(0, cy - r);
  const x1 = Math.min(g.width, cx + r), y1 = Math.min(g.height, cy + r);
  if (x1 - x0 < 1 || y1 - y0 < 1) return;
  t.drawImage(
    g.elt,
    x0 * pd, y0 * pd, (x1 - x0) * pd, (y1 - y0) * pd,
    cx + (x0 - cx) * scale + dx, cy + (y0 - cy) * scale + dy,
    (x1 - x0) * scale, (y1 - y0) * scale,
  );

  // 2. soft round weight: full in the middle, none at the edge
  const weight = (c, alpha) => {
    const gr = c.createRadialGradient(cx, cy, 0, cx, cy, r);
    gr.addColorStop(0, `rgba(0,0,0,${alpha})`);
    gr.addColorStop(0.6, `rgba(0,0,0,${alpha * 0.8})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    return gr;
  };
  t.globalCompositeOperation = 'destination-in';
  t.fillStyle = weight(t, 1);
  t.fillRect(cx - R, cy - R, 2 * R, 2 * R);

  // 3. lay the moved ink over the old with weight k·w
  const ctx = g.drawingContext;
  ctx.save();
  ctx.setTransform(pd, 0, 0, pd, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = k;
  ctx.drawImage(waterTmp, 0, 0, 2 * R * pd, 2 * R * pd, cx - R, cy - R, 2 * R, 2 * R);
  ctx.restore();
}

// ---------------- p5 ----------------
function setup() {
  pixelDensity(min(2, displayDensity()));
  const c = createCanvas(windowWidth, windowHeight);
  c.parent('stage');
  makePaper();
  ink = createGraphics(width, height);
  resetInk();

  const el = c.elt;
  el.addEventListener('pointerdown', onPointerDown);
  el.addEventListener('pointermove', onPointerMove);
  el.addEventListener('pointerup', onPointerUp);
  el.addEventListener('pointercancel', onPointerUp);
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  handsFree = new HandsFree(announce);
  picker = new ColourPicker(usePickedColour);
  setupUI();
}

function draw() {
  // Hands-free: the sensor decides where the brush is and whether it blooms
  // (paused while the colour picker is open)
  if (handsFree.mode !== 'off' && !picker.isOpen) driveHandsFree();

  // Pause mid-drag → ink pools where the brush stopped
  if (pointer.down && pointer.mode === 'drag' && !holdBloom &&
      millis() - pointer.lastMoveTime > POOL_DELAY) {
    startBloom(pointer.x, pointer.y, pointer.brushW / 2);
  }
  if (pointer.mode === 'drag' && millis() - pointer.lastMoveTime > 80) sound.brushStop();
  if (holdBloom) sound.update(holdBloom.spread);

  // Multiply: colours mix where they overlap, like layers of real ink
  ink.blendMode(MULTIPLY);
  for (const b of blooms) {
    b.update();
    b.draw(ink);
  }
  ink.blendMode(BLEND);
  blooms = blooms.filter((b) => b.alive);

  image(ink, 0, 0, width, height);

  drawWetSheen();
  if (handsFree.mode !== 'off') drawBrushCursor();
}

function driveHandsFree() {
  handsFree.update();
  const hf = handsFree;
  if (hf.active && !pointer.down) {
    pointer.source = 'handsfree';
    beginStroke(hf.x, hf.y);
  } else if (hf.active && pointer.source === 'handsfree') {
    moveStroke(hf.x, hf.y);
  } else if (!hf.active && pointer.source === 'handsfree') {
    endStroke();
  }
  if (holdBloom && pointer.source === 'handsfree') holdBloom.boost = hf.boost;
}

// Water leaves no colour of its own, so show where the paper is wet
function drawWetSheen() {
  for (const b of blooms) {
    if (!b.water) continue;
    const fade = b.holding ? 1 : b.wetFrames / WET_FRAMES;
    noStroke();
    fill(150, 185, 215, 22 * fade);
    circle(b.x, b.y, b.r * 2);
    noFill();
    stroke(110, 150, 190, 70 * fade);
    strokeWeight(1.2);
    circle(b.x, b.y, b.r * 2);
  }
}

// The ring that shows where a hands-free brush is
function drawBrushCursor() {
  const hf = handsFree;
  const def = INKS[inkIndex];
  const col = def.water ? [70, 120, 170] : def.rgb;
  const lost = (hf.mode === 'hand' || hf.mode === 'head') && !hf.found;
  push();
  noFill();
  strokeWeight(2);
  if (lost) {
    stroke(120, 110, 100, 120);
    drawingContext.setLineDash([4, 5]);
  } else {
    stroke(col[0], col[1], col[2], 200);
  }
  circle(hf.x, hf.y, hf.active ? 16 : 30);
  drawingContext.setLineDash([]);
  if (hf.mode === 'tilt' && !hf.active && hf.dwellProgress > 0.05) {
    stroke(col[0], col[1], col[2], 230);            // dwell progress arc
    strokeWeight(3);
    arc(hf.x, hf.y, 42, 42, -HALF_PI, -HALF_PI + TWO_PI * hf.dwellProgress);
  }
  if (hf.mode === 'blow' && !hf.active && hf.level) {
    noStroke();                                     // breath meter dot
    fill(col[0], col[1], col[2], 60);
    circle(hf.x, hf.y, 8 + min(hf.level * 400, 22));
  }
  pop();
}

function windowResized() {
  const old = ink;
  resizeCanvas(windowWidth, windowHeight);
  makePaper();
  ink = createGraphics(width, height);
  resetInk();
  ink.image(old, 0, 0, old.width, old.height); // keep the painting, unscaled
  old.remove();
}

// A fresh sheet: the paper texture, with no ink
function resetInk() {
  ink.blendMode(BLEND);
  ink.image(paperTex, 0, 0, width, height);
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
  const def = INKS[inkIndex];
  holdBloom = new Bloom(x, y, def, startR);
  blooms.push(holdBloom);
  sound.start(def.note, !!def.water);
}

function releaseBloom() {
  if (holdBloom) {
    holdBloom.release();
    sound.stop();
  }
  holdBloom = null;
}

// Slow = thick, fast = thin, like a real brush. Water smudges instead.
function brush(x0, y0, x1, y1) {
  const d = dist(x0, y0, x1, y1);
  const scale = min(width, height) / 500;
  const target = constrain(map(d, 0, 40, 16, 3), 3, 16) * max(scale, 0.8);
  pointer.brushW = lerp(pointer.brushW, target, 0.25);
  const w = pointer.brushW;
  sound.brush(d);

  if (INKS[inkIndex].water) {
    // Drag existing ink a little way along the stroke (a wet smudge)
    const steps = max(1, floor(d / 4));
    const ux = d ? (x1 - x0) / d : 0, uy = d ? (y1 - y0) / d : 0;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      waterMix(ink, lerp(x0, x1, t), lerp(y0, y1, t), w * 1.8, 1, ux * 3, uy * 3, 0.5);
    }
    return;
  }

  const [r, g, b] = INKS[inkIndex].rgb;
  const steps = max(1, floor(d / 2));
  ink.blendMode(MULTIPLY);
  ink.noStroke();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = lerp(x0, x1, t), y = lerp(y0, y1, t);
    for (let j = 0; j < 3; j++) {
      ink.fill(r, g, b, 22);
      ink.circle(x + random(-1, 1) * w * 0.15, y + random(-1, 1) * w * 0.15, w * random(0.7, 1.05));
    }
  }
  ink.blendMode(BLEND);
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
  if (navigator.vibrate && pointer.source === 'touch') navigator.vibrate(8);
  if (!hasInteracted) {
    hasInteracted = true;
    document.getElementById('hint').classList.add('gone');
  }
}

function moveStroke(x, y) {
  if (pointer.mode === 'hold' &&
      dist(x, y, pointer.startX, pointer.startY) > DRAG_THRESHOLD) {
    pointer.mode = 'drag';
    releaseBloom();
  }
  if (pointer.mode === 'drag') {
    if (holdBloom && dist(x, y, holdBloom.x, holdBloom.y) > 4) releaseBloom();
    if (dist(x, y, pointer.x, pointer.y) > 0.5) {
      brush(pointer.x, pointer.y, x, y);
      pointer.lastMoveTime = millis();
    }
  }
  pointer.x = x;
  pointer.y = y;
}

function endStroke() {
  releaseBloom();
  sound.brushStop();
  const wasHandsFree = pointer.source === 'handsfree';
  pointer.down = false;
  pointer.id = null;
  pointer.mode = 'idle';
  pointer.source = null;
  if (wasHandsFree && cycleInks) setInk((inkIndex + 1) % 4, true); // skip Water
}

// ---------------- pointer input (mouse, touch, pen) ----------------
function onPointerDown(e) {
  if (pointer.down) return;            // one finger (or hands-free brush) at a time
  e.preventDefault();
  e.target.setPointerCapture(e.pointerId);
  pointer.id = e.pointerId;
  pointer.source = 'touch';
  beginStroke(e.offsetX, e.offsetY);
}

function onPointerMove(e) {
  // Hovering the mouse aims the hands-free brush in blow mode
  if (!pointer.down && handsFree && handsFree.mode === 'blow' && e.pointerType === 'mouse') {
    handsFree.steer(e.offsetX, e.offsetY);
  }
  if (!pointer.down || e.pointerId !== pointer.id) return;
  moveStroke(e.offsetX, e.offsetY);
}

function onPointerUp(e) {
  if (e.pointerId !== pointer.id) return;
  endStroke();
}

// ---------------- keyboard ----------------
window.addEventListener('keydown', (e) => {
  if (picker && picker.isOpen) return;     // the picker handles its own keys
  if (e.target.closest && e.target.closest('.hf-panel') && e.key !== 'Escape') return;
  if (e.code === 'Space' && !e.repeat && !pointer.down) {
    e.preventDefault();
    let x = width / 2, y = height / 2;
    if (handsFree.mode !== 'off') { x = handsFree.x; y = handsFree.y; }
    else if (mouseX > 0 && mouseX < width && mouseY > 0 && mouseY < height) { x = mouseX; y = mouseY; }
    pointer.source = 'keyboard';
    beginStroke(x, y);
  } else if (e.key.startsWith('Arrow') && handsFree.mode !== 'off') {
    // Arrow keys aim the hands-free brush
    e.preventDefault();
    const step = e.shiftKey ? 40 : 12;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    handsFree.steer(handsFree.x + dx, handsFree.y + dy);
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
  } else if (e.key === 's' || e.key === 'S') {
    saveImage();
  } else if (e.key === 'm' || e.key === 'M') {
    toggleSound();
  } else if (e.key === 'h' || e.key === 'H') {
    togglePanel();
  } else if (e.key === 'Escape') {
    if (!document.getElementById('hfPanel').hidden) togglePanel(false);
    else if (handsFree.mode !== 'off') setHandsFree('off');
  } else if (['1', '2', '3', '4', '5'].includes(e.key)) {
    setInk(Number(e.key) - 1);
  } else if (e.key === '6') {
    pickSwatch();
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && pointer.source === 'keyboard') endStroke();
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
  releaseBloom();
  resetInk();
  ink.image(snap.img, 0, 0, snap.w, snap.h);
  announce('Undone');
}

function clearPaper() {
  pushUndo();
  blooms = [];
  releaseBloom();
  resetInk();
  announce('Paper cleared. Undo to bring it back.');
}

function saveImage() {
  // Save the painting without the hands-free cursor or wet sheen
  const out = createGraphics(width, height);
  out.image(ink, 0, 0, width, height);
  save(out, 'ink-bloom.png');
  out.remove();
  announce('Saved as image');
}

// ---------------- motion (phones) ----------------
// Used by the Tilt button (ink drifts) and the Tilt brush hands-free mode.
async function enableMotion() {
  if (tilt.motionOn) return true;
  if (typeof DeviceOrientationEvent === 'undefined') return false;
  // iPhone/iPad: must ask permission from a tap
  if (typeof DeviceOrientationEvent.requestPermission === 'function') {
    try {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res !== 'granted') return false;
    } catch (err) {
      return false;
    }
  }
  tilt.baseBeta = tilt.baseGamma = null;   // calibrate to how they hold the phone now
  window.addEventListener('deviceorientation', onOrient);
  tilt.motionOn = true;
  return true;
}

async function toggleTilt(btn) {
  if (tilt.drift) {
    tilt.drift = false;
    btn.setAttribute('aria-pressed', 'false');
    return announce('Tilt off');
  }
  if (!(await enableMotion())) return announce('Tilt needs motion permission');
  tilt.baseBeta = tilt.baseGamma = null;
  tilt.drift = true;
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
  if (angle === 90)                        [x, y] = [y, -x];
  else if (angle === -90 || angle === 270) [x, y] = [-y, x];
  else if (angle === 180)                  [x, y] = [-x, -y];
  tilt.x = x;
  tilt.y = y;
}

// ---------------- UI ----------------
const HF_HELP = {
  off: 'Choose a way to paint without touching the screen.',
  blow: 'Blow or hum into the microphone. Longer and louder makes a bigger bloom. Aim with the mouse or arrow keys, or let each breath land somewhere new.',
  hand: 'Show one hand to the camera. Move it to steer, pinch thumb and index finger to bloom, keep pinching and move to paint.',
  head: 'Turn your head to steer. Open your mouth to bloom; keep it open and move to paint.',
  tilt: 'Tilt the phone to roll the brush. Hold still for a moment and ink blooms where it rests.',
};

// The 6th swatch: first tap opens the camera picker; later taps choose
// the picked colour, and a tap while it is chosen picks a new one.
function pickSwatch() {
  if (!INKS[5].rgb || inkIndex === 5) return openPicker();
  setInk(5);
  announce('Ink: your colour. Tap it again to pick a new one.');
}

function openPicker() {
  if (pointer.down) endStroke();
  togglePanel(false);
  // The camera can only be used by one thing at a time on most phones
  if (handsFree.mode === 'hand' || handsFree.mode === 'head') {
    setHandsFree('off');
    announce('Hands-free camera turned off while picking a colour');
  }
  picker.open();
}

function usePickedColour(rgb) {
  // A touch deeper, so light colours still show when layered on paper
  INKS[5].rgb = rgb.map((v) => Math.round(v * 0.9));
  const sw = document.querySelector('.swatch[data-ink="5"]');
  sw.style.setProperty('--c', `rgb(${rgb.join(',')})`);
  sw.classList.add('has-colour');
  sw.setAttribute('aria-label', `Your colour, picked from the camera: red ${rgb[0]}, green ${rgb[1]}, blue ${rgb[2]}. Tap again to pick a new one (6)`);
  setInk(5, true);
  const light = rgb[0] + rgb[1] + rgb[2] > 600;
  announce(light ? 'Colour picked. Very light colours show softly on the paper.' : 'Colour picked: now painting with your colour');
}

function setInk(i, quiet = false) {
  inkIndex = i;
  document.querySelectorAll('.swatch').forEach((s) =>
    s.setAttribute('aria-pressed', String(Number(s.dataset.ink) === i)));
  if (!quiet) announce('Ink: ' + INKS[i].name);
}

function toggleSound() {
  const on = sound.toggle();
  document.getElementById('soundBtn').setAttribute('aria-pressed', String(on));
  announce(on ? 'Sound on' : 'Sound off');
}

function togglePanel(force) {
  const panel = document.getElementById('hfPanel');
  const btn = document.getElementById('hfBtn');
  const open = force === undefined ? panel.hidden : force;
  panel.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  // Sit just above the toolbar, however many rows it wraps onto
  const bar = document.querySelector('.toolbar').getBoundingClientRect();
  panel.style.bottom = (window.innerHeight - bar.top + 10) + 'px';
  if (open) {
    const current = panel.querySelector('[aria-pressed="true"]') || panel.querySelector('button');
    current.focus();
  }
}

async function setHandsFree(mode) {
  if (pointer.source === 'handsfree') endStroke();
  const buttons = document.querySelectorAll('.hf-option');
  buttons.forEach((b) => { b.disabled = true; });
  document.getElementById('hfHelp').textContent = HF_HELP[mode];
  const ok = await handsFree.setMode(mode);
  const finalMode = ok ? mode : 'off';
  buttons.forEach((b) => {
    b.disabled = false;
    b.setAttribute('aria-pressed', String(b.dataset.mode === finalMode));
  });
  const hfBtn = document.getElementById('hfBtn');
  hfBtn.classList.toggle('on', finalMode !== 'off');
  const label = finalMode === 'off' ? '' : document.querySelector(`.hf-option[data-mode="${finalMode}"]`).textContent;
  hfBtn.textContent = finalMode === 'off' ? 'Hands-free' : label;   // short, so the toolbar fits on phones
  hfBtn.setAttribute('aria-label', finalMode === 'off' ? 'Hands-free modes (H)' : 'Hands-free: ' + label + ' on (H)');
  if (!ok) document.getElementById('hfHelp').textContent = HF_HELP.off;
  // Close the panel once a mode is running, so the brush ring isn't hidden behind it
  if (ok && finalMode !== 'off') setTimeout(() => togglePanel(false), 1800);
  if (finalMode !== 'off' && !hasInteracted) {
    hasInteracted = true;
    document.getElementById('hint').classList.add('gone');
  }
}

function setupUI() {
  document.querySelectorAll('.swatch').forEach((s) =>
    s.addEventListener('click', () => {
      if (Number(s.dataset.ink) === 5) pickSwatch(); else setInk(Number(s.dataset.ink));
    }));
  // Home: check first if there is a painting that would be lost
  document.getElementById('homeBtn').addEventListener('click', (e) => {
    if (undoStack.length > 0 &&
        !window.confirm('Go back to the start page? Your painting will be lost unless you save it first.')) {
      e.preventDefault();
      return;
    }
    if (handsFree) handsFree.stop();   // switch off camera or microphone before leaving
  });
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

  const soundBtn = document.getElementById('soundBtn');
  soundBtn.setAttribute('aria-pressed', String(sound.on));
  soundBtn.addEventListener('click', toggleSound);

  const touchPhone = 'DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches;

  // Only offer Tilt on touch devices that report motion
  const tiltBtn = document.getElementById('tiltBtn');
  if (touchPhone) {
    tiltBtn.hidden = false;
    tiltBtn.addEventListener('click', () => toggleTilt(tiltBtn));
  }

  // Hands-free panel
  document.getElementById('hfBtn').addEventListener('click', () => togglePanel());
  document.getElementById('hfClose').addEventListener('click', () => togglePanel(false));
  document.querySelectorAll('.hf-option').forEach((b) => {
    if (b.dataset.mode === 'tilt' && !touchPhone) b.hidden = true;
    b.addEventListener('click', () => setHandsFree(b.dataset.mode));
  });
  const cycle = document.getElementById('hfCycle');
  cycle.addEventListener('change', () => { cycleInks = cycle.checked; });
}

let toastTimer = null;
function announce(msg) {
  // Visible message at the top, so feedback shows even with the panel closed
  const toast = document.getElementById('toast');
  if (toast) {
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
  }
  const s = document.getElementById('status');
  s.textContent = '';
  setTimeout(() => { s.textContent = msg; }, 30);
  const live = document.getElementById('hfStatus');
  if (live) live.textContent = msg;
}
