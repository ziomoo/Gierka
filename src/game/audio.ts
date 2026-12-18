import { CarDefinition, GameSettings } from './types';

export class RacingAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicOsc1: OscillatorNode | null = null;
  private musicOsc2: OscillatorNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;

  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private tireNoiseNode: AudioBufferSourceNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private tireGain: GainNode | null = null;

  private muted = false;
  private masterVolume = 0.75;
  private musicVolume = 0.35;
  private sfxVolume = 0.85;
  private started = false;
  private profile: CarDefinition['engineSoundProfile'] = 'i4';
  private isElectric = false;

  setVolumes(muted: boolean, settings?: Pick<GameSettings, 'masterVolume' | 'musicVolume' | 'sfxVolume'>) {
    this.muted = muted;
    if (settings) {
      this.masterVolume = settings.masterVolume;
      this.musicVolume = settings.musicVolume;
      this.sfxVolume = settings.sfxVolume;
    }
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const masterLevel = muted ? 0 : Math.max(0, Math.min(1, this.masterVolume)) * 0.42;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(masterLevel, t, 0.04);
    }
    if (this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(Math.max(0, Math.min(1, this.sfxVolume)), t, 0.04);
    }
    if (this.musicGain) {
      const mVol = muted ? 0 : Math.max(0, Math.min(1, this.musicVolume)) * 0.14;
      this.musicGain.gain.setTargetAtTime(mVol, t, 0.08);
    }
  }

  setMuted(muted: boolean) {
    this.setVolumes(muted);
  }

  init(
    profile: CarDefinition['engineSoundProfile'],
    muted: boolean,
    isElectric = false,
    settings?: Pick<GameSettings, 'masterVolume' | 'musicVolume' | 'sfxVolume'>,
  ) {
    this.profile = profile;
    this.isElectric = isElectric;
    if (settings) {
      this.masterVolume = settings.masterVolume;
      this.musicVolume = settings.musicVolume;
      this.sfxVolume = settings.sfxVolume;
    }
    this.muted = muted;

    if (this.started) {
      this.setVolumes(muted, settings);
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = muted ? 0 : this.masterVolume * 0.42;
      this.masterGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume;
      this.sfxGain.connect(this.masterGain);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = muted ? 0 : this.musicVolume * 0.14;
      this.musicGain.connect(this.masterGain);

      // Subtle low-fatigue warm synth pad drone for music channel
      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 320;
      this.musicFilter.connect(this.musicGain);

      this.musicOsc1 = this.ctx.createOscillator();
      this.musicOsc1.type = 'sine';
      this.musicOsc1.frequency.value = 73.42; // D2 warm sub
      this.musicOsc2 = this.ctx.createOscillator();
      this.musicOsc2.type = 'triangle';
      this.musicOsc2.frequency.value = 110.0; // A2 fifth
      this.musicOsc1.connect(this.musicFilter);
      this.musicOsc2.connect(this.musicFilter);
      this.musicOsc1.start();
      this.musicOsc2.start();

      // Engine dual oscillators through warm lowpass filter
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 380;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.001;

      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = isElectric
        ? 'sine'
        : profile === 'v8' || profile === 'w16'
          ? 'sawtooth'
          : 'triangle';
      this.engineOsc1.frequency.value = 55;

      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = isElectric ? 'triangle' : profile === 'maluch' ? 'square' : 'sawtooth';
      this.engineOsc2.frequency.value = 110;

      this.engineOsc1.connect(this.engineFilter);
      this.engineOsc2.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.sfxGain);

      this.engineOsc1.start();
      this.engineOsc2.start();

      // Tire screech filtered white noise
      const bufferSize = this.ctx.sampleRate * 2;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
      this.tireNoiseNode = this.ctx.createBufferSource();
      this.tireNoiseNode.buffer = noiseBuffer;
      this.tireNoiseNode.loop = true;

      this.tireFilter = this.ctx.createBiquadFilter();
      this.tireFilter.type = 'bandpass';
      this.tireFilter.frequency.value = 1350;
      this.tireFilter.Q.value = 4.2;

      this.tireGain = this.ctx.createGain();
      this.tireGain.gain.value = 0;

      this.tireNoiseNode.connect(this.tireFilter);
      this.tireFilter.connect(this.tireGain);
      this.tireGain.connect(this.sfxGain);
      this.tireNoiseNode.start();

      this.started = true;
    } catch {
      // AudioContext blocked or unsupported
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  updateContinuous(
    rpm: number,
    redlineRpm: number,
    throttle: number,
    slipAngleDeg: number,
    speedKmh: number,
    paused: boolean,
  ) {
    if (
      !this.ctx ||
      !this.engineOsc1 ||
      !this.engineOsc2 ||
      !this.engineFilter ||
      !this.engineGain ||
      !this.tireGain
    ) {
      return;
    }
    const t = this.ctx.currentTime;
    if (paused || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, t, 0.05);
      this.tireGain.gain.setTargetAtTime(0, t, 0.05);
      return;
    }

    const rpmNorm = Math.max(0.1, Math.min(1.1, rpm / Math.max(3000, redlineRpm)));
    const baseHz = this.isElectric
      ? 95 + Math.min(480, speedKmh * 1.45)
      : this.profile === 'w16'
        ? 44 + rpmNorm * 165
        : this.profile === 'v8'
          ? 38 + rpmNorm * 140
          : this.profile === 'maluch'
            ? 32 + rpmNorm * 115
            : 42 + rpmNorm * 135;

    this.engineOsc1.frequency.setTargetAtTime(baseHz, t, 0.03);
    this.engineOsc2.frequency.setTargetAtTime(
      this.isElectric
        ? baseHz * 2.5
        : this.profile === 'v8'
          ? baseHz * 1.5
          : this.profile === 'w16'
            ? baseHz * 2.02
            : baseHz * 2.0,
      t,
      0.03,
    );

    const filterCutoff = this.isElectric
      ? 600 + speedKmh * 4.5 + throttle * 450
      : 220 + rpmNorm * 1100 + throttle * 500;
    this.engineFilter.frequency.setTargetAtTime(filterCutoff, t, 0.04);
    const engineVol = this.isElectric
      ? 0.04 + throttle * 0.06 + Math.min(0.06, speedKmh * 0.00025)
      : 0.09 + throttle * 0.1 + rpmNorm * 0.06;
    this.engineGain.gain.setTargetAtTime(engineVol, t, 0.04);

    // Tire screech based on slip angle & speed
    const screech =
      speedKmh > 20 && Math.abs(slipAngleDeg) > 10
        ? Math.min(0.18, ((Math.abs(slipAngleDeg) - 10) / 38) * 0.16)
        : 0;
    this.tireGain.gain.setTargetAtTime(screech, t, 0.05);
    if (this.tireFilter) {
      this.tireFilter.frequency.setTargetAtTime(1150 + Math.min(600, speedKmh * 3), t, 0.05);
    }
  }

  playOneShot(kind: 'shift' | 'crash' | 'przekladka' | 'bank' | 'countdown' | 'go' | 'nitro' | 'fall' | 'recover') {
    if (!this.ctx || !this.sfxGain || this.muted || this.sfxVolume <= 0.01) return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.connect(gain);
    gain.connect(this.sfxGain);

    if (kind === 'shift') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, t);
      osc.frequency.exponentialRampToValueAtTime(90, t + 0.07);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      osc.start(t);
      osc.stop(t + 0.09);
    } else if (kind === 'crash' || kind === 'fall') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(kind === 'fall' ? 180 : 125, t);
      osc.frequency.exponentialRampToValueAtTime(32, t + 0.35);
      gain.gain.setValueAtTime(0.4, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.start(t);
      osc.stop(t + 0.38);
    } else if (kind === 'przekladka') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, t);
      osc.frequency.exponentialRampToValueAtTime(780, t + 0.12);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      osc.start(t);
      osc.stop(t + 0.16);
    } else if (kind === 'bank') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(587, t);
      osc.frequency.setValueAtTime(880, t + 0.08);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      osc.start(t);
      osc.stop(t + 0.26);
    } else if (kind === 'countdown') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, t);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.start(t);
      osc.stop(t + 0.2);
    } else if (kind === 'go') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(880, t);
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.start(t);
      osc.stop(t + 0.36);
    } else if (kind === 'nitro') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(640, t + 0.24);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.start(t);
      osc.stop(t + 0.3);
    } else if (kind === 'recover') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(330, t);
      osc.frequency.setValueAtTime(495, t + 0.07);
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.start(t);
      osc.stop(t + 0.24);
    }
  }

  dispose() {
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.tireNoiseNode?.stop();
      this.musicOsc1?.stop();
      this.musicOsc2?.stop();
      this.ctx?.close();
    } catch {
      // ignore cleanup errors
    }
    this.started = false;
  }
}
