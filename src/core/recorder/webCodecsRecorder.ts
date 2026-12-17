import type { PcmCaptureHandle, PcmChunkPayload } from '@/core/audio';
import type { RecordingMode, RecordingResult } from './mediaRecorder';
import type { Mp4WorkerRequest, Mp4WorkerResponse } from './mp4EncoderSession';
import {
  DEFAULT_MAX_RECORDING_HEIGHT,
  DEFAULT_MAX_RECORDING_WIDTH,
  DEFAULT_WEBCODECS_AUDIO_BITRATE,
  DEFAULT_WEBCODECS_VIDEO_BITRATE,
  DEFAULT_WEBCODECS_VIDEO_FPS,
  type WebCodecsSupportEnv,
  computeRecordingDimensions,
  formatRecordingFilename,
  isWebCodecsRecordingSupported,
} from './webCodecsUtils';

export interface RecorderWorkerLike {
  onmessage: ((event: { data: Mp4WorkerResponse }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  postMessage: (message: Mp4WorkerRequest, transfer?: Transferable[]) => void;
  terminate: () => void;
}

export interface VideoFrameSourceLike {
  width: number;
  height: number;
}

export interface RecorderVideoCanvasLike extends VideoFrameSourceLike {
  clientWidth?: number;
  clientHeight?: number;
}

export interface OffscreenCaptureCanvas extends VideoFrameSourceLike {
  getContext2d: () => {
    drawImage: (image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number) => void;
  } | null;
  asFrameSource: () => CanvasImageSource | VideoFrameSourceLike;
  release: () => void;
}

export interface CreatedVideoFrameLike {
  close: () => void;
}

export type VideoFrameConstructorLike = new (
  source: CanvasImageSource | VideoFrameSourceLike,
  init: { timestamp: number; duration?: number },
) => CreatedVideoFrameLike;

export interface WebCodecsStartOptions {
  mode: RecordingMode;
  canvas?: RecorderVideoCanvasLike | null;
  connectAudioTap: (onChunk: (chunk: PcmChunkPayload) => void) => Promise<PcmCaptureHandle | null>;
  videoFps?: number;
  videoBitrate?: number;
  audioBitrate?: number;
  maxWidth?: number;
  maxHeight?: number;
}

export interface WebCodecsRecorderOptions {
  createWorker?: () => RecorderWorkerLike;
  videoFrameCtor?: VideoFrameConstructorLike | null;
  supportEnv?: WebCodecsSupportEnv;
  now?: () => number;
  createDate?: () => Date;
  createCaptureCanvas?: (width: number, height: number) => OffscreenCaptureCanvas | null;
}

function defaultCreateWorker(): RecorderWorkerLike {
  return new Worker(new URL('./mp4Encoder.worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as RecorderWorkerLike;
}

function defaultCreateCaptureCanvas(width: number, height: number): OffscreenCaptureCanvas | null {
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
    get width() {
      return canvas.width;
    },
    get height() {
      return canvas.height;
    },
    getContext2d: () => ctx,
    asFrameSource: () => canvas,
    release: () => {
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

export class WebCodecsMp4Recorder {
  private readonly createWorker: () => RecorderWorkerLike;
  private readonly customVideoFrameCtor: VideoFrameConstructorLike | null | undefined;
  private readonly supportEnv: WebCodecsSupportEnv | undefined;
  private readonly now: () => number;
  private readonly createDate: () => Date;
  private readonly createCaptureCanvas: (
    width: number,
    height: number,
  ) => OffscreenCaptureCanvas | null;

  private worker: RecorderWorkerLike | null = null;
  private audioTap: PcmCaptureHandle | null = null;
  private captureCanvas: OffscreenCaptureCanvas | null = null;
  private sourceCanvas: RecorderVideoCanvasLike | null = null;

  private active = false;
  private acceptingMedia = false;
  private activeMode: RecordingMode = 'video';
  private videoFps = DEFAULT_WEBCODECS_VIDEO_FPS;
  private startedAtMs = 0;
  private videoRafOriginMs: number | null = null;
  private lastCapturedElapsedMs = Number.NEGATIVE_INFINITY;
  private lastTimestampUs = -1;
  private workerErrorMessage: string | null = null;

  private pendingStopPromise: Promise<RecordingResult> | null = null;
  private pendingReadyReject: ((reason?: unknown) => void) | null = null;
  private pendingFinalizeResolve:
    ((payload: { buffer: ArrayBuffer; mimeType: string }) => void) | null = null;
  private pendingFinalizeReject: ((reason?: unknown) => void) | null = null;

  constructor(options: WebCodecsRecorderOptions = {}) {
    this.createWorker = options.createWorker ?? defaultCreateWorker;
    this.customVideoFrameCtor = options.videoFrameCtor;
    this.supportEnv = options.supportEnv;
    this.now = options.now ?? (() => Date.now());
    this.createDate = options.createDate ?? (() => new Date());
    this.createCaptureCanvas = options.createCaptureCanvas ?? defaultCreateCaptureCanvas;
  }

  isSupported(): boolean {
    if (this.supportEnv) {
      return isWebCodecsRecordingSupported(this.supportEnv);
    }
    if (this.customVideoFrameCtor !== undefined) {
      return this.customVideoFrameCtor !== null;
    }
    return isWebCodecsRecordingSupported();
  }

  isRecording(): boolean {
    return this.active;
  }

  async start(options: WebCodecsStartOptions): Promise<void> {
    if (this.active) {
      throw new Error('Uma gravação já está em andamento.');
    }

    if (!this.isSupported()) {
      throw new Error('WebCodecs MP4 não é suportado neste navegador.');
    }

    const VideoFrameCtor = this.resolveVideoFrameCtor();
    if (!VideoFrameCtor) {
      throw new Error('VideoFrame WebCodecs indisponível neste navegador.');
    }

    if (options.mode === 'video' && !options.canvas) {
      throw new Error('Canvas indisponível para gravação de vídeo.');
    }

    const videoFps = options.videoFps ?? DEFAULT_WEBCODECS_VIDEO_FPS;
    const videoBitrate = options.videoBitrate ?? DEFAULT_WEBCODECS_VIDEO_BITRATE;
    const audioBitrate = options.audioBitrate ?? DEFAULT_WEBCODECS_AUDIO_BITRATE;

    let dimensions = { width: DEFAULT_MAX_RECORDING_WIDTH, height: DEFAULT_MAX_RECORDING_HEIGHT };
    if (options.mode === 'video' && options.canvas) {
      const srcW =
        options.canvas.width > 0 ? options.canvas.width : (options.canvas.clientWidth ?? 1280);
      const srcH =
        options.canvas.height > 0 ? options.canvas.height : (options.canvas.clientHeight ?? 720);
      dimensions = computeRecordingDimensions(
        srcW,
        srcH,
        options.maxWidth ?? DEFAULT_MAX_RECORDING_WIDTH,
        options.maxHeight ?? DEFAULT_MAX_RECORDING_HEIGHT,
      );
      this.captureCanvas = this.createCaptureCanvas(dimensions.width, dimensions.height);
      this.sourceCanvas = options.canvas;
    }

    this.active = true;
    this.acceptingMedia = false;
    this.activeMode = options.mode;
    this.videoFps = videoFps;
    this.workerErrorMessage = null;
    this.videoRafOriginMs = null;
    this.lastCapturedElapsedMs = Number.NEGATIVE_INFINITY;
    this.lastTimestampUs = -1;

    try {
      const worker = this.createWorker();
      this.worker = worker;

      const audioTap = await options.connectAudioTap((chunk) => {
        if (!this.active || !this.acceptingMedia || !this.worker) {
          return;
        }
        try {
          this.worker.postMessage(
            {
              type: 'audio-pcm',
              planar: chunk.planar,
              numberOfFrames: chunk.numberOfFrames,
              sampleRate: chunk.sampleRate,
            },
            [chunk.planar.buffer],
          );
        } catch {
          // Ignore post errors if worker terminated during teardown
        }
      });

      if (!audioTap) {
        throw new Error('Captura de áudio PCM via AudioWorklet indisponível.');
      }
      this.audioTap = audioTap;

      await new Promise<void>((resolve, reject) => {
        this.pendingReadyReject = reject;

        worker.onmessage = (event) => {
          const response = event.data;
          if (!response) {
            return;
          }
          if (response.type === 'ready') {
            this.pendingReadyReject = null;
            resolve();
            return;
          }
          if (response.type === 'finalized') {
            const finResolve = this.pendingFinalizeResolve;
            this.pendingFinalizeResolve = null;
            this.pendingFinalizeReject = null;
            finResolve?.({ buffer: response.buffer, mimeType: response.mimeType });
            return;
          }
          if (response.type === 'error') {
            this.workerErrorMessage = response.message;
            if (this.pendingReadyReject) {
              const readyRej = this.pendingReadyReject;
              this.pendingReadyReject = null;
              readyRej(new Error(response.message));
              return;
            }
            if (this.pendingFinalizeReject) {
              const finRej = this.pendingFinalizeReject;
              this.pendingFinalizeResolve = null;
              this.pendingFinalizeReject = null;
              finRej(new Error(response.message));
            }
          }
        };

        worker.onerror = () => {
          const err = new Error('Erro inesperado no worker de codificação MP4.');
          this.workerErrorMessage = err.message;
          if (this.pendingReadyReject) {
            const readyRej = this.pendingReadyReject;
            this.pendingReadyReject = null;
            readyRej(err);
            return;
          }
          if (this.pendingFinalizeReject) {
            const finRej = this.pendingFinalizeReject;
            this.pendingFinalizeResolve = null;
            this.pendingFinalizeReject = null;
            finRej(err);
          }
        };

        worker.postMessage({
          type: 'init',
          mode: options.mode,
          ...(options.mode === 'video' ? dimensions : {}),
          framerate: videoFps,
          videoBitrate,
          audioBitrate,
          sampleRate: audioTap.sampleRate,
          numberOfChannels: audioTap.numberOfChannels,
        });
      });

      this.startedAtMs = this.now();
      this.acceptingMedia = true;

      if (options.mode === 'video') {
        this.encodeFrame(0);
      }
    } catch (error) {
      this.cleanupResources();
      throw error;
    }
  }

  captureVideoFrame(nowMs: number): void {
    if (!this.active || !this.acceptingMedia || this.activeMode !== 'video' || !this.worker) {
      return;
    }

    if (this.videoRafOriginMs === null) {
      const wallElapsedMs = Math.max(0, this.now() - this.startedAtMs);
      this.videoRafOriginMs = nowMs - wallElapsedMs;
    }

    const elapsedMs = Math.max(0, nowMs - this.videoRafOriginMs);
    const minIntervalMs = 1000 / this.videoFps - 2;
    if (elapsedMs - this.lastCapturedElapsedMs < minIntervalMs) {
      return;
    }

    this.encodeFrame(elapsedMs);
  }

  stop(): Promise<RecordingResult> {
    if (this.pendingStopPromise) {
      return this.pendingStopPromise;
    }

    if (!this.active || !this.worker) {
      return Promise.reject(new Error('Nenhuma gravação ativa para finalizar.'));
    }

    const worker = this.worker;
    this.acceptingMedia = false;

    if (this.audioTap) {
      try {
        this.audioTap.disconnect();
      } catch {
        // Ignore disconnect errors during stop
      }
      this.audioTap = null;
    }

    if (this.workerErrorMessage !== null) {
      const message = this.workerErrorMessage;
      this.cleanupResources();
      return Promise.reject(new Error(message));
    }

    this.pendingStopPromise = (async () => {
      try {
        const { buffer, mimeType } = await new Promise<{ buffer: ArrayBuffer; mimeType: string }>(
          (resolve, reject) => {
            this.pendingFinalizeResolve = resolve;
            this.pendingFinalizeReject = reject;
            try {
              worker.postMessage({ type: 'finalize' });
            } catch (error) {
              this.pendingFinalizeResolve = null;
              this.pendingFinalizeReject = null;
              reject(
                error instanceof Error ? error : new Error('Falha ao finalizar o worker MP4.'),
              );
            }
          },
        );

        const durationMs = Math.max(0, Math.round(this.now() - this.startedAtMs));
        const blob = new Blob([buffer], { type: mimeType });
        const filename = formatRecordingFilename('mp4', this.createDate());
        return { blob, mimeType, filename, durationMs };
      } finally {
        this.cleanupResources();
      }
    })();

    return this.pendingStopPromise;
  }

  dispose(): void {
    if (this.worker) {
      try {
        this.worker.postMessage({ type: 'abort' });
      } catch {
        // Ignore abort post errors during disposal
      }
    }

    if (this.pendingReadyReject) {
      this.pendingReadyReject(new Error('Gravação cancelada ao encerrar o gravador.'));
      this.pendingReadyReject = null;
    }
    if (this.pendingFinalizeReject) {
      this.pendingFinalizeReject(new Error('Gravação cancelada ao encerrar o gravador.'));
      this.pendingFinalizeResolve = null;
      this.pendingFinalizeReject = null;
    }

    this.cleanupResources();
  }

  private encodeFrame(elapsedMs: number): void {
    if (!this.worker || !this.sourceCanvas) {
      return;
    }
    const VideoFrameCtor = this.resolveVideoFrameCtor();
    if (!VideoFrameCtor) {
      return;
    }

    const frameSource = this.prepareFrameSource();
    if (!frameSource) {
      return;
    }

    const rawTimestampUs = Math.max(0, Math.round(elapsedMs * 1000));
    const timestampUs =
      this.lastTimestampUs < 0 ? 0 : Math.max(rawTimestampUs, this.lastTimestampUs + 1);
    const frameDurationUs = Math.round(1_000_000 / this.videoFps);

    this.lastCapturedElapsedMs = elapsedMs;
    this.lastTimestampUs = timestampUs;

    let frame: CreatedVideoFrameLike | null = null;
    try {
      frame = new VideoFrameCtor(frameSource, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });
      this.worker.postMessage(
        {
          type: 'video-frame',
          frame,
          timestampUs,
        },
        [frame as unknown as Transferable],
      );
      frame = null;
    } catch {
      if (frame) {
        try {
          frame.close();
        } catch {
          // Ignore close errors after failed transfer
        }
      }
    }
  }

  private prepareFrameSource(): CanvasImageSource | VideoFrameSourceLike | null {
    if (!this.sourceCanvas) {
      return null;
    }
    if (this.captureCanvas) {
      const ctx = this.captureCanvas.getContext2d();
      if (ctx) {
        ctx.drawImage(
          this.sourceCanvas as unknown as CanvasImageSource,
          0,
          0,
          this.captureCanvas.width,
          this.captureCanvas.height,
        );
        return this.captureCanvas.asFrameSource();
      }
    }
    return this.sourceCanvas as unknown as CanvasImageSource;
  }

  private cleanupResources(): void {
    this.active = false;
    this.acceptingMedia = false;
    this.pendingStopPromise = null;
    this.pendingReadyReject = null;
    this.pendingFinalizeResolve = null;
    this.pendingFinalizeReject = null;

    if (this.audioTap) {
      try {
        this.audioTap.disconnect();
      } catch {
        // Ignore already-disconnected audio tap
      }
      this.audioTap = null;
    }

    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      try {
        this.worker.terminate();
      } catch {
        // Ignore terminate errors
      }
      this.worker = null;
    }

    if (this.captureCanvas) {
      this.captureCanvas.release();
      this.captureCanvas = null;
    }

    this.sourceCanvas = null;
    this.videoRafOriginMs = null;
    this.lastCapturedElapsedMs = Number.NEGATIVE_INFINITY;
    this.lastTimestampUs = -1;
    this.workerErrorMessage = null;
  }

  private resolveVideoFrameCtor(): VideoFrameConstructorLike | null {
    if (this.customVideoFrameCtor !== undefined) {
      return this.customVideoFrameCtor;
    }
    return typeof globalThis.VideoFrame === 'function'
      ? (globalThis.VideoFrame as unknown as VideoFrameConstructorLike)
      : null;
  }
}
