import type { AudioSink, SfxName } from '../types';

/** 程序合成音效：没有任何外部音频素材。 */
export class WebAudio implements AudioSink {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private muted = false;
  private noiseBuf: AudioBuffer | null = null;

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.55; this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < len; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; d[i] = (seed / 4294967296) * 2 - 1; }
    // 观众声浪：滤波噪声循环
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.5;
    this.crowdGain = this.ctx.createGain(); this.crowdGain.gain.value = 0.0;
    src.connect(bp); bp.connect(this.crowdGain); this.crowdGain.connect(this.master); src.start();
  }
  setMuted(m: boolean) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.55; }
  setCrowd(level: number) { if (this.crowdGain && this.ctx) this.crowdGain.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * 0.16, this.ctx.currentTime, 0.25); }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
    const c = this.ctx; if (!c || !this.master) return;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, c.currentTime + delay);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + delay + dur);
    g.gain.setValueAtTime(0.0001, c.currentTime + delay);
    g.gain.exponentialRampToValueAtTime(vol, c.currentTime + delay + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + delay + dur);
    o.connect(g); g.connect(this.master); o.start(c.currentTime + delay); o.stop(c.currentTime + delay + dur + 0.02);
  }
  private noise(dur: number, vol: number, freq: number, q = 1, type: BiquadFilterType = 'bandpass', delay = 0) {
    const c = this.ctx; if (!c || !this.master || !this.noiseBuf) return;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime + delay);
    g.gain.exponentialRampToValueAtTime(vol, c.currentTime + delay + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + delay + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(c.currentTime + delay, Math.random()); s.stop(c.currentTime + delay + dur + 0.02);
  }
  play(name: SfxName, intensity = 1) {
    if (!this.ctx || this.muted) return;
    const v = Math.max(0.1, Math.min(1.5, intensity));
    switch (name) {
      case 'bounce': this.tone(130, 0.12, 'sine', 0.35 * v, 60); this.noise(0.04, 0.06 * v, 900); break;
      case 'swish': this.noise(0.28, 0.22 * v, 4200, 0.8, 'highpass'); this.tone(900, 0.2, 'sine', 0.03, 400); break;
      case 'rim': this.tone(520, 0.35, 'triangle', 0.25 * v, 430); this.tone(1040, 0.22, 'sine', 0.1 * v, 900); this.noise(0.05, 0.1, 1800); break;
      case 'whistle': this.tone(2600, 0.45, 'sine', 0.2, 2750); this.tone(2900, 0.45, 'sine', 0.12, 3000); break;
      case 'buzzer': this.tone(220, 0.9, 'sawtooth', 0.22); this.tone(223, 0.9, 'square', 0.12); break;
      case 'squeak': this.tone(1800, 0.06, 'square', 0.04, 2400); break;
      case 'pass': this.noise(0.07, 0.08 * v, 1500, 1.2); break;
      case 'block': this.noise(0.1, 0.3, 700); this.tone(200, 0.12, 'square', 0.12, 90); break;
      case 'steal': this.noise(0.08, 0.18, 2500); this.tone(300, 0.08, 'triangle', 0.1, 600); break;
      case 'dunk': this.tone(90, 0.3, 'sine', 0.5, 45); this.noise(0.25, 0.25, 600); this.tone(520, 0.3, 'triangle', 0.22, 300); break;
      case 'cheer': this.noise(0.9, 0.2 * v, 900, 0.4, 'bandpass'); this.noise(0.9, 0.12 * v, 2200, 0.5, 'bandpass'); break;
      case 'groan': this.noise(0.6, 0.1 * v, 420, 0.5); break;
      case 'click': this.tone(700, 0.04, 'square', 0.05); break;
      case 'tick': this.tone(1200, 0.03, 'square', 0.04); break;
    }
  }
}
export class NullAudio implements AudioSink { unlock() {} play() {} setCrowd() {} setMuted() {} }
