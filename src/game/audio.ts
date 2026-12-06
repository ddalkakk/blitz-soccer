/**
 * Procedural Web Audio API sound effects synthesizer.
 * Zero external audio files; lazily unlocks AudioContext on first user gesture.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private noiseBuffer: AudioBuffer | null = null;
  private crowdSrc: AudioBufferSourceNode | null = null;
  private crowdGain: GainNode | null = null;
  private crowdFilter: BiquadFilterNode | null = null;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stopCrowdBed();
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) this.stopCrowdBed();
    return this.muted;
  }

  public startCrowdBed(): void {
    const ctx = this.ready();
    if (!ctx || !this.noiseBuffer || this.crowdSrc) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(340, ctx.currentTime);
    filter.Q.setValueAtTime(0.85, ctx.currentTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.032, ctx.currentTime + 0.6);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
    this.crowdSrc = src;
    this.crowdFilter = filter;
    this.crowdGain = gain;
  }

  public setCrowdExcitement(level: number): void {
    if (!this.ctx || !this.crowdGain || !this.crowdFilter || this.muted) return;
    const clamped = Math.max(0, Math.min(1, level));
    const now = this.ctx.currentTime;
    this.crowdGain.gain.setTargetAtTime(0.026 + clamped * 0.048, now, 0.25);
    this.crowdFilter.frequency.setTargetAtTime(320 + clamped * 440, now, 0.25);
  }

  public stopCrowdBed(): void {
    if (this.crowdSrc) {
      try {
        this.crowdSrc.stop();
        this.crowdSrc.disconnect();
      } catch {
        // Ignore already stopped
      }
      this.crowdSrc = null;
      this.crowdGain = null;
      this.crowdFilter = null;
    }
  }

  public playTimedFinish(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    [880, 1318.5, 1760].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.028;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private ready(): AudioContext | null {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  public playKick(power = 0.5, isFire = false): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Low punch thump
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isFire ? 'sawtooth' : 'triangle';
    const startFreq = isFire ? 240 : 155 + power * 60;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + (isFire ? 0.22 : 0.12));

    gain.gain.setValueAtTime(isFire ? 0.34 : 0.2 + power * 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isFire ? 0.24 : 0.13));

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (isFire ? 0.25 : 0.14));

    // Crisp leather impact noise
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(isFire ? 1600 : 950, now);
      filter.Q.setValueAtTime(1.4, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(isFire ? 0.26 : 0.14, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + (isFire ? 0.18 : 0.08));

      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      src.start(now);
      src.stop(now + (isFire ? 0.2 : 0.09));
    }

    // Fire shot whoosh harmonic
    if (isFire) {
      const whoosh = ctx.createOscillator();
      const wGain = ctx.createGain();
      whoosh.type = 'sine';
      whoosh.frequency.setValueAtTime(520, now);
      whoosh.frequency.exponentialRampToValueAtTime(1280, now + 0.08);
      whoosh.frequency.exponentialRampToValueAtTime(220, now + 0.28);
      wGain.gain.setValueAtTime(0.14, now);
      wGain.gain.exponentialRampToValueAtTime(0.001, now + 0.29);
      whoosh.connect(wGain);
      wGain.connect(ctx.destination);
      whoosh.start(now);
      whoosh.stop(now + 0.3);
    }
  }

  public playPass(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.075);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  public playPostHit(intensity = 0.8): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const clamped = Math.max(0.25, Math.min(1, intensity));
    const freqs = [620, 1185, 1940];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.96, now + 0.38);
      gain.gain.setValueAtTime((0.22 / (idx + 1)) * clamped, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4 - idx * 0.06);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.42);
    });
  }

  public playDash(): void {
    const ctx = this.ready();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1750, now + 0.12);
    filter.Q.setValueAtTime(2.0, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.15);
  }

  public playTackle(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.11);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playWhistle(kind: 'kickoff' | 'fulltime' | 'overtime' = 'kickoff'): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    const blast = (startOffset: number, duration: number, baseFreq = 2680) => {
      const t0 = now + startOffset;
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const master = ctx.createGain();

      osc1.type = 'sine';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(baseFreq, t0);
      osc2.frequency.setValueAtTime(baseFreq * 1.045, t0);

      // Pea trill modulation
      lfo.frequency.setValueAtTime(32, t0);
      lfoGain.gain.setValueAtTime(75, t0);
      lfo.connect(lfoGain);
      lfoGain.connect(osc1.frequency);

      master.gain.setValueAtTime(0.001, t0);
      master.gain.linearRampToValueAtTime(0.14, t0 + 0.025);
      master.gain.setValueAtTime(0.13, t0 + duration - 0.04);
      master.gain.exponentialRampToValueAtTime(0.001, t0 + duration);

      osc1.connect(master);
      osc2.connect(master);
      master.connect(ctx.destination);

      lfo.start(t0);
      osc1.start(t0);
      osc2.start(t0);
      lfo.stop(t0 + duration + 0.02);
      osc1.stop(t0 + duration + 0.02);
      osc2.stop(t0 + duration + 0.02);
    };

    if (kind === 'kickoff') {
      blast(0, 0.28, 2720);
    } else if (kind === 'overtime') {
      blast(0, 0.2, 2650);
      blast(0.24, 0.32, 2900);
    } else {
      blast(0, 0.18, 2700);
      blast(0.24, 0.18, 2700);
      blast(0.48, 0.45, 2580);
    }
  }

  public playGoalCheer(isPlayerGoal: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Crowd roar swell (filtered noise)
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(isPlayerGoal ? 680 : 420, now);
      filter.frequency.linearRampToValueAtTime(isPlayerGoal ? 1200 : 520, now + 0.45);
      filter.frequency.linearRampToValueAtTime(520, now + 1.45);
      filter.Q.setValueAtTime(0.9, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(isPlayerGoal ? 0.24 : 0.16, now + 0.18);
      gain.gain.setValueAtTime(isPlayerGoal ? 0.2 : 0.12, now + 0.75);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.55);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 1.6);
    }

    // Stadium horn / celebratory triad
    const notes = isPlayerGoal ? [523.25, 659.25, 783.99, 1046.5] : [392.0, 349.23, 311.13];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isPlayerGoal ? 'triangle' : 'sawtooth';
      const t = now + idx * 0.085;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(isPlayerGoal ? 0.12 : 0.07, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  }
}
