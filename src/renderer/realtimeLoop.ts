import { AudioEngine } from '@/core/audio';
import { TouchDetector, type FingerSnapshot, type HandLandmarksInput } from '@/core/gestures';
import { DEFAULT_PIANO_BOX, buildKeyboardLayout, type PianoKey } from '@/core/piano';
import { HandTracker } from '@/core/vision';
import { usePianoStore, type NumOctaves } from '@/store/usePianoStore';
import {
  computeCoverProjection,
  projectLandmarkToCanvasNormalized,
  renderFrame,
} from './canvasRenderer';

const KEY_HIGHLIGHT_DURATION_MS = 240;
const FINGER_PULSE_DURATION_MS = 200;

export interface AirPianoLoopDeps {
  handTracker?: HandTracker;
  touchDetector?: TouchDetector;
  audioEngine?: AudioEngine;
}

function pruneExpiredTimestamps(map: Map<string, number>, nowMs: number): void {
  for (const [key, expiresAt] of map.entries()) {
    if (expiresAt <= nowMs) {
      map.delete(key);
    }
  }
}

export class AirPianoLoop {
  private readonly handTracker: HandTracker;
  private readonly touchDetector: TouchDetector;
  private readonly audioEngine: AudioEngine;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private rafId: number | null = null;
  private running = false;
  private lifecycleToken = 0;

  private cachedKeys: PianoKey[] = [];
  private lastBaseOctave: number | null = null;
  private lastNumOctaves: NumOctaves | null = null;
  private lastInvertKeys: boolean | null = null;

  private lastFingers: FingerSnapshot[] = [];
  private readonly activeKeyUntil = new Map<string, number>();
  private readonly fingerPulseUntil = new Map<string, number>();

  constructor(deps: AirPianoLoopDeps = {}) {
    this.handTracker = deps.handTracker ?? new HandTracker();
    this.touchDetector = deps.touchDetector ?? new TouchDetector();
    this.audioEngine = deps.audioEngine ?? new AudioEngine();
  }

  async start(canvas: HTMLCanvasElement): Promise<void> {
    this.stop();

    const token = ++this.lifecycleToken;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível inicializar o contexto 2D do Canvas.');
    }

    await this.audioEngine.unlock();
    if (token !== this.lifecycleToken) {
      this.audioEngine.dispose();
      return;
    }

    try {
      await this.handTracker.start();
    } catch (error) {
      this.audioEngine.dispose();
      throw error;
    }

    if (token !== this.lifecycleToken) {
      this.handTracker.dispose();
      this.audioEngine.dispose();
      return;
    }

    this.canvas = canvas;
    this.ctx = ctx;
    this.running = true;
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.lifecycleToken += 1;
    this.running = false;

    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.handTracker.dispose();
    this.audioEngine.dispose();
    this.touchDetector.reset();

    this.lastFingers = [];
    this.activeKeyUntil.clear();
    this.fingerPulseUntil.clear();
    this.cachedKeys = [];
    this.lastBaseOctave = null;
    this.lastNumOctaves = null;
    this.lastInvertKeys = null;

    if (this.ctx && this.canvas) {
      this.ctx.clearRect(0, 0, this.canvas.clientWidth, this.canvas.clientHeight);
    }

    this.canvas = null;
    this.ctx = null;
  }

  private readonly tick = (nowMs: number): void => {
    if (!this.running || !this.canvas || !this.ctx) {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssWidth = Math.max(1, this.canvas.clientWidth);
    const cssHeight = Math.max(1, this.canvas.clientHeight);
    const targetWidth = Math.round(cssWidth * dpr);
    const targetHeight = Math.round(cssHeight * dpr);

    if (this.canvas.width !== targetWidth || this.canvas.height !== targetHeight) {
      this.canvas.width = targetWidth;
      this.canvas.height = targetHeight;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const config = usePianoStore.getState();

    this.audioEngine.syncConfig({
      preset: config.preset,
      reverbOn: config.reverbOn,
    });

    if (
      config.baseOctave !== this.lastBaseOctave ||
      config.numOctaves !== this.lastNumOctaves ||
      config.invertKeys !== this.lastInvertKeys
    ) {
      this.cachedKeys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
        baseOctave: config.baseOctave,
        numOctaves: config.numOctaves,
        invertKeys: config.invertKeys,
      });
      this.lastBaseOctave = config.baseOctave;
      this.lastNumOctaves = config.numOctaves;
      this.lastInvertKeys = config.invertKeys;
    }

    const video = this.handTracker.getVideoElement();
    const projection = computeCoverProjection(
      video?.videoWidth ?? cssWidth,
      video?.videoHeight ?? cssHeight,
      cssWidth,
      cssHeight,
    );

    const detectedHands = this.handTracker.detect(nowMs);
    if (detectedHands !== null) {
      const projectedHands: HandLandmarksInput[] = detectedHands.map((hand) => ({
        id: hand.id,
        landmarks: hand.landmarks.map((point) => {
          const projected = projectLandmarkToCanvasNormalized(
            point.x,
            point.y,
            config.mirrorCamera,
            projection,
          );
          return {
            x: projected.x,
            y: projected.y,
            z: point.z,
          };
        }),
      }));

      const touchResult = this.touchDetector.update(
        projectedHands,
        this.cachedKeys,
        nowMs,
        config.touchSensitivity,
      );
      this.lastFingers = touchResult.fingers;

      for (const event of touchResult.events) {
        this.audioEngine.triggerNote(event.note);
        this.activeKeyUntil.set(event.note, nowMs + KEY_HIGHLIGHT_DURATION_MS);
        this.fingerPulseUntil.set(event.fingerId, nowMs + FINGER_PULSE_DURATION_MS);
      }
    }

    pruneExpiredTimestamps(this.activeKeyUntil, nowMs);
    pruneExpiredTimestamps(this.fingerPulseUntil, nowMs);

    renderFrame(this.ctx, {
      width: cssWidth,
      height: cssHeight,
      video,
      mirrorCamera: config.mirrorCamera,
      projection,
      keys: this.cachedKeys,
      fingers: this.lastFingers,
      activeKeyUntil: this.activeKeyUntil,
      fingerPulseUntil: this.fingerPulseUntil,
      nowMs,
    });

    if (this.running) {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  };
}
