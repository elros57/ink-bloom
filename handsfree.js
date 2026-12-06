// Ink Bloom hands-free modes: paint without touching the screen.
//   blow  – blow or hum into the microphone to bloom
//   hand  – camera: move your hand to steer, pinch to bloom
//   head  – camera: turn your head to steer, open your mouth to bloom
//   tilt  – phone: tilt to roll the brush, hold still to bloom (dwell)
// Each mode gives the sketch a brush position (x, y), whether it is blooming
// (active) and how strongly (boost). Camera and microphone are processed on the
// device only; nothing is uploaded.

const VISION_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const HAND_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const SEG_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';
const DWELL_FRAMES = 36;   // about 0.6 s of stillness before a tilt-brush bloom

class HandsFree {
  constructor(onStatus) {
    this.onStatus = onStatus;
    this.mode = 'off';
    this.x = 0; this.y = 0;      // smoothed brush position
    this.tx = 0; this.ty = 0;    // target from the sensor
    this.vx = 0; this.vy = 0;    // tilt-brush velocity
    this.active = false;
    this.boost = 1;
    this.found = false;          // camera can see a hand or face
    this.still = 0;              // dwell counter for tilt brush
    this.lastSteer = -1e9;
    this.stream = null;
    this.landmarker = null;
    this.camRaf = null;
  }

  get dwellProgress() { return Math.min(this.still / DWELL_FRAMES, 1); }

  async setMode(mode) {
    // iPhones and Safari only allow audio and motion to start straight after a
    // tap, so start those now, before any waiting
    let micCtx = null, motion = null;
    if (mode === 'blow') {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) { micCtx = new AC(); micCtx.resume(); }
    }
    if (mode === 'tilt') motion = enableMotion();

    await this.stop();
    if (mode === 'off') {
      this.onStatus('Hands-free off');
      return true;
    }
    this.tx = this.x = width / 2;
    this.ty = this.y = height * 0.4;   // above the toolbar and panel
    try {
      if (mode === 'blow') await this.startMic(micCtx);
      else if (mode === 'hand' || mode === 'head') await this.startCamera(mode);
      else if (mode === 'tilt') {
        const ok = await motion;
        if (!ok) throw new Error('Tilt brush needs motion permission. On iPhone, tap Tilt brush again and choose Allow.');
      }
      this.mode = mode;
      return true;
    } catch (err) {
      if (micCtx && micCtx !== this.micCtx) { try { micCtx.close(); } catch (e) { /* ignore */ } }
      await this.stop();
      const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      const offline = err && /fetch|import|network|load/i.test(err.message || '');
      this.onStatus(denied
        ? 'Permission was not given, so hands-free is off. You can allow it in your browser settings.'
        : offline
          ? 'Could not load the tracking model. Check your internet connection and try again.'
          : (err.message || 'This mode is not available on this device.'));
      return false;
    }
  }

  async stop() {
    this.mode = 'off';
    this.active = false;
    this.found = false;
    this.boost = 1;
    if (this.camRaf) cancelAnimationFrame(this.camRaf);
    this.camRaf = null;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.landmarker) { try { this.landmarker.close(); } catch (e) { /* already closed */ } }
    this.landmarker = null;
    if (this.segmenter) { try { this.segmenter.close(); } catch (e) { /* already closed */ } }
    this.segmenter = null;
    this.mask = null;
    this.vctx = null;
    if (this.micCtx) { try { await this.micCtx.close(); } catch (e) { /* ignore */ } }
    this.micCtx = null;
    const cam = document.getElementById('cam');
    cam.srcObject = null;
    document.getElementById('camView').hidden = true;
  }

  // Mouse hover or arrow keys aim the brush in blow mode (and nudge it in others)
  steer(x, y) {
    this.tx = constrain(x, 0, width);
    this.ty = constrain(y, 0, height);
    if (this.mode === 'blow' || this.mode === 'tilt') { this.x = this.tx; this.y = this.ty; }
    this.lastSteer = millis();
  }

  // Called once per p5 frame
  update() {
    if (this.mode === 'blow') this.updateBlow();
    else if (this.mode === 'tilt') this.updateTilt();
    else if (this.mode === 'hand' || this.mode === 'head') {
      this.x = lerp(this.x, this.tx, 0.35);
      this.y = lerp(this.y, this.ty, 0.35);
      if (!this.found) this.active = false;
    }
  }

  // ---------------- blow ----------------
  async startMic(ctx) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('This browser cannot use the microphone.');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const AC = window.AudioContext || window.webkitAudioContext;
    this.micCtx = ctx || new AC();
    if (this.micCtx.state === 'suspended') this.micCtx.resume();
    const src = this.micCtx.createMediaStreamSource(this.stream);
    this.analyser = this.micCtx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.buf = new Float32Array(this.analyser.fftSize);
    src.connect(this.analyser);
    this.level = 0;
    this.floor = null;
    this.floorFrames = 0;
    this.quiet = 0;
    this.onStatus('Blow mode on: listening for 1 second to learn the room, then blow or hum.');
  }

  updateBlow() {
    if (!this.analyser) return;
    if (this.micCtx.state === 'suspended') this.micCtx.resume();
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
    const rms = Math.sqrt(sum / this.buf.length);
    this.level = lerp(this.level, rms, 0.3);

    // Learn the room's background noise for the first second
    if (this.floorFrames < 60) {
      this.floor = this.floor === null ? rms : lerp(this.floor, rms, 0.1);
      this.floorFrames++;
      if (this.floorFrames === 60) this.onStatus('Ready: blow or hum to bloom.');
      return;
    }
    const on = Math.max(0.02, this.floor * 4);   // low enough for a gentle hum
    const off = on * 0.55;

    if (!this.active && this.level > on) {
      // If nobody has aimed recently, each new breath lands somewhere nearby
      if (millis() - this.lastSteer > 3000 && blooms.length + undoStack.length > 0) {
        const reach = Math.min(width, height) * 0.28;
        this.x = constrain(this.x + random(-reach, reach), width * 0.12, width * 0.88);
        this.y = constrain(this.y + random(-reach, reach), height * 0.12, height * 0.75);
      }
      this.active = true;
      this.quiet = 0;
    } else if (this.active) {
      this.quiet = this.level < off ? this.quiet + 1 : 0;
      if (this.quiet > 8) this.active = false;
    }
    // Louder breath = faster spreading
    this.boost = 0.3 + constrain((this.level - off) / (on * 3), 0, 1) * 2.4;
  }

  // ---------------- tilt brush ----------------
  updateTilt() {
    this.vx = (this.vx + tilt.x * 0.7) * 0.9;
    this.vy = (this.vy + tilt.y * 0.7) * 0.9;
    this.x += this.vx;
    this.y += this.vy;
    const m = 20;
    if (this.x < m || this.x > width - m) { this.vx *= -0.4; this.x = constrain(this.x, m, width - m); }
    if (this.y < m || this.y > height - m) { this.vy *= -0.4; this.y = constrain(this.y, m, height - m); }
    const speed = Math.hypot(this.vx, this.vy);
    if (this.active) {
      if (speed > 1.6) { this.active = false; this.still = 0; }
    } else {
      this.still = speed < 0.35 ? this.still + 1 : 0;
      if (this.still >= DWELL_FRAMES) this.active = true;
    }
    this.boost = 1;
  }

  // ---------------- camera (hand + head) ----------------
  async startCamera(mode) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('This browser cannot use the camera.');
    }
    this.onStatus('Starting the camera…');
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    const cam = document.getElementById('cam');
    cam.srcObject = this.stream;
    await cam.play();

    this.onStatus('Loading the tracking model (first time can take a few seconds)…');
    const vision = await import(VISION_URL + '/vision_bundle.mjs');
    const fileset = await vision.FilesetResolver.forVisionTasks(VISION_URL + '/wasm');
    const make = async (delegate) => (mode === 'hand'
      ? vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: HAND_MODEL, delegate },
        runningMode: 'VIDEO', numHands: 1,
      })
      : vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL, delegate },
        runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true,
      }));
    try {
      this.landmarker = await make('GPU');
    } catch (e) {
      this.landmarker = await make('CPU');
    }
    if (!this.stream) return;   // stopped while loading

    // Background blur for the preview: find the person, blur everything else
    try {
      this.segmenter = await vision.ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: SEG_MODEL, delegate: 'GPU' },
        runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false,
      });
    } catch (e) {
      this.segmenter = null;   // preview falls back to a fully blurred image
    }
    if (!this.stream) return;
    this.setupPreview(cam);

    this.onStatus(mode === 'hand'
      ? 'Hand mode on: move your hand to steer, pinch thumb and finger to bloom.'
      : 'Head mode on: turn your head to steer, open your mouth to bloom.');
    let lastTime = -1;
    const loop = () => {
      if (!this.landmarker) return;
      if (cam.readyState >= 2 && cam.currentTime !== lastTime) {
        lastTime = cam.currentTime;
        try {
          const res = this.landmarker.detectForVideo(cam, performance.now());
          if (mode === 'hand') this.readHand(res); else this.readHead(res);
          this.renderPreview(cam, ++this.frameNo);
        } catch (e) { /* skip a frame */ }
      }
      this.camRaf = requestAnimationFrame(loop);
    };
    loop();
  }

  // ---------------- camera preview with blurred background ----------------
  setupPreview(cam) {
    const vw = cam.videoWidth || 640, vh = cam.videoHeight || 480;
    this.view = document.getElementById('camView');
    this.view.width = 240;
    this.view.height = Math.round(240 * vh / vw);
    this.vctx = this.view.getContext('2d');
    this.small = document.createElement('canvas');      // tiny copy, scaled up = blur
    this.small.width = 24;
    this.small.height = Math.round(24 * vh / vw);
    this.person = document.createElement('canvas');     // the sharp person layer
    this.person.width = this.view.width;
    this.person.height = this.view.height;
    this.maskCanvas = document.createElement('canvas');
    this.frameNo = 0;
    this.view.hidden = false;
  }

  renderPreview(cam, frameNo) {
    if (!this.vctx) return;
    const W = this.view.width, H = this.view.height, ctx = this.vctx;

    // 1. Blurred room: shrink the frame right down, then stretch it back up
    const sctx = this.small.getContext('2d');
    sctx.drawImage(cam, 0, 0, this.small.width, this.small.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.small, 0, 0, W, H);

    if (!this.segmenter) return;   // no person model: whole preview stays blurred

    // 2. Find the person (every second frame is enough)
    if (frameNo % 2 === 0 || !this.mask) {
      this.segmenter.segmentForVideo(cam, performance.now(), (result) => {
        const m = result.confidenceMasks && result.confidenceMasks[0];
        if (!m) return;
        const data = m.getAsFloat32Array();
        if (this.maskCanvas.width !== m.width || this.maskCanvas.height !== m.height) {
          this.maskCanvas.width = m.width;
          this.maskCanvas.height = m.height;
          this.maskImage = new ImageData(m.width, m.height);
        }
        const px = this.maskImage.data;
        for (let i = 0; i < data.length; i++) {
          px[i * 4 + 3] = Math.min(255, Math.max(0, (data[i] - 0.25) * 2 * 255));
        }
        this.maskCanvas.getContext('2d').putImageData(this.maskImage, 0, 0);
        this.mask = true;
      });
    }
    if (!this.mask) return;

    // 3. Sharp person on top of the blurred room
    const pctx = this.person.getContext('2d');
    pctx.globalCompositeOperation = 'source-over';
    pctx.clearRect(0, 0, W, H);
    pctx.drawImage(cam, 0, 0, W, H);
    pctx.globalCompositeOperation = 'destination-in';
    pctx.drawImage(this.maskCanvas, 0, 0, W, H);
    ctx.drawImage(this.person, 0, 0);
  }

  setFound(found, what) {
    if (found !== this.found) this.onStatus(found ? what + ' found' : 'No ' + what.toLowerCase() + ' in view');
    this.found = found;
  }

  // Map a 0–1 camera coordinate (mirrored, like a mirror) onto the paper
  toPaper(nx, ny, lo, hi) {
    const mx = 1 - nx;
    this.tx = constrain(map(mx, lo, hi, 0, width), 0, width);
    this.ty = constrain(map(ny, lo, hi, 0, height), 0, height);
  }

  readHand(res) {
    const lm = res.landmarks && res.landmarks[0];
    this.setFound(!!lm, 'Hand');
    if (!lm) return;
    // Point between thumb tip and index tip: stays steady while pinching
    const px = (lm[4].x + lm[8].x) / 2, py = (lm[4].y + lm[8].y) / 2;
    this.toPaper(px, py, 0.2, 0.8);
    const handSize = Math.hypot(lm[0].x - lm[9].x, lm[0].y - lm[9].y) || 0.1;
    const pinch = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y) / handSize;
    if (!this.active && pinch < 0.28) this.active = true;
    else if (this.active && pinch > 0.42) this.active = false;
    this.boost = 1;
  }

  readHead(res) {
    const face = res.faceLandmarks && res.faceLandmarks[0];
    this.setFound(!!face, 'Face');
    if (!face) return;
    const nose = face[1];
    this.toPaper(nose.x, nose.y, 0.32, 0.68);   // small head turns cover the whole paper
    let jaw = 0;
    const shapes = res.faceBlendshapes && res.faceBlendshapes[0];
    if (shapes) {
      const c = shapes.categories.find((k) => k.categoryName === 'jawOpen');
      if (c) jaw = c.score;
    }
    if (!this.active && jaw > 0.35) this.active = true;
    else if (this.active && jaw < 0.2) this.active = false;
    this.boost = 0.6 + constrain(jaw, 0, 1) * 1.6;   // wider mouth = faster bloom
  }
}
