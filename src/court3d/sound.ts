import type { Mark, Script } from './script';
import { ballSeg } from './script';

/**
 * Arena sound (5.19), all made in the browser from noise and tones, so there are no audio files.
 * The crowd is a bed of filtered noise whose level follows the same excitement number that makes the
 * fans jump, with swells, claps, boos and chants on top.
 */

export interface CrowdBase { fill: number; size: number; rivalry: boolean; big: boolean }

/** How loud the room sits between plays, 0 to 1 (attendance, stakes, a rivalry, the score and the clock). */
export function restingNoise(b: CrowdBase, g: { period: number; clock: number; margin: number; homeRun: number; awayRun: number }): number {
  let v = 0.1 + b.fill * 0.22 + Math.min(0.08, b.size / 200_000);
  if (b.rivalry) v += 0.09;
  if (b.big) v += 0.06;
  const late = g.period >= 2 && g.clock < 300;
  if (late && Math.abs(g.margin) <= 8) v += 0.14 + (g.clock < 60 ? 0.12 : 0);
  if (g.homeRun >= 7) v += Math.min(0.2, (g.homeRun - 5) * 0.03);
  if (g.awayRun >= 8) v -= 0.07;
  if (late && g.margin < -18) v -= 0.12;
  return Math.max(0.04, Math.min(0.85, v));
}

export class ArenaSound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private room!: GainNode;
  private bed!: GainNode;
  private roar!: GainNode;
  private tone!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private volume = 0.6;
  private lastT = 0;
  private script: Script | null = null;
  private squeak = 0;
  private chant = 0;
  private bounce = 0;
  fill = 0.6;

  /** Browsers only allow sound after a click, so this is called from one. */
  start(volume: number): void {
    this.volume = volume;
    if (this.ctx) { void this.ctx.resume(); this.setVolume(volume); return; }
    if (typeof AudioContext === 'undefined') return;
    const c = new AudioContext();
    this.ctx = c;
    const len = c.sampleRate * 3;
    this.noise = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = this.noise.getChannelData(ch); let a = 0, b = 0, p = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; a = 0.985 * a + w * 0.085; b = 0.86 * b + w * 0.2; p = w * 0.08; d[i] = (a + b + p) * 0.55; } }
    this.master = c.createGain(); this.master.gain.value = volume;
    const limit = c.createDynamicsCompressor(); limit.threshold.value = -14; limit.ratio.value = 5;
    this.room = c.createGain();
    this.room.connect(this.master); this.master.connect(limit); limit.connect(c.destination);
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    this.tone = c.createBiquadFilter(); this.tone.type = 'bandpass'; this.tone.frequency.value = 520; this.tone.Q.value = 0.5;
    this.bed = c.createGain(); this.bed.gain.value = 0;
    src.connect(this.tone); this.tone.connect(this.bed); this.bed.connect(this.room); src.start();
    const hi = c.createBufferSource(); hi.buffer = this.noise; hi.loop = true; hi.playbackRate.value = 1.37;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1250; f.Q.value = 0.8;
    this.roar = c.createGain(); this.roar.gain.value = 0;
    hi.connect(f); f.connect(this.roar); this.roar.connect(this.room); hi.start();
  }

  setVolume(v: number): void { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  /** Quiet the room without tearing it down (pause, or sound off). */
  hush(): void { if (this.ctx) { this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15); } }
  wake(): void { this.setVolume(this.volume); }

  private burst(at: number, len: number, freq: number, q: number, gain: number, type: BiquadFilterType = 'bandpass', slide = 0): void {
    const c = this.ctx!;
    const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, at); f.Q.value = q;
    if (slide) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), at + len);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + Math.min(0.12, len * 0.2)); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    s.connect(f); f.connect(g); g.connect(this.room); s.start(at, Math.random() * 2); s.stop(at + len + 0.05);
  }
  private beep(at: number, len: number, freqs: number[], gain: number, type: OscillatorType, wobble = 0): void {
    const c = this.ctx!;
    const g = c.createGain(); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + 0.012); g.gain.setValueAtTime(gain, at + len - 0.04); g.gain.linearRampToValueAtTime(0, at + len);
    g.connect(this.room);
    for (const fr of freqs) { const o = c.createOscillator(); o.type = type; o.frequency.value = fr; if (wobble) { const l = c.createOscillator(); const lg = c.createGain(); l.frequency.value = 38; lg.gain.value = wobble; l.connect(lg); lg.connect(o.frequency); l.start(at); l.stop(at + len); } o.connect(g); o.start(at); o.stop(at + len + 0.02); }
  }
  private thud(at: number, gain: number, freq = 95): void {
    const c = this.ctx!;
    const o = c.createOscillator(); o.frequency.setValueAtTime(freq * 1.7, at); o.frequency.exponentialRampToValueAtTime(freq, at + 0.05);
    const g = c.createGain(); g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
    o.connect(g); g.connect(this.room); o.start(at); o.stop(at + 0.16);
  }

  private play(m: Mark, homeCrowd: boolean): void {
    const c = this.ctx!;
    const at = c.currentTime + 0.01;
    const k = 0.35 + this.fill * 0.75;
    const ours = m.side === 'home' ? homeCrowd : false;
    switch (m.kind) {
      case 'made': case 'three': this.burst(at, 0.28, 3400, 0.7, 0.32, 'bandpass', -1800); if (ours) { this.burst(at, m.big ? 2.6 : 1.3, 1050, 0.6, (m.kind === 'three' ? 0.7 : 0.42) * k); this.claps(at + 0.15, m.big ? 26 : 12, k); } else if (m.big) this.burst(at, 1.5, 340, 1.2, 0.5 * k, 'bandpass', -120); break;
      case 'dunk': this.thud(at, 0.7, 70); this.beep(at, 0.12, [208, 331], 0.08, 'triangle'); if (ours) { this.burst(at, 3.2, 1200, 0.5, 1.0 * k); this.claps(at + 0.2, 36, k); } else this.burst(at, 1.4, 420, 1.2, 0.5 * k, 'bandpass', -160); break;
      case 'miss': this.beep(at, 0.09, [196, 293, 417], 0.05, 'triangle'); this.thud(at, 0.22, 160); if (ours) this.burst(at, 0.9, 480, 1.4, 0.34 * k, 'bandpass', -200); break;
      case 'block': this.thud(at, 0.6, 130); this.burst(at, 1.8, ours ? 1100 : 420, 0.7, (ours ? 0.8 : 0.35) * k); break;
      case 'steal': if (ours) this.burst(at, 1.4, 980, 0.6, 0.55 * k); break;
      case 'turnover': if (!ours) this.burst(at, 1.3, 900, 0.6, 0.42 * k); else this.burst(at, 1, 380, 1.3, 0.35 * k, 'bandpass', -130); break;
      case 'whistle': this.beep(at, 0.32, [2950, 3080], 0.06, 'square', 180); break;
      case 'buzzer': case 'horn': this.beep(at, m.kind === 'horn' ? 0.7 : 1.4, [196, 247, 392], 0.09, 'sawtooth'); break;
      case 'tech': case 'bark': if (ours) this.boo(at, k); break;
      case 'final': this.burst(at, 4.5, ours ? 1150 : 420, 0.5, (ours ? 1.1 : 0.35) * k); if (ours) this.claps(at + 0.3, 60, k); break;
      default: break;
    }
  }
  private claps(at: number, n: number, k: number): void { for (let i = 0; i < n; i++) this.burst(at + Math.random() * (0.4 + n * 0.05), 0.05, 1500 + Math.random() * 1400, 1.4, 0.13 * k); }
  private boo(at: number, k: number): void { for (let i = 0; i < 7; i++) { const f = 125 + Math.random() * 80; this.beep(at + Math.random() * 0.35, 1.5 + Math.random() * 0.8, [f, f * 2.02], 0.028 * k, 'sawtooth'); } this.burst(at, 2.2, 300, 1.6, 0.6 * k); }

  /** Follow the script. `level` is the fans' excitement right now. */
  update(s: Script, t: number, level: { home: number; away: number }, late: boolean): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    if (this.script !== s) { this.script = s; this.lastT = -0.01; this.bounce = 0; }
    const from = this.lastT;
    if (t < from) { this.lastT = t; return; }
    for (const m of s.marks) if (m.t > from && m.t <= t) this.play(m, true);
    const v = Math.max(level.home, level.away * 0.35);
    const now = c.currentTime;
    this.bed.gain.setTargetAtTime(0.05 + this.fill * 0.28 * (0.35 + v), now, 0.25);
    this.roar.gain.setTargetAtTime(Math.max(0, v - 0.28) * 0.55 * this.fill, now, v > 0.5 ? 0.08 : 0.5);
    this.tone.frequency.setTargetAtTime(420 + v * 420, now, 0.3);
    const seg = ballSeg(s, t);
    if (seg?.kind === 'dribble') { const n = Math.floor(t * 1.8 + 0.02); if (n !== this.bounce) { this.bounce = n; this.thud(now + 0.005, 0.2); } }
    if (seg && seg.kind !== 'drop' && now > this.squeak) { this.squeak = now + 0.5 + Math.random() * 2.2; this.beep(now, 0.05 + Math.random() * 0.05, [2300 + Math.random() * 1300], 0.012, 'triangle', 500); }
    // "De-fense" when the visitors have it and the room is into it.
    if ((level.home > 0.42 || late) && s.offense === 'away' && now > this.chant && this.fill > 0.25) { this.chant = now + 2.4; for (const [d, f, l] of [[0, 210, 0.3], [0.42, 175, 0.5]] as const) for (let i = 0; i < 5; i++) this.beep(now + d + Math.random() * 0.04, l, [f + Math.random() * 14, (f + Math.random() * 9) * 2], 0.013 * this.fill, 'sawtooth'); this.thud(now + 1.2, 0.35 * this.fill, 65); this.thud(now + 1.45, 0.35 * this.fill, 65); }
    this.lastT = t;
  }

  stop(): void { if (this.ctx) { void this.ctx.close(); this.ctx = null; } }
}
