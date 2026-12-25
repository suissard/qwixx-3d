class SoundEngineController {
  enabled = true;
  private ctx: AudioContext | null = null;
  private lastClack = 0;

  init(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          this.ctx = new AudioCtx();
        } catch {
          this.ctx = null;
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  playTone(
    freq: number,
    type: OscillatorType = 'triangle',
    duration = 0.22,
    gainVal = 0.16,
    delay = 0,
  ): void {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // ignore audio errors in headless/restricted browsers
    }
  }

  playDiceClack(impactSpeed: number): void {
    if (!this.enabled) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastClack < 36) return;
    this.lastClack = nowMs;
    this.init();
    if (!this.ctx) return;
    try {
      const intensity = Math.min(1, Math.max(0.15, impactSpeed / 12));
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const baseFreq = 260 + Math.random() * 210 + intensity * 140;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.045);

      gain.gain.setValueAtTime(intensity * 0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    } catch {
      // ignore
    }
  }

  playRollLaunch(): void {
    this.playTone(261.63, 'triangle', 0.12, 0.14, 0);
    this.playTone(392.0, 'triangle', 0.14, 0.14, 0.045);
  }

  playDiceSettled(): void {
    this.playTone(659.25, 'sine', 0.25, 0.12, 0);
    this.playTone(987.77, 'sine', 0.3, 0.1, 0.04);
  }

  playCross(comboCount: number): void {
    const freqs = [
      523.25, 587.33, 659.25, 698.46, 783.99, 880.0, 987.77, 1046.5, 1174.66, 1318.51, 1567.98,
      2093.0,
    ];
    const idx = Math.min(freqs.length - 1, Math.max(0, comboCount - 1));
    const harmIdx = Math.min(freqs.length - 1, idx + 2);
    this.playTone(freqs[idx], 'triangle', 0.28, 0.18, 0);
    this.playTone(freqs[harmIdx], 'sine', 0.32, 0.14, 0.055);
  }

  playUndo(): void {
    this.playTone(440, 'sine', 0.11, 0.1, 0);
  }

  playRowLock(): void {
    this.playTone(523.25, 'triangle', 0.22, 0.18, 0);
    this.playTone(659.25, 'triangle', 0.22, 0.18, 0.08);
    this.playTone(783.99, 'triangle', 0.22, 0.18, 0.16);
    this.playTone(1046.5, 'triangle', 0.55, 0.22, 0.25);
    this.playTone(1318.51, 'sine', 0.55, 0.16, 0.25);
  }

  playPenalty(): void {
    this.playTone(196.0, 'sawtooth', 0.22, 0.12, 0);
    this.playTone(146.83, 'sawtooth', 0.36, 0.14, 0.16);
  }

  playNext(): void {
    this.playTone(698.46, 'sine', 0.12, 0.11, 0);
  }

  playVictory(): void {
    const seq = [
      { f: 523.25, t: 0, d: 0.18 },
      { f: 659.25, t: 0.1, d: 0.18 },
      { f: 783.99, t: 0.2, d: 0.18 },
      { f: 1046.5, t: 0.32, d: 0.28 },
      { f: 783.99, t: 0.48, d: 0.16 },
      { f: 1046.5, t: 0.62, d: 0.65 },
      { f: 1318.51, t: 0.62, d: 0.65 },
      { f: 1567.98, t: 0.62, d: 0.65 },
    ];
    seq.forEach((n) => this.playTone(n.f, 'triangle', n.d, 0.18, n.t));
  }
}

export const soundEngine = new SoundEngineController();

export function vibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } })
        .userActivation;
      if (activation && !activation.hasBeenActive) return;
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore
  }
}
