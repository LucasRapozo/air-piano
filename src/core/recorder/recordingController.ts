import type { PcmCaptureHandle, PcmChunkPayload } from '@/core/audio';
import {
  DEFAULT_VIDEO_CAPTURE_FPS,
  LocalMediaRecorder,
  type MediaStreamLike,
  type RecordingCanvasSource,
  type RecordingMode,
  type RecordingResult,
} from './mediaRecorder';
import { type RecorderVideoCanvasLike, WebCodecsMp4Recorder } from './webCodecsRecorder';
import {
  DEFAULT_MAX_RECORDING_HEIGHT,
  DEFAULT_MAX_RECORDING_WIDTH,
  computeRecordingDimensions,
} from './webCodecsUtils';

export type RecordingBackend = 'webcodecs' | 'mediarecorder';

export interface RecordingControllerStartOptions {
  mode: RecordingMode;
  canvas?: (RecordingCanvasSource & RecorderVideoCanvasLike) | null;
  audioStream?: MediaStreamLike | null;
  connectAudioTap?: (onChunk: (chunk: PcmChunkPayload) => void) => Promise<PcmCaptureHandle | null>;
  startStreamKeepAlive?: () => () => void;
}

export interface RecordingControllerOptions {
  webCodecsRecorder?: WebCodecsMp4Recorder;
  mediaRecorder?: LocalMediaRecorder;
  createFallbackCanvas?: (width: number, height: number) => OffscreenFallbackCanvas | null;
}

export interface OffscreenFallbackCanvas extends RecordingCanvasSource {
  width: number;
  height: number;
  drawFrom: (source: RecorderVideoCanvasLike) => void;
  release: () => void;
}

function defaultCreateFallbackCanvas(
  width: number,
  height: number,
): OffscreenFallbackCanvas | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false }) ?? canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }

  return {
    width: canvas.width,
    height: canvas.height,
    captureStream: (fps) => canvas.captureStream(fps) as unknown as MediaStreamLike,
    drawFrom: (source) => {
      ctx.drawImage(source as unknown as CanvasImageSource, 0, 0, canvas.width, canvas.height);
    },
    release: () => {
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

export class RecordingController {
  private readonly webCodecsRecorder: WebCodecsMp4Recorder;
  private readonly mediaRecorder: LocalMediaRecorder;
  private readonly createFallbackCanvas: (
    width: number,
    height: number,
  ) => OffscreenFallbackCanvas | null;

  private activeBackend: RecordingBackend | null = null;
  private activeMode: RecordingMode | null = null;
  private starting = false;

  private keepAliveStop: (() => void) | null = null;
  private fallbackCanvas: OffscreenFallbackCanvas | null = null;
  private fallbackSourceCanvas: RecorderVideoCanvasLike | null = null;
  private lastFallbackDrawMs = Number.NEGATIVE_INFINITY;

  constructor(options: RecordingControllerOptions = {}) {
    this.webCodecsRecorder = options.webCodecsRecorder ?? new WebCodecsMp4Recorder();
    this.mediaRecorder = options.mediaRecorder ?? new LocalMediaRecorder();
    this.createFallbackCanvas = options.createFallbackCanvas ?? defaultCreateFallbackCanvas;
  }

  isSupported(): boolean {
    return this.webCodecsRecorder.isSupported() || this.mediaRecorder.isSupported();
  }

  isRecording(): boolean {
    return this.webCodecsRecorder.isRecording() || this.mediaRecorder.isRecording();
  }

  getActiveBackend(): RecordingBackend | null {
    return this.activeBackend;
  }

  async start(options: RecordingControllerStartOptions): Promise<void> {
    if (this.starting || this.isRecording()) {
      throw new Error('Uma gravação já está em andamento.');
    }

    this.starting = true;
    try {
      if (this.webCodecsRecorder.isSupported() && options.connectAudioTap) {
        try {
          await this.webCodecsRecorder.start({
            mode: options.mode,
            canvas: options.mode === 'video' ? options.canvas : null,
            connectAudioTap: options.connectAudioTap,
          });
          this.activeBackend = 'webcodecs';
          this.activeMode = options.mode;
          return;
        } catch {
          this.webCodecsRecorder.dispose();
        }
      }

      this.startFallbackMediaRecorder(options);
    } finally {
      this.starting = false;
    }
  }

  captureVideoFrame(nowMs: number): void {
    if (this.activeBackend === 'webcodecs') {
      this.webCodecsRecorder.captureVideoFrame(nowMs);
      return;
    }

    if (
      this.activeBackend === 'mediarecorder' &&
      this.activeMode === 'video' &&
      this.fallbackCanvas &&
      this.fallbackSourceCanvas
    ) {
      const minIntervalMs = 1000 / DEFAULT_VIDEO_CAPTURE_FPS - 2;
      if (nowMs - this.lastFallbackDrawMs >= minIntervalMs) {
        this.fallbackCanvas.drawFrom(this.fallbackSourceCanvas);
        this.lastFallbackDrawMs = nowMs;
      }
    }
  }

  async stop(): Promise<RecordingResult> {
    if (this.activeBackend === 'webcodecs' || this.webCodecsRecorder.isRecording()) {
      try {
        return await this.webCodecsRecorder.stop();
      } finally {
        this.activeBackend = null;
        this.activeMode = null;
      }
    }

    if (this.activeBackend === 'mediarecorder' || this.mediaRecorder.isRecording()) {
      try {
        return await this.mediaRecorder.stop();
      } finally {
        this.cleanupFallback();
        this.activeBackend = null;
        this.activeMode = null;
      }
    }

    throw new Error('Nenhuma gravação ativa para finalizar.');
  }

  dispose(): void {
    this.starting = false;
    this.webCodecsRecorder.dispose();
    this.mediaRecorder.dispose();
    this.cleanupFallback();
    this.activeBackend = null;
    this.activeMode = null;
  }

  private startFallbackMediaRecorder(options: RecordingControllerStartOptions): void {
    if (options.audioStream && options.startStreamKeepAlive) {
      this.keepAliveStop = options.startStreamKeepAlive();
    }

    let captureSource: RecordingCanvasSource | null = null;
    if (options.mode === 'video') {
      if (!options.canvas) {
        this.cleanupFallback();
        throw new Error('Canvas indisponível para gravação de vídeo.');
      }
      const srcW =
        options.canvas.width > 0 ? options.canvas.width : (options.canvas.clientWidth ?? 1280);
      const srcH =
        options.canvas.height > 0 ? options.canvas.height : (options.canvas.clientHeight ?? 720);
      const dims = computeRecordingDimensions(
        srcW,
        srcH,
        DEFAULT_MAX_RECORDING_WIDTH,
        DEFAULT_MAX_RECORDING_HEIGHT,
      );
      const fallbackCanvas = this.createFallbackCanvas(dims.width, dims.height);
      if (fallbackCanvas) {
        fallbackCanvas.drawFrom(options.canvas);
        this.fallbackCanvas = fallbackCanvas;
        this.fallbackSourceCanvas = options.canvas;
        this.lastFallbackDrawMs = typeof performance !== 'undefined' ? performance.now() : 0;
        captureSource = fallbackCanvas;
      } else {
        captureSource = options.canvas;
      }
    }

    try {
      this.mediaRecorder.start({
        mode: options.mode,
        canvas: captureSource,
        audioStream: options.audioStream,
        videoFps: DEFAULT_VIDEO_CAPTURE_FPS,
      });
      this.activeBackend = 'mediarecorder';
      this.activeMode = options.mode;
    } catch (error) {
      this.cleanupFallback();
      throw error;
    }
  }

  private cleanupFallback(): void {
    if (this.keepAliveStop) {
      try {
        this.keepAliveStop();
      } catch {
        // Ignore keep-alive stop errors during teardown
      }
      this.keepAliveStop = null;
    }
    if (this.fallbackCanvas) {
      this.fallbackCanvas.release();
      this.fallbackCanvas = null;
    }
    this.fallbackSourceCanvas = null;
    this.lastFallbackDrawMs = Number.NEGATIVE_INFINITY;
  }
}
