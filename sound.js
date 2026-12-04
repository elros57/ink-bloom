// Ink Bloom sound: a soft tone that swells while ink spreads, a droplet when
// you touch the paper, and a quiet brush hiss while you drag.
// Plain Web Audio, no extra library. Sound never carries meaning on its own,
// so the app works the same with it muted.

class InkSound {
  constructor() {
    this.ctx = null;
    this.voice = null;      // the tone for the current hold
    this.brushGain = null;  // the hiss for dragging
    try {
      this.on = localStorage.getItem('inkbloom-sound') !== 'off';
    } catch (e) {
      this.on = true;
    }
  }

  // Audio can only start after a tap or key press, so this runs on the first one
  ensure() {
    if (!this.on) return false;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
      this.noise = this.makeNoise();
      this.makeBrush();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return true;
  }

  makeNoise() {
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  makeBrush() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const band = this.ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1600;
    band.Q.value = 0.7;
    this.brushGain = this.ctx.createGain();
    this.brushGain.gain.value = 0;
    src.connect(band).connect(this.brushGain).connect(this.master);
    src.start();
  }

  // A tiny filtered "plip" as the brush touches the paper
  droplet(freq) {
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const band = this.ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = freq;
    band.Q.value = 6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    src.connect(band).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + 0.15);
  }

  // Start the swelling tone. note = base pitch in Hz; water gets a breathier sound.
  start(note, isWater = false) {
    if (!this.ensure()) return;
    this.stop(0.3);
    const ctx = this.ctx, t = ctx.currentTime;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(isWater ? 0.05 : 0.07, t + 0.5);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(350, t);
    lp.Q.value = 0.4;
    lp.connect(g).connect(this.master);

    const sources = [];
    const addOsc = (type, freq, level, detune = 0) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      o.frequency.linearRampToValueAtTime(freq * 0.985, t + 6); // slow sink, like soaking in
      o.detune.value = detune;
      const og = ctx.createGain();
      og.gain.value = level;
      o.connect(og).connect(lp);
      o.start(t);
      sources.push(o);
    };

    if (isWater) {
      addOsc('sine', note, 0.35);
      const n = ctx.createBufferSource();       // soft rushing water
      n.buffer = this.noise;
      n.loop = true;
      const ng = ctx.createGain();
      ng.gain.value = 0.6;
      n.connect(ng).connect(lp);
      n.start(t);
      sources.push(n);
    } else {
      addOsc('sine', note, 1);
      addOsc('sine', note * 1.5, 0.45);          // a fifth above
      addOsc('triangle', note * 2, 0.15, 5);      // a touch of shimmer
    }

    this.droplet(isWater ? 900 : 2400);
    this.voice = { g, lp, sources };
  }

  // spread: 0 when the bloom starts, 1 at full size. The tone opens up as it grows.
  update(spread) {
    if (!this.voice) return;
    const t = this.ctx.currentTime;
    this.voice.lp.frequency.setTargetAtTime(350 + spread * 1500, t, 0.15);
  }

  stop(fade = 1.4) {
    if (!this.voice) return;
    const v = this.voice;
    this.voice = null;
    const t = this.ctx.currentTime;
    v.g.gain.cancelScheduledValues(t);
    v.g.gain.setValueAtTime(v.g.gain.value, t);
    v.g.gain.setTargetAtTime(0, t, fade / 4);
    v.sources.forEach((s) => s.stop(t + fade + 0.3));
  }

  // speed: pixels moved since the last pointer event
  brush(speed) {
    if (!this.on || !this.ensure()) return;
    const level = Math.min(speed / 40, 1) * 0.06;
    this.brushGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.04);
  }

  brushStop() {
    if (!this.brushGain) return;
    this.brushGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
  }

  toggle() {
    this.on = !this.on;
    if (!this.on) {
      this.stop(0.2);
      this.brushStop();
    }
    try { localStorage.setItem('inkbloom-sound', this.on ? 'on' : 'off'); } catch (e) { /* private mode */ }
    return this.on;
  }
}
