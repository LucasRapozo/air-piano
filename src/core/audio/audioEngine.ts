import * as Tone from 'tone';

export type AudioPreset = 'classic' | 'electric' | 'synth';

export interface AudioEngineConfig {
  preset: AudioPreset;
  reverbOn: boolean;
}

type SynthPresetOptions = Parameters<Tone.PolySynth<Tone.Synth>['set']>[0];

interface PresetDefinition {
  readonly synth: SynthPresetOptions;
  readonly durationSeconds: number;
}

const DEFAULT_REVERB_WET = 0.28;
const DEFAULT_REVERB_DECAY = 2.2;
const DEFAULT_POLYPHONY = 16;
const DEFAULT_VOLUME_DB = -6;
const UNIFORM_TRIGGER_VELOCITY = 0.8;

const PRESET_DEFINITIONS: Record<AudioPreset, PresetDefinition> = {
  classic: {
    synth: {
      oscillator: { type: 'triangle4' },
      envelope: {
        attack: 0.008,
        decay: 0.45,
        sustain: 0.25,
        release: 0.65,
      },
    },
    durationSeconds: 0.4,
  },
  electric: {
    synth: {
      oscillator: { type: 'fmsine', modulationIndex: 2, harmonicity: 2 },
      envelope: {
        attack: 0.012,
        decay: 0.55,
        sustain: 0.35,
        release: 0.85,
      },
    },
    durationSeconds: 0.5,
  },
  synth: {
    synth: {
      oscillator: { type: 'fatsawtooth', count: 3, spread: 18 },
      envelope: {
        attack: 0.035,
        decay: 0.4,
        sustain: 0.5,
        release: 1.0,
      },
    },
    durationSeconds: 0.6,
  },
};

export class AudioEngine {
  private config: AudioEngineConfig;
  private synth: Tone.PolySynth<Tone.Synth> | null = null;
  private reverb: Tone.Reverb | null = null;
  private unlocked = false;
  private lifecycleToken = 0;

  constructor(initialConfig: Partial<AudioEngineConfig> = {}) {
    this.config = {
      preset: initialConfig.preset ?? 'classic',
      reverbOn: initialConfig.reverbOn ?? true,
    };
  }

  async unlock(): Promise<void> {
    if (this.unlocked && this.synth && this.reverb) {
      return;
    }

    const token = ++this.lifecycleToken;
    await Tone.start();
    if (token !== this.lifecycleToken) {
      return;
    }

    const reverb = new Tone.Reverb({
      decay: DEFAULT_REVERB_DECAY,
      wet: this.config.reverbOn ? DEFAULT_REVERB_WET : 0,
    }).toDestination();

    await reverb.ready;
    if (token !== this.lifecycleToken) {
      reverb.dispose();
      return;
    }

    const preset = PRESET_DEFINITIONS[this.config.preset];
    const synth = new Tone.PolySynth(Tone.Synth, preset.synth);
    synth.maxPolyphony = DEFAULT_POLYPHONY;
    synth.volume.value = DEFAULT_VOLUME_DB;
    synth.connect(reverb);

    this.reverb = reverb;
    this.synth = synth;
    this.unlocked = true;
  }

  triggerNote(note: string): void {
    if (!this.unlocked || !this.synth) {
      return;
    }

    const { durationSeconds } = PRESET_DEFINITIONS[this.config.preset];
    this.synth.triggerAttackRelease(note, durationSeconds, undefined, UNIFORM_TRIGGER_VELOCITY);
  }

  syncConfig(nextConfig: AudioEngineConfig): void {
    const presetChanged = nextConfig.preset !== this.config.preset;
    const reverbChanged = nextConfig.reverbOn !== this.config.reverbOn;

    this.config = { ...nextConfig };

    if (presetChanged && this.synth) {
      this.synth.set(PRESET_DEFINITIONS[nextConfig.preset].synth);
    }

    if (reverbChanged && this.reverb) {
      this.reverb.wet.value = nextConfig.reverbOn ? DEFAULT_REVERB_WET : 0;
    }
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  dispose(): void {
    this.lifecycleToken += 1;
    this.unlocked = false;

    if (this.synth) {
      this.synth.releaseAll();
      this.synth.dispose();
      this.synth = null;
    }

    if (this.reverb) {
      this.reverb.dispose();
      this.reverb = null;
    }
  }
}
