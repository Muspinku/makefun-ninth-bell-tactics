// Procedural WebAudio effects. Lazy: the context is only created after a
// user gesture, and every call is safe when audio is unavailable.
export class BellAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensure() {
    if (this.ctx || typeof window === "undefined") return this.ctx;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    try {
      this.ctx = new AudioCtor();
    } catch {
      this.ctx = null;
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  tone(freq, duration = 0.15, type = "sine", gain = 0.08, slideTo = null) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx) return;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    const now = ctx.currentTime;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    amp.gain.setValueAtTime(gain, now);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(amp).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  select() { this.tone(660, 0.07, "triangle", 0.04); }
  move() { this.tone(220, 0.1, "triangle", 0.035, 180); }
  attack() { this.tone(180, 0.16, "square", 0.05, 90); }
  skill() { this.tone(880, 0.22, "sine", 0.07, 1320); }
  bell() {
    this.tone(523, 0.5, "sine", 0.09);
    this.tone(784, 0.42, "sine", 0.05);
    this.tone(1046, 0.34, "sine", 0.035);
  }
  splash() { this.tone(400, 0.3, "sawtooth", 0.045, 70); }
  hurt() { this.tone(140, 0.14, "square", 0.05, 100); }
  telegraph() { this.tone(392, 0.18, "triangle", 0.06, 311); }
  victory() {
    this.bell();
    setTimeout(() => this.bell(), 260);
  }
  defeat() { this.tone(196, 0.6, "sine", 0.08, 98); }
}
