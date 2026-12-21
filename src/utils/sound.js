class SoundManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.hasManualOverride = false;

    // Master signal chain nodes
    this.masterGain = null;
    this.compressor = null;
    this.lowShelf = null;
    this.highShelf = null;
    this.delayInput = null;
    this.delayWet = null;
    this.noiseBuffer = null;
  }

  ensureContext() {
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Master EQ -> Dynamics Compressor -> Master Gain -> Destination
      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = 'lowshelf';
      lowShelf.frequency.value = 130;
      lowShelf.gain.value = 2.0;

      const highShelf = ctx.createBiquadFilter();
      highShelf.type = 'highshelf';
      highShelf.frequency.value = 4800;
      highShelf.gain.value = 2.5;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.14;

      const masterGain = ctx.createGain();
      masterGain.gain.value = 0.9;

      // Short, warm studio slap/echo bus (filtered so it never muddies speech)
      const delayInput = ctx.createGain();
      delayInput.gain.value = 0.22;

      const delayL = ctx.createDelay(0.5);
      const delayR = ctx.createDelay(0.5);
      delayL.delayTime.value = 0.085;
      delayR.delayTime.value = 0.128;

      const fbL = ctx.createGain();
      const fbR = ctx.createGain();
      fbL.gain.value = 0.24;
      fbR.gain.value = 0.22;

      const dampL = ctx.createBiquadFilter();
      const dampR = ctx.createBiquadFilter();
      dampL.type = 'lowpass';
      dampR.type = 'lowpass';
      dampL.frequency.value = 2600;
      dampR.frequency.value = 2300;

      const merger = ctx.createChannelMerger(2);
      const delayWet = ctx.createGain();
      delayWet.gain.value = 0.32;

      delayInput.connect(delayL);
      delayInput.connect(delayR);

      delayL.connect(dampL);
      dampL.connect(fbL);
      fbL.connect(delayL);

      delayR.connect(dampR);
      dampR.connect(fbR);
      fbR.connect(delayR);

      dampL.connect(merger, 0, 0);
      dampR.connect(merger, 0, 1);
      merger.connect(delayWet);

      // Wire dry + wet into master bus
      lowShelf.connect(highShelf);
      highShelf.connect(compressor);
      delayWet.connect(compressor);
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      this.lowShelf = lowShelf;
      this.highShelf = highShelf;
      this.compressor = compressor;
      this.masterGain = masterGain;
      this.delayInput = delayInput;
      this.delayWet = delayWet;
      this.noiseBuffer = this._createNoiseBuffer(ctx);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _createNoiseBuffer(ctx) {
    const length = ctx.sampleRate * 1.0;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  unlock() {
    this.ensureContext();
  }

  setMuted(muted, isManual = false) {
    this.muted = Boolean(muted);
    if (isManual) {
      this.hasManualOverride = true;
    }
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.muted ? 0.0001 : 0.9, now, 0.015);
    }
  }

  // Defaults sound ON for the host/projector and OFF for student devices unless manually toggled
  syncRoleDefault(isHost) {
    if (!this.hasManualOverride) {
      this.setMuted(!isHost, false);
    }
  }

  _voice({
    freq,
    endFreq = null,
    type = 'triangle',
    attack = 0.004,
    decay = 0.14,
    gain = 0.16,
    delay = 0,
    detune = 0,
    filterType = null,
    filterFreq = 4000,
    filterEndFreq = null,
    q = 1,
    send = 0.15,
  }) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const start = ctx.currentTime + delay;
    const total = attack + decay;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (detune) osc.detune.setValueAtTime(detune, start);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + total);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, start + total + 0.01);

    let node = osc;
    if (filterType) {
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(filterFreq, start);
      if (filterEndFreq !== null) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(30, filterEndFreq), start + total);
      }
      osc.connect(filter);
      node = filter;
    }

    node.connect(env);
    env.connect(this.lowShelf);

    if (send > 0 && this.delayInput) {
      const sendGain = ctx.createGain();
      sendGain.gain.value = send;
      env.connect(sendGain);
      sendGain.connect(this.delayInput);
    }

    osc.start(start);
    osc.stop(start + total + 0.04);
  }

  _noiseBurst({
    delay = 0,
    duration = 0.035,
    gain = 0.16,
    type = 'bandpass',
    freq = 2400,
    endFreq = null,
    q = 1.4,
    send = 0.05,
  }) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const start = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, start);
    if (endFreq !== null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(80, endFreq), start + duration);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.lowShelf);

    if (send > 0 && this.delayInput) {
      const sendGain = ctx.createGain();
      sendGain.gain.value = send;
      env.connect(sendGain);
      sendGain.connect(this.delayInput);
    }

    src.start(start);
    src.stop(start + duration + 0.02);
  }

  _malletNote(freq, delay = 0, duration = 0.34, gain = 0.2) {
    // Fundamental body
    this._voice({
      freq,
      type: 'sine',
      attack: 0.002,
      decay: duration,
      gain,
      delay,
      send: 0.28,
    });
    // Warm woody harmonic
    this._voice({
      freq: freq * 2,
      type: 'triangle',
      attack: 0.002,
      decay: duration * 0.45,
      gain: gain * 0.32,
      delay,
      send: 0.18,
    });
    // Mallet strike transient (4x / inharmonic-ish upper click)
    this._voice({
      freq: freq * 3.98,
      endFreq: freq * 3.9,
      type: 'sine',
      attack: 0.001,
      decay: 0.032,
      gain: gain * 0.24,
      delay,
      send: 0.05,
    });
    this._noiseBurst({
      delay,
      duration: 0.018,
      gain: gain * 0.22,
      type: 'bandpass',
      freq: Math.min(7500, freq * 4.5),
      q: 2.2,
      send: 0,
    });
  }

  // 1. Crisp card snap + pop
  cardTap() {
    this._noiseBurst({
      duration: 0.026,
      gain: 0.22,
      type: 'bandpass',
      freq: 3200,
      endFreq: 1600,
      q: 1.8,
      send: 0.06,
    });
    this._voice({
      freq: 460,
      endFreq: 880,
      type: 'triangle',
      attack: 0.002,
      decay: 0.055,
      gain: 0.14,
      send: 0.08,
    });
  }

  // 2. Tactile lock-in click + rising dual-voice blip
  submitCombo() {
    this._noiseBurst({
      duration: 0.02,
      gain: 0.18,
      type: 'highpass',
      freq: 2200,
      send: 0.05,
    });
    this._voice({ freq: 440, endFreq: 495, type: 'triangle', attack: 0.003, decay: 0.08, gain: 0.15, delay: 0, detune: -6, send: 0.16 });
    this._voice({ freq: 440, endFreq: 495, type: 'sine', attack: 0.003, decay: 0.08, gain: 0.12, delay: 0, detune: 6, send: 0.16 });

    this._voice({ freq: 659.25, endFreq: 880, type: 'triangle', attack: 0.003, decay: 0.16, gain: 0.19, delay: 0.065, detune: -5, send: 0.25 });
    this._voice({ freq: 1318.5, endFreq: 1760, type: 'sine', attack: 0.002, decay: 0.12, gain: 0.06, delay: 0.075, send: 0.3 });
  }

  // 3. Woody two-note marimba chime when all cards are in
  allSubmitted() {
    this._malletNote(587.33, 0, 0.32, 0.22);     // D5
    this._malletNote(880.0, 0.115, 0.48, 0.24);  // A5
    this._voice({ freq: 1760, type: 'sine', attack: 0.003, decay: 0.22, gain: 0.04, delay: 0.12, send: 0.35 });
  }

  // 4. Filtered brass/gong swell + sub drop for NEW JUDGE banner
  newJudge() {
    // Sub impact
    this._voice({
      freq: 110,
      endFreq: 46,
      type: 'sine',
      attack: 0.01,
      decay: 0.55,
      gain: 0.26,
      delay: 0,
      send: 0.1,
    });
    // Low-pass filtered harmonic swell (replaces harsh raw sawtooth)
    this._voice({
      freq: 146.83,
      endFreq: 110,
      type: 'sawtooth',
      attack: 0.08,
      decay: 0.95,
      gain: 0.16,
      delay: 0,
      detune: -9,
      filterType: 'lowpass',
      filterFreq: 380,
      filterEndFreq: 1450,
      q: 2.5,
      send: 0.38,
    });
    this._voice({
      freq: 220,
      endFreq: 164.81,
      type: 'triangle',
      attack: 0.05,
      decay: 0.95,
      gain: 0.16,
      delay: 0.02,
      detune: 8,
      filterType: 'lowpass',
      filterFreq: 900,
      filterEndFreq: 2200,
      q: 1.4,
      send: 0.42,
    });
    // Shimmering fifth/octave bell tail
    this._voice({
      freq: 440,
      endFreq: 329.63,
      type: 'sine',
      attack: 0.02,
      decay: 0.85,
      gain: 0.09,
      delay: 0.06,
      send: 0.48,
    });
  }

  // 5. Clean detent tick when judge highlights a card
  judgeHover() {
    this._noiseBurst({
      duration: 0.014,
      gain: 0.11,
      type: 'bandpass',
      freq: 2600,
      q: 3.0,
      send: 0.03,
    });
    this._voice({
      freq: 520,
      endFreq: 360,
      type: 'sine',
      attack: 0.001,
      decay: 0.035,
      gain: 0.08,
      send: 0.04,
    });
  }

  // 6. Punchy 3-note game-show victory stinger
  roundWinner() {
    this._malletNote(523.25, 0, 0.22, 0.2);       // C5
    this._malletNote(659.25, 0.095, 0.24, 0.21);   // E5
    this._malletNote(783.99, 0.19, 0.55, 0.25);    // G5
    // Crisp chord bloom on the final note
    this._voice({ freq: 1046.5, type: 'triangle', attack: 0.01, decay: 0.45, gain: 0.08, delay: 0.2, send: 0.35 });
    this._voice({ freq: 1567.98, type: 'sine', attack: 0.01, decay: 0.38, gain: 0.05, delay: 0.21, send: 0.45 });
  }

  // 7. Full celebratory fanfare on game over
  gameOver() {
    const notes = [
      { f: 523.25, t: 0, d: 0.22, g: 0.19 },     // C5
      { f: 659.25, t: 0.105, d: 0.22, g: 0.20 },  // E5
      { f: 783.99, t: 0.21, d: 0.24, g: 0.22 },   // G5
      { f: 1046.5, t: 0.33, d: 0.85, g: 0.26 },   // C6
    ];
    for (const n of notes) {
      this._malletNote(n.f, n.t, n.d, n.g);
    }
    // Warm brass/pad sustain under the final chord
    this._voice({ freq: 523.25, type: 'triangle', attack: 0.04, decay: 0.9, gain: 0.11, delay: 0.33, filterType: 'lowpass', filterFreq: 1800, send: 0.42 });
    this._voice({ freq: 783.99, type: 'triangle', attack: 0.04, decay: 0.9, gain: 0.09, delay: 0.33, filterType: 'lowpass', filterFreq: 2200, send: 0.42 });
    this._voice({ freq: 1318.5, type: 'sine', attack: 0.03, decay: 0.75, gain: 0.06, delay: 0.35, send: 0.5 });
  }
}

export const sound = new SoundManager();