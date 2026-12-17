export const DEFAULT_WEBCODECS_VIDEO_FPS = 30;
export const DEFAULT_WEBCODECS_VIDEO_BITRATE = 2_500_000;
export const DEFAULT_WEBCODECS_AUDIO_BITRATE = 128_000;
export const DEFAULT_MAX_ENCODE_QUEUE_SIZE = 3;
export const DEFAULT_KEYFRAME_INTERVAL_US = 2_000_000;
export const DEFAULT_MAX_RECORDING_WIDTH = 1280;
export const DEFAULT_MAX_RECORDING_HEIGHT = 720;

export interface RecordingDimensions {
  width: number;
  height: number;
}

export type RecordingFileExtension = 'mp4' | 'webm' | 'ogg';

export interface WebCodecsSupportEnv {
  VideoEncoder?: unknown;
  AudioEncoder?: unknown;
  VideoFrame?: unknown;
  AudioData?: unknown;
  Worker?: unknown;
}

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

function toEvenMinTwo(value: number): number {
  return Math.max(2, Math.floor((value + 1e-9) / 2) * 2);
}

export function isWebCodecsRecordingSupported(env: WebCodecsSupportEnv = globalThis): boolean {
  return (
    typeof env.VideoEncoder === 'function' &&
    typeof env.AudioEncoder === 'function' &&
    typeof env.VideoFrame === 'function' &&
    typeof env.AudioData === 'function' &&
    typeof env.Worker === 'function'
  );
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
    return { width: 2, height: 2 };
  }

  const safeMaxW =
    Number.isFinite(maxWidth) && maxWidth >= 2
      ? toEvenMinTwo(maxWidth)
      : DEFAULT_MAX_RECORDING_WIDTH;
  const safeMaxH =
    Number.isFinite(maxHeight) && maxHeight >= 2
      ? toEvenMinTwo(maxHeight)
      : DEFAULT_MAX_RECORDING_HEIGHT;

  const scale = Math.min(1, safeMaxW / sourceWidth, safeMaxH / sourceHeight);
  return {
    width: toEvenMinTwo(sourceWidth * scale),
    height: toEvenMinTwo(sourceHeight * scale),
  };
}

export function formatRecordingFilename(
  extension: RecordingFileExtension,
  date: Date = new Date(),
): string {
  const year = date.getFullYear();
  const month = padTwo(date.getMonth() + 1);
  const day = padTwo(date.getDate());
  const hours = padTwo(date.getHours());
  const minutes = padTwo(date.getMinutes());
  const seconds = padTwo(date.getSeconds());
  return `air-piano-${year}${month}${day}-${hours}${minutes}${seconds}.${extension}`;
}

export function shouldDropVideoFrame(
  encodeQueueSize: number,
  maxQueueSize: number = DEFAULT_MAX_ENCODE_QUEUE_SIZE,
): boolean {
  if (!Number.isFinite(encodeQueueSize)) {
    return true;
  }
  const safeMaxQueueSize =
    Number.isFinite(maxQueueSize) && maxQueueSize >= 1
      ? Math.floor(maxQueueSize)
      : DEFAULT_MAX_ENCODE_QUEUE_SIZE;
  return encodeQueueSize >= safeMaxQueueSize;
}

export function getH264CodecCandidates(width: number, height: number): readonly string[] {
  const pixels = width * height;
  if (Number.isFinite(pixels) && pixels > 1280 * 720) {
    return ['avc1.4d002a', 'avc1.64002a', 'avc1.42001f'];
  }
  return ['avc1.42001f', 'avc1.4d002a', 'avc1.42E01E'];
}

export function shouldInsertKeyFrame(
  frameIndex: number,
  elapsedUs: number,
  lastKeyFrameUs: number,
  intervalUs: number = DEFAULT_KEYFRAME_INTERVAL_US,
): boolean {
  if (frameIndex === 0) {
    return true;
  }
  if (!Number.isFinite(elapsedUs) || !Number.isFinite(lastKeyFrameUs)) {
    return false;
  }
  return elapsedUs - lastKeyFrameUs >= intervalUs;
}
