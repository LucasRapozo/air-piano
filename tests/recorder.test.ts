import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_AUDIO_BITS_PER_SECOND,
  DEFAULT_RECORDER_TIMESLICE_MS,
  DEFAULT_VIDEO_BITS_PER_SECOND,
  DEFAULT_VIDEO_CAPTURE_FPS,
  LocalMediaRecorder,
  buildRecordingFilename,
  computeRecordingDimensions,
  selectSupportedMimeType,
  type MediaRecorderDataEventLike,
  type MediaRecorderLike,
  type MediaRecorderOptionsLike,
  type MediaStreamLike,
  type MediaTrackLike,
  type RecordingCanvasSource,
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
    expect(computeRecordingDimensions(0, 720)).toEqual({ width: 0, height: 0 });
    expect(computeRecordingDimensions(1280, -10)).toEqual({ width: 0, height: 0 });
    expect(computeRecordingDimensions(Number.NaN, 720)).toEqual({ width: 0, height: 0 });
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
