import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_INFERENCE_MAX_WIDTH,
  HandTracker,
  computeInferenceDimensions,
} from '@/core/vision';

const mediapipeMocks = vi.hoisted(() => {
  const state = {
    failGpu: false,
    detectResults: [] as Array<{
      landmarks: Array<Array<{ x: number; y: number; z: number }>>;
      worldLandmarks?: Array<Array<{ x: number; y: number; z: number }>>;
      handedness: Array<Array<{ categoryName: string }>>;
    }>,
    detectForVideo: vi.fn<
      (
        source: unknown,
        timestampMs: number,
      ) => {
        landmarks: Array<Array<{ x: number; y: number; z: number }>>;
        worldLandmarks?: Array<Array<{ x: number; y: number; z: number }>>;
        handedness: Array<Array<{ categoryName: string }>>;
      }
    >(),
    close: vi.fn<() => void>(),
    createFromOptions: vi.fn(),
    forVisionTasks: vi.fn(async (wasmRoot: string) => ({ wasmRoot })),
    reset() {
      this.failGpu = false;
      this.detectResults = [];
      this.detectForVideo.mockReset();
      this.detectForVideo.mockImplementation(
        () => this.detectResults.shift() ?? { landmarks: [], handedness: [] },
      );
      this.close.mockReset();
      this.createFromOptions.mockReset();
      this.createFromOptions.mockImplementation(
        async (_vision: unknown, options: { baseOptions?: { delegate?: string } }) => {
          if (this.failGpu && options.baseOptions?.delegate === 'GPU') {
            throw new Error('WebGL delegate unavailable');
          }
          return {
            detectForVideo: this.detectForVideo,
            close: this.close,
          };
        },
      );
      this.forVisionTasks.mockClear();
    },
  };

  return { state };
});

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: {
    forVisionTasks: mediapipeMocks.state.forVisionTasks,
  },
  HandLandmarker: {
    createFromOptions: mediapipeMocks.state.createFromOptions,
  },
}));

function installDomAndCameraMocks(videoWidth = 1280, videoHeight = 720) {
  const trackStop = vi.fn<() => void>();
  const mockStream = {
    getTracks: () => [{ stop: trackStop }],
  } as unknown as MediaStream;

  const getUserMedia = vi.fn(async () => mockStream);

  const mockVideo = {
    playsInline: false,
    muted: false,
    autoplay: false,
    srcObject: null as MediaStream | null,
    readyState: 2,
    videoWidth,
    videoHeight,
    currentTime: 0,
    pause: vi.fn<() => void>(),
    play: vi.fn(async () => undefined),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as HTMLVideoElement;

  const drawImage =
    vi.fn<(image: unknown, dx: number, dy: number, dw: number, dh: number) => void>();
  const createdCanvases: Array<{
    width: number;
    height: number;
    getContext: ReturnType<typeof vi.fn>;
  }> = [];

  const createElement = vi.fn((tagName: string) => {
    if (tagName === 'video') {
      return mockVideo;
    }
    if (tagName === 'canvas') {
      const canvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => ({ drawImage })),
      };
      createdCanvases.push(canvas);
      return canvas as unknown as HTMLCanvasElement;
    }
    return {} as HTMLElement;
  });

  vi.stubGlobal('navigator', {
    mediaDevices: { getUserMedia },
  });
  vi.stubGlobal('document', {
    createElement,
  });

  return {
    mockVideo,
    mockStream,
    trackStop,
    getUserMedia,
    drawImage,
    createdCanvases,
    createElement,
  };
}

describe('computeInferenceDimensions', () => {
  it('downscales HD and Full-HD inputs proportionally using even dimensions', () => {
    expect(computeInferenceDimensions(1280, 720)).toEqual({ width: 640, height: 360 });
    expect(computeInferenceDimensions(1920, 1080)).toEqual({ width: 640, height: 360 });
    expect(computeInferenceDimensions(1280, 720, 480)).toEqual({ width: 480, height: 270 });
    expect(computeInferenceDimensions(1280, 720, 481)).toEqual({ width: 480, height: 270 });
  });

  it('never upscales frames at or below maxWidth and normalizes odd dimensions down to even', () => {
    expect(computeInferenceDimensions(640, 480)).toEqual({ width: 640, height: 480 });
    expect(computeInferenceDimensions(320, 240)).toEqual({ width: 320, height: 240 });
    expect(computeInferenceDimensions(321, 241)).toEqual({ width: 320, height: 240 });
    expect(computeInferenceDimensions(1, 1)).toEqual({ width: 1, height: 1 });
  });

  it('handles invalid dimensions and invalid maxWidth values safely', () => {
    expect(computeInferenceDimensions(0, 720)).toEqual({ width: 0, height: 0 });
    expect(computeInferenceDimensions(1280, -10)).toEqual({ width: 0, height: 0 });
    expect(computeInferenceDimensions(Number.NaN, 720)).toEqual({ width: 0, height: 0 });
    expect(computeInferenceDimensions(1280, 720, Number.NaN)).toEqual({
      width: DEFAULT_INFERENCE_MAX_WIDTH,
      height: 360,
    });
  });
});

describe('HandTracker', () => {
  beforeEach(() => {
    mediapipeMocks.state.reset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('throws a clear error when getUserMedia is unavailable', async () => {
    vi.stubGlobal('navigator', {});
    const tracker = new HandTracker();
    await expect(tracker.start()).rejects.toThrow(/getUserMedia/);
  });

  it('falls back to CPU delegate, reuses a single downscaled canvas across frames, and cleans up on dispose()', async () => {
    mediapipeMocks.state.failGpu = true;
    const dom = installDomAndCameraMocks(1280, 720);

    const tracker = new HandTracker();
    expect(tracker.detect(100)).toBeNull();

    const video = await tracker.start();
    expect(video).toBe(dom.mockVideo);
    expect(tracker.getVideoElement()).toBe(dom.mockVideo);
    expect(await tracker.start()).toBe(dom.mockVideo);

    expect(mediapipeMocks.state.createFromOptions).toHaveBeenCalledTimes(2);
    expect(mediapipeMocks.state.createFromOptions).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.objectContaining({
        baseOptions: expect.objectContaining({ delegate: 'CPU' }),
      }),
    );

    // Not ready frame returns null
    (dom.mockVideo as { readyState: number }).readyState = 1;
    expect(tracker.detect(10)).toBeNull();

    // First valid frame creates and reuses the single 640x360 offscreen canvas
    (dom.mockVideo as { readyState: number }).readyState = 2;
    (dom.mockVideo as { currentTime: number }).currentTime = 0.033;
    mediapipeMocks.state.detectResults.push({
      landmarks: [
        [{ x: 0.2, y: 0.5, z: 0 }],
        [{ x: 0.7, y: 0.5, z: 0 }],
        [{ x: 0.9, y: 0.5, z: 0 }],
      ],
      worldLandmarks: [[{ x: 0.01, y: -0.02, z: -0.03 }]],
      handedness: [
        [{ categoryName: 'Right' }],
        [{ categoryName: 'Right' }],
        [{ categoryName: 'Other' }],
      ],
    });

    const firstHands = tracker.detect(100);
    expect(firstHands).toHaveLength(3);
    expect(firstHands?.map((h) => [h.id, h.handedness])).toEqual([
      ['Right', 'Right'],
      ['Right-1', 'Right'],
      ['Unknown', 'Unknown'],
    ]);
    expect(firstHands?.[0]?.worldLandmarks).toEqual([{ x: 0.01, y: -0.02, z: -0.03 }]);
    expect(firstHands?.[1]?.worldLandmarks).toBeUndefined();
    expect(dom.createdCanvases).toHaveLength(1);
    expect(dom.createdCanvases[0]?.width).toBe(640);
    expect(dom.createdCanvases[0]?.height).toBe(360);
    expect(dom.drawImage).toHaveBeenCalledWith(dom.mockVideo, 0, 0, 640, 360);
    expect(mediapipeMocks.state.detectForVideo).toHaveBeenCalledWith(dom.createdCanvases[0], 100);

    // Same video timestamp skips inference
    expect(tracker.detect(116)).toBeNull();
    expect(mediapipeMocks.state.detectForVideo).toHaveBeenCalledTimes(1);

    // Next frame reuses the existing canvas and enforces monotonic timestamps
    (dom.mockVideo as { currentTime: number }).currentTime = 0.066;
    const secondHands = tracker.detect(95);
    expect(secondHands).toEqual([]);
    expect(dom.createdCanvases).toHaveLength(1);
    expect(mediapipeMocks.state.detectForVideo).toHaveBeenLastCalledWith(
      dom.createdCanvases[0],
      101,
    );

    tracker.dispose();
    expect(mediapipeMocks.state.close).toHaveBeenCalledTimes(1);
    expect(dom.mockVideo.pause).toHaveBeenCalledTimes(1);
    expect(dom.trackStop).toHaveBeenCalledTimes(1);
    expect(dom.createdCanvases[0]?.width).toBe(0);
    expect(dom.createdCanvases[0]?.height).toBe(0);
    expect(tracker.getVideoElement()).toBeNull();
  });

  it('waits for loadedmetadata events, aborts cleanly if disposed mid-start, and handles play errors', async () => {
    const dom = installDomAndCameraMocks(1280, 720);
    (dom.mockVideo as { readyState: number }).readyState = 0;

    const listeners = new Map<string, () => void>();
    (dom.mockVideo.addEventListener as ReturnType<typeof vi.fn>).mockImplementation(
      (event: string, cb: () => void) => {
        listeners.set(event, cb);
      },
    );

    const tracker = new HandTracker();
    const startPromise = tracker.start();

    await vi.waitFor(() => {
      expect(listeners.has('loadedmetadata')).toBe(true);
    });
    listeners.get('loadedmetadata')?.();

    const video = await startPromise;
    expect(video).toBe(dom.mockVideo);
    tracker.dispose();

    // Error event during metadata load rejects and cleans up stream tracks
    const errorListeners = new Map<string, () => void>();
    const domErr = installDomAndCameraMocks(1280, 720);
    (domErr.mockVideo as { readyState: number }).readyState = 0;
    (domErr.mockVideo.addEventListener as ReturnType<typeof vi.fn>).mockImplementation(
      (event: string, cb: () => void) => {
        errorListeners.set(event, cb);
      },
    );

    const errTracker = new HandTracker();
    const failedStart = errTracker.start();
    await vi.waitFor(() => {
      expect(errorListeners.has('error')).toBe(true);
    });
    errorListeners.get('error')?.();
    await expect(failedStart).rejects.toThrow(/vídeo/);
    expect(domErr.trackStop).toHaveBeenCalledTimes(1);

    // Disposing while HandLandmarker creation is pending cancels cleanly and closes late landmarker
    const domCancel = installDomAndCameraMocks(1280, 720);
    let resolveLandmarker!: () => void;
    const gate = new Promise<void>((resolve) => {
      resolveLandmarker = resolve;
    });
    mediapipeMocks.state.createFromOptions.mockImplementation(async () => {
      await gate;
      return {
        detectForVideo: mediapipeMocks.state.detectForVideo,
        close: mediapipeMocks.state.close,
      };
    });

    const cancelTracker = new HandTracker();
    const canceledStart = cancelTracker.start();
    await vi.waitFor(() => {
      expect(mediapipeMocks.state.createFromOptions).toHaveBeenCalledTimes(1);
    });
    cancelTracker.dispose();
    resolveLandmarker();

    await expect(canceledStart).rejects.toThrow(/cancelada/);
    expect(mediapipeMocks.state.close).toHaveBeenCalled();
    expect(domCancel.trackStop).toHaveBeenCalled();
  });
});
