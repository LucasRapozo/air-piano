import * as Tone from 'tone';
import {
  PCM_CAPTURE_WORKLET_NAME,
  loadPcmCaptureWorklet,
  type AudioWorkletCapableContext,
  type PcmCaptureHandle,
  type PcmChunkPayload,
} from './pcmCapture';

export type AudioPreset = 'classic' | 'electric' | 'synth';

export type AudioSamplerStatus = 'idle' | 'loading' | 'ready' | 'fallback';

export interface AudioEngineConfig {
  preset: AudioPreset;
  reverbOn: boolean;
  reverbWet?: number;
  muteLocalAudio?: boolean;
}

export interface AudioEngineOptions {
  initialConfig?: Partial<AudioEngineConfig>;
  onStatusChange?: (status: AudioSamplerStatus) => void;
  samplerTimeoutMs?: number;
}

export const SALAMANDER_BASE_URL = 'https://tonejs.github.io/audio/salamander/';

export const SALAMANDER_URLS = {
  A0: 'A0.mp3',
  C1: 'C1.mp3',
  'D#1': 'Ds1.mp3',
  'F#1': 'Fs1.mp3',
  A1: 'A1.mp3',
  C2: 'C2.mp3',
  'D#2': 'Ds2.mp3',
  'F#2': 'Fs2.mp3',
  A2: 'A2.mp3',
  C3: 'C3.mp3',
  'D#3': 'Ds3.mp3',
  'F#3': 'Fs3.mp3',
  A3: 'A3.mp3',
  C4: 'C4.mp3',
  'D#4': 'Ds4.mp3',
  'F#4': 'Fs4.mp3',
  A4: 'A4.mp3',
  C5: 'C5.mp3',
  'D#5': 'Ds5.mp3',
  'F#5': 'Fs5.mp3',
  A5: 'A5.mp3',
  C6: 'C6.mp3',
} as const;

const DEFAULT_REVERB_WET = 0.35;
const DEFAULT_REVERB_DECAY = 2.4;
const DEFAULT_POLYPHONY = 16;
const DEFAULT_SAMPLER_TIMEOUT_MS = 12000;
const UNIFORM_TRIGGER_VELOCITY = 0.82;

interface ResolvedAudioConfig {
  preset: AudioPreset;
  reverbOn: boolean;
  reverbWet: number;
  muteLocalAudio: boolean;
}

function clampWet(wet: number, fallback: number): number {
  if (!Number.isFinite(wet)) {
    return fallback;
  }
  return Math.min(1, Math.max(0, wet));
}

export class AudioEngine {
  private config: ResolvedAudioConfig;
  private statusListener: ((status: AudioSamplerStatus) => void) | null;
  private readonly samplerTimeoutMs: number;

  private reverb: Tone.Reverb | null = null;
  private speakerGain: Tone.Gain | null = null;
  private streamDestination: MediaStreamAudioDestinationNode | null = null;
  private classicSampler: Tone.Sampler | null = null;
  private classicFallbackSynth: Tone.PolySynth<Tone.Synth> | null = null;
  private electricChorus: Tone.Chorus | null = null;
  private electricSynth: Tone.PolySynth<Tone.FMSynth> | null = null;
  private synthPad: Tone.PolySynth<Tone.Synth> | null = null;
  private recordingTapCleanup: (() => void) | null = null;
  private readonly keepAliveCleanups = new Set<() => void>();

  private samplerStatus: AudioSamplerStatus = 'idle';
  private samplerTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private unlocked = false;
  private lifecycleToken = 0;

  constructor(options: AudioEngineOptions = {}) {
    const initial = options.initialConfig ?? {};
    this.config = {
      preset: initial.preset ?? 'classic',
      reverbOn: initial.reverbOn ?? true,
      reverbWet: clampWet(initial.reverbWet ?? DEFAULT_REVERB_WET, DEFAULT_REVERB_WET),
      muteLocalAudio: initial.muteLocalAudio ?? false,
    };
    this.statusListener = options.onStatusChange ?? null;
    this.samplerTimeoutMs = options.samplerTimeoutMs ?? DEFAULT_SAMPLER_TIMEOUT_MS;
  }

  setStatusListener(listener: ((status: AudioSamplerStatus) => void) | null): void {
    this.statusListener = listener;
  }

  getSamplerStatus(): AudioSamplerStatus {
    return this.samplerStatus;
  }

  getAudioStream(): MediaStream | null {
    return this.unlocked ? (this.streamDestination?.stream ?? null) : null;
  }

  getSampleRate(): number {
    if (!this.unlocked) {
      return 48_000;
    }
    try {
      const rate = Tone.getContext().sampleRate;
      return Number.isFinite(rate) && rate > 0 ? rate : 48_000;
    } catch {
      return 48_000;
    }
  }

  async connectRecordingTap(
    onChunk: (chunk: PcmChunkPayload) => void,
  ): Promise<PcmCaptureHandle | null> {
    if (!this.unlocked || !this.reverb) {
      return null;
    }

    this.disconnectRecordingTap();
    const token = this.lifecycleToken;

    let context: ReturnType<typeof Tone.getContext>;
    try {
      context = Tone.getContext();
    } catch {
      return null;
    }

    const rawContext = context.rawContext as AudioWorkletCapableContext | undefined;
    if (
      !rawContext?.audioWorklet ||
      typeof rawContext.audioWorklet.addModule !== 'function' ||
      typeof context.createAudioWorkletNode !== 'function'
    ) {
      return null;
    }

    try {
      await loadPcmCaptureWorklet(rawContext);
    } catch {
      return null;
    }

    if (token !== this.lifecycleToken || !this.unlocked || !this.reverb) {
      return null;
    }

    const reverb = this.reverb;
    const workletNode = context.createAudioWorkletNode(PCM_CAPTURE_WORKLET_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 2,
      channelCountMode: 'explicit',
      outputChannelCount: [2],
    });

    let silentSinkGain: GainNode | null = null;
    if (typeof context.createGain === 'function' && rawContext.destination) {
      silentSinkGain = context.createGain();
      silentSinkGain.gain.value = 0;
      workletNode.connect(silentSinkGain);
      silentSinkGain.connect(rawContext.destination);
    }

    workletNode.port.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data as Partial<PcmChunkPayload> | null | undefined;
      if (
        data &&
        data.planar instanceof Float32Array &&
        typeof data.numberOfFrames === 'number' &&
        typeof data.sampleRate === 'number' &&
        typeof data.numberOfChannels === 'number'
      ) {
        onChunk({
          planar: data.planar,
          numberOfFrames: data.numberOfFrames,
          sampleRate: data.sampleRate,
          numberOfChannels: data.numberOfChannels,
        });
      }
    };

    reverb.connect(workletNode as unknown as AudioNode);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) {
        return;
      }
      cleaned = true;
      if (this.recordingTapCleanup === cleanup) {
        this.recordingTapCleanup = null;
      }
      try {
        workletNode.port.onmessage = null;
      } catch {
        // Ignore closed MessagePort errors
      }
      try {
        reverb.disconnect(workletNode as unknown as AudioNode);
      } catch {
        // Ignore disconnect errors if reverb already disposed
      }
      try {
        workletNode.disconnect();
      } catch {
        // Ignore already-disconnected worklet errors
      }
      if (silentSinkGain) {
        try {
          silentSinkGain.disconnect();
        } catch {
          // Ignore gain disconnect errors
        }
      }
    };

    this.recordingTapCleanup = cleanup;

    return {
      sampleRate: this.getSampleRate(),
      numberOfChannels: 2,
      disconnect: cleanup,
    };
  }

  disconnectRecordingTap(): void {
    this.recordingTapCleanup?.();
    this.recordingTapCleanup = null;
  }

  startStreamKeepAlive(): () => void {
    if (!this.unlocked || !this.streamDestination) {
      return () => undefined;
    }

    let context: ReturnType<typeof Tone.getContext>;
    try {
      context = Tone.getContext();
    } catch {
      return () => undefined;
    }

    if (
      typeof context.createOscillator !== 'function' ||
      typeof context.createGain !== 'function'
    ) {
      return () => undefined;
    }

    try {
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.frequency.value = 20;
      gain.gain.value = 0.00001;
      osc.connect(gain);
      gain.connect(this.streamDestination);
      osc.start();

      let stopped = false;
      const stop = () => {
        if (stopped) {
          return;
        }
        stopped = true;
        this.keepAliveCleanups.delete(stop);
        try {
          osc.stop();
        } catch {
          // Ignore already-stopped oscillator
        }
        try {
          osc.disconnect();
        } catch {
          // Ignore oscillator disconnect error
        }
        try {
          gain.disconnect();
        } catch {
          // Ignore gain disconnect error
        }
      };

      this.keepAliveCleanups.add(stop);
      return stop;
    } catch {
      return () => undefined;
    }
  }

  async unlock(): Promise<void> {
    if (this.unlocked && this.reverb) {
      return;
    }

    const token = ++this.lifecycleToken;
    await Tone.start();
    if (token !== this.lifecycleToken) {
      return;
    }

    const initialWet = this.config.reverbOn ? this.config.reverbWet : 0;
    const reverb = new Tone.Reverb({
      decay: DEFAULT_REVERB_DECAY,
      wet: initialWet,
    });

    await reverb.ready;
    if (token !== this.lifecycleToken) {
      reverb.dispose();
      return;
    }

    const speakerGain = new Tone.Gain(this.config.muteLocalAudio ? 0 : 1).toDestination();
    reverb.connect(speakerGain);

    let streamDestination: MediaStreamAudioDestinationNode | null = null;
    try {
      const context = Tone.getContext();
      if (typeof context.createMediaStreamDestination === 'function') {
        streamDestination = context.createMediaStreamDestination();
        reverb.connect(streamDestination);
      }
    } catch {
      streamDestination = null;
    }

    const classicFallbackSynth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle4' },
      envelope: {
        attack: 0.006,
        decay: 0.45,
        sustain: 0.22,
        release: 0.7,
      },
    });
    classicFallbackSynth.maxPolyphony = DEFAULT_POLYPHONY;
    classicFallbackSynth.volume.value = -6;
    classicFallbackSynth.connect(reverb);

    const electricChorus = new Tone.Chorus({
      frequency: 2.2,
      delayTime: 2.5,
      depth: 0.25,
      wet: 0.3,
    })
      .connect(reverb)
      .start();

    const electricSynth = new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 3,
      modulationIndex: 1.8,
      oscillator: { type: 'sine' },
      envelope: {
        attack: 0.006,
        decay: 0.9,
        sustain: 0.22,
        release: 1.0,
      },
      modulation: { type: 'sine' },
      modulationEnvelope: {
        attack: 0.004,
        decay: 0.25,
        sustain: 0.05,
        release: 0.3,
      },
    });
    electricSynth.maxPolyphony = DEFAULT_POLYPHONY;
    electricSynth.volume.value = -6;
    electricSynth.connect(electricChorus);

    const synthPad = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'fatsawtooth', count: 3, spread: 20 },
      envelope: {
        attack: 0.08,
        decay: 0.45,
        sustain: 0.6,
        release: 1.35,
      },
    });
    synthPad.maxPolyphony = DEFAULT_POLYPHONY;
    synthPad.volume.value = -8;
    synthPad.connect(reverb);

    this.reverb = reverb;
    this.speakerGain = speakerGain;
    this.streamDestination = streamDestination;
    this.classicFallbackSynth = classicFallbackSynth;
    this.electricChorus = electricChorus;
    this.electricSynth = electricSynth;
    this.synthPad = synthPad;
    this.unlocked = true;

    this.initClassicSampler(token, reverb);
  }

  triggerNote(note: string): void {
    if (!this.unlocked) {
      return;
    }

    if (this.config.preset === 'classic') {
      if (this.samplerStatus === 'ready' && this.classicSampler) {
        try {
          this.classicSampler.triggerAttackRelease(note, 0.75, undefined, UNIFORM_TRIGGER_VELOCITY);
          return;
        } catch {
          this.clearSamplerTimeout();
          this.setStatus('fallback');
        }
      }
      this.classicFallbackSynth?.triggerAttackRelease(
        note,
        0.45,
        undefined,
        UNIFORM_TRIGGER_VELOCITY,
      );
      return;
    }

    if (this.config.preset === 'electric') {
      this.electricSynth?.triggerAttackRelease(note, 0.55, undefined, UNIFORM_TRIGGER_VELOCITY);
      return;
    }

    this.synthPad?.triggerAttackRelease(note, 0.7, undefined, UNIFORM_TRIGGER_VELOCITY);
  }

  syncConfig(nextConfig: AudioEngineConfig): void {
    const nextWet =
      nextConfig.reverbWet !== undefined
        ? clampWet(nextConfig.reverbWet, this.config.reverbWet)
        : this.config.reverbWet;
    const muteLocalAudio = nextConfig.muteLocalAudio ?? this.config.muteLocalAudio;

    this.config = {
      preset: nextConfig.preset,
      reverbOn: nextConfig.reverbOn,
      reverbWet: nextWet,
      muteLocalAudio,
    };

    if (this.reverb) {
      this.reverb.wet.value = nextConfig.reverbOn ? nextWet : 0;
    }
    if (this.speakerGain) {
      this.speakerGain.gain.value = muteLocalAudio ? 0 : 1;
    }
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  dispose(): void {
    this.lifecycleToken += 1;
    this.unlocked = false;
    this.clearSamplerTimeout();
    this.disconnectRecordingTap();
    for (const stopKeepAlive of [...this.keepAliveCleanups]) {
      stopKeepAlive();
    }
    this.keepAliveCleanups.clear();

    if (this.classicSampler) {
      this.classicSampler.releaseAll();
      this.classicSampler.dispose();
      this.classicSampler = null;
    }

    if (this.classicFallbackSynth) {
      this.classicFallbackSynth.releaseAll();
      this.classicFallbackSynth.dispose();
      this.classicFallbackSynth = null;
    }

    if (this.electricSynth) {
      this.electricSynth.releaseAll();
      this.electricSynth.dispose();
      this.electricSynth = null;
    }

    if (this.electricChorus) {
      this.electricChorus.dispose();
      this.electricChorus = null;
    }

    if (this.synthPad) {
      this.synthPad.releaseAll();
      this.synthPad.dispose();
      this.synthPad = null;
    }

    if (this.reverb) {
      this.reverb.dispose();
      this.reverb = null;
    }

    if (this.speakerGain) {
      this.speakerGain.dispose();
      this.speakerGain = null;
    }

    if (this.streamDestination) {
      try {
        this.streamDestination.disconnect();
      } catch {
        // Ignore disconnect errors on torn-down AudioContext
      }
      this.streamDestination = null;
    }

    this.setStatus('idle');
  }

  private initClassicSampler(token: number, reverb: Tone.Reverb): void {
    this.clearSamplerTimeout();
    this.setStatus('loading');

    if (this.samplerTimeoutMs > 0) {
      this.samplerTimeoutId = globalThis.setTimeout(() => {
        this.samplerTimeoutId = null;
        if (token === this.lifecycleToken && this.samplerStatus === 'loading') {
          this.setStatus('fallback');
        }
      }, this.samplerTimeoutMs);
    }

    try {
      const sampler = new Tone.Sampler({
        urls: { ...SALAMANDER_URLS },
        baseUrl: SALAMANDER_BASE_URL,
        release: 1.2,
        onload: () => {
          if (token !== this.lifecycleToken || this.samplerStatus === 'fallback') {
            return;
          }
          this.clearSamplerTimeout();
          this.setStatus('ready');
        },
        onerror: () => {
          if (token !== this.lifecycleToken) {
            return;
          }
          this.clearSamplerTimeout();
          this.setStatus('fallback');
        },
      });
      sampler.volume.value = -4;
      sampler.connect(reverb);
      this.classicSampler = sampler;
    } catch {
      this.clearSamplerTimeout();
      this.setStatus('fallback');
    }
  }

  private clearSamplerTimeout(): void {
    if (this.samplerTimeoutId !== null) {
      globalThis.clearTimeout(this.samplerTimeoutId);
      this.samplerTimeoutId = null;
    }
  }

  private setStatus(nextStatus: AudioSamplerStatus): void {
    if (nextStatus === this.samplerStatus) {
      return;
    }
    this.samplerStatus = nextStatus;
    this.statusListener?.(nextStatus);
  }
}
