// Original sound effects, synthesized with WebAudio (no audio files). M toggles mute; the choice is kept
// per browser. The AudioContext starts on the first key / pointer press, as browsers require.

import { FEEL } from '../config/gameConfig';
import type { SoundName } from './feelRules';

const MUTE_KEY = 'arena.muted';

function readMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // storage unavailable (private mode, embedded): mute still works for this page
  }
}

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly lastPlayed = new Map<SoundName, number>();
  private mutedNow = readMuted();
  /** Sounds actually started since the page loaded (not counting muted or throttled ones). */
  played = 0;

  constructor() {
    const unlock = () => this.ensure();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    this.removeUnlock = () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }

  private readonly removeUnlock: () => void;

  get muted(): boolean {
    return this.mutedNow;
  }

  toggleMute(): boolean {
    this.mutedNow = !this.mutedNow;
    writeMuted(this.mutedNow);
    if (this.master) this.master.gain.value = this.mutedNow ? 0 : FEEL.masterVolume;
    return this.mutedNow;
  }

  play(name: SoundName): void {
    if (this.mutedNow) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.master) return;
    const nowMs = ctx.currentTime * 1000;
    const last = this.lastPlayed.get(name);
    if (last !== undefined && nowMs - last < FEEL.soundMinGapMs) return;
    this.lastPlayed.set(name, nowMs);
    this.played += 1;
    const t = ctx.currentTime;
    switch (name) {
      case 'shoot':
        this.tone('square', 880, 420, t, 0.07, 0.18);
        this.tone('sine', 1760, 900, t, 0.05, 0.08);
        break;
      case 'hit':
        this.burst(t, 0.06, 2400, 0.5);
        this.tone('triangle', 260, 120, t, 0.08, 0.35);
        break;
      case 'hurt':
        this.burst(t, 0.1, 900, 0.55);
        this.tone('sawtooth', 160, 70, t, 0.14, 0.32);
        break;
      case 'slash':
        this.sweep(t, 0.16, 600, 5200, 0.6);
        this.tone('triangle', 220, 90, t + 0.02, 0.1, 0.25);
        break;
      case 'dash':
        this.sweep(t, 0.18, 300, 2600, 0.45);
        break;
      case 'kill':
        this.tone('square', 660, 660, t, 0.08, 0.16);
        this.tone('square', 990, 990, t + 0.08, 0.12, 0.16);
        this.tone('sine', 1320, 1320, t + 0.08, 0.2, 0.12);
        break;
      case 'blink':
        this.sweep(t, 0.12, 4000, 900, 0.4);
        this.tone('sine', 1200, 2400, t, 0.1, 0.12);
        break;
      case 'boom':
        this.burst(t, 0.45, 700, 0.75);
        this.tone('sine', 120, 40, t, 0.4, 0.5);
        break;
      case 'ult':
        this.tone('sawtooth', 220, 880, t, 0.35, 0.16);
        this.tone('square', 330, 1320, t + 0.05, 0.3, 0.1);
        this.sweep(t, 0.35, 400, 6000, 0.35);
        break;
      case 'death':
        this.tone('sawtooth', 440, 55, t, 0.6, 0.3);
        this.burst(t, 0.3, 500, 0.4);
        break;
    }
  }

  destroy(): void {
    this.removeUnlock();
    void this.ctx?.close().catch(() => undefined);
  }

  private ensure(): void {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.mutedNow ? 0 : FEEL.masterVolume;
      this.master.connect(this.ctx.destination);
      this.noise = this.makeNoise(this.ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  /** Fixed white noise (generated once, deterministic pattern — no Math.random needed for audio). */
  private makeNoise(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 0.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let s = 0x2f6b1d;
    for (let i = 0; i < len; i++) {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      data[i] = ((s >>> 0) / 0xffffffff) * 2 - 1;
    }
    return buf;
  }

  private envelope(t: number, dur: number, peak: number): GainNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.master!);
    return g;
  }

  private tone(type: OscillatorType, from: number, to: number, t: number, dur: number, peak: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    o.connect(this.envelope(t, dur, peak));
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** Short filtered noise crack (impacts). */
  private burst(t: number, dur: number, cutoff: number, peak: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    src.connect(f).connect(this.envelope(t, dur, peak));
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  /** Band-passed noise whose pitch sweeps up (swooshes). */
  private sweep(t: number, dur: number, from: number, to: number, peak: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    src.connect(f).connect(this.envelope(t, dur, peak));
    src.start(t);
    src.stop(t + dur + 0.02);
  }
}
