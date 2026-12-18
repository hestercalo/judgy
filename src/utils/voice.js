export const voice = {
  enabled: true,

  isSupported() {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    );
  },

  setEnabled(nextEnabled) {
    this.enabled = Boolean(nextEnabled);
    if (!this.enabled) {
      this.stop();
    }
  },

  stop() {
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}
  },

  speak(text, { lang = 'en-US', rate = 0.95, pitch = 1.0, force = false } = {}) {
    if (!this.isSupported() || !text || !String(text).trim()) return;
    if (!force && !this.enabled) return;

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(String(text).trim());
      utterance.lang = lang;
      utterance.rate = rate;
      utterance.pitch = pitch;
      window.speechSynthesis.speak(utterance);
    } catch (err) {
      console.warn('Speech synthesis failed:', err);
    }
  },
};