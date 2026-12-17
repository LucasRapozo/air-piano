import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { RecordingMode } from './mediaRecorder';
import {
  DEFAULT_MAX_RECORDING_HEIGHT,
  DEFAULT_MAX_RECORDING_WIDTH,
  DEFAULT_WEBCODECS_AUDIO_BITRATE,
  DEFAULT_WEBCODECS_VIDEO_BITRATE,
  DEFAULT_WEBCODECS_VIDEO_FPS,
  computeRecordingDimensions,
  getH264CodecCandidates,
  shouldDropVideoFrame,
  shouldInsertKeyFrame,
} from './webCodecsUtils';

export interface VideoFrameLike {
  close: () => void;
}

export interface AudioDataLike {
  close: () => void;
}

export interface AudioDataInitLike {
  format: 'f32-planar';
  sampleRate: number;
  numberOfFrames: number;
  numberOfChannels: number;
  timestamp: number;
  data: BufferSource;
}

export type AudioDataConstructorLike = new (init: AudioDataInitLike) => AudioDataLike;

export interface VideoEncoderLike {
  readonly state: CodecState;
  readonly encodeQueueSize: number;
  configure: (config: VideoEncoderConfig) => void;
  encode: (frame: VideoFrameLike, options?: VideoEncoderEncodeOptions) => void;
  flush: () => Promise<void>;
  close: () => void;
}

export interface VideoEncoderConstructorLike {
  new (init: {
    output: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => void;
    error: (error: DOMException | Error) => void;
  }): VideoEncoderLike;
  isConfigSupported: (config: VideoEncoderConfig) => Promise<VideoEncoderSupport>;
}

export interface AudioEncoderLike {
  readonly state: CodecState;
  readonly encodeQueueSize: number;
  configure: (config: AudioEncoderConfig) => void;
  encode: (data: AudioDataLike) => void;
  flush: () => Promise<void>;
  close: () => void;
}

export interface AudioEncoderConstructorLike {
  new (init: {
    output: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void;
    error: (error: DOMException | Error) => void;
  }): AudioEncoderLike;
  isConfigSupported: (config: AudioEncoderConfig) => Promise<AudioEncoderSupport>;
}

export interface Mp4MuxerHandle {
  addVideoChunk: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => void;
  addAudioChunk: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void;
  finalize: () => ArrayBuffer;
}

export interface Mp4MuxerConfig {
  video?: {
    codec: 'avc';
    width: number;
    height: number;
    frameRate: number;
  };
  audio: {
    codec: 'aac';
    numberOfChannels: number;
    sampleRate: number;
  };
}

export interface Mp4WorkerInitMessage {
  type: 'init';
  mode: RecordingMode;
  width?: number;
  height?: number;
  framerate?: number;
  videoBitrate?: number;
  audioBitrate?: number;
  sampleRate: number;
  numberOfChannels: number;
}

export interface Mp4WorkerVideoFrameMessage {
  type: 'video-frame';
  frame: VideoFrameLike;
  timestampUs: number;
}

export interface Mp4WorkerAudioPcmMessage {
  type: 'audio-pcm';
  planar: Float32Array;
  numberOfFrames: number;
  sampleRate: number;
}

export interface Mp4WorkerFinalizeMessage {
  type: 'finalize';
}

export interface Mp4WorkerAbortMessage {
  type: 'abort';
}

export type Mp4WorkerRequest =
  | Mp4WorkerInitMessage
  | Mp4WorkerVideoFrameMessage
  | Mp4WorkerAudioPcmMessage
  | Mp4WorkerFinalizeMessage
  | Mp4WorkerAbortMessage;

export interface Mp4WorkerReadyResponse {
  type: 'ready';
  mimeType: 'video/mp4' | 'audio/mp4';
  videoCodec: string | null;
  audioCodec: string;
}

export interface Mp4WorkerFinalizedResponse {
  type: 'finalized';
  buffer: ArrayBuffer;
  mimeType: 'video/mp4' | 'audio/mp4';
}

export interface Mp4WorkerErrorResponse {
  type: 'error';
  message: string;
}

export type Mp4WorkerResponse =
  Mp4WorkerReadyResponse | Mp4WorkerFinalizedResponse | Mp4WorkerErrorResponse;

export interface Mp4EncoderSessionOptions {
  postMessage: (message: Mp4WorkerResponse, transfer?: Transferable[]) => void;
  videoEncoderCtor?: VideoEncoderConstructorLike | null;
  audioEncoderCtor?: AudioEncoderConstructorLike | null;
  audioDataCtor?: AudioDataConstructorLike | null;
  createMuxer?: (config: Mp4MuxerConfig) => Mp4MuxerHandle;
}

function defaultCreateMuxer(config: Mp4MuxerConfig): Mp4MuxerHandle {
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    ...(config.video ? { video: config.video } : {}),
    audio: config.audio,
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  return {
    addVideoChunk: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    addAudioChunk: (chunk, meta) => {
      muxer.addAudioChunk(chunk, meta);
    },
    finalize: () => {
      muxer.finalize();
      return target.buffer;
    },
  };
}

function safeClose(closable: { close: () => void; state?: string } | null): void {
  if (!closable) {
    return;
  }
  if (closable.state === 'closed') {
    return;
  }
  try {
    closable.close();
  } catch {
    // Ignore close errors on already-torn-down codecs
  }
}

export class Mp4EncoderSession {
  private readonly postMessage: (message: Mp4WorkerResponse, transfer?: Transferable[]) => void;
  private readonly customVideoEncoderCtor: VideoEncoderConstructorLike | null | undefined;
  private readonly customAudioEncoderCtor: AudioEncoderConstructorLike | null | undefined;
  private readonly customAudioDataCtor: AudioDataConstructorLike | null | undefined;
  private readonly createMuxer: (config: Mp4MuxerConfig) => Mp4MuxerHandle;

  private initialized = false;
  private initializingPromise: Promise<void> | null = null;
  private activeMode: RecordingMode = 'video';
  private sampleRate = 48_000;
  private numberOfChannels = 2;
  private videoFrameIndex = 0;
  private lastKeyFrameUs = 0;
  private audioSampleCursor = 0;

  private muxer: Mp4MuxerHandle | null = null;
  private videoEncoder: VideoEncoderLike | null = null;
  private audioEncoder: AudioEncoderLike | null = null;
  private fatalErrorMessage: string | null = null;

  constructor(options: Mp4EncoderSessionOptions) {
    this.postMessage = options.postMessage;
    this.customVideoEncoderCtor = options.videoEncoderCtor;
    this.customAudioEncoderCtor = options.audioEncoderCtor;
    this.customAudioDataCtor = options.audioDataCtor;
    this.createMuxer = options.createMuxer ?? defaultCreateMuxer;
  }

  async handleMessage(message: Mp4WorkerRequest): Promise<void> {
    switch (message.type) {
      case 'init': {
        this.initializingPromise = this.handleInit(message);
        try {
          await this.initializingPromise;
        } finally {
          this.initializingPromise = null;
        }
        return;
      }
      case 'video-frame': {
        this.handleVideoFrame(message);
        return;
      }
      case 'audio-pcm': {
        this.handleAudioPcm(message);
        return;
      }
      case 'finalize': {
        if (this.initializingPromise) {
          await this.initializingPromise;
        }
        await this.handleFinalize();
        return;
      }
      case 'abort': {
        this.cleanupSession();
      }
    }
  }

  private async handleInit(msg: Mp4WorkerInitMessage): Promise<void> {
    this.cleanupSession();
    this.fatalErrorMessage = null;

    const sampleRate =
      Number.isFinite(msg.sampleRate) && msg.sampleRate > 0 ? Math.round(msg.sampleRate) : 48_000;
    const numberOfChannels = msg.numberOfChannels === 1 ? 1 : 2;
    const framerate =
      msg.framerate && Number.isFinite(msg.framerate) && msg.framerate > 0
        ? msg.framerate
        : DEFAULT_WEBCODECS_VIDEO_FPS;
    const videoBitrate = msg.videoBitrate ?? DEFAULT_WEBCODECS_VIDEO_BITRATE;
    const audioBitrate = msg.audioBitrate ?? DEFAULT_WEBCODECS_AUDIO_BITRATE;

    try {
      const AudioEncoderCtor = this.resolveAudioEncoderCtor();
      const AudioDataCtor = this.resolveAudioDataCtor();
      if (!AudioEncoderCtor || !AudioDataCtor) {
        throw new Error('AudioEncoder WebCodecs indisponível no worker.');
      }

      const audioConfig: AudioEncoderConfig = {
        codec: 'mp4a.40.2',
        sampleRate,
        numberOfChannels,
        bitrate: audioBitrate,
      };
      const audioSupport = await AudioEncoderCtor.isConfigSupported(audioConfig);
      if (!audioSupport.supported) {
        throw new Error('Codec de áudio AAC (mp4a.40.2) não suportado pelo navegador.');
      }

      let resolvedVideoCodec: string | null = null;
      let resolvedVideoConfig: VideoEncoderConfig | null = null;
      let videoDims: { width: number; height: number } | null = null;
      let VideoEncoderCtor: VideoEncoderConstructorLike | null = null;

      if (msg.mode === 'video') {
        VideoEncoderCtor = this.resolveVideoEncoderCtor();
        if (!VideoEncoderCtor) {
          throw new Error('VideoEncoder WebCodecs indisponível no worker.');
        }

        videoDims = computeRecordingDimensions(
          msg.width ?? DEFAULT_MAX_RECORDING_WIDTH,
          msg.height ?? DEFAULT_MAX_RECORDING_HEIGHT,
        );

        const codecs = getH264CodecCandidates(videoDims.width, videoDims.height);
        const hwPrefs: readonly HardwareAcceleration[] = ['prefer-hardware', 'no-preference'];

        outer: for (const hardwareAcceleration of hwPrefs) {
          for (const codec of codecs) {
            const candidate: VideoEncoderConfig = {
              codec,
              width: videoDims.width,
              height: videoDims.height,
              bitrate: videoBitrate,
              framerate,
              hardwareAcceleration,
              avc: { format: 'avc' },
            };
            try {
              const support = await VideoEncoderCtor.isConfigSupported(candidate);
              if (support.supported) {
                resolvedVideoCodec = codec;
                resolvedVideoConfig = support.config ?? candidate;
                break outer;
              }
            } catch {
              // Continue testing fallback H.264 profiles/preferences
            }
          }
        }

        if (!resolvedVideoCodec || !resolvedVideoConfig) {
          throw new Error('Codec H.264 WebCodecs não suportado pelo navegador.');
        }
      }

      const muxer = this.createMuxer({
        ...(videoDims ? { video: { codec: 'avc', ...videoDims, frameRate: framerate } } : {}),
        audio: { codec: 'aac', numberOfChannels, sampleRate },
      });

      const audioEncoder = new AudioEncoderCtor({
        output: (chunk, meta) => {
          muxer.addAudioChunk(chunk, meta);
        },
        error: (err) => {
          this.handleEncoderError(err);
        },
      });
      audioEncoder.configure(audioSupport.config ?? audioConfig);

      let videoEncoder: VideoEncoderLike | null = null;
      if (msg.mode === 'video' && VideoEncoderCtor && resolvedVideoConfig) {
        videoEncoder = new VideoEncoderCtor({
          output: (chunk, meta) => {
            muxer.addVideoChunk(chunk, meta);
          },
          error: (err) => {
            this.handleEncoderError(err);
          },
        });
        videoEncoder.configure(resolvedVideoConfig);
      }

      this.muxer = muxer;
      this.videoEncoder = videoEncoder;
      this.audioEncoder = audioEncoder;
      this.activeMode = msg.mode;
      this.sampleRate = sampleRate;
      this.numberOfChannels = numberOfChannels;
      this.videoFrameIndex = 0;
      this.lastKeyFrameUs = 0;
      this.audioSampleCursor = 0;
      this.initialized = true;

      this.postMessage({
        type: 'ready',
        mimeType: msg.mode === 'audio' ? 'audio/mp4' : 'video/mp4',
        videoCodec: resolvedVideoCodec,
        audioCodec: 'mp4a.40.2',
      });
    } catch (error) {
      this.cleanupSession();
      this.postMessage({
        type: 'error',
        message:
          error instanceof Error ? error.message : 'Falha ao inicializar codificação WebCodecs.',
      });
    }
  }

  private handleVideoFrame(msg: Mp4WorkerVideoFrameMessage): void {
    try {
      if (
        !this.initialized ||
        this.fatalErrorMessage !== null ||
        !this.videoEncoder ||
        this.videoEncoder.state !== 'configured'
      ) {
        return;
      }

      if (shouldDropVideoFrame(this.videoEncoder.encodeQueueSize)) {
        return;
      }

      const keyFrame = shouldInsertKeyFrame(
        this.videoFrameIndex,
        msg.timestampUs,
        this.lastKeyFrameUs,
      );
      if (keyFrame) {
        this.lastKeyFrameUs = msg.timestampUs;
      }
      this.videoFrameIndex += 1;

      this.videoEncoder.encode(msg.frame, { keyFrame });
    } catch (error) {
      this.handleEncoderError(error);
    } finally {
      safeClose(msg.frame);
    }
  }

  private handleAudioPcm(msg: Mp4WorkerAudioPcmMessage): void {
    if (
      !this.initialized ||
      this.fatalErrorMessage !== null ||
      !this.audioEncoder ||
      this.audioEncoder.state !== 'configured' ||
      msg.numberOfFrames <= 0
    ) {
      return;
    }

    const AudioDataCtor = this.resolveAudioDataCtor();
    if (!AudioDataCtor) {
      return;
    }

    const effectiveSampleRate =
      Number.isFinite(msg.sampleRate) && msg.sampleRate > 0 ? msg.sampleRate : this.sampleRate;
    const timestamp = Math.round((this.audioSampleCursor / effectiveSampleRate) * 1_000_000);
    this.audioSampleCursor += msg.numberOfFrames;

    let audioData: AudioDataLike | null = null;
    try {
      audioData = new AudioDataCtor({
        format: 'f32-planar',
        sampleRate: effectiveSampleRate,
        numberOfFrames: msg.numberOfFrames,
        numberOfChannels: this.numberOfChannels,
        timestamp,
        data: msg.planar as unknown as BufferSource,
      });
      this.audioEncoder.encode(audioData);
    } catch (error) {
      this.handleEncoderError(error);
    } finally {
      safeClose(audioData);
    }
  }

  private async handleFinalize(): Promise<void> {
    if (this.fatalErrorMessage !== null) {
      const msg = this.fatalErrorMessage;
      this.cleanupSession();
      this.postMessage({ type: 'error', message: msg });
      return;
    }

    if (!this.initialized || !this.muxer || !this.audioEncoder) {
      this.cleanupSession();
      this.postMessage({ type: 'error', message: 'Sessão MP4 não inicializada para finalizar.' });
      return;
    }

    try {
      if (this.videoEncoder && this.videoEncoder.state === 'configured') {
        await this.videoEncoder.flush();
      }
      if (this.audioEncoder.state === 'configured') {
        await this.audioEncoder.flush();
      }

      if (this.fatalErrorMessage !== null) {
        throw new Error(this.fatalErrorMessage);
      }

      safeClose(this.videoEncoder);
      safeClose(this.audioEncoder);
      this.videoEncoder = null;
      this.audioEncoder = null;

      const buffer = this.muxer.finalize();
      const mimeType: 'video/mp4' | 'audio/mp4' =
        this.activeMode === 'audio' ? 'audio/mp4' : 'video/mp4';

      this.cleanupSession();
      this.postMessage({ type: 'finalized', buffer, mimeType }, [buffer]);
    } catch (error) {
      this.cleanupSession();
      this.postMessage({
        type: 'error',
        message: error instanceof Error ? error.message : 'Falha ao finalizar arquivo MP4.',
      });
    }
  }

  private handleEncoderError(error: unknown): void {
    const message = error instanceof Error ? error.message : 'Erro interno no codificador MP4.';
    this.fatalErrorMessage = message;
  }

  private cleanupSession(): void {
    this.initialized = false;
    safeClose(this.videoEncoder);
    safeClose(this.audioEncoder);
    this.videoEncoder = null;
    this.audioEncoder = null;
    this.muxer = null;
    this.videoFrameIndex = 0;
    this.lastKeyFrameUs = 0;
    this.audioSampleCursor = 0;
  }

  private resolveVideoEncoderCtor(): VideoEncoderConstructorLike | null {
    if (this.customVideoEncoderCtor !== undefined) {
      return this.customVideoEncoderCtor;
    }
    return typeof globalThis.VideoEncoder === 'function'
      ? (globalThis.VideoEncoder as unknown as VideoEncoderConstructorLike)
      : null;
  }

  private resolveAudioEncoderCtor(): AudioEncoderConstructorLike | null {
    if (this.customAudioEncoderCtor !== undefined) {
      return this.customAudioEncoderCtor;
    }
    return typeof globalThis.AudioEncoder === 'function'
      ? (globalThis.AudioEncoder as unknown as AudioEncoderConstructorLike)
      : null;
  }

  private resolveAudioDataCtor(): AudioDataConstructorLike | null {
    if (this.customAudioDataCtor !== undefined) {
      return this.customAudioDataCtor;
    }
    return typeof globalThis.AudioData === 'function'
      ? (globalThis.AudioData as unknown as AudioDataConstructorLike)
      : null;
  }
}
