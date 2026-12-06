// Ink Bloom colour picker: point the camera at something and paint with its colour.
// Based on the class "Colour Picker" exercise: sample the centre of the camera,
// fill the background with that colour, switch front/back cameras, and pick
// black or white text by brightness. Improvements: averages a small square
// (steadier colour), mirrors the front camera, labelled buttons, and a message
// if the camera is blocked.

class ColourPicker {
  constructor(onPick) {
    this.onPick = onPick;          // called with [r, g, b] when "Use this colour" is pressed
    this.isFrontCamera = false;    // start with the back camera, like the exercise
    this.stream = null;
    this.raf = null;
    this.rgb = null;
    this.el = document.getElementById('picker');
    this.video = document.getElementById('pickVideo');
    this.value = document.getElementById('pickValue');
    this.sample = document.createElement('canvas');   // small canvas for reading pixels
    this.sample.width = this.sample.height = 12;
    this.sctx = this.sample.getContext('2d', { willReadFrequently: true });

    document.getElementById('pickSwitch').addEventListener('click', () => this.toggleCamera());
    document.getElementById('pickUse').addEventListener('click', () => this.use());
    document.getElementById('pickCancel').addEventListener('click', () => this.close());
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); this.close(); }
    });
  }

  get isOpen() { return !this.el.hidden; }

  open() {
    this.el.hidden = false;
    this.rgb = null;
    this.el.style.background = '';
    this.setText('Starting camera…', false);
    document.getElementById('pickUse').disabled = true;
    document.getElementById('pickSwitch').focus();
    this.initialiseCamera();
  }

  close() {
    this.stopCamera();
    this.el.hidden = true;
    document.querySelector('.swatch[data-ink="5"]').focus();
  }

  // Start (or restart) the camera on the chosen side
  async initialiseCamera() {
    // Switch the running camera off properly first: iPhones often refuse to
    // open the other camera otherwise (same as the exercise)
    this.stopCamera();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return this.setText('This browser cannot use the camera.', false);
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: this.isFrontCamera ? 'user' : 'environment' },
        audio: false,
      });
    } catch (err) {
      const blocked = err.name === 'NotAllowedError' || err.name === 'SecurityError';
      return this.setText(blocked
        ? 'Camera blocked. Allow the camera in your browser settings, then try again.'
        : 'No camera found on this device.', false);
    }
    if (this.el.hidden) return this.stopCamera();   // closed while starting
    this.video.srcObject = this.stream;
    // Mirror the front camera so it moves like a mirror
    this.video.classList.toggle('mirrored', this.isFrontCamera);
    try { await this.video.play(); } catch (e) { /* plays once data arrives */ }
    this.loop();
  }

  stopCamera() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  toggleCamera() {
    this.isFrontCamera = !this.isFrontCamera;
    this.setText('Switching camera…', false);
    this.initialiseCamera();
  }

  loop() {
    // readyState 2 or more means at least one frame is ready
    if (this.video.readyState >= 2 && this.video.videoWidth) {
      const vw = this.video.videoWidth, vh = this.video.videoHeight;
      const size = Math.max(8, Math.round(Math.min(vw, vh) * 0.04));  // a small square in the middle
      this.sctx.drawImage(this.video, (vw - size) / 2, (vh - size) / 2, size, size, 0, 0, 12, 12);
      const px = this.sctx.getImageData(0, 0, 12, 12).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < px.length; i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; }
      const n = px.length / 4;
      const now = [r / n, g / n, b / n];
      // Smooth over a few frames so the colour doesn't flicker
      this.rgb = this.rgb ? this.rgb.map((v, i) => v + (now[i] - v) * 0.25) : now;
      const [R, G, B] = this.rgb.map(Math.round);
      this.el.style.background = `rgb(${R}, ${G}, ${B})`;   // fill the screen with it
      this.setText(`R ${R}  G ${G}  B ${B}`, R + G + B > 382);
      document.getElementById('pickUse').disabled = false;
    }
    this.raf = requestAnimationFrame(() => this.loop());
  }

  // Black text on bright colours, white text on dark ones (rule from the exercise)
  setText(msg, bright) {
    this.value.textContent = msg;
    this.el.classList.toggle('on-bright', !!bright);
  }

  use() {
    if (!this.rgb) return;
    const picked = this.rgb.map(Math.round);
    this.close();
    this.onPick(picked);
  }
}
