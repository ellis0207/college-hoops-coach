import type { Mark, Script } from './script';
import { ballSeg } from './script';
import { CHANT_BEAT, type Chant, type CrowdPlan, type Cue, type Room } from './mood';
import SOUNDS from './audio/sounds.json';

/**
 * Arena sound (5.19). The crowd is cut from recordings of real crowds (scripts/sound/build_crowd.py) and follows the
 * same plan that moves the fans in the stands, so a roar and the arms going up are one event. The ball, the rim, the
 * whistle and the horn are made here from tones.
 */

type Name = keyof typeof SOUNDS;
const URLS = import.meta.glob<string>('./audio/*.mp3', { query: '?url', import: 'default', eager: true });

export interface Beds { calm: number; busy: number; roar: number; boo: number }
const ramp = (v: number, a: number, b: number) => { const u = Math.max(0, Math.min(1, (v - a) / (b - a))); return u * u * (3 - 2 * u); };

/** How loud each running loop is for one set of fans. Quiet, busy and roaring crowds fade into each other. */
export function bedsFor(energy: number, feel: Cue['feel'] | null, size: number): Beds {
  const booing = feel === 'boo' ? 0.35 + size * 0.75 : feel === 'wave' ? size * 0.6 : 0;
  // Booing takes the place of the happy roar, and a groan takes the air out of the room.
  const e = feel === 'boo' ? Math.min(energy, 0.4) : feel === 'groan' || feel === 'gasp' ? energy * 0.55 : energy;
  const roar = ramp(e, 0.42, 0.95);
  return { calm: 0.4 + 0.6 * ramp(e, 0, 0.3) * (1 - ramp(e, 0.4, 0.7)), busy: ramp(e, 0.22, 0.6) * (1 - 0.6 * roar), roar, boo: booing };
}

/** The recording for the moment a reaction starts, and how loud. `flip` picks between two takes. */
export function hitFor(c: Pick<Cue, 'feel' | 'size'>, flip: boolean): { name: Name; gain: number } | null {
  const s = c.size;
  switch (c.feel) {
    case 'erupt': return { name: flip ? 'erupt1' : 'erupt2', gain: 0.55 + s * 0.5 };
    case 'cheer': return s < 0.12 ? null : { name: flip ? 'cheer1' : 'cheer2', gain: 0.25 + s * 1.05 };
    case 'groan': return s < 0.1 ? null : { name: flip ? 'groan1' : 'groan2', gain: 0.2 + s * 1.3 };
    case 'gasp': return { name: s > 0.6 ? 'ooh' : 'gasp', gain: 0.5 + s * 0.6 };
    case 'rise': return { name: 'rise', gain: 0.2 + s * 0.8 };
    case 'clap': return { name: 'applause', gain: 0.2 + s * 1.1 };
    default: return null;
  }
}

/** How much of the building each side has. Visitors get one corner; at a neutral site it is even. */
export const share = (who: Cue['who'], neutral: boolean): number => (neutral ? 0.75 : who === 'home' ? 1 : 0.24);

let loading: Promise<Record<Name, ArrayBuffer>> | null = null;
/** Fetch the recordings once. */
function loadSounds(): Promise<Record<Name, ArrayBuffer>> {
  loading ??= Promise.all((Object.keys(SOUNDS) as Name[]).map(async (n) => { const r = await fetch(URLS[`./audio/${n}.mp3`]); if (!r.ok) throw new Error(`Could not load a sound (${r.status})`); return [n, await r.arrayBuffer()] as const; }))
    .then((l) => Object.fromEntries(l) as Record<Name, ArrayBuffer>).catch((e) => { loading = null; throw e; });
  return loading;
}

interface Section { out: GainNode; beds: Record<keyof Beds, GainNode> }

export class ArenaSound {
  private ctx: BaseAudioContext | null = null;
  private master!: GainNode;
  private floor!: GainNode;
  private crowd!: GainNode;
  private buffers: Record<Name, AudioBuffer> | null = null;
  private sides: Record<Cue['who'], Section> | null = null;
  private volume = 0.6;
  private lastT = 0;
  private script: Script | null = null;
  private squeak = 0;
  private bounce = 0;
  private flip = false;
  private rising: GainNode | null = null;
  private chant: { of: Chant; src: AudioBufferSourceNode; gain: GainNode; zero: number } | null = null;
  /** How full the building is, how big it is, and whether it belongs to anyone. */
  fill = 0.6; size = 10000; neutral = false;

  /** Browsers only allow sound after a click, so this is called from one. */
  start(volume: number): void {
    this.volume = volume;
    if (this.ctx) { if (this.ctx instanceof AudioContext) void this.ctx.resume(); this.setVolume(volume); return; }
    if (typeof AudioContext === 'undefined') return;
    // Without the recordings the ball, whistle and horn still work.
    void this.open(new AudioContext(), volume).catch(() => {});
  }

  /** Build the mixing desk on any audio context. The test bench passes one that renders to a file. */
  async open(c: BaseAudioContext, volume: number): Promise<void> {
    this.ctx = c; this.volume = volume;
    this.master = c.createGain(); this.master.gain.value = volume;
    const limit = c.createDynamicsCompressor(); limit.threshold.value = -9; limit.knee.value = 9; limit.ratio.value = 6; limit.attack.value = 0.004; limit.release.value = 0.2;
    this.master.connect(limit); limit.connect(c.destination);
    this.floor = c.createGain(); this.floor.connect(this.master);
    this.crowd = c.createGain(); this.crowd.connect(this.master);
    // A small gym or an empty upper deck is quieter, never silent.
    this.crowd.gain.value = (0.35 + 0.65 * this.fill) * (0.72 + 0.28 * Math.min(1, this.size / 12000)) * 1.5;
    const files = await loadSounds();
    const list = await Promise.all((Object.keys(files) as Name[]).map(async (n) => [n, await c.decodeAudioData(files[n].slice(0))] as const));
    if (this.ctx !== c) return;
    this.buffers = Object.fromEntries(list) as Record<Name, AudioBuffer>;
    const section = (who: Cue['who']): Section => {
      const out = c.createGain(); out.gain.value = share(who, this.neutral);
      const pan = c.createStereoPanner(); pan.pan.value = who === 'away' ? 0.45 : this.neutral ? -0.45 : 0;
      out.connect(pan); pan.connect(this.crowd);
      const loop = (n: Name) => { const g = c.createGain(); g.gain.value = 0; const s = this.loop(n); s.connect(g); g.connect(out); s.start(0, 0.15 + Math.random() * SOUNDS[n].sec); return g; };
      return { out, beds: { calm: loop('calm'), busy: loop('busy'), roar: loop('roar'), boo: loop('boo') } };
    };
    this.sides = { home: section('home'), away: section('away') };
  }

  setVolume(v: number): void { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  /** Quiet the room without tearing it down (pause, or sound off). */
  hush(): void { if (this.ctx) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15); }
  wake(): void { this.setVolume(this.volume); }

  /** The files carry a little of their own loop on both ends, because MP3 adds silence there. */
  private loop(n: Name): AudioBufferSourceNode { const s = this.ctx!.createBufferSource(); s.buffer = this.buffers![n]; s.loop = true; s.loopStart = 0.15; s.loopEnd = 0.15 + SOUNDS[n].sec; return s; }
  private hit(n: Name, gain: number, to: AudioNode, offset = 0, len?: number): GainNode | null {
    if (!this.buffers) return null;
    const c = this.ctx!; const s = c.createBufferSource(); s.buffer = this.buffers[n]; s.playbackRate.value = 0.97 + Math.random() * 0.06;
    const g = c.createGain(); g.gain.value = gain; s.connect(g); g.connect(to); s.start(c.currentTime, offset, len); return g;
  }
  private beep(at: number, len: number, freqs: number[], gain: number, type: OscillatorType, wobble = 0): void {
    const c = this.ctx!;
    const g = c.createGain(); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + 0.012); g.gain.setValueAtTime(gain, at + len - 0.04); g.gain.linearRampToValueAtTime(0, at + len);
    g.connect(this.floor);
    for (const fr of freqs) { const o = c.createOscillator(); o.type = type; o.frequency.value = fr; if (wobble) { const l = c.createOscillator(); const lg = c.createGain(); l.frequency.value = 38; lg.gain.value = wobble; l.connect(lg); lg.connect(o.frequency); l.start(at); l.stop(at + len); } o.connect(g); o.start(at); o.stop(at + len + 0.02); }
  }
  private thud(at: number, gain: number, freq = 95): void {
    const c = this.ctx!;
    const o = c.createOscillator(); o.frequency.setValueAtTime(freq * 1.7, at); o.frequency.exponentialRampToValueAtTime(freq, at + 0.05);
    const g = c.createGain(); g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
    o.connect(g); g.connect(this.floor); o.start(at); o.stop(at + 0.16);
  }

  /** What happens on the floor itself. */
  private play(m: Mark): void {
    const at = this.ctx!.currentTime + 0.01;
    switch (m.kind) {
      case 'made': case 'three': this.hit('swish', 0.7, this.floor); break;
      case 'dunk': this.thud(at, 0.7, 70); this.beep(at, 0.12, [208, 331], 0.08, 'triangle'); this.hit('swish', 0.35, this.floor); break;
      case 'miss': if (m.air) break; this.beep(at, 0.09, [196, 293, 417], 0.05, 'triangle'); this.thud(at, 0.22, 160); break;
      case 'block': this.thud(at, 0.6, 130); break;
      case 'whistle': this.beep(at, 0.32, [2950, 3080], 0.06, 'square', 180); break;
      case 'buzzer': case 'horn': this.beep(at, m.kind === 'horn' ? 0.7 : 1.4, [196, 247, 392], 0.09, 'sawtooth'); break;
      default: break;
    }
  }

  private react(q: Cue): void {
    if (!this.sides) return;
    // The held breath ends the moment the shot does.
    if (this.rising && q.feel !== 'rise') { this.rising.gain.setTargetAtTime(0, this.ctx!.currentTime, 0.06); this.rising = null; }
    this.flip = !this.flip;
    const h = hitFor(q, this.flip); if (!h) return;
    const out = this.sides[q.who].out;
    // The build-up is cut so its peak lands on the rim.
    if (q.feel === 'rise') this.rising = this.hit('rise', h.gain, out, Math.max(0, 3.1 - (q.end - q.t))); else this.hit(h.name, h.gain, out);
  }

  /** Keep the chant on the same beat as the fans' arms. */
  private follow(of: Chant | null, t: number, drown: number): void {
    const c = this.ctx!; const now = c.currentTime;
    if (this.chant && (!of || of !== this.chant.of || Math.abs(now - t - this.chant.zero) > 0.09)) {
      const old = this.chant; this.chant = null; old.gain.gain.setTargetAtTime(0, now, 0.05); old.src.stop(now + 0.4);
    }
    if (!of || !this.sides) return;
    if (!this.chant) {
      const beat = CHANT_BEAT[of.kind]; const src = this.loop(of.kind); const gain = c.createGain(); gain.gain.value = 0; src.connect(gain); gain.connect(this.sides[of.who].out);
      src.start(now, 0.15 + (((t - of.from) % beat) + beat) % beat); this.chant = { of, src, gain, zero: now - t };
    }
    // It takes a couple of rounds for everyone to join, and a big reaction swallows it.
    const joined = Math.min(1, 0.45 + (t - of.from) / 5);
    this.chant.gain.gain.setTargetAtTime(joined * (1 - 0.7 * drown) * (of.kind === 'claps' ? 0.6 : 0.75), now, 0.08);
  }

  /** Follow the script: what the floor does, what the crowd is about to do, and the mood right now. */
  update(s: Script, plan: CrowdPlan, t: number, room: Room): void {
    const c = this.ctx;
    if (!c || (c instanceof AudioContext && c.state !== 'running')) return;
    if (this.script !== s) { this.script = s; this.lastT = -0.7; this.bounce = 0; }
    const from = this.lastT;
    if (t < from) { this.lastT = t; return; }
    for (const m of s.marks) if (m.t > from && m.t <= t) this.play(m);
    for (const q of plan.cues) if (!q.old && q.t > from && q.t <= t) this.react(q);
    const now = c.currentTime;
    if (this.sides) for (const who of ['home', 'away'] as const) {
      const f = room[who]; const b = bedsFor(f.energy, f.feel, f.size); const g = this.sides[who].beds;
      for (const k of ['calm', 'busy', 'roar', 'boo'] as const) g[k].gain.setTargetAtTime(b[k], now, b[k] > g[k].gain.value ? 0.12 : 0.55);
    }
    this.follow(room.chant, t, room.chant ? ramp(room[room.chant.who].energy, 0.55, 0.95) : 0);
    const seg = ballSeg(s, t);
    if (seg?.kind === 'dribble') { const n = Math.floor(t * 1.8 + 0.02); if (n !== this.bounce) { this.bounce = n; this.thud(now + 0.005, 0.2); } }
    if (seg && seg.kind !== 'drop' && now > this.squeak) { this.squeak = now + 0.5 + Math.random() * 2.2; this.hit('squeaks', 0.1 + Math.random() * 0.12, this.floor, Math.floor(Math.random() * 6) * 0.3, 0.27); }
    this.lastT = t;
  }

  stop(): void { const c = this.ctx; this.ctx = null; if (c instanceof AudioContext) void c.close(); }
}
