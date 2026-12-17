export type RecordingMode = 'video' | 'audio';

export const DEFAULT_VIDEO_CAPTURE_FPS = 24;
export const DEFAULT_RECORDER_TIMESLICE_MS = 1000;
export const DEFAULT_VIDEO_BITS_PER_SECOND = 2_500_000;
export const DEFAULT_AUDIO_BITS_PER_SECOND = 128_000;
export const DEFAULT_MAX_RECORDING_WIDTH = 1280;
export const DEFAULT_MAX_RECORDING_HEIGHT = 720;

export const VIDEO_MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=h264,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
] as const;

export const AUDIO_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
] as const;

export interface RecordingDimensions {
  width: number;
  height: number;
}

function toEvenRecordingDimension(value: number): number {
  if (value >= 2) {
    return Math.floor((value + 1e-9) / 2) * 2;
  }
  return Math.max(1, Math.round(value));
}

export function computeRecordingDimensions(
  sourceWidth: number,
  sourceHeight: number,
  maxWidth: number = DEFAULT_MAX_RECORDING_WIDTH,
  maxHeight: number = DEFAULT_MAX_RECORDING_HEIGHT,
): RecordingDimensions {
  if (
    !Number.isFinite(sourceWidth) ||
    !Number.isFinite(sourceHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0
  ) {
    return { width: 0, height: 0 };
  }

  const safeMaxW =
    Number.isFinite(maxWidth) && maxWidth >= 2 ? maxWidth : DEFAULT_MAX_RECORDING_WIDTH;
  const safeMaxH =
    Number.isFinite(maxHeight) && maxHeight >= 2 ? maxHeight : DEFAULT_MAX_RECORDING_HEIGHT;

  const scale = Math.min(1, safeMaxW / sourceWidth, safeMaxH / sourceHeight);
  return {
    width: toEvenRecordingDimension(sourceWidth * scale),
    height: toEvenRecordingDimension(sourceHeight * scale),
  };
}

export interface MediaTrackLike {
  stop?: () => void;
  clone?: () => MediaTrackLike;
}

export interface MediaStreamLike {
  getTracks?: () => MediaTrackLike[];
  getVideoTracks?: () => MediaTrackLike[];
  getAudioTracks?: () => MediaTrackLike[];
}

export interface RecordingCanvasSource {
  captureStream: (frameRequestRate?: number) => MediaStreamLike;
}

export interface MediaRecorderDataEventLike {
  data: Blob;
}

export interface MediaRecorderLike {
  readonly state: RecordingState;
  readonly mimeType: string;
  ondataavailable: ((event: MediaRecorderDataEventLike) => void) | null;
  onstop: (() => void) | null;
  onerror: ((event: unknown) => void) | null;
  start: (timeslice?: number) => void;
  stop: () => void;
}

export interface MediaRecorderOptionsLike {
  mimeType?: string;
  videoBitsPerSecond?: number;
  audioBitsPerSecond?: number;
}

export interface MediaRecorderConstructorLike {
  new (stream: MediaStreamLike, options?: MediaRecorderOptionsLike): MediaRecorderLike;
  isTypeSupported?: (mimeType: string) => boolean;
}

export type MediaStreamConstructorLike = new (tracks?: MediaTrackLike[]) => MediaStreamLike;

export interface StartRecordingOptions {
  mode: RecordingMode;
  canvas?: RecordingCanvasSource | null;
  audioStream?: MediaStreamLike | null;
  videoFps?: number;
  videoBitsPerSecond?: number;
  audioBitsPerSecond?: number;
  timesliceMs?: number;
}

export interface RecordingResult {
  blob: Blob;
  mimeType: string;
  filename: string;
  durationMs: number;
}

export interface LocalMediaRecorderOptions {
  mediaRecorderCtor?: MediaRecorderConstructorLike | null;
  mediaStreamCtor?: MediaStreamConstructorLike | null;
  now?: () => number;
  createDate?: () => Date;
}

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

function getFileExtensionForMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('ogg')) {
    return 'ogg';
  }
  if (lower.includes('mp4')) {
    return 'mp4';
  }
  return 'webm';
}

export function selectSupportedMimeType(
  mode: RecordingMode,
  isTypeSupported?: (mimeType: string) => boolean,
): string | null {
  const candidates = mode === 'video' ? VIDEO_MIME_CANDIDATES : AUDIO_MIME_CANDIDATES;
  if (typeof isTypeSupported !== 'function') {
    return null;
  }

  for (const mime of candidates) {
    try {
      if (isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Continue trying remaining MIME candidates
    }
  }

  return null;
}

export function buildRecordingFilename(mimeType: string, date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = padTwo(date.getMonth() + 1);
  const day = padTwo(date.getDate());
  const hours = padTwo(date.getHours());
  const minutes = padTwo(date.getMinutes());
  const seconds = padTwo(date.getSeconds());
  const ext = getFileExtensionForMime(mimeType);
  return `air-piano-${year}${month}${day}-${hours}${minutes}${seconds}.${ext}`;
}

function resolveDefaultRecorderCtor(): MediaRecorderConstructorLike | null {
  if (typeof globalThis.MediaRecorder !== 'function') {
    return null;
  }
  return globalThis.MediaRecorder as unknown as MediaRecorderConstructorLike;
}

function resolveDefaultStreamCtor(): MediaStreamConstructorLike | null {
  if (typeof globalThis.MediaStream !== 'function') {
    return null;
  }
  return globalThis.MediaStream as unknown as MediaStreamConstructorLike;
}

function extractVideoTracks(stream: MediaStreamLike): MediaTrackLike[] {
  if (typeof stream.getVideoTracks === 'function') {
    return stream.getVideoTracks();
  }
  if (typeof stream.getTracks === 'function') {
    return stream.getTracks();
  }
  return [];
}

function extractAudioTracks(stream: MediaStreamLike | null | undefined): MediaTrackLike[] {
  if (!stream) {
    return [];
  }
  if (typeof stream.getAudioTracks === 'function') {
    return stream.getAudioTracks();
  }
  if (typeof stream.getTracks === 'function') {
    return stream.getTracks();
  }
  return [];
}

function stopTracks(tracks: readonly MediaTrackLike[]): void {
  for (const track of tracks) {
    try {
      track.stop?.();
    } catch {
      // Ignore already-ended tracks
    }
  }
}

export class LocalMediaRecorder {
  private readonly customRecorderCtor: MediaRecorderConstructorLike | null | undefined;
  private readonly customStreamCtor: MediaStreamConstructorLike | null | undefined;
  private readonly now: () => number;
  private readonly createDate: () => Date;

  private recorder: MediaRecorderLike | null = null;
  private chunks: Blob[] = [];
  private ownedTracks: MediaTrackLike[] = [];
  private activeMode: RecordingMode | null = null;
  private activeMimeType: string | null = null;
  private startedAtMs: number | null = null;
  private pendingStopPromise: Promise<RecordingResult> | null = null;
  private pendingStopReject: ((reason?: unknown) => void) | null = null;

  constructor(options: LocalMediaRecorderOptions = {}) {
    this.customRecorderCtor = options.mediaRecorderCtor;
    this.customStreamCtor = options.mediaStreamCtor;
    this.now = options.now ?? (() => Date.now());
    this.createDate = options.createDate ?? (() => new Date());
  }

  isSupported(): boolean {
    return this.getRecorderCtor() !== null && this.getStreamCtor() !== null;
  }

  isRecording(): boolean {
    return this.recorder !== null && this.recorder.state !== 'inactive';
  }

  getActiveMimeType(): string | null {
    return this.activeMimeType;
  }

  start(options: StartRecordingOptions): void {
    if (this.recorder !== null) {
      throw new Error('Uma gravação já está em andamento.');
    }

    const RecorderCtor = this.getRecorderCtor();
    const StreamCtor = this.getStreamCtor();
    if (!RecorderCtor || !StreamCtor) {
      throw new Error('Gravação local via MediaRecorder não é suportada neste navegador.');
    }

    const collectedTracks: MediaTrackLike[] = [];
    const ownedTracks: MediaTrackLike[] = [];

    try {
      if (options.mode === 'video') {
        if (!options.canvas || typeof options.canvas.captureStream !== 'function') {
          throw new Error('Canvas indisponível para gravação de vídeo.');
        }
        const fps = options.videoFps ?? DEFAULT_VIDEO_CAPTURE_FPS;
        const canvasStream = options.canvas.captureStream(fps);
        const videoTracks = extractVideoTracks(canvasStream);
        if (videoTracks.length === 0) {
          throw new Error('Não foi possível capturar trilha de vídeo do Canvas.');
        }
        for (const track of videoTracks) {
          collectedTracks.push(track);
          ownedTracks.push(track);
        }
      }

      const audioTracks = extractAudioTracks(options.audioStream);
      if (options.mode === 'audio' && audioTracks.length === 0) {
        throw new Error('Stream de áudio indisponível para gravação.');
      }

      for (const track of audioTracks) {
        if (typeof track.clone === 'function') {
          const clonedTrack = track.clone();
          collectedTracks.push(clonedTrack);
          ownedTracks.push(clonedTrack);
        } else {
          collectedTracks.push(track);
        }
      }

      const isSupportedFn =
        typeof RecorderCtor.isTypeSupported === 'function'
          ? (mime: string) => RecorderCtor.isTypeSupported?.(mime) ?? false
          : undefined;
      const negotiatedMime = selectSupportedMimeType(options.mode, isSupportedFn);
      const fallbackMime = options.mode === 'video' ? 'video/webm' : 'audio/webm';
      const recorderOptions: MediaRecorderOptionsLike = {
        audioBitsPerSecond: options.audioBitsPerSecond ?? DEFAULT_AUDIO_BITS_PER_SECOND,
      };
      if (options.mode === 'video') {
        recorderOptions.videoBitsPerSecond =
          options.videoBitsPerSecond ?? DEFAULT_VIDEO_BITS_PER_SECOND;
      }
      if (negotiatedMime) {
        recorderOptions.mimeType = negotiatedMime;
      }

      const combinedStream = new StreamCtor(collectedTracks);
      const recorder = new RecorderCtor(combinedStream, recorderOptions);

      const resolvedMime =
        recorder.mimeType && recorder.mimeType.trim().length > 0
          ? recorder.mimeType
          : (negotiatedMime ?? fallbackMime);

      this.chunks = [];
      this.ownedTracks = ownedTracks;
      this.activeMode = options.mode;
      this.activeMimeType = resolvedMime;
      this.startedAtMs = this.now();
      this.recorder = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          this.chunks.push(event.data);
        }
      };

      recorder.start(options.timesliceMs ?? DEFAULT_RECORDER_TIMESLICE_MS);
    } catch (error) {
      stopTracks(ownedTracks);
      this.resetSessionState();
      throw error;
    }
  }

  stop(): Promise<RecordingResult> {
    if (this.pendingStopPromise) {
      return this.pendingStopPromise;
    }

    const recorder = this.recorder;
    if (!recorder || recorder.state === 'inactive') {
      return Promise.reject(new Error('Nenhuma gravação ativa para finalizar.'));
    }

    this.pendingStopPromise = new Promise<RecordingResult>((resolve, reject) => {
      this.pendingStopReject = reject;

      const cleanupSession = () => {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        stopTracks(this.ownedTracks);
        this.resetSessionState();
      };

      recorder.onstop = () => {
        const chunksSnapshot = [...this.chunks];
        const fallbackMime = this.activeMode === 'audio' ? 'audio/webm' : 'video/webm';
        const mimeType =
          recorder.mimeType && recorder.mimeType.trim().length > 0
            ? recorder.mimeType
            : (this.activeMimeType ?? fallbackMime);
        const startedAt = this.startedAtMs ?? this.now();
        const durationMs = Math.max(0, Math.round(this.now() - startedAt));

        cleanupSession();

        const blob = new Blob(chunksSnapshot, { type: mimeType });
        const filename = buildRecordingFilename(mimeType, this.createDate());
        resolve({ blob, mimeType, filename, durationMs });
      };

      recorder.onerror = () => {
        cleanupSession();
        reject(new Error('Falha ao finalizar a gravação de mídia.'));
      };

      try {
        recorder.stop();
      } catch (error) {
        cleanupSession();
        reject(error instanceof Error ? error : new Error('Erro ao interromper o gravador.'));
      }
    });

    return this.pendingStopPromise;
  }

  dispose(): void {
    const recorder = this.recorder;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore stop errors during teardown
        }
      }
    }

    if (this.pendingStopReject) {
      this.pendingStopReject(new Error('Gravação cancelada ao encerrar o gravador.'));
    }

    stopTracks(this.ownedTracks);
    this.resetSessionState();
  }

  private getRecorderCtor(): MediaRecorderConstructorLike | null {
    if (this.customRecorderCtor !== undefined) {
      return this.customRecorderCtor;
    }
    return resolveDefaultRecorderCtor();
  }

  private getStreamCtor(): MediaStreamConstructorLike | null {
    if (this.customStreamCtor !== undefined) {
      return this.customStreamCtor;
    }
    return resolveDefaultStreamCtor();
  }

  private resetSessionState(): void {
    this.recorder = null;
    this.chunks = [];
    this.ownedTracks = [];
    this.activeMode = null;
    this.activeMimeType = null;
    this.startedAtMs = null;
    this.pendingStopPromise = null;
    this.pendingStopReject = null;
  }
}
