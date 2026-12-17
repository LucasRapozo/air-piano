import { describe, expect, it, vi } from 'vitest';
import type { PcmChunkPayload } from '@/core/audio';
import {
  DEFAULT_AUDIO_BITS_PER_SECOND,
  DEFAULT_KEYFRAME_INTERVAL_US,
  DEFAULT_MAX_ENCODE_QUEUE_SIZE,
  DEFAULT_RECORDER_TIMESLICE_MS,
  DEFAULT_VIDEO_BITS_PER_SECOND,
  DEFAULT_VIDEO_CAPTURE_FPS,
  LocalMediaRecorder,
  Mp4EncoderSession,
  RecordingController,
  WebCodecsMp4Recorder,
  bindMp4EncoderWorker,
  buildRecordingFilename,
  computeRecordingDimensions,
  formatRecordingFilename,
  getH264CodecCandidates,
  isWebCodecsRecordingSupported,
  selectSupportedMimeType,
  shouldDropVideoFrame,
  shouldInsertKeyFrame,
  type AudioDataConstructorLike,
  type AudioDataInitLike,
  type AudioEncoderConstructorLike,
  type CreatedVideoFrameLike,
  type MediaRecorderDataEventLike,
  type MediaRecorderLike,
  type MediaRecorderOptionsLike,
  type MediaStreamLike,
  type MediaTrackLike,
  type Mp4MuxerConfig,
  type Mp4MuxerHandle,
  type Mp4WorkerRequest,
  type Mp4WorkerResponse,
  type Mp4WorkerScopeLike,
  type OffscreenCaptureCanvas,
  type OffscreenFallbackCanvas,
  type RecorderVideoCanvasLike,
  type RecorderWorkerLike,
  type RecordingCanvasSource,
  type VideoEncoderConstructorLike,
  type VideoFrameConstructorLike,
} from '@/core/recorder';

interface MockTrack extends MediaTrackLike {
  kind: 'video' | 'audio';
  stop: ReturnType<typeof vi.fn<() => void>>;
  clone: ReturnType<typeof vi.fn<() => MockTrack>>;
  clonedChildren: MockTrack[];
}

function createMockTrack(kind: 'video' | 'audio'): MockTrack {
  const track: MockTrack = {
    kind,
    stop: vi.fn<() => void>(),
    clonedChildren: [],
    clone: vi.fn<() => MockTrack>(() => {
      const child = createMockTrack(kind);
      track.clonedChildren.push(child);
      return child;
    }),
  };
  return track;
}

class MockMediaStream implements MediaStreamLike {
  readonly tracks: MediaTrackLike[];

  constructor(tracks: MediaTrackLike[] = []) {
    this.tracks = [...tracks];
  }

  getTracks(): MediaTrackLike[] {
    return this.tracks;
  }

  getVideoTracks(): MediaTrackLike[] {
    return this.tracks.filter((track) => (track as Partial<MockTrack>).kind === 'video');
  }

  getAudioTracks(): MediaTrackLike[] {
    return this.tracks.filter((track) => (track as Partial<MockTrack>).kind === 'audio');
  }
}

function createMockRecorderEnv(supportedMimes: readonly string[]) {
  const createdRecorders: MockMediaRecorder[] = [];
  const createdStreams: MockMediaStream[] = [];

  class MockMediaRecorder implements MediaRecorderLike {
    static isTypeSupported = vi.fn<(mime: string) => boolean>((mime) =>
      supportedMimes.includes(mime),
    );

    state: RecordingState = 'inactive';
    mimeType: string;
    readonly stream: MediaStreamLike;
    readonly options: MediaRecorderOptionsLike | undefined;
    ondataavailable: ((event: MediaRecorderDataEventLike) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    startCalls: Array<number | undefined> = [];
    autoEmitStopOnStop = true;
    finalChunkOnStop: string | null = null;

    constructor(stream: MediaStreamLike, options?: MediaRecorderOptionsLike) {
      this.stream = stream;
      this.options = options;
      this.mimeType = options?.mimeType ?? '';
      createdRecorders.push(this);
    }

    start(timeslice?: number): void {
      this.startCalls.push(timeslice);
      this.state = 'recording';
    }

    stop(): void {
      if (this.state === 'inactive') {
        return;
      }
      this.state = 'inactive';
      if (this.finalChunkOnStop !== null) {
        this.emitChunk(this.finalChunkOnStop);
      }
      if (this.autoEmitStopOnStop) {
        this.onstop?.();
      }
    }

    emitChunk(payload: string): void {
      const blob = new Blob([payload], { type: this.mimeType || 'video/webm' });
      this.ondataavailable?.({ data: blob });
    }
  }

  class MockStreamCtor extends MockMediaStream {
    constructor(tracks: MediaTrackLike[] = []) {
      super(tracks);
      createdStreams.push(this);
    }
  }

  return {
    MockMediaRecorder,
    MockStreamCtor,
    createdRecorders,
    createdStreams,
  };
}

describe('recorder MIME & filename helpers', () => {
  it('selects supported MIME types in hardware-friendly priority order for video and audio modes', () => {
    expect(selectSupportedMimeType('video', () => true)).toBe(
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    );
    expect(
      selectSupportedMimeType(
        'video',
        (mime) => mime === 'video/mp4' || mime === 'video/webm;codecs=h264,opus',
      ),
    ).toBe('video/mp4');
    expect(
      selectSupportedMimeType(
        'video',
        (mime) => mime === 'video/webm;codecs=h264,opus' || mime === 'video/webm;codecs=vp8,opus',
      ),
    ).toBe('video/webm;codecs=h264,opus');
    expect(selectSupportedMimeType('video', (mime) => mime === 'video/webm;codecs=vp8,opus')).toBe(
      'video/webm;codecs=vp8,opus',
    );
    expect(selectSupportedMimeType('video', (mime) => mime === 'video/webm')).toBe('video/webm');
    // Heavy software VP9-only candidate is intentionally omitted
    expect(
      selectSupportedMimeType('video', (mime) => mime === 'video/webm;codecs=vp9,opus'),
    ).toBeNull();
    expect(selectSupportedMimeType('video', () => false)).toBeNull();

    expect(selectSupportedMimeType('audio', () => true)).toBe('audio/webm;codecs=opus');
    expect(selectSupportedMimeType('audio', (mime) => mime === 'audio/webm')).toBe('audio/webm');
    expect(selectSupportedMimeType('audio', (mime) => mime === 'audio/ogg;codecs=opus')).toBe(
      'audio/ogg;codecs=opus',
    );
    expect(selectSupportedMimeType('audio', () => false)).toBeNull();
  });

  it('caps recording dimensions to 1280x720 with even sizes and preserved aspect ratio', () => {
    expect(computeRecordingDimensions(1920, 1080)).toEqual({ width: 1280, height: 720 });
    expect(computeRecordingDimensions(2560, 1440)).toEqual({ width: 1280, height: 720 });
    expect(computeRecordingDimensions(1000, 1000)).toEqual({ width: 720, height: 720 });
    expect(computeRecordingDimensions(1000, 800)).toEqual({ width: 900, height: 720 });
    expect(computeRecordingDimensions(801, 601)).toEqual({ width: 800, height: 600 });
    expect(computeRecordingDimensions(640, 480)).toEqual({ width: 640, height: 480 });
    expect(computeRecordingDimensions(0, 720)).toEqual({ width: 2, height: 2 });
    expect(computeRecordingDimensions(1280, -10)).toEqual({ width: 2, height: 2 });
    expect(computeRecordingDimensions(Number.NaN, 720)).toEqual({ width: 2, height: 2 });
  });

  it('formats friendly timestamps and file extensions in buildRecordingFilename', () => {
    const fixedDate = new Date(2026, 11, 17, 9, 5, 3);
    expect(buildRecordingFilename('video/mp4;codecs=avc1.42E01E,mp4a.40.2', fixedDate)).toBe(
      'air-piano-20261217-090503.mp4',
    );
    expect(buildRecordingFilename('video/webm;codecs=vp8,opus', fixedDate)).toBe(
      'air-piano-20261217-090503.webm',
    );
    expect(buildRecordingFilename('audio/ogg;codecs=opus', fixedDate)).toBe(
      'air-piano-20261217-090503.ogg',
    );
    expect(buildRecordingFilename('video/mp4', fixedDate)).toBe('air-piano-20261217-090503.mp4');
  });
});

describe('LocalMediaRecorder', () => {
  it('records synchronized video and audio, clones audio tracks, and stops owned tracks on stop()', async () => {
    const { MockMediaRecorder, MockStreamCtor, createdRecorders } = createMockRecorderEnv([
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ]);

    let nowMs = 1000;
    const fixedDate = new Date(2026, 11, 17, 14, 22, 8);
    const recorder = new LocalMediaRecorder({
      mediaRecorderCtor: MockMediaRecorder,
      mediaStreamCtor: MockStreamCtor,
      now: () => nowMs,
      createDate: () => fixedDate,
    });

    const videoTrack = createMockTrack('video');
    const audioTrack = createMockTrack('audio');
    const captureStreamMock = vi.fn<(fps?: number) => MediaStreamLike>(
      () => new MockMediaStream([videoTrack]),
    );
    const canvasSource: RecordingCanvasSource = { captureStream: captureStreamMock };
    const audioStream = new MockMediaStream([audioTrack]);

    expect(recorder.isSupported()).toBe(true);
    expect(recorder.isRecording()).toBe(false);

    recorder.start({ mode: 'video', canvas: canvasSource, audioStream });

    expect(captureStreamMock).toHaveBeenCalledWith(DEFAULT_VIDEO_CAPTURE_FPS);
    expect(recorder.isRecording()).toBe(true);
    expect(recorder.getActiveMimeType()).toBe('video/webm;codecs=vp8,opus');

    const activeMock = createdRecorders[0];
    expect(activeMock).toBeDefined();
    expect(activeMock?.stream.getTracks?.()).toHaveLength(2);
    expect(activeMock?.startCalls).toEqual([DEFAULT_RECORDER_TIMESLICE_MS]);
    expect(DEFAULT_RECORDER_TIMESLICE_MS).toBe(1000);
    expect(activeMock?.options).toEqual({
      mimeType: 'video/webm;codecs=vp8,opus',
      videoBitsPerSecond: DEFAULT_VIDEO_BITS_PER_SECOND,
      audioBitsPerSecond: DEFAULT_AUDIO_BITS_PER_SECOND,
    });
    expect(audioTrack.clone).toHaveBeenCalledTimes(1);

    activeMock?.emitChunk('video-chunk-1');
    if (activeMock) {
      activeMock.finalChunkOnStop = 'video-final-chunk-on-stop';
    }

    nowMs = 4250;
    const result = await recorder.stop();

    expect(result.mimeType).toBe('video/webm;codecs=vp8,opus');
    expect(result.filename).toBe('air-piano-20261217-142208.webm');
    expect(result.durationMs).toBe(3250);
    expect(result.blob).toBeInstanceOf(Blob);
    expect(await result.blob.text()).toBe('video-chunk-1video-final-chunk-on-stop');

    expect(recorder.isRecording()).toBe(false);
    expect(recorder.getActiveMimeType()).toBeNull();
    expect(videoTrack.stop).toHaveBeenCalledTimes(1);
    expect(audioTrack.clonedChildren[0]?.stop).toHaveBeenCalledTimes(1);
    expect(audioTrack.stop).not.toHaveBeenCalled();
  });

  it('produces .mp4 filename when H.264/MP4 MIME is selected and applies audio bitrate in audio mode', async () => {
    const { MockMediaRecorder, MockStreamCtor, createdRecorders } = createMockRecorderEnv([
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/webm;codecs=vp8,opus',
    ]);

    const fixedDate = new Date(2026, 11, 17, 16, 10, 5);
    const recorder = new LocalMediaRecorder({
      mediaRecorderCtor: MockMediaRecorder,
      mediaStreamCtor: MockStreamCtor,
      createDate: () => fixedDate,
    });

    const videoTrack = createMockTrack('video');
    const canvasSource: RecordingCanvasSource = {
      captureStream: () => new MockMediaStream([videoTrack]),
    };

    recorder.start({ mode: 'video', canvas: canvasSource, audioStream: null });
    const mp4Rec = createdRecorders[0];
    expect(mp4Rec?.options).toEqual({
      mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      videoBitsPerSecond: 2_500_000,
      audioBitsPerSecond: 128_000,
    });
    mp4Rec?.emitChunk('mp4-moof-mdat');

    const mp4Result = await recorder.stop();
    expect(mp4Result.mimeType).toBe('video/mp4;codecs=avc1.42E01E,mp4a.40.2');
    expect(mp4Result.filename).toBe('air-piano-20261217-161005.mp4');
  });

  it('records audio-only mode with ogg fallback and produces a downloadable blob', async () => {
    const { MockMediaRecorder, MockStreamCtor, createdRecorders } = createMockRecorderEnv([
      'audio/ogg;codecs=opus',
    ]);

    let nowMs = 500;
    const fixedDate = new Date(2026, 11, 17, 15, 0, 1);
    const recorder = new LocalMediaRecorder({
      mediaRecorderCtor: MockMediaRecorder,
      mediaStreamCtor: MockStreamCtor,
      now: () => nowMs,
      createDate: () => fixedDate,
    });

    const audioTrack = createMockTrack('audio');
    const audioStream = new MockMediaStream([audioTrack]);

    recorder.start({ mode: 'audio', audioStream });
    expect(recorder.isRecording()).toBe(true);
    expect(recorder.getActiveMimeType()).toBe('audio/ogg;codecs=opus');

    const activeMock = createdRecorders[0];
    expect(activeMock?.stream.getTracks?.()).toHaveLength(1);
    expect(activeMock?.startCalls).toEqual([DEFAULT_RECORDER_TIMESLICE_MS]);
    expect(activeMock?.options).toEqual({
      mimeType: 'audio/ogg;codecs=opus',
      audioBitsPerSecond: DEFAULT_AUDIO_BITS_PER_SECOND,
    });
    activeMock?.emitChunk('opus-audio-frame');

    nowMs = 2000;
    const result = await recorder.stop();

    expect(result.mimeType).toBe('audio/ogg;codecs=opus');
    expect(result.filename).toBe('air-piano-20261217-150001.ogg');
    expect(result.durationMs).toBe(1500);
    expect(result.blob.size).toBeGreaterThan(0);
    expect(audioTrack.clonedChildren[0]?.stop).toHaveBeenCalledTimes(1);
    expect(audioTrack.stop).not.toHaveBeenCalled();
  });

  it('guards against missing support, double starts, missing sources, and cleans up on dispose()', async () => {
    const unsupported = new LocalMediaRecorder({
      mediaRecorderCtor: null,
      mediaStreamCtor: null,
    });
    expect(unsupported.isSupported()).toBe(false);
    expect(() => unsupported.start({ mode: 'audio', audioStream: new MockMediaStream() })).toThrow(
      /MediaRecorder/,
    );
    await expect(unsupported.stop()).rejects.toThrow(/Nenhuma gravação ativa/);

    const { MockMediaRecorder, MockStreamCtor } = createMockRecorderEnv(['video/webm']);
    const recorder = new LocalMediaRecorder({
      mediaRecorderCtor: MockMediaRecorder,
      mediaStreamCtor: MockStreamCtor,
    });

    expect(() => recorder.start({ mode: 'video', canvas: null })).toThrow(/Canvas/);
    expect(() => recorder.start({ mode: 'audio', audioStream: null })).toThrow(/áudio/);

    const videoTrack = createMockTrack('video');
    const canvasSource: RecordingCanvasSource = {
      captureStream: () => new MockMediaStream([videoTrack]),
    };

    recorder.start({ mode: 'video', canvas: canvasSource, audioStream: null });
    expect(() =>
      recorder.start({ mode: 'video', canvas: canvasSource, audioStream: null }),
    ).toThrow(/andamento/);

    recorder.dispose();
    expect(recorder.isRecording()).toBe(false);
    expect(recorder.getActiveMimeType()).toBeNull();
    expect(videoTrack.stop).toHaveBeenCalledTimes(1);
  });

  it('rejects cleanly on recorder onerror and deduplicates concurrent stop() calls', async () => {
    const { MockMediaRecorder, MockStreamCtor, createdRecorders } = createMockRecorderEnv([
      'video/webm',
    ]);
    const recorder = new LocalMediaRecorder({
      mediaRecorderCtor: MockMediaRecorder,
      mediaStreamCtor: MockStreamCtor,
    });

    const videoTrack = createMockTrack('video');
    const audioTrackNoClone: MediaTrackLike = { stop: vi.fn<() => void>() };
    const canvasSource: RecordingCanvasSource = {
      captureStream: () => new MockMediaStream([videoTrack]),
    };

    recorder.start({
      mode: 'video',
      canvas: canvasSource,
      audioStream: new MockMediaStream([audioTrackNoClone]),
    });

    const mockRec = createdRecorders[0];
    expect(mockRec).toBeDefined();
    if (mockRec) {
      mockRec.autoEmitStopOnStop = false;
    }

    const stopA = recorder.stop();
    const stopB = recorder.stop();
    expect(stopA).toBe(stopB);

    mockRec?.onerror?.(new Event('error'));
    await expect(stopA).rejects.toThrow(/Falha ao finalizar/);
    expect(videoTrack.stop).toHaveBeenCalledTimes(1);
    expect(audioTrackNoClone.stop).not.toHaveBeenCalled();
  });
});

describe('WebCodecs utils', () => {
  it('checks all required WebCodecs APIs and Worker availability', () => {
    const noopCtor = () => undefined;
    expect(
      isWebCodecsRecordingSupported({
        VideoEncoder: noopCtor,
        AudioEncoder: noopCtor,
        VideoFrame: noopCtor,
        AudioData: noopCtor,
        Worker: noopCtor,
      }),
    ).toBe(true);

    expect(
      isWebCodecsRecordingSupported({
        VideoEncoder: noopCtor,
        AudioEncoder: noopCtor,
        VideoFrame: noopCtor,
        AudioData: undefined,
        Worker: noopCtor,
      }),
    ).toBe(false);

    expect(
      isWebCodecsRecordingSupported({
        VideoEncoder: noopCtor,
        AudioEncoder: noopCtor,
        VideoFrame: noopCtor,
        AudioData: noopCtor,
        Worker: undefined,
      }),
    ).toBe(false);
  });

  it('enforces backpressure drop threshold, H.264 profiles, keyframes and formatted filenames', () => {
    expect(shouldDropVideoFrame(0)).toBe(false);
    expect(shouldDropVideoFrame(DEFAULT_MAX_ENCODE_QUEUE_SIZE - 1)).toBe(false);
    expect(shouldDropVideoFrame(DEFAULT_MAX_ENCODE_QUEUE_SIZE)).toBe(true);
    expect(shouldDropVideoFrame(5)).toBe(true);
    expect(shouldDropVideoFrame(-1)).toBe(false);

    expect(getH264CodecCandidates(1280, 720)).toEqual([
      'avc1.42001f',
      'avc1.4d002a',
      'avc1.42E01E',
    ]);
    expect(getH264CodecCandidates(1920, 1080)).toEqual([
      'avc1.4d002a',
      'avc1.64002a',
      'avc1.42001f',
    ]);

    expect(shouldInsertKeyFrame(0, 0, 0)).toBe(true);
    expect(shouldInsertKeyFrame(1, 500_000, 0)).toBe(false);
    expect(shouldInsertKeyFrame(60, DEFAULT_KEYFRAME_INTERVAL_US, 0)).toBe(true);
    expect(shouldInsertKeyFrame(61, DEFAULT_KEYFRAME_INTERVAL_US + 100_000, 2_000_000)).toBe(false);

    const sampleDate = new Date(2026, 6, 4, 9, 8, 7);
    expect(formatRecordingFilename('mp4', sampleDate)).toBe('air-piano-20260704-090807.mp4');
    expect(formatRecordingFilename('webm', sampleDate)).toBe('air-piano-20260704-090807.webm');
    expect(computeRecordingDimensions(1001, 701, 1280, 720)).toEqual({ width: 1000, height: 700 });
  });
});

interface SessionMockHarness {
  messages: Mp4WorkerResponse[];
  videoConfigs: VideoEncoderConfig[];
  audioConfigs: AudioEncoderConfig[];
  encodedFrames: Array<{ frame: unknown; keyFrame: boolean }>;
  encodedAudio: AudioDataInitLike[];
  closedAudioDataCount: number;
  muxerConfigs: Mp4MuxerConfig[];
  muxerFinalizeCalls: number;
  videoEncoderQueueSize: number;
  triggerEncoderError: (err: Error) => void;
  session: Mp4EncoderSession;
}

function createMp4SessionHarness(options?: {
  hwAccelerated?: boolean;
  audioSupported?: boolean;
  videoSupported?: boolean;
  throwOnHwProbe?: boolean;
  outputBufferSize?: number;
}): SessionMockHarness {
  const hwAccelerated = options?.hwAccelerated ?? true;
  const audioSupported = options?.audioSupported ?? true;
  const videoSupported = options?.videoSupported ?? true;
  const throwOnHwProbe = options?.throwOnHwProbe ?? false;
  const outputBufferSize = options?.outputBufferSize ?? 64;

  const messages: Mp4WorkerResponse[] = [];
  const videoConfigs: VideoEncoderConfig[] = [];
  const audioConfigs: AudioEncoderConfig[] = [];
  const encodedFrames: Array<{ frame: unknown; keyFrame: boolean }> = [];
  const encodedAudio: AudioDataInitLike[] = [];
  const muxerConfigs: Mp4MuxerConfig[] = [];
  let closedAudioDataCount = 0;
  let muxerFinalizeCalls = 0;
  let videoErrorCb: ((error: DOMException | Error) => void) | null = null;

  const harness: SessionMockHarness = {
    messages,
    videoConfigs,
    audioConfigs,
    encodedFrames,
    encodedAudio,
    get closedAudioDataCount() {
      return closedAudioDataCount;
    },
    muxerConfigs,
    get muxerFinalizeCalls() {
      return muxerFinalizeCalls;
    },
    videoEncoderQueueSize: 0,
    triggerEncoderError: (err) => {
      videoErrorCb?.(err);
    },
    session: undefined as unknown as Mp4EncoderSession,
  };

  class MockVideoEncoder {
    state: CodecState = 'unconfigured';
    readonly outputCb: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => void;

    get encodeQueueSize(): number {
      return harness.videoEncoderQueueSize;
    }

    constructor(init: {
      output: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => void;
      error: (error: DOMException | Error) => void;
    }) {
      this.outputCb = init.output;
      videoErrorCb = init.error;
    }

    static async isConfigSupported(config: VideoEncoderConfig): Promise<VideoEncoderSupport> {
      if (throwOnHwProbe && config.hardwareAcceleration === 'prefer-hardware') {
        throw new Error('hardware probe failed');
      }
      if (!videoSupported) {
        return { supported: false, config };
      }
      if (config.hardwareAcceleration === 'prefer-hardware' && !hwAccelerated) {
        return { supported: false, config };
      }
      return { supported: true, config };
    }

    configure(config: VideoEncoderConfig): void {
      videoConfigs.push(config);
      this.state = 'configured';
    }

    encode(frame: unknown, encodeOptions?: VideoEncoderEncodeOptions): void {
      encodedFrames.push({ frame, keyFrame: Boolean(encodeOptions?.keyFrame) });
      this.outputCb({} as EncodedVideoChunk);
    }

    async flush(): Promise<void> {
      // No-op flush in mock
    }

    close(): void {
      this.state = 'closed';
    }
  }

  class MockAudioEncoder {
    state: CodecState = 'unconfigured';
    encodeQueueSize = 0;
    readonly outputCb: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void;

    constructor(init: {
      output: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void;
      error: (error: DOMException | Error) => void;
    }) {
      this.outputCb = init.output;
    }

    static async isConfigSupported(config: AudioEncoderConfig): Promise<AudioEncoderSupport> {
      return { supported: audioSupported, config };
    }

    configure(config: AudioEncoderConfig): void {
      audioConfigs.push(config);
      this.state = 'configured';
    }

    encode(data: { init: AudioDataInitLike }): void {
      encodedAudio.push(data.init);
      this.outputCb({} as EncodedAudioChunk);
    }

    async flush(): Promise<void> {
      // No-op flush in mock
    }

    close(): void {
      this.state = 'closed';
    }
  }

  class MockAudioData {
    readonly init: AudioDataInitLike;
    constructor(init: AudioDataInitLike) {
      this.init = init;
    }
    close(): void {
      closedAudioDataCount += 1;
    }
  }

  harness.session = new Mp4EncoderSession({
    postMessage: (msg) => {
      messages.push(msg);
    },
    videoEncoderCtor: MockVideoEncoder as unknown as VideoEncoderConstructorLike,
    audioEncoderCtor: MockAudioEncoder as unknown as AudioEncoderConstructorLike,
    audioDataCtor: MockAudioData as unknown as AudioDataConstructorLike,
    createMuxer: (config): Mp4MuxerHandle => {
      muxerConfigs.push(config);
      return {
        addVideoChunk: vi.fn(),
        addAudioChunk: vi.fn(),
        finalize: () => {
          muxerFinalizeCalls += 1;
          return new ArrayBuffer(outputBufferSize);
        },
      };
    },
  });

  return harness;
}

describe('Mp4EncoderSession and bindMp4EncoderWorker', () => {
  it('encodes H.264 + AAC frames, applies 2s keyframes, backpressure, monotonic audio timestamps and finalizes MP4', async () => {
    const harness = createMp4SessionHarness({
      hwAccelerated: false,
      throwOnHwProbe: true,
      outputBufferSize: 128,
    });

    const staleFrame = { close: vi.fn() };
    await harness.session.handleMessage({ type: 'video-frame', frame: staleFrame, timestampUs: 0 });
    expect(staleFrame.close).toHaveBeenCalledTimes(1);

    await harness.session.handleMessage({
      type: 'init',
      mode: 'video',
      width: 1281,
      height: 721,
      framerate: 30,
      sampleRate: 48_000,
      numberOfChannels: 2,
    });

    expect(harness.messages[0]).toEqual({
      type: 'ready',
      mimeType: 'video/mp4',
      videoCodec: 'avc1.42001f',
      audioCodec: 'mp4a.40.2',
    });
    expect(harness.videoConfigs[0]?.hardwareAcceleration).toBe('no-preference');
    expect(harness.muxerConfigs[0]).toEqual({
      video: { codec: 'avc', width: 1278, height: 720, frameRate: 30 },
      audio: { codec: 'aac', numberOfChannels: 2, sampleRate: 48_000 },
    });

    const f1 = { close: vi.fn() };
    const f2 = { close: vi.fn() };
    const f3Dropped = { close: vi.fn() };
    const f4Key = { close: vi.fn() };

    await harness.session.handleMessage({ type: 'video-frame', frame: f1, timestampUs: 0 });
    await harness.session.handleMessage({ type: 'video-frame', frame: f2, timestampUs: 33_333 });

    harness.videoEncoderQueueSize = DEFAULT_MAX_ENCODE_QUEUE_SIZE;
    await harness.session.handleMessage({
      type: 'video-frame',
      frame: f3Dropped,
      timestampUs: 66_667,
    });
    harness.videoEncoderQueueSize = 0;

    await harness.session.handleMessage({
      type: 'video-frame',
      frame: f4Key,
      timestampUs: 2_000_000,
    });

    expect(harness.encodedFrames).toHaveLength(3);
    expect(harness.encodedFrames[0]?.keyFrame).toBe(true);
    expect(harness.encodedFrames[1]?.keyFrame).toBe(false);
    expect(harness.encodedFrames[2]?.keyFrame).toBe(true);
    expect(f1.close).toHaveBeenCalledTimes(1);
    expect(f2.close).toHaveBeenCalledTimes(1);
    expect(f3Dropped.close).toHaveBeenCalledTimes(1);
    expect(f4Key.close).toHaveBeenCalledTimes(1);

    await harness.session.handleMessage({
      type: 'audio-pcm',
      planar: new Float32Array(4096),
      numberOfFrames: 2048,
      sampleRate: 48_000,
    });
    await harness.session.handleMessage({
      type: 'audio-pcm',
      planar: new Float32Array(4096),
      numberOfFrames: 2048,
      sampleRate: 48_000,
    });

    expect(harness.encodedAudio).toHaveLength(2);
    expect(harness.encodedAudio[0]?.timestamp).toBe(0);
    expect(harness.encodedAudio[1]?.timestamp).toBe(Math.round((2048 / 48_000) * 1_000_000));
    expect(harness.closedAudioDataCount).toBe(2);

    await harness.session.handleMessage({ type: 'finalize' });

    expect(harness.muxerFinalizeCalls).toBe(1);
    const finalized = harness.messages.at(-1);
    expect(finalized?.type).toBe('finalized');
    if (finalized?.type === 'finalized') {
      expect(finalized.mimeType).toBe('video/mp4');
      expect(finalized.buffer.byteLength).toBe(128);
    }
  });

  it('supports audio-only MP4 sessions, abort cleanup and codec error reporting', async () => {
    const audioHarness = createMp4SessionHarness({ outputBufferSize: 32 });
    await audioHarness.session.handleMessage({
      type: 'init',
      mode: 'audio',
      sampleRate: 44_100,
      numberOfChannels: 2,
    });

    expect(audioHarness.messages[0]).toEqual({
      type: 'ready',
      mimeType: 'audio/mp4',
      videoCodec: null,
      audioCodec: 'mp4a.40.2',
    });
    expect(audioHarness.muxerConfigs[0]?.video).toBeUndefined();

    await audioHarness.session.handleMessage({ type: 'finalize' });
    const audioFinal = audioHarness.messages.at(-1);
    expect(audioFinal?.type).toBe('finalized');
    if (audioFinal?.type === 'finalized') {
      expect(audioFinal.mimeType).toBe('audio/mp4');
      expect(audioFinal.buffer.byteLength).toBe(32);
    }

    const unsupportedAudio = createMp4SessionHarness({ audioSupported: false });
    await unsupportedAudio.session.handleMessage({
      type: 'init',
      mode: 'video',
      sampleRate: 48_000,
      numberOfChannels: 2,
    });
    expect(unsupportedAudio.messages[0]?.type).toBe('error');

    const errorAfterInit = createMp4SessionHarness();
    await errorAfterInit.session.handleMessage({
      type: 'init',
      mode: 'video',
      width: 640,
      height: 360,
      sampleRate: 48_000,
      numberOfChannels: 2,
    });
    errorAfterInit.triggerEncoderError(new Error('encoder crashed'));
    await errorAfterInit.session.handleMessage({ type: 'finalize' });
    expect(errorAfterInit.messages.at(-1)).toEqual({
      type: 'error',
      message: 'encoder crashed',
    });

    const aborted = createMp4SessionHarness();
    await aborted.session.handleMessage({
      type: 'init',
      mode: 'audio',
      sampleRate: 48_000,
      numberOfChannels: 2,
    });
    await aborted.session.handleMessage({ type: 'abort' });
    await aborted.session.handleMessage({ type: 'finalize' });
    expect(aborted.messages.at(-1)?.type).toBe('error');

    const postedToScope: Mp4WorkerResponse[] = [];
    const scope: Mp4WorkerScopeLike = {
      onmessage: null,
      postMessage: (message) => {
        postedToScope.push(message);
      },
    };
    bindMp4EncoderWorker(scope);
    expect(scope.onmessage).not.toBeNull();
    scope.onmessage?.({
      data: { type: 'finalize' },
    });
    await Promise.resolve();
    expect(postedToScope[0]?.type).toBe('error');
  });
});

function createWebCodecsEnvHarness() {
  const postedToWorker: Mp4WorkerRequest[] = [];
  let terminated = false;
  let disconnectTap = vi.fn();
  let emitAudioChunk: ((chunk: PcmChunkPayload) => void) | null = null;
  let createdCanvas: OffscreenCaptureCanvas | null = null;
  const drawCalls: Array<{ w: number; h: number }> = [];
  const createdFrames: Array<{ timestamp: number; close: ReturnType<typeof vi.fn<() => void>> }> =
    [];

  class MockVideoFrame implements CreatedVideoFrameLike {
    readonly close = vi.fn<() => void>();
    constructor(
      _source: unknown,
      public readonly init: { timestamp: number; duration?: number },
    ) {
      createdFrames.push({ timestamp: init.timestamp, close: this.close });
    }
  }

  const worker: RecorderWorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (message) => {
      postedToWorker.push(message);
      if (message.type === 'init') {
        queueMicrotask(() => {
          worker.onmessage?.({
            data: {
              type: 'ready',
              mimeType: message.mode === 'audio' ? 'audio/mp4' : 'video/mp4',
              videoCodec: message.mode === 'audio' ? null : 'avc1.4d001f',
              audioCodec: 'mp4a.40.2',
            },
          });
        });
      } else if (message.type === 'finalize') {
        queueMicrotask(() => {
          worker.onmessage?.({
            data: {
              type: 'finalized',
              buffer: new Uint8Array([1, 2, 3, 4]).buffer,
              mimeType: 'video/mp4',
            },
          });
        });
      }
    },
    terminate: () => {
      terminated = true;
    },
  };

  let fakeNow = 1000;
  const recorder = new WebCodecsMp4Recorder({
    createWorker: () => worker,
    videoFrameCtor: MockVideoFrame as unknown as VideoFrameConstructorLike,
    now: () => fakeNow,
    createDate: () => new Date(2026, 6, 4, 15, 0, 0),
    createCaptureCanvas: (width, height): OffscreenCaptureCanvas => {
      const release = vi.fn();
      const canvasObj: OffscreenCaptureCanvas = {
        width,
        height,
        getContext2d: () => ({
          drawImage: (_img, _dx, _dy, dw, dh) => {
            drawCalls.push({ w: dw, h: dh });
          },
        }),
        asFrameSource: () => ({ width, height }),
        release,
      };
      createdCanvas = canvasObj;
      return canvasObj;
    },
  });

  const connectAudioTap = async (onChunk: (chunk: PcmChunkPayload) => void) => {
    emitAudioChunk = onChunk;
    disconnectTap = vi.fn();
    return {
      sampleRate: 48_000,
      numberOfChannels: 2,
      disconnect: disconnectTap,
    };
  };

  return {
    recorder,
    worker,
    postedToWorker,
    drawCalls,
    createdFrames,
    connectAudioTap,
    emitPcm: (chunk: PcmChunkPayload) => emitAudioChunk?.(chunk),
    getDisconnectTap: () => disconnectTap,
    getCreatedCanvas: () => createdCanvas,
    isTerminated: () => terminated,
    setNow: (ms: number) => {
      fakeNow = ms;
    },
  };
}

describe('WebCodecsMp4Recorder and RecordingController', () => {
  it('completes full start -> captureVideoFrame -> audio PCM -> stop cycle returning a valid video/mp4 Blob', async () => {
    const env = createWebCodecsEnvHarness();
    const sourceCanvas: RecorderVideoCanvasLike = { width: 1920, height: 1080 };

    await env.recorder.start({
      mode: 'video',
      canvas: sourceCanvas,
      connectAudioTap: env.connectAudioTap,
    });

    expect(env.recorder.isRecording()).toBe(true);
    expect(env.getCreatedCanvas()?.width).toBe(1280);
    expect(env.getCreatedCanvas()?.height).toBe(720);

    // Captures initial frame at elapsed 0, throttles within <33ms, captures next frame at +40ms
    env.recorder.captureVideoFrame(2000);
    env.recorder.captureVideoFrame(2016);
    env.recorder.captureVideoFrame(2040);

    env.emitPcm({
      planar: new Float32Array(4096),
      numberOfFrames: 2048,
      numberOfChannels: 2,
      sampleRate: 48_000,
    });

    env.setNow(2250);
    const result = await env.recorder.stop();

    expect(result.mimeType).toBe('video/mp4');
    expect(result.filename).toBe('air-piano-20260704-150000.mp4');
    expect(result.durationMs).toBe(1250);
    expect(result.blob.type).toBe('video/mp4');
    expect(result.blob.size).toBe(4);

    expect(env.drawCalls).toEqual([
      { w: 1280, h: 720 },
      { w: 1280, h: 720 },
    ]);
    expect(env.createdFrames.map((f) => f.timestamp)).toEqual([0, 40_000]);
    expect(env.postedToWorker.some((msg) => msg.type === 'audio-pcm')).toBe(true);
    expect(env.getDisconnectTap()).toHaveBeenCalledTimes(1);
    expect(env.getCreatedCanvas()?.release).toHaveBeenCalledTimes(1);
    expect(env.isTerminated()).toBe(true);
    expect(env.recorder.isRecording()).toBe(false);
  });

  it('aborts cleanly and releases resources on dispose()', async () => {
    const env = createWebCodecsEnvHarness();
    await env.recorder.start({
      mode: 'audio',
      connectAudioTap: env.connectAudioTap,
    });

    env.recorder.dispose();

    expect(env.postedToWorker.some((msg) => msg.type === 'abort')).toBe(true);
    expect(env.getDisconnectTap()).toHaveBeenCalledTimes(1);
    expect(env.isTerminated()).toBe(true);
    expect(env.recorder.isRecording()).toBe(false);
  });

  it('selects webcodecs backend when supported and falls back to MediaRecorder with keep-alive when unavailable or failing', async () => {
    // 1) Primary WebCodecs path
    const primaryEnv = createWebCodecsEnvHarness();
    const { MockMediaRecorder: FallbackMR1, MockStreamCtor: FallbackStream1 } =
      createMockRecorderEnv(['video/mp4']);
    const fallbackRec1 = new LocalMediaRecorder({
      mediaRecorderCtor: FallbackMR1,
      mediaStreamCtor: FallbackStream1,
    });
    const controllerPrimary = new RecordingController({
      webCodecsRecorder: primaryEnv.recorder,
      mediaRecorder: fallbackRec1,
    });

    await controllerPrimary.start({
      mode: 'video',
      canvas: { width: 1280, height: 720, captureStream: () => new MockMediaStream([]) },
      connectAudioTap: primaryEnv.connectAudioTap,
    });
    expect(controllerPrimary.getActiveBackend()).toBe('webcodecs');
    controllerPrimary.captureVideoFrame(100);
    const primaryResult = await controllerPrimary.stop();
    expect(primaryResult.mimeType).toBe('video/mp4');
    expect(controllerPrimary.getActiveBackend()).toBeNull();

    // 2) Fallback when WebCodecs is unsupported
    const unsupportedWebCodecs = new WebCodecsMp4Recorder({
      videoFrameCtor: null,
    });
    const { MockMediaRecorder, MockStreamCtor, createdRecorders } = createMockRecorderEnv([
      'video/webm;codecs=vp8,opus',
    ]);
    const stopKeepAlive = vi.fn();
    const fallbackCanvasRelease = vi.fn();
    const fallbackDrawFrom = vi.fn();
    const videoTrack = createMockTrack('video');

    const controllerUnsupported = new RecordingController({
      webCodecsRecorder: unsupportedWebCodecs,
      mediaRecorder: new LocalMediaRecorder({
        mediaRecorderCtor: MockMediaRecorder,
        mediaStreamCtor: MockStreamCtor,
        now: () => 5000,
      }),
      createFallbackCanvas: (width, height): OffscreenFallbackCanvas => ({
        width,
        height,
        captureStream: () => new MockMediaStream([videoTrack]),
        drawFrom: fallbackDrawFrom,
        release: fallbackCanvasRelease,
      }),
    });

    await controllerUnsupported.start({
      mode: 'video',
      canvas: { width: 1920, height: 1080, captureStream: () => new MockMediaStream([]) },
      audioStream: new MockMediaStream([createMockTrack('audio')]),
      startStreamKeepAlive: () => stopKeepAlive,
    });

    expect(controllerUnsupported.getActiveBackend()).toBe('mediarecorder');
    expect(fallbackDrawFrom).toHaveBeenCalledTimes(1);
    controllerUnsupported.captureVideoFrame(6000);
    expect(fallbackDrawFrom).toHaveBeenCalledTimes(2);

    const mockMr = createdRecorders[0];
    mockMr?.emitChunk('fallback-data');
    const fallbackResult = await controllerUnsupported.stop();

    expect(fallbackResult.mimeType).toBe('video/webm;codecs=vp8,opus');
    expect(fallbackResult.filename.endsWith('.webm')).toBe(true);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
    expect(fallbackCanvasRelease).toHaveBeenCalledTimes(1);
    expect(controllerUnsupported.getActiveBackend()).toBeNull();

    // 3) Fallback when WebCodecs start() throws (e.g. AudioWorklet unavailable)
    const failingEnv = createWebCodecsEnvHarness();
    const stopKeepAliveOnThrow = vi.fn();
    const {
      MockMediaRecorder: FallbackMR3,
      MockStreamCtor: FallbackStream3,
      createdRecorders: recorders3,
    } = createMockRecorderEnv(['audio/webm']);
    const controllerOnThrow = new RecordingController({
      webCodecsRecorder: failingEnv.recorder,
      mediaRecorder: new LocalMediaRecorder({
        mediaRecorderCtor: FallbackMR3,
        mediaStreamCtor: FallbackStream3,
      }),
    });

    await controllerOnThrow.start({
      mode: 'audio',
      audioStream: new MockMediaStream([createMockTrack('audio')]),
      connectAudioTap: async () => null,
      startStreamKeepAlive: () => stopKeepAliveOnThrow,
    });

    expect(controllerOnThrow.getActiveBackend()).toBe('mediarecorder');
    recorders3[0]?.emitChunk('audio');
    const audioResult = await controllerOnThrow.stop();
    expect(audioResult.mimeType).toBe('audio/webm');
    expect(stopKeepAliveOnThrow).toHaveBeenCalledTimes(1);
  });
});
