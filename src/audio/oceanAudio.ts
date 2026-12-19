// Pure client-side Web Audio procedural ambient soundscape (no external audio assets needed)
class OceanAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private lfo: OscillatorNode | null = null;
  private running = false;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  startAmbience() {
    if (this.running) return;
    const ctx = this.ensureContext();

    // Brown/pinkish noise buffer for gentle underwater surf
    const bufferSize = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 3.0;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    filter.Q.value = 0.7;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.14;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.001;
    masterGain.gain.exponentialRampToValueAtTime(0.32, ctx.currentTime + 1.2);

    // Slow swell LFO modulating filter cutoff
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.11;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    source.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    source.start();
    lfo.start();

    this.noiseGain = noiseGain;
    this.masterGain = masterGain;
    this.lfo = lfo;
    this.running = true;
  }

  stopAmbience() {
    if (!this.running || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    this.masterGain.gain.cancelScheduledValues(ctx.currentTime);
    this.masterGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.25);
    const oldLfo = this.lfo;
    setTimeout(() => {
      try {
        oldLfo?.stop();
      } catch {}
    }, 600);
    this.noiseGain = null;
    this.masterGain = null;
    this.lfo = null;
    this.running = false;
  }

  playChime(kind: 'chest' | 'step' | 'dispatch' = 'chest') {
    try {
      const ctx = this.ensureContext();
      const now = ctx.currentTime;
      const notes =
        kind === 'chest'
          ? [523.25, 659.25, 783.99, 1046.5]
          : kind === 'step'
          ? [440, 554.37, 659.25]
          : [392, 523.25];

      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.08);
        gain.gain.setValueAtTime(0.0001, now + i * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.08, now + i * 0.08 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.08 + 0.65);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.08);
        osc.stop(now + i * 0.08 + 0.7);
      });
    } catch {
      // Ignore autoplay blocks gracefully
    }
  }
}

export const oceanAudio = new OceanAudioEngine();
