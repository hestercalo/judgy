class SoundManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.hasManualOverride = false;
  }

  ensureContext() {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    this.ensureContext();
  }

  setMuted(muted, isManual = false) {
    this.muted = Boolean(muted);
    if (isManual) {
      this.hasManualOverride = true;
    }
  }

  // Defaults sound ON for the host/projector and OFF for student devices unless manually toggled
  syncRoleDefault(isHost) {
    if (!this.hasManualOverride) {
      this.muted = !isHost;
    }
  }

  playTone({ freq, endFreq = null, type = 'triangle', duration = 0.12, gain = 0.18, delay = 0 }) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(gain, now + Math.min(0.015, duration * 0.25));
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  // 1. Crisp card pop / snap
  cardTap() {
    this.playTone({ freq: 520, endFreq: 760, type: 'triangle', duration: 0.065, gain: 0.14 });
  }

  // 2. Rising lock-in blip on submit
  submitCombo() {
    this.playTone({ freq: 440, type: 'triangle', duration: 0.08, gain: 0.16, delay: 0 });
    this.playTone({ freq: 660, endFreq: 780, type: 'triangle', duration: 0.11, gain: 0.18, delay: 0.06 });
  }

  // 3. Two-note marimba chime when all cards are in
  allSubmitted() {
    this.playTone({ freq: 587.33, type: 'sine', duration: 0.18, gain: 0.2, delay: 0 }); // D5
    this.playTone({ freq: 880, type: 'sine', duration: 0.28, gain: 0.22, delay: 0.11 }); // A5
  }

  // 4. Dramatic low swell / gong for NEW JUDGE banner
  newJudge() {
    this.playTone({ freq: 146.83, endFreq: 110, type: 'sawtooth', duration: 0.85, gain: 0.12, delay: 0 });
    this.playTone({ freq: 220, endFreq: 164.81, type: 'triangle', duration: 0.9, gain: 0.18, delay: 0.02 });
    this.playTone({ freq: 440, endFreq: 329.63, type: 'sine', duration: 0.7, gain: 0.1, delay: 0.05 });
  }

  // 5. Subtle tick when judge highlights a card
  judgeHover() {
    this.playTone({ freq: 340, endFreq: 280, type: 'sine', duration: 0.045, gain: 0.09 });
  }

  // 6. Punchy 3-note victory stinger
  roundWinner() {
    this.playTone({ freq: 523.25, type: 'triangle', duration: 0.12, gain: 0.2, delay: 0 });    // C5
    this.playTone({ freq: 659.25, type: 'triangle', duration: 0.12, gain: 0.2, delay: 0.1 });  // E5
    this.playTone({ freq: 783.99, type: 'triangle', duration: 0.32, gain: 0.24, delay: 0.2 }); // G5
  }

  // 7. Full celebratory fanfare on game over
  gameOver() {
    this.playTone({ freq: 523.25, type: 'triangle', duration: 0.13, gain: 0.2, delay: 0 });     // C5
    this.playTone({ freq: 659.25, type: 'triangle', duration: 0.13, gain: 0.2, delay: 0.11 });  // E5
    this.playTone({ freq: 783.99, type: 'triangle', duration: 0.13, gain: 0.22, delay: 0.22 }); // G5
    this.playTone({ freq: 1046.5, type: 'triangle', duration: 0.55, gain: 0.26, delay: 0.34 }); // C6
  }
}

export const sound = new SoundManager();