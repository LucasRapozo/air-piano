import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerOptions,
} from '@mediapipe/tasks-vision';
import type { LandmarkPoint } from '@/core/gestures';

export const DEFAULT_WASM_ROOT = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
export const DEFAULT_MODEL_ASSET_PATH =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
export const DEFAULT_INFERENCE_MAX_WIDTH = 640;

const DEFAULT_IDEAL_WIDTH = 1280;
const DEFAULT_IDEAL_HEIGHT = 720;
const NUM_HANDS = 2;
const DEFAULT_MIN_HAND_DETECTION_CONFIDENCE = 0.35;
const DEFAULT_MIN_HAND_PRESENCE_CONFIDENCE = 0.35;
const DEFAULT_MIN_TRACKING_CONFIDENCE = 0.45;

export interface InferenceDimensions {
  width: number;
  height: number;
}

function toEvenDimension(value: number): number {
  if (value >= 2) {
    return Math.floor(value / 2) * 2;
  }
  return Math.max(1, Math.round(value));
}

export function computeInferenceDimensions(
  videoWidth: number,
  videoHeight: number,
  maxWidth: number = DEFAULT_INFERENCE_MAX_WIDTH,
): InferenceDimensions {
  if (
    !Number.isFinite(videoWidth) ||
    !Number.isFinite(videoHeight) ||
    videoWidth <= 0 ||
    videoHeight <= 0
  ) {
    return { width: 0, height: 0 };
  }

  const safeMaxWidth =
    Number.isFinite(maxWidth) && maxWidth >= 2 ? maxWidth : DEFAULT_INFERENCE_MAX_WIDTH;

  if (videoWidth <= safeMaxWidth) {
    return {
      width: toEvenDimension(videoWidth),
      height: toEvenDimension(videoHeight),
    };
  }

  const targetWidth = Math.max(2, Math.floor(safeMaxWidth / 2) * 2);
  const scale = targetWidth / videoWidth;
  const targetHeight = Math.max(2, Math.round((videoHeight * scale) / 2) * 2);

  return {
    width: targetWidth,
    height: targetHeight,
  };
}

export type HandednessLabel = 'Left' | 'Right' | 'Unknown';

export interface TrackedHand {
  id: string;
  handedness: HandednessLabel;
  landmarks: readonly LandmarkPoint[];
  worldLandmarks?: readonly LandmarkPoint[];
}

export interface HandTrackerOptions {
  wasmRoot?: string;
  modelAssetPath?: string;
  idealWidth?: number;
  idealHeight?: number;
  inferenceMaxWidth?: number;
}

function waitForVideoMetadata(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 1) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener('loadedmetadata', handleLoaded);
      video.removeEventListener('error', handleError);
    };

    const handleLoaded = () => {
      cleanup();
      resolve();
    };

    const handleError = () => {
      cleanup();
      reject(new Error('Falha ao carregar o stream de vídeo da webcam.'));
    };

    video.addEventListener('loadedmetadata', handleLoaded);
    video.addEventListener('error', handleError);
  });
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) {
    return;
  }
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

function parseHandedness(categoryName: string | undefined): HandednessLabel {
  if (categoryName === 'Left' || categoryName === 'Right') {
    return categoryName;
  }
  return 'Unknown';
}

export class HandTracker {
  private readonly wasmRoot: string;
  private readonly modelAssetPath: string;
  private readonly idealWidth: number;
  private readonly idealHeight: number;
  private readonly inferenceMaxWidth: number;

  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private landmarker: HandLandmarker | null = null;
  private inferenceCanvas: HTMLCanvasElement | null = null;
  private inferenceCtx: CanvasRenderingContext2D | null = null;
  private lastVideoTime = -1;
  private lastDetectTimestampMs = -1;
  private lifecycleToken = 0;

  constructor(options: HandTrackerOptions = {}) {
    this.wasmRoot = options.wasmRoot ?? DEFAULT_WASM_ROOT;
    this.modelAssetPath = options.modelAssetPath ?? DEFAULT_MODEL_ASSET_PATH;
    this.idealWidth = options.idealWidth ?? DEFAULT_IDEAL_WIDTH;
    this.idealHeight = options.idealHeight ?? DEFAULT_IDEAL_HEIGHT;
    this.inferenceMaxWidth = options.inferenceMaxWidth ?? DEFAULT_INFERENCE_MAX_WIDTH;
  }

  async start(): Promise<HTMLVideoElement> {
    if (this.video && this.landmarker) {
      return this.video;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Captura de webcam (getUserMedia) não suportada neste navegador.');
    }

    const token = ++this.lifecycleToken;
    let stream: MediaStream | null = null;
    let video: HTMLVideoElement | null = null;
    let landmarker: HandLandmarker | null = null;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: this.idealWidth },
          height: { ideal: this.idealHeight },
          facingMode: 'user',
        },
        audio: false,
      });

      if (token !== this.lifecycleToken) {
        stopMediaStream(stream);
        throw new Error('Inicialização da câmera cancelada.');
      }

      video = document.createElement('video');
      video.playsInline = true;
      video.muted = true;
      video.autoplay = true;
      video.srcObject = stream;

      await waitForVideoMetadata(video);
      await video.play();

      if (token !== this.lifecycleToken) {
        video.pause();
        video.srcObject = null;
        stopMediaStream(stream);
        throw new Error('Inicialização da câmera cancelada.');
      }

      landmarker = await this.createHandLandmarker();
      if (token !== this.lifecycleToken) {
        landmarker.close();
        video.pause();
        video.srcObject = null;
        stopMediaStream(stream);
        throw new Error('Inicialização do modelo cancelada.');
      }

      this.stream = stream;
      this.video = video;
      this.landmarker = landmarker;
      this.lastVideoTime = -1;
      this.lastDetectTimestampMs = -1;

      return video;
    } catch (error) {
      landmarker?.close();
      if (video) {
        video.pause();
        video.srcObject = null;
      }
      stopMediaStream(stream);
      throw error;
    }
  }

  detect(timestampMs: number): TrackedHand[] | null {
    if (!this.video || !this.landmarker) {
      return null;
    }

    if (this.video.readyState < 2 || this.video.videoWidth === 0 || this.video.videoHeight === 0) {
      return null;
    }

    if (this.video.currentTime === this.lastVideoTime) {
      return null;
    }

    this.lastVideoTime = this.video.currentTime;
    const safeTimestamp = Math.max(timestampMs, this.lastDetectTimestampMs + 1);
    this.lastDetectTimestampMs = safeTimestamp;

    const inferenceSource = this.getInferenceSource(this.video);
    const result = this.landmarker.detectForVideo(inferenceSource, safeTimestamp);
    const seenIds = new Set<string>();
    const hands: TrackedHand[] = [];

    for (let index = 0; index < result.landmarks.length; index += 1) {
      const rawLandmarks = result.landmarks[index];
      if (!rawLandmarks) {
        continue;
      }

      const category = result.handedness[index]?.[0];
      const handedness = parseHandedness(category?.categoryName);
      const id = seenIds.has(handedness) ? `${handedness}-${index}` : handedness;
      seenIds.add(id);

      const rawWorldLandmarks = result.worldLandmarks?.[index];
      const trackedHand: TrackedHand = {
        id,
        handedness,
        landmarks: rawLandmarks.map((point) => ({
          x: point.x,
          y: point.y,
          z: point.z,
        })),
      };
      if (rawWorldLandmarks) {
        trackedHand.worldLandmarks = rawWorldLandmarks.map((point) => ({
          x: point.x,
          y: point.y,
          z: point.z,
        }));
      }

      hands.push(trackedHand);
    }

    return hands;
  }

  getVideoElement(): HTMLVideoElement | null {
    return this.video;
  }

  dispose(): void {
    this.lifecycleToken += 1;

    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
    }

    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
      this.video = null;
    }

    if (this.inferenceCanvas) {
      this.inferenceCanvas.width = 0;
      this.inferenceCanvas.height = 0;
      this.inferenceCanvas = null;
    }
    this.inferenceCtx = null;

    stopMediaStream(this.stream);
    this.stream = null;
    this.lastVideoTime = -1;
    this.lastDetectTimestampMs = -1;
  }

  private getInferenceSource(video: HTMLVideoElement): HTMLCanvasElement | HTMLVideoElement {
    if (typeof document === 'undefined') {
      return video;
    }

    const { width, height } = computeInferenceDimensions(
      video.videoWidth,
      video.videoHeight,
      this.inferenceMaxWidth,
    );
    if (width <= 0 || height <= 0) {
      return video;
    }

    if (!this.inferenceCanvas) {
      this.inferenceCanvas = document.createElement('canvas');
      this.inferenceCtx =
        this.inferenceCanvas.getContext('2d', { alpha: false }) ??
        this.inferenceCanvas.getContext('2d');
    }

    if (!this.inferenceCtx) {
      return video;
    }

    if (this.inferenceCanvas.width !== width) {
      this.inferenceCanvas.width = width;
    }
    if (this.inferenceCanvas.height !== height) {
      this.inferenceCanvas.height = height;
    }

    this.inferenceCtx.drawImage(video, 0, 0, width, height);
    return this.inferenceCanvas;
  }

  private async createHandLandmarker(): Promise<HandLandmarker> {
    const visionFileset = await FilesetResolver.forVisionTasks(this.wasmRoot);
    const baseOptions = {
      modelAssetPath: this.modelAssetPath,
    };

    const createWithDelegate = (delegate: 'GPU' | 'CPU'): Promise<HandLandmarker> => {
      const options: HandLandmarkerOptions = {
        baseOptions: {
          ...baseOptions,
          delegate,
        },
        runningMode: 'VIDEO',
        numHands: NUM_HANDS,
        minHandDetectionConfidence: DEFAULT_MIN_HAND_DETECTION_CONFIDENCE,
        minHandPresenceConfidence: DEFAULT_MIN_HAND_PRESENCE_CONFIDENCE,
        minTrackingConfidence: DEFAULT_MIN_TRACKING_CONFIDENCE,
      };
      return HandLandmarker.createFromOptions(visionFileset, options);
    };

    try {
      return await createWithDelegate('GPU');
    } catch {
      return createWithDelegate('CPU');
    }
  }
}
