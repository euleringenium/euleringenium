/* Tiny zero-asset synth for gameplay feedback (WebAudio, lazily created). */
export class SoundFX {
  constructor() {
    this.ctx = null; this.master = null; this.noiseBuf = null; this.muted = false;
  }
  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return true; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.34; this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 1.2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
      return true;
    } catch { return false; }
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.34; }
  _tone({ f0 = 440, f1 = f0, dur = 0.18, type = 'sine', gain = 0.25, delay = 0, curve = 'exp' }) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t0);
    if (curve === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    else o.frequency.linearRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + dur + 0.03);
  }
  _noise({ dur = 0.3, gain = 0.3, f0 = 1800, f1 = 200, q = 0.8, type = 'lowpass', delay = 0 }) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter(); filt.type = type; filt.Q.value = q;
    filt.frequency.setValueAtTime(f0, t0); filt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt); filt.connect(g); g.connect(this.master); src.start(t0); src.stop(t0 + dur + 0.03);
  }
  jump() { this._tone({ f0: 240, f1: 520, dur: 0.16, type: 'triangle', gain: 0.22 }); this._noise({ dur: 0.1, gain: 0.1, f0: 900, f1: 250 }); }
  land() { this._tone({ f0: 120, f1: 48, dur: 0.16, type: 'sine', gain: 0.4 }); this._noise({ dur: 0.14, gain: 0.2, f0: 500, f1: 90 }); }
  trick() { this._tone({ f0: 620, f1: 1080, dur: 0.12, type: 'triangle', gain: 0.16 }); this._tone({ f0: 930, f1: 1560, dur: 0.16, type: 'sine', gain: 0.12, delay: 0.07 }); }
  pickup() { this._tone({ f0: 880, f1: 880, dur: 0.09, type: 'square', gain: 0.09 }); this._tone({ f0: 1320, f1: 1320, dur: 0.14, type: 'square', gain: 0.08, delay: 0.07 }); }
  explosion() {
    this._noise({ dur: 0.85, gain: 0.75, f0: 1400, f1: 70, q: 0.6 });
    this._noise({ dur: 0.25, gain: 0.4, f0: 5000, f1: 600, type: 'bandpass', q: 0.5 });
    this._tone({ f0: 95, f1: 28, dur: 0.55, type: 'sine', gain: 0.65 });
    this._tone({ f0: 180, f1: 50, dur: 0.3, type: 'sawtooth', gain: 0.16, delay: 0.02 });
  }
  crash() {
    this._noise({ dur: 0.42, gain: 0.5, f0: 900, f1: 110 });
    this._tone({ f0: 210, f1: 55, dur: 0.35, type: 'sawtooth', gain: 0.22 });
    this._tone({ f0: 150, f1: 70, dur: 0.18, type: 'square', gain: 0.12, delay: 0.12 });
  }
  boost() { this._tone({ f0: 160, f1: 620, dur: 0.3, type: 'sawtooth', gain: 0.12 }); this._noise({ dur: 0.35, gain: 0.14, f0: 1200, f1: 3000, type: 'bandpass', q: 1.2 }); }
  combo(n = 1) { const base = 520 + Math.min(5, n) * 90; this._tone({ f0: base, f1: base * 1.5, dur: 0.14, type: 'triangle', gain: 0.14 }); }
  start() { this._tone({ f0: 220, f1: 330, dur: 0.16, type: 'triangle', gain: 0.2 }); this._tone({ f0: 330, f1: 660, dur: 0.24, type: 'triangle', gain: 0.2, delay: 0.12 }); }
}
