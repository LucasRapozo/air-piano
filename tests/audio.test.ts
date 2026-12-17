import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AudioEngine,
  PCM_CAPTURE_WORKLET_NAME,
  loadPcmCaptureWorklet,
  type AudioSamplerStatus,
  type PcmChunkPayload,
} from '@/core/audio';

const toneMocks = vi.hoisted(() => {
  class MockSynth {}
  class MockFMSynth {}

  interface MockReverbInstance {
    wet: { value: number };
    ready: Promise<void>;
    options: Record<string, unknown>;
    toDestination: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }

  interface MockChorusInstance {
    options: Record<string, unknown>;
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }

  interface MockGainInstance {
    gain: { value: number };
    toDestination: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }

  interface MockStreamDestination {
    stream: MediaStream;
    disconnect: ReturnType<typeof vi.fn>;
  }

  interface MockWorkletNode {
    port: {
      onmessage: ((event: MessageEvent<unknown>) => void) | null;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }

  interface MockWebAudioGain {
    gain: { value: number };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }

  interface MockOscillator {
    frequency: { value: number };
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }

  interface MockRawAudioContext {
    destination: AudioNode;
    audioWorklet?: {
      addModule: ReturnType<typeof vi.fn<(url: string) => Promise<void>>>;
    };
  }

  interface MockPolySynthInstance {
    voice: unknown;
    options: Record<string, unknown>;
    maxPolyphony: number;
    volume: { value: number };
    connect: ReturnType<typeof vi.fn>;
    triggerAttackRelease: ReturnType<typeof vi.fn>;
    releaseAll: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }

  interface MockSamplerInstance {
    options: {
      onload?: () => void;
      onerror?: (error: Error) => void;
      [key: string]: unknown;
    };
    volume: { value: number };
    connect: ReturnType<typeof vi.fn>;
    triggerAttackRelease: ReturnType<typeof vi.fn>;
    releaseAll: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }

  const state = {
    start: vi.fn(async () => undefined),
    reverbInstances: [] as MockReverbInstance[],
    gainInstances: [] as MockGainInstance[],
    streamDestinations: [] as MockStreamDestination[],
    chorusInstances: [] as MockChorusInstance[],
    polySynthInstances: [] as MockPolySynthInstance[],
    samplerInstances: [] as MockSamplerInstance[],
    workletNodes: [] as MockWorkletNode[],
    webAudioGains: [] as MockWebAudioGain[],
    oscillators: [] as MockOscillator[],
    rawContext: null as MockRawAudioContext | null,
    workletEnabled: true,
    throwOnSamplerTrigger: false,
    reset() {
      this.start.mockClear();
      this.reverbInstances.length = 0;
      this.gainInstances.length = 0;
      this.streamDestinations.length = 0;
      this.chorusInstances.length = 0;
      this.polySynthInstances.length = 0;
      this.samplerInstances.length = 0;
      this.workletNodes.length = 0;
      this.webAudioGains.length = 0;
      this.oscillators.length = 0;
      this.rawContext = null;
      this.workletEnabled = true;
      this.throwOnSamplerTrigger = false;
    },
  };

  class MockGain implements MockGainInstance {
    gain: { value: number };
    toDestination = vi.fn(() => this);
    connect = vi.fn(() => this);
    dispose = vi.fn(() => this);

    constructor(initialGain = 1) {
      this.gain = { value: initialGain };
      state.gainInstances.push(this);
    }
  }

  function createMockContext() {
    if (!state.rawContext) {
      state.rawContext = {
        destination: { kind: 'mock-destination' } as unknown as AudioNode,
        ...(state.workletEnabled
          ? {
              audioWorklet: {
                addModule: vi.fn(async () => undefined),
              },
            }
          : {}),
      };
    }

    return {
      sampleRate: 48_000,
      rawContext: state.rawContext,
      createMediaStreamDestination: vi.fn(() => {
        const dest: MockStreamDestination = {
          stream: { id: `mock-stream-${state.streamDestinations.length + 1}` } as MediaStream,
          disconnect: vi.fn(),
        };
        state.streamDestinations.push(dest);
        return dest;
      }),
      ...(state.workletEnabled
        ? {
            createAudioWorkletNode: vi.fn(() => {
              const node: MockWorkletNode = {
                port: { onmessage: null },
                connect: vi.fn(),
                disconnect: vi.fn(),
              };
              state.workletNodes.push(node);
              return node;
            }),
          }
        : {}),
      createGain: vi.fn(() => {
        const gainNode: MockWebAudioGain = {
          gain: { value: 1 },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        state.webAudioGains.push(gainNode);
        return gainNode;
      }),
      createOscillator: vi.fn(() => {
        const osc: MockOscillator = {
          frequency: { value: 440 },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
          disconnect: vi.fn(),
        };
        state.oscillators.push(osc);
        return osc;
      }),
    };
  }

  class MockReverb implements MockReverbInstance {
    wet: { value: number };
    ready = Promise.resolve();
    options: Record<string, unknown>;
    toDestination = vi.fn(() => this);
    connect = vi.fn(() => this);
    dispose = vi.fn(() => this);

    constructor(options: { decay?: number; wet?: number } = {}) {
      this.options = options;
      this.wet = { value: options.wet ?? 1 };
      state.reverbInstances.push(this);
    }
  }

  class MockChorus implements MockChorusInstance {
    options: Record<string, unknown>;
    connect = vi.fn(() => this);
    start = vi.fn(() => this);
    dispose = vi.fn(() => this);

    constructor(options: Record<string, unknown> = {}) {
      this.options = options;
      state.chorusInstances.push(this);
    }
  }

  class MockPolySynth implements MockPolySynthInstance {
    voice: unknown;
    options: Record<string, unknown>;
    maxPolyphony = 32;
    volume = { value: 0 };
    connect = vi.fn(() => this);
    triggerAttackRelease = vi.fn(() => this);
    releaseAll = vi.fn(() => this);
    dispose = vi.fn(() => this);

    constructor(voice?: unknown, options: Record<string, unknown> = {}) {
      this.voice = voice;
      this.options = options;
      state.polySynthInstances.push(this);
    }
  }

  class MockSampler implements MockSamplerInstance {
    options: {
      onload?: () => void;
      onerror?: (error: Error) => void;
      [key: string]: unknown;
    };
    volume = { value: 0 };
    connect = vi.fn(() => this);
    triggerAttackRelease = vi.fn(() => {
      if (state.throwOnSamplerTrigger) {
        throw new Error('Sample buffer unavailable');
      }
      return this;
    });
    releaseAll = vi.fn(() => this);
    dispose = vi.fn(() => this);

    constructor(options: MockSamplerInstance['options'] = {}) {
      this.options = options;
      state.samplerInstances.push(this);
    }
  }

  return {
    state,
    MockSynth,
    MockFMSynth,
    MockReverb,
    MockGain,
    createMockContext,
    MockChorus,
    MockPolySynth,
    MockSampler,
  };
});

vi.mock('tone', () => ({
  start: toneMocks.state.start,
  getContext: () => toneMocks.createMockContext(),
  Synth: toneMocks.MockSynth,
  FMSynth: toneMocks.MockFMSynth,
  Reverb: toneMocks.MockReverb,
  Gain: toneMocks.MockGain,
  Chorus: toneMocks.MockChorus,
  PolySynth: toneMocks.MockPolySynth,
  Sampler: toneMocks.MockSampler,
}));

describe('AudioEngine', () => {
  beforeEach(() => {
    toneMocks.state.reset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('unlocks audio, sets loading status, and immediately uses fallback synth before sampler loads', async () => {
    const statuses: AudioSamplerStatus[] = [];
    const engine = new AudioEngine({
      onStatusChange: (status) => statuses.push(status),
    });

    await engine.unlock();

    expect(toneMocks.state.start).toHaveBeenCalledTimes(1);
    expect(toneMocks.state.reverbInstances).toHaveLength(1);
    expect(toneMocks.state.polySynthInstances).toHaveLength(3);
    expect(toneMocks.state.samplerInstances).toHaveLength(1);
    expect(statuses).toEqual(['loading']);
    expect(engine.getSamplerStatus()).toBe('loading');

    engine.triggerNote('C4');
    const fallbackSynth = toneMocks.state.polySynthInstances[0];
    const sampler = toneMocks.state.samplerInstances[0];
    expect(fallbackSynth?.triggerAttackRelease).toHaveBeenCalledTimes(1);
    expect(fallbackSynth?.triggerAttackRelease).toHaveBeenCalledWith(
      'C4',
      0.45,
      undefined,
      expect.any(Number),
    );
    expect(sampler?.triggerAttackRelease).not.toHaveBeenCalled();

    engine.dispose();
  });

  it('routes classic notes to Tone.Sampler once onload resolves', async () => {
    const statuses: AudioSamplerStatus[] = [];
    const engine = new AudioEngine({
      onStatusChange: (status) => statuses.push(status),
    });

    await engine.unlock();
    const sampler = toneMocks.state.samplerInstances[0];
    const fallbackSynth = toneMocks.state.polySynthInstances[0];
    expect(sampler).toBeDefined();

    sampler?.options.onload?.();
    expect(statuses).toEqual(['loading', 'ready']);
    expect(engine.getSamplerStatus()).toBe('ready');

    engine.triggerNote('E4');
    expect(sampler?.triggerAttackRelease).toHaveBeenCalledWith(
      'E4',
      0.75,
      undefined,
      expect.any(Number),
    );
    expect(fallbackSynth?.triggerAttackRelease).not.toHaveBeenCalled();

    engine.dispose();
  });

  it('falls back gracefully on sampler onerror or timeout without unhandled errors', async () => {
    vi.useFakeTimers();

    const statuses: AudioSamplerStatus[] = [];
    const errorEngine = new AudioEngine({
      onStatusChange: (status) => statuses.push(status),
    });
    await errorEngine.unlock();

    const errorSampler = toneMocks.state.samplerInstances[0];
    const errorFallback = toneMocks.state.polySynthInstances[0];

    errorSampler?.options.onerror?.(new Error('Network offline'));
    expect(statuses).toEqual(['loading', 'fallback']);

    errorEngine.triggerNote('G4');
    expect(errorFallback?.triggerAttackRelease).toHaveBeenCalledTimes(1);
    errorEngine.dispose();

    toneMocks.state.reset();
    const timeoutStatuses: AudioSamplerStatus[] = [];
    const timeoutEngine = new AudioEngine({
      samplerTimeoutMs: 5000,
      onStatusChange: (status) => timeoutStatuses.push(status),
    });
    await timeoutEngine.unlock();

    vi.advanceTimersByTime(5000);
    expect(timeoutStatuses).toEqual(['loading', 'fallback']);

    // Late onload after timeout is ignored
    toneMocks.state.samplerInstances[0]?.options.onload?.();
    expect(timeoutEngine.getSamplerStatus()).toBe('fallback');

    timeoutEngine.triggerNote('A4');
    expect(toneMocks.state.polySynthInstances[0]?.triggerAttackRelease).toHaveBeenCalledTimes(1);
    timeoutEngine.dispose();
  });

  it('switches between classic, electric FM, and synth pad presets', async () => {
    const engine = new AudioEngine();
    await engine.unlock();
    toneMocks.state.samplerInstances[0]?.options.onload?.();

    const electricSynth = toneMocks.state.polySynthInstances[1];
    const synthPad = toneMocks.state.polySynthInstances[2];
    expect(electricSynth?.voice).toBe(toneMocks.MockFMSynth);
    expect(toneMocks.state.chorusInstances).toHaveLength(1);

    engine.syncConfig({ preset: 'electric', reverbOn: true, reverbWet: 0.35 });
    engine.triggerNote('D4');
    expect(electricSynth?.triggerAttackRelease).toHaveBeenCalledWith(
      'D4',
      0.55,
      undefined,
      expect.any(Number),
    );

    engine.syncConfig({ preset: 'synth', reverbOn: true, reverbWet: 0.35 });
    engine.triggerNote('F4');
    expect(synthPad?.triggerAttackRelease).toHaveBeenCalledWith(
      'F4',
      0.7,
      undefined,
      expect.any(Number),
    );

    engine.dispose();
  });

  it('updates continuous reverbWet on the existing Reverb node and honors reverbOn toggle', async () => {
    const engine = new AudioEngine({
      initialConfig: { preset: 'classic', reverbOn: true, reverbWet: 0.35 },
    });
    await engine.unlock();

    const reverb = toneMocks.state.reverbInstances[0];
    expect(reverb?.wet.value).toBe(0.35);

    engine.syncConfig({ preset: 'classic', reverbOn: true, reverbWet: 0.72 });
    expect(toneMocks.state.reverbInstances).toHaveLength(1);
    expect(reverb?.wet.value).toBe(0.72);

    engine.syncConfig({ preset: 'classic', reverbOn: false, reverbWet: 0.72 });
    expect(reverb?.wet.value).toBe(0);

    engine.syncConfig({ preset: 'classic', reverbOn: true, reverbWet: 0.5 });
    expect(reverb?.wet.value).toBe(0.5);
    expect(toneMocks.state.reverbInstances).toHaveLength(1);

    engine.dispose();
  });

  it('exposes the master audio stream for recording and controls speaker mute independently', async () => {
    const engine = new AudioEngine({
      initialConfig: { preset: 'classic', reverbOn: true, reverbWet: 0.35, muteLocalAudio: true },
    });

    expect(engine.getAudioStream()).toBeNull();

    await engine.unlock();

    const speakerGain = toneMocks.state.gainInstances[0];
    const streamDest = toneMocks.state.streamDestinations[0];
    const reverb = toneMocks.state.reverbInstances[0];

    expect(speakerGain).toBeDefined();
    expect(speakerGain?.gain.value).toBe(0);
    expect(speakerGain?.toDestination).toHaveBeenCalledTimes(1);
    expect(streamDest).toBeDefined();
    expect(engine.getAudioStream()).toBe(streamDest?.stream);
    expect(reverb?.connect).toHaveBeenCalledWith(speakerGain);
    expect(reverb?.connect).toHaveBeenCalledWith(streamDest);

    engine.syncConfig({ preset: 'classic', reverbOn: true, muteLocalAudio: false });
    expect(speakerGain?.gain.value).toBe(1);
    expect(engine.getAudioStream()).toBe(streamDest?.stream);

    engine.syncConfig({ preset: 'classic', reverbOn: true, muteLocalAudio: true });
    expect(speakerGain?.gain.value).toBe(0);

    engine.dispose();
    expect(engine.getAudioStream()).toBeNull();
    expect(speakerGain?.dispose).toHaveBeenCalledTimes(1);
    expect(streamDest?.disconnect).toHaveBeenCalledTimes(1);
  });

  it('recovers smoothly to fallback synth if sampler throws at trigger time and guards repeated unlock()', async () => {
    const engine = new AudioEngine();
    expect(engine.triggerNote('C4')).toBeUndefined();

    await engine.unlock();
    // Repeated unlock() is a no-op
    await engine.unlock();
    expect(toneMocks.state.start).toHaveBeenCalledTimes(1);

    const sampler = toneMocks.state.samplerInstances[0];
    const fallbackSynth = toneMocks.state.polySynthInstances[0];
    sampler?.options.onload?.();
    expect(engine.getSamplerStatus()).toBe('ready');

    toneMocks.state.throwOnSamplerTrigger = true;
    engine.triggerNote('C4');
    expect(engine.getSamplerStatus()).toBe('fallback');
    expect(fallbackSynth?.triggerAttackRelease).toHaveBeenCalledTimes(1);

    // Late error after fallback transition or non-finite wet stays safe
    engine.syncConfig({ preset: 'classic', reverbOn: true, reverbWet: Number.NaN });
    expect(toneMocks.state.reverbInstances[0]?.wet.value).toBe(0.35);

    engine.dispose();
  });

  it('disposes all audio nodes and resets status to idle', async () => {
    const statuses: AudioSamplerStatus[] = [];
    const engine = new AudioEngine({
      onStatusChange: (status) => statuses.push(status),
    });

    await engine.unlock();
    engine.dispose();

    expect(engine.isUnlocked()).toBe(false);
    expect(engine.getSamplerStatus()).toBe('idle');
    expect(statuses).toEqual(['loading', 'idle']);

    for (const synth of toneMocks.state.polySynthInstances) {
      expect(synth.releaseAll).toHaveBeenCalledTimes(1);
      expect(synth.dispose).toHaveBeenCalledTimes(1);
    }
    expect(toneMocks.state.samplerInstances[0]?.releaseAll).toHaveBeenCalledTimes(1);
    expect(toneMocks.state.samplerInstances[0]?.dispose).toHaveBeenCalledTimes(1);
    expect(toneMocks.state.chorusInstances[0]?.dispose).toHaveBeenCalledTimes(1);
    expect(toneMocks.state.reverbInstances[0]?.dispose).toHaveBeenCalledTimes(1);
  });

  it('connects continuous PCM AudioWorklet tap, caches module loading, forwards chunks, and cleans up', async () => {
    const engine = new AudioEngine();
    expect(await engine.connectRecordingTap(vi.fn())).toBeNull();
    expect(engine.getSampleRate()).toBe(48_000);

    await engine.unlock();
    const reverb = toneMocks.state.reverbInstances[0];
    const chunks: PcmChunkPayload[] = [];

    const handle = await engine.connectRecordingTap((chunk) => chunks.push(chunk));
    expect(handle).not.toBeNull();
    expect(handle?.sampleRate).toBe(48_000);
    expect(handle?.numberOfChannels).toBe(2);

    const workletNode = toneMocks.state.workletNodes[0];
    const silentGain = toneMocks.state.webAudioGains[0];
    expect(toneMocks.state.rawContext?.audioWorklet?.addModule).toHaveBeenCalledTimes(1);
    expect(workletNode).toBeDefined();
    expect(reverb?.connect).toHaveBeenCalledWith(workletNode);
    expect(workletNode?.connect).toHaveBeenCalledWith(silentGain);
    expect(silentGain?.gain.value).toBe(0);
    expect(silentGain?.connect).toHaveBeenCalledWith(toneMocks.state.rawContext?.destination);

    // Loading module a second time on the same rawContext uses the WeakMap cache
    if (toneMocks.state.rawContext) {
      await loadPcmCaptureWorklet(toneMocks.state.rawContext);
      expect(toneMocks.state.rawContext.audioWorklet?.addModule).toHaveBeenCalledTimes(1);
    }

    const planar = new Float32Array(4096);
    planar[0] = 0.25;
    workletNode?.port.onmessage?.({
      data: {
        planar,
        numberOfFrames: 2048,
        sampleRate: 48_000,
        numberOfChannels: 2,
      },
    } as MessageEvent<unknown>);

    // Non-PCM messages are safely ignored
    workletNode?.port.onmessage?.({ data: { unexpected: true } } as MessageEvent<unknown>);

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.planar).toBe(planar);
    expect(chunks[0]?.numberOfFrames).toBe(2048);

    // Disconnect tears down node cleanly and ignores duplicate disconnect
    handle?.disconnect();
    handle?.disconnect();
    expect(workletNode?.port.onmessage).toBeNull();
    expect(workletNode?.disconnect).toHaveBeenCalledTimes(1);
    expect(silentGain?.disconnect).toHaveBeenCalledTimes(1);
    expect(PCM_CAPTURE_WORKLET_NAME).toBe('air-piano-pcm-capture');

    // Graceful null return when AudioWorklet is unsupported
    toneMocks.state.workletEnabled = false;
    toneMocks.state.rawContext = null;
    expect(await engine.connectRecordingTap(vi.fn())).toBeNull();

    engine.dispose();
  });

  it('starts and cleans up inaudible stream keep-alive oscillator for MediaRecorder fallback', async () => {
    const engine = new AudioEngine();
    const idleStop = engine.startStreamKeepAlive();
    expect(idleStop()).toBeUndefined();

    await engine.unlock();
    const stopKeepAlive = engine.startStreamKeepAlive();

    const osc = toneMocks.state.oscillators[0];
    const gain = toneMocks.state.webAudioGains[0];
    const streamDest = toneMocks.state.streamDestinations[0];

    expect(osc?.frequency.value).toBe(20);
    expect(gain?.gain.value).toBe(0.00001);
    expect(osc?.connect).toHaveBeenCalledWith(gain);
    expect(gain?.connect).toHaveBeenCalledWith(streamDest);
    expect(osc?.start).toHaveBeenCalledTimes(1);

    stopKeepAlive();
    stopKeepAlive();
    expect(osc?.stop).toHaveBeenCalledTimes(1);
    expect(osc?.disconnect).toHaveBeenCalledTimes(1);
    expect(gain?.disconnect).toHaveBeenCalledTimes(1);

    // Also cleans up any still-active keep-alive inside dispose()
    engine.startStreamKeepAlive();
    const secondOsc = toneMocks.state.oscillators[1];
    engine.dispose();
    expect(secondOsc?.stop).toHaveBeenCalledTimes(1);
  });
});
