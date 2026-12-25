import { CarDefinition, GameSettings } from './types';

function makeSoftClipCurve(drive: number, samples = 1024): Float32Array<ArrayBuffer> {
  const buf = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buf);
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

function makeNoiseBuffer(ctx: AudioContext, seconds: number, color: 'white' | 'pink' | 'brown'): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  if (color === 'white') {
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  } else if (color === 'pink') {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
      b6 = white * 0.115926;
    }
  } else {
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.0;
    }
  }
  return buf;
}

interface ProfileVoiceConfig {
  baseMinHz: number;
  baseMaxHz: number;
  h1Type: OscillatorType;
  h2Type: OscillatorType;
  h3Type: OscillatorType;
  h2Ratio: number;
  h3Ratio: number;
  h1Gain: number;
  h2Gain: number;
  h3Gain: number;
  subRatio: number;
  subGain: number;
  lfoHzMult: number;
  lfoDepth: number;
  formantHz: number;
  formantQ: number;
  drive: number;
  hasTurboWhine: boolean;
}

const PROFILE_CONFIGS: Record<CarDefinition['engineSoundProfile'], ProfileVoiceConfig> = {
  maluch: {
    baseMinHz: 24,
    baseMaxHz: 92,
    h1Type: 'sawtooth',
    h2Type: 'square',
    h3Type: 'triangle',
    h2Ratio: 2.0,
    h3Ratio: 3.01,
    h1Gain: 0.48,
    h2Gain: 0.24,
    h3Gain: 0.14,
    subRatio: 0.5,
    subGain: 0.42,
    lfoHzMult: 0.5, // chugging 2-cyl air-cooled pulse
    lfoDepth: 0.28,
    formantHz: 280,
    formantQ: 2.2,
    drive: 2.6,
    hasTurboWhine: false,
  },
  retro: {
    baseMinHz: 32,
    baseMaxHz: 128,
    h1Type: 'sawtooth',
    h2Type: 'triangle',
    h3Type: 'square',
    h2Ratio: 1.98,
    h3Ratio: 2.99,
    h1Gain: 0.45,
    h2Gain: 0.30,
    h3Gain: 0.16,
    subRatio: 0.5,
    subGain: 0.35,
    lfoHzMult: 0.48,
    lfoDepth: 0.16,
    formantHz: 360,
    formantQ: 1.9,
    drive: 2.2,
    hasTurboWhine: false,
  },
  i4: {
    baseMinHz: 36,
    baseMaxHz: 162,
    h1Type: 'sawtooth',
    h2Type: 'sawtooth',
    h3Type: 'triangle',
    h2Ratio: 2.005,
    h3Ratio: 3.0,
    h1Gain: 0.44,
    h2Gain: 0.34,
    h3Gain: 0.20,
    subRatio: 0.5,
    subGain: 0.30,
    lfoHzMult: 0.5,
    lfoDepth: 0.11,
    formantHz: 460,
    formantQ: 1.7,
    drive: 2.4,
    hasTurboWhine: true,
  },
  v8: {
    baseMinHz: 29,
    baseMaxHz: 145,
    h1Type: 'sawtooth',
    h2Type: 'sawtooth',
    h3Type: 'square',
    h2Ratio: 1.503, // cross-plane fifth rumble
    h3Ratio: 2.012,
    h1Gain: 0.50,
    h2Gain: 0.38,
    h3Gain: 0.18,
    subRatio: 0.5,
    subGain: 0.52,
    lfoHzMult: 0.375, // uneven burble cadence
    lfoDepth: 0.24,
    formantHz: 310,
    formantQ: 2.0,
    drive: 3.1,
    hasTurboWhine: false,
  },
  w16: {
    baseMinHz: 42,
    baseMaxHz: 215,
    h1Type: 'sawtooth',
    h2Type: 'sawtooth',
    h3Type: 'triangle',
    h2Ratio: 1.498,
    h3Ratio: 2.504,
    h1Gain: 0.42,
    h2Gain: 0.36,
    h3Gain: 0.28,
    subRatio: 0.5,
    subGain: 0.46,
    lfoHzMult: 0.5,
    lfoDepth: 0.08,
    formantHz: 560,
    formantQ: 1.5,
    drive: 2.8,
    hasTurboWhine: true,
  },
};

export class RacingAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicOsc1: OscillatorNode | null = null;
  private musicOsc2: OscillatorNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;

  // Multi-harmonic engine synth graph
  private engineSub: OscillatorNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineOsc3: OscillatorNode | null = null;
  private engineSubGain: GainNode | null = null;
  private engineOsc1Gain: GainNode | null = null;
  private engineOsc2Gain: GainNode | null = null;
  private engineOsc3Gain: GainNode | null = null;
  private engineLfo: OscillatorNode | null = null;
  private engineLfoGain: GainNode | null = null;
  private enginePulseGain: GainNode | null = null;
  private engineShaper: WaveShaperNode | null = null;
  private engineLowpass: BiquadFilterNode | null = null;
  private engineFormant: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Turbo spool whine
  private turboOsc: OscillatorNode | null = null;
  private turboFilter: BiquadFilterNode | null = null;
  private turboGain: GainNode | null = null;

  // Shared noise buffers & continuous layers (intake roar, wind, tire screech)
  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;
  private brownNoiseBuf: AudioBuffer | null = null;

  private intakeSource: AudioBufferSourceNode | null = null;
  private intakeFilter: BiquadFilterNode | null = null;
  private intakeGain: GainNode | null = null;

  private tireNoiseNode: AudioBufferSourceNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private tireGain: GainNode | null = null;

  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private rainSource: AudioBufferSourceNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;

  private muted = false;
  private masterVolume = 0.75;
  private musicVolume = 0.35;
  private sfxVolume = 0.85;
  private started = false;
  private profile: CarDefinition['engineSoundProfile'] = 'i4';
  private isElectric = false;
  private hasTurbo = false;

  private prevThrottle = 0;
  private prevBoost = 0;
  private lastPopTime = 0;
  private limiterPhase = 0;

  setVolumes(muted: boolean, settings?: Pick<GameSettings, 'masterVolume' | 'musicVolume' | 'sfxVolume'>) {
    this.muted = muted;
    if (settings) {
      this.masterVolume = settings.masterVolume;
      this.musicVolume = settings.musicVolume;
      this.sfxVolume = settings.sfxVolume;
    }
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const masterLevel = muted ? 0 : Math.max(0, Math.min(1, this.masterVolume)) * 0.44;
    this.masterGain?.gain.setTargetAtTime(masterLevel, t, 0.04);
    this.sfxGain?.gain.setTargetAtTime(Math.max(0, Math.min(1, this.sfxVolume)), t, 0.04);
    const mVol = muted ? 0 : Math.max(0, Math.min(1, this.musicVolume)) * 0.12;
    this.musicGain?.gain.setTargetAtTime(mVol, t, 0.08);
  }

  setMuted(muted: boolean) {
    this.setVolumes(muted);
  }

  private applyVoiceProfile() {
    if (!this.ctx || !this.engineOsc1 || !this.engineOsc2 || !this.engineOsc3 || !this.engineSub) return;
    const cfg = PROFILE_CONFIGS[this.profile] || PROFILE_CONFIGS.i4;
    const t = this.ctx.currentTime;

    if (this.isElectric) {
      this.engineSub.type = 'sine';
      this.engineOsc1.type = 'sine';
      this.engineOsc2.type = 'triangle';
      this.engineOsc3.type = 'sine';
      this.engineSubGain?.gain.setTargetAtTime(0.16, t, 0.05);
      this.engineOsc1Gain?.gain.setTargetAtTime(0.36, t, 0.05);
      this.engineOsc2Gain?.gain.setTargetAtTime(0.18, t, 0.05);
      this.engineOsc3Gain?.gain.setTargetAtTime(0.12, t, 0.05);
      this.engineLfoGain?.gain.setTargetAtTime(0.0, t, 0.05);
      if (this.engineShaper) this.engineShaper.curve = makeSoftClipCurve(1.1);
      if (this.engineFormant) {
        this.engineFormant.frequency.setTargetAtTime(920, t, 0.05);
        this.engineFormant.Q.setTargetAtTime(1.1, t, 0.05);
      }
    } else {
      this.engineSub.type = 'sine';
      this.engineOsc1.type = cfg.h1Type;
      this.engineOsc2.type = cfg.h2Type;
      this.engineOsc3.type = cfg.h3Type;
      this.engineSubGain?.gain.setTargetAtTime(cfg.subGain, t, 0.05);
      this.engineOsc1Gain?.gain.setTargetAtTime(cfg.h1Gain, t, 0.05);
      this.engineOsc2Gain?.gain.setTargetAtTime(cfg.h2Gain, t, 0.05);
      this.engineOsc3Gain?.gain.setTargetAtTime(cfg.h3Gain, t, 0.05);
      this.engineLfoGain?.gain.setTargetAtTime(cfg.lfoDepth, t, 0.05);
      if (this.engineShaper) this.engineShaper.curve = makeSoftClipCurve(cfg.drive);
      if (this.engineFormant) {
        this.engineFormant.frequency.setTargetAtTime(cfg.formantHz, t, 0.05);
        this.engineFormant.Q.setTargetAtTime(cfg.formantQ, t, 0.05);
      }
    }
  }

  init(
    profile: CarDefinition['engineSoundProfile'],
    muted: boolean,
    isElectric = false,
    settings?: Pick<GameSettings, 'masterVolume' | 'musicVolume' | 'sfxVolume'>,
    hasTurbo = false,
  ) {
    this.profile = profile;
    this.isElectric = isElectric;
    this.hasTurbo = hasTurbo;
    if (settings) {
      this.masterVolume = settings.masterVolume;
      this.musicVolume = settings.musicVolume;
      this.sfxVolume = settings.sfxVolume;
    }
    this.muted = muted;

    if (this.started) {
      this.applyVoiceProfile();
      this.setVolumes(muted, settings);
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.whiteNoiseBuf = makeNoiseBuffer(this.ctx, 2.0, 'white');
      this.pinkNoiseBuf = makeNoiseBuffer(this.ctx, 2.0, 'pink');
      this.brownNoiseBuf = makeNoiseBuffer(this.ctx, 2.0, 'brown');

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = muted ? 0 : this.masterVolume * 0.44;
      this.masterGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume;
      this.sfxGain.connect(this.masterGain);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = muted ? 0 : this.musicVolume * 0.12;
      this.musicGain.connect(this.masterGain);

      // Subtle low-fatigue ambient pad
      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 300;
      this.musicFilter.connect(this.musicGain);

      this.musicOsc1 = this.ctx.createOscillator();
      this.musicOsc1.type = 'sine';
      this.musicOsc1.frequency.value = 73.42;
      this.musicOsc2 = this.ctx.createOscillator();
      this.musicOsc2.type = 'triangle';
      this.musicOsc2.frequency.value = 110.0;
      this.musicOsc1.connect(this.musicFilter);
      this.musicOsc2.connect(this.musicFilter);
      this.musicOsc1.start();
      this.musicOsc2.start();

      // Multi-harmonic engine bus: oscs -> pulse AM -> waveshaper -> formant peaking -> dynamic lowpass -> gain
      this.enginePulseGain = this.ctx.createGain();
      this.enginePulseGain.gain.value = 0.85;

      this.engineLfo = this.ctx.createOscillator();
      this.engineLfo.type = 'sine';
      this.engineLfo.frequency.value = 16;
      this.engineLfoGain = this.ctx.createGain();
      this.engineLfoGain.gain.value = 0.16;
      this.engineLfo.connect(this.engineLfoGain);
      this.engineLfoGain.connect(this.enginePulseGain.gain);
      this.engineLfo.start();

      this.engineShaper = this.ctx.createWaveShaper();
      this.engineShaper.oversample = '2x';
      this.engineShaper.curve = makeSoftClipCurve(2.4);

      this.engineFormant = this.ctx.createBiquadFilter();
      this.engineFormant.type = 'peaking';
      this.engineFormant.frequency.value = 420;
      this.engineFormant.Q.value = 1.8;
      this.engineFormant.gain.value = 5.5;

      this.engineLowpass = this.ctx.createBiquadFilter();
      this.engineLowpass.type = 'lowpass';
      this.engineLowpass.frequency.value = 520;
      this.engineLowpass.Q.value = 1.4;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.001;

      this.engineSub = this.ctx.createOscillator();
      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc3 = this.ctx.createOscillator();

      this.engineSubGain = this.ctx.createGain();
      this.engineOsc1Gain = this.ctx.createGain();
      this.engineOsc2Gain = this.ctx.createGain();
      this.engineOsc3Gain = this.ctx.createGain();

      this.engineSub.connect(this.engineSubGain);
      this.engineOsc1.connect(this.engineOsc1Gain);
      this.engineOsc2.connect(this.engineOsc2Gain);
      this.engineOsc3.connect(this.engineOsc3Gain);

      this.engineSubGain.connect(this.enginePulseGain);
      this.engineOsc1Gain.connect(this.enginePulseGain);
      this.engineOsc2Gain.connect(this.enginePulseGain);
      this.engineOsc3Gain.connect(this.enginePulseGain);

      this.enginePulseGain.connect(this.engineShaper);
      this.engineShaper.connect(this.engineFormant);
      this.engineFormant.connect(this.engineLowpass);
      this.engineLowpass.connect(this.engineGain);
      this.engineGain.connect(this.sfxGain);

      this.engineSub.start();
      this.engineOsc1.start();
      this.engineOsc2.start();
      this.engineOsc3.start();

      // Turbo spool whistle layer
      this.turboOsc = this.ctx.createOscillator();
      this.turboOsc.type = 'sine';
      this.turboOsc.frequency.value = 1800;
      this.turboFilter = this.ctx.createBiquadFilter();
      this.turboFilter.type = 'bandpass';
      this.turboFilter.frequency.value = 2400;
      this.turboFilter.Q.value = 5.0;
      this.turboGain = this.ctx.createGain();
      this.turboGain.gain.value = 0;
      this.turboOsc.connect(this.turboFilter);
      this.turboFilter.connect(this.turboGain);
      this.turboGain.connect(this.sfxGain);
      this.turboOsc.start();

      // Intake induction roar (pink noise)
      this.intakeSource = this.ctx.createBufferSource();
      this.intakeSource.buffer = this.pinkNoiseBuf;
      this.intakeSource.loop = true;
      this.intakeFilter = this.ctx.createBiquadFilter();
      this.intakeFilter.type = 'bandpass';
      this.intakeFilter.frequency.value = 520;
      this.intakeFilter.Q.value = 1.6;
      this.intakeGain = this.ctx.createGain();
      this.intakeGain.gain.value = 0;
      this.intakeSource.connect(this.intakeFilter);
      this.intakeFilter.connect(this.intakeGain);
      this.intakeGain.connect(this.sfxGain);
      this.intakeSource.start();

      // Tire screech layer (bandpass white noise)
      this.tireNoiseNode = this.ctx.createBufferSource();
      this.tireNoiseNode.buffer = this.whiteNoiseBuf;
      this.tireNoiseNode.loop = true;
      this.tireFilter = this.ctx.createBiquadFilter();
      this.tireFilter.type = 'bandpass';
      this.tireFilter.frequency.value = 1420;
      this.tireFilter.Q.value = 4.6;
      this.tireGain = this.ctx.createGain();
      this.tireGain.gain.value = 0;
      this.tireNoiseNode.connect(this.tireFilter);
      this.tireFilter.connect(this.tireGain);
      this.tireGain.connect(this.sfxGain);
      this.tireNoiseNode.start();

      // Wind & road noise (brown noise scaling with speed)
      this.windSource = this.ctx.createBufferSource();
      this.windSource.buffer = this.brownNoiseBuf;
      this.windSource.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'lowpass';
      this.windFilter.frequency.value = 340;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;
      this.windSource.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.sfxGain);
      this.windSource.start();

      // Dynamic rain ambience (filtered pink noise scaling smoothly with weather)
      this.rainSource = this.ctx.createBufferSource();
      this.rainSource.buffer = this.pinkNoiseBuf;
      this.rainSource.loop = true;
      this.rainFilter = this.ctx.createBiquadFilter();
      this.rainFilter.type = 'bandpass';
      this.rainFilter.frequency.value = 1850;
      this.rainFilter.Q.value = 0.55;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      this.rainSource.connect(this.rainFilter);
      this.rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.sfxGain);
      this.rainSource.start();

      this.applyVoiceProfile();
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

  private playExhaustPop(intensity = 0.25) {
    if (!this.ctx || !this.sfxGain || !this.whiteNoiseBuf || this.muted || this.isElectric) return;
    const t = this.ctx.currentTime;
    if (t - this.lastPopTime < 0.055) return;
    this.lastPopTime = t;

    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(240 + Math.random() * 280, t);
    filt.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(intensity * 0.42, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.075 + Math.random() * 0.05);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.sfxGain);
    src.start(t, Math.random() * 0.8, 0.16);
  }

  private playBovChirp(boostBar: number) {
    if (!this.ctx || !this.sfxGain || !this.whiteNoiseBuf || this.muted || this.isElectric) return;
    const t = this.ctx.currentTime;
    const amt = Math.min(1, Math.max(0.25, boostBar / 1.4));
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(3400 + amt * 900, t);
    filt.frequency.exponentialRampToValueAtTime(1200, t + 0.24);
    filt.Q.value = 3.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.14 * amt, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.sfxGain);
    src.start(t, Math.random() * 0.5, 0.3);
  }

  updateContinuous(
    rpm: number,
    redlineRpm: number,
    throttle: number,
    slipAngleDeg: number,
    speedKmh: number,
    paused: boolean,
    turboBoostBar = 0,
  ) {
    if (
      !this.ctx ||
      !this.engineOsc1 ||
      !this.engineOsc2 ||
      !this.engineOsc3 ||
      !this.engineSub ||
      !this.engineLowpass ||
      !this.engineGain ||
      !this.tireGain
    ) {
      return;
    }
    const t = this.ctx.currentTime;
    if (paused || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, t, 0.05);
      this.tireGain.gain.setTargetAtTime(0, t, 0.05);
      this.turboGain?.gain.setTargetAtTime(0, t, 0.05);
      this.intakeGain?.gain.setTargetAtTime(0, t, 0.05);
      this.windGain?.gain.setTargetAtTime(0, t, 0.05);
      return;
    }

    const cfg = PROFILE_CONFIGS[this.profile] || PROFILE_CONFIGS.i4;
    const rpmNorm = Math.max(0.08, Math.min(1.06, rpm / Math.max(2800, redlineRpm)));
    const clampedThrottle = Math.max(0, Math.min(1, throttle));

    // Soft rev-limiter bounce near redline
    let limiterCut = 1;
    if (!this.isElectric && rpmNorm >= 0.975 && clampedThrottle > 0.5) {
      this.limiterPhase = (this.limiterPhase + 1) % 4;
      limiterCut = this.limiterPhase === 0 ? 0.32 : 1.0;
      if (this.limiterPhase === 0) this.playExhaustPop(0.3);
    }

    const baseHz = this.isElectric
      ? 110 + Math.min(620, speedKmh * 1.9)
      : cfg.baseMinHz + Math.pow(rpmNorm, 1.08) * (cfg.baseMaxHz - cfg.baseMinHz);

    this.engineSub.frequency.setTargetAtTime(baseHz * (this.isElectric ? 0.5 : cfg.subRatio), t, 0.025);
    this.engineOsc1.frequency.setTargetAtTime(baseHz, t, 0.025);
    this.engineOsc2.frequency.setTargetAtTime(baseHz * (this.isElectric ? 2.5 : cfg.h2Ratio), t, 0.025);
    this.engineOsc3.frequency.setTargetAtTime(baseHz * (this.isElectric ? 5.0 : cfg.h3Ratio), t, 0.025);
    this.engineLfo?.frequency.setTargetAtTime(Math.max(8, baseHz * cfg.lfoHzMult), t, 0.04);

    // Exhaust cutoff opens richly under load (throttle) & high RPM
    const cutoff = this.isElectric
      ? 720 + speedKmh * 5.8 + clampedThrottle * 520
      : 210 + Math.pow(rpmNorm, 1.35) * 1850 + clampedThrottle * 980;
    this.engineLowpass.frequency.setTargetAtTime(cutoff, t, 0.03);
    this.engineLowpass.Q.setTargetAtTime(this.isElectric ? 1.0 : 1.1 + clampedThrottle * 1.15, t, 0.04);

    const engineVol = this.isElectric
      ? 0.03 + clampedThrottle * 0.055 + Math.min(0.06, speedKmh * 0.00022)
      : (0.095 + clampedThrottle * 0.145 + rpmNorm * 0.09) * limiterCut;
    this.engineGain.gain.setTargetAtTime(engineVol, t, 0.03);

    // Intake induction roar
    const intakeVol = this.isElectric ? 0 : clampedThrottle * (0.02 + rpmNorm * 0.075);
    this.intakeFilter?.frequency.setTargetAtTime(340 + rpmNorm * 1400, t, 0.04);
    this.intakeGain?.gain.setTargetAtTime(intakeVol, t, 0.04);

    // Turbo spool whine
    const activeTurbo = !this.isElectric && (this.hasTurbo || cfg.hasTurboWhine || turboBoostBar > 0.05);
    const boostAmt = Math.max(0, Math.min(2.2, turboBoostBar > 0.01 ? turboBoostBar : activeTurbo ? clampedThrottle * rpmNorm * 0.9 : 0));
    if (this.turboOsc && this.turboFilter && this.turboGain) {
      const whineHz = 1350 + boostAmt * 1850 + rpmNorm * 950;
      this.turboOsc.frequency.setTargetAtTime(whineHz, t, 0.05);
      this.turboFilter.frequency.setTargetAtTime(whineHz, t, 0.05);
      this.turboGain.gain.setTargetAtTime(activeTurbo ? Math.min(0.045, boostAmt * 0.028) : 0, t, 0.05);
    }

    // Trigger blow-off valve chirp & exhaust crackle on sudden lift-off at high RPM
    if (this.prevThrottle > 0.62 && clampedThrottle < 0.25 && !this.isElectric) {
      if (this.prevBoost > 0.35 || (activeTurbo && rpmNorm > 0.55)) {
        this.playBovChirp(Math.max(0.45, this.prevBoost));
      }
      if (rpmNorm > 0.58) {
        this.playExhaustPop(0.32 + rpmNorm * 0.28);
        window.setTimeout(() => this.playExhaustPop(0.18 + rpmNorm * 0.16), 95);
      }
    }
    this.prevThrottle = clampedThrottle;
    this.prevBoost = boostAmt;

    // Tire screech based on slip angle & speed
    const screech =
      speedKmh > 18 && Math.abs(slipAngleDeg) > 9
        ? Math.min(0.22, ((Math.abs(slipAngleDeg) - 9) / 36) * 0.19 * Math.min(1, speedKmh / 55))
        : 0;
    this.tireGain.gain.setTargetAtTime(screech, t, 0.045);
    if (this.tireFilter) {
      this.tireFilter.frequency.setTargetAtTime(1180 + Math.min(720, speedKmh * 3.2), t, 0.05);
    }

    // Speed-dependent road & aerodynamic wind bed
    const windAmt = Math.min(0.11, Math.pow(Math.max(0, speedKmh) / 260, 1.45) * 0.11);
    this.windFilter?.frequency.setTargetAtTime(190 + Math.min(950, speedKmh * 3.5), t, 0.08);
    this.windGain?.gain.setTargetAtTime(windAmt, t, 0.08);
  }

  playOneShot(kind: 'shift' | 'crash' | 'przekladka' | 'bank' | 'countdown' | 'go' | 'nitro' | 'fall' | 'recover') {
    if (!this.ctx || !this.sfxGain || this.muted || this.sfxVolume <= 0.01) return;
    const t = this.ctx.currentTime;

    if (kind === 'shift') {
      // Clutch thump + exhaust pop (or quick EV tone tick)
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(155, t);
      osc.frequency.exponentialRampToValueAtTime(52, t + 0.065);
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.095);
      if (!this.isElectric) {
        this.playExhaustPop(0.36);
        if (this.hasTurbo || this.prevBoost > 0.25) {
          this.playBovChirp(Math.max(0.4, this.prevBoost));
        }
      }
      return;
    }

    if (kind === 'crash' || kind === 'fall') {
      // Low impact punch + metallic noise crunch
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(kind === 'fall' ? 170 : 120, t);
      osc.frequency.exponentialRampToValueAtTime(28, t + 0.36);
      g.gain.setValueAtTime(0.38, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.4);

      if (this.whiteNoiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.whiteNoiseBuf;
        const filt = this.ctx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.frequency.setValueAtTime(kind === 'fall' ? 420 : 880, t);
        filt.frequency.exponentialRampToValueAtTime(180, t + 0.28);
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.28, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
        src.connect(filt);
        filt.connect(ng);
        ng.connect(this.sfxGain);
        src.start(t, Math.random() * 0.4, 0.32);
      }
      return;
    }

    if (kind === 'nitro') {
      // Jet whoosh noise + rising harmonic surge
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(150, t);
      osc.frequency.exponentialRampToValueAtTime(680, t + 0.28);
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.36);

      if (this.pinkNoiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.pinkNoiseBuf;
        const filt = this.ctx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.frequency.setValueAtTime(600, t);
        filt.frequency.exponentialRampToValueAtTime(2200, t + 0.26);
        filt.Q.value = 1.4;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.32, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
        src.connect(filt);
        filt.connect(ng);
        ng.connect(this.sfxGain);
        src.start(t, 0, 0.4);
      }
      return;
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.connect(gain);
    gain.connect(this.sfxGain);

    if (kind === 'przekladka') {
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
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.start(t);
      osc.stop(t + 0.36);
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

  setRainIntensity(intensity: number) {
    if (!this.ctx || !this.rainGain) return;
    const clamped = this.muted ? 0 : Math.max(0, Math.min(1, intensity));
    this.rainGain.gain.setTargetAtTime(clamped * 0.22, this.ctx.currentTime, 0.12);
    this.rainFilter?.frequency.setTargetAtTime(1400 + clamped * 1100, this.ctx.currentTime, 0.15);
  }

  dispose() {
    try {
      this.engineSub?.stop();
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.engineOsc3?.stop();
      this.engineLfo?.stop();
      this.turboOsc?.stop();
      this.intakeSource?.stop();
      this.tireNoiseNode?.stop();
      this.windSource?.stop();
      this.rainSource?.stop();
      this.musicOsc1?.stop();
      this.musicOsc2?.stop();
      this.ctx?.close();
    } catch {
      // ignore cleanup errors
    }
    this.started = false;
  }
}
