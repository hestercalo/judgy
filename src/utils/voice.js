function formatSpeechText(text) {
  return String(text)
    // Turn any run of 2+ underscores (like "____") into "blank"
    .replace(/_{2,}/g, ' blank ')
    // Turn isolated underscores surrounded by spaces/punctuation into "blank"
    .replace(/(^|\s)_+(?=\s|[.,!?;:]|$)/g, '$1blank')
    // Turn literal [blank] tags into "blank"
    .replace(/\[blank\]/gi, ' blank ')
    // Collapse extra whitespace
    .replace(/\s+/g, ' ')
    .trim();
}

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

    const spokenText = formatSpeechText(text);
    if (!spokenText) return;

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(spokenText);
      utterance.lang = lang;
      utterance.rate = rate;
      utterance.pitch = pitch;
      window.speechSynthesis.speak(utterance);
    } catch (err) {
      console.warn('Speech synthesis failed:', err);
    }
  },
};