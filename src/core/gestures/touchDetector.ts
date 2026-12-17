import { hitTestKey, type PianoKey } from '@/core/piano';
import { OneEuroFilter, Point2DFilter, type OneEuroFilterOptions } from './smoothing';

export const WRIST_LANDMARK_INDEX = 0;
export const FINGERTIP_LANDMARK_INDICES = [4, 8, 12, 16, 20] as const;
export const DEFAULT_COOLDOWN_MS = 160;
export const DEFAULT_REARM_VELOCITY = -0.1;
export const DEFAULT_MAX_DT_SECONDS = 0.15;

export type FingertipIndex = (typeof FINGERTIP_LANDMARK_INDICES)[number];

export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

export interface HandLandmarksInput {
  id: string;
  landmarks: readonly LandmarkPoint[];
}

export type FingerTouchState = 'IDLE' | 'PRESSED' | 'COOLDOWN';

export interface FingerSnapshot {
  id: string;
  handId: string;
  landmarkIndex: FingertipIndex;
  x: number;
  y: number;
  vyRel: number;
  state: FingerTouchState;
  hoveredNote: string | null;
  triggeredThisFrame: boolean;
}

export interface NoteTriggerEvent {
  note: string;
  midi: number;
  fingerId: string;
  handId: string;
  landmarkIndex: FingertipIndex;
  timestampMs: number;
}

export interface TouchUpdateResult {
  events: NoteTriggerEvent[];
  fingers: FingerSnapshot[];
}

export interface TouchDetectorOptions {
  cooldownMs?: number;
  rearmVelocity?: number;
  maxDtSeconds?: number;
  filter?: OneEuroFilterOptions;
}

interface InternalFingerState {
  readonly id: string;
  readonly landmarkIndex: FingertipIndex;
  readonly filter: Point2DFilter;
  prevY: number;
  state: FingerTouchState;
  activeNote: string | null;
  cooldownUntilMs: number;
  lastSnapshot: FingerSnapshot;
}

interface InternalHandState {
  readonly handId: string;
  readonly wristYFilter: OneEuroFilter;
  prevWristY: number;
  lastTimestampMs: number;
  readonly fingers: Map<FingertipIndex, InternalFingerState>;
}

const MIN_REQUIRED_LANDMARKS = 21;

function isFinitePoint(point: LandmarkPoint | undefined): point is LandmarkPoint {
  return point !== undefined && Number.isFinite(point.x) && Number.isFinite(point.y);
}

export class TouchDetector {
  private readonly cooldownMs: number;
  private readonly rearmVelocity: number;
  private readonly maxDtSeconds: number;
  private readonly filterOptions: OneEuroFilterOptions;
  private readonly handStates = new Map<string, InternalHandState>();

  constructor(options: TouchDetectorOptions = {}) {
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    this.rearmVelocity = options.rearmVelocity ?? DEFAULT_REARM_VELOCITY;
    this.maxDtSeconds = options.maxDtSeconds ?? DEFAULT_MAX_DT_SECONDS;
    this.filterOptions = options.filter ?? {};
  }

  update(
    hands: readonly HandLandmarksInput[],
    keys: readonly PianoKey[],
    timestampMs: number,
    touchSensitivity: number,
  ): TouchUpdateResult {
    const events: NoteTriggerEvent[] = [];
    const fingers: FingerSnapshot[] = [];

    if (!Number.isFinite(timestampMs)) {
      return { events, fingers };
    }

    const activeHandIds = new Set<string>();

    for (const hand of hands) {
      if (hand.landmarks.length < MIN_REQUIRED_LANDMARKS) {
        continue;
      }

      const wrist = hand.landmarks[WRIST_LANDMARK_INDEX];
      if (!isFinitePoint(wrist)) {
        continue;
      }

      let hasValidTips = true;
      for (const tipIndex of FINGERTIP_LANDMARK_INDICES) {
        if (!isFinitePoint(hand.landmarks[tipIndex])) {
          hasValidTips = false;
          break;
        }
      }
      if (!hasValidTips) {
        continue;
      }

      activeHandIds.add(hand.id);

      const existingHand = this.handStates.get(hand.id);
      if (!existingHand) {
        const initialized = this.initializeHand(hand, keys, timestampMs);
        this.handStates.set(hand.id, initialized);
        for (const finger of initialized.fingers.values()) {
          fingers.push(finger.lastSnapshot);
        }
        continue;
      }

      const dtSeconds = (timestampMs - existingHand.lastTimestampMs) / 1000;
      if (dtSeconds <= 0) {
        for (const finger of existingHand.fingers.values()) {
          const snapshot: FingerSnapshot = {
            ...finger.lastSnapshot,
            triggeredThisFrame: false,
          };
          finger.lastSnapshot = snapshot;
          fingers.push(snapshot);
        }
        continue;
      }

      if (dtSeconds > this.maxDtSeconds) {
        const resetHand = this.initializeHand(hand, keys, timestampMs);
        this.handStates.set(hand.id, resetHand);
        for (const finger of resetHand.fingers.values()) {
          fingers.push(finger.lastSnapshot);
        }
        continue;
      }

      const wristY = existingHand.wristYFilter.filter(wrist.y, dtSeconds);
      const vyWrist = (wristY - existingHand.prevWristY) / dtSeconds;
      existingHand.prevWristY = wristY;
      existingHand.lastTimestampMs = timestampMs;

      for (const tipIndex of FINGERTIP_LANDMARK_INDICES) {
        const tip = hand.landmarks[tipIndex];
        const fingerState = existingHand.fingers.get(tipIndex);
        if (!tip || !fingerState) {
          continue;
        }

        const smoothed = fingerState.filter.filter(tip.x, tip.y, dtSeconds);
        const vyTip = (smoothed.y - fingerState.prevY) / dtSeconds;
        fingerState.prevY = smoothed.y;

        const vyRel = vyTip - vyWrist;
        const hoveredKey = hitTestKey(smoothed.x, smoothed.y, keys);
        const hoveredNote = hoveredKey ? hoveredKey.note : null;

        let triggeredThisFrame = false;
        let rearmedThisFrame = false;

        if (fingerState.state === 'PRESSED') {
          fingerState.state = 'COOLDOWN';
        } else if (
          fingerState.state === 'COOLDOWN' &&
          timestampMs >= fingerState.cooldownUntilMs &&
          (hoveredNote !== fingerState.activeNote || vyRel < this.rearmVelocity)
        ) {
          fingerState.state = 'IDLE';
          fingerState.activeNote = null;
          rearmedThisFrame = true;
        }

        if (
          fingerState.state === 'IDLE' &&
          !rearmedThisFrame &&
          hoveredKey !== null &&
          vyRel > touchSensitivity
        ) {
          events.push({
            note: hoveredKey.note,
            midi: hoveredKey.midi,
            fingerId: fingerState.id,
            handId: hand.id,
            landmarkIndex: tipIndex,
            timestampMs,
          });
          fingerState.state = 'PRESSED';
          fingerState.activeNote = hoveredKey.note;
          fingerState.cooldownUntilMs = timestampMs + this.cooldownMs;
          triggeredThisFrame = true;
        }

        const snapshot: FingerSnapshot = {
          id: fingerState.id,
          handId: hand.id,
          landmarkIndex: tipIndex,
          x: smoothed.x,
          y: smoothed.y,
          vyRel,
          state: fingerState.state,
          hoveredNote,
          triggeredThisFrame,
        };
        fingerState.lastSnapshot = snapshot;
        fingers.push(snapshot);
      }
    }

    for (const trackedHandId of this.handStates.keys()) {
      if (!activeHandIds.has(trackedHandId)) {
        this.handStates.delete(trackedHandId);
      }
    }

    return { events, fingers };
  }

  reset(): void {
    this.handStates.clear();
  }

  private initializeHand(
    hand: HandLandmarksInput,
    keys: readonly PianoKey[],
    timestampMs: number,
  ): InternalHandState {
    const wrist = hand.landmarks[WRIST_LANDMARK_INDEX];
    const wristYFilter = new OneEuroFilter(this.filterOptions);
    const wristY = wristYFilter.filter(wrist?.y ?? 0, 0);

    const fingers = new Map<FingertipIndex, InternalFingerState>();

    for (const tipIndex of FINGERTIP_LANDMARK_INDICES) {
      const tip = hand.landmarks[tipIndex];
      const filter = new Point2DFilter(this.filterOptions);
      const smoothed = filter.filter(tip?.x ?? 0, tip?.y ?? 0, 0);
      const hoveredKey = hitTestKey(smoothed.x, smoothed.y, keys);
      const id = `${hand.id}:${tipIndex}`;

      const snapshot: FingerSnapshot = {
        id,
        handId: hand.id,
        landmarkIndex: tipIndex,
        x: smoothed.x,
        y: smoothed.y,
        vyRel: 0,
        state: 'IDLE',
        hoveredNote: hoveredKey ? hoveredKey.note : null,
        triggeredThisFrame: false,
      };

      fingers.set(tipIndex, {
        id,
        landmarkIndex: tipIndex,
        filter,
        prevY: smoothed.y,
        state: 'IDLE',
        activeNote: null,
        cooldownUntilMs: 0,
        lastSnapshot: snapshot,
      });
    }

    return {
      handId: hand.id,
      wristYFilter,
      prevWristY: wristY,
      lastTimestampMs: timestampMs,
      fingers,
    };
  }
}
