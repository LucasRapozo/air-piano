import { clampPianoBox, hitTestKey, type PianoBox, type PianoKey } from '@/core/piano';
import { OneEuroFilter, Point2DFilter, type OneEuroFilterOptions } from './smoothing';

export const WRIST_LANDMARK_INDEX = 0;
export const FINGERTIP_LANDMARK_INDICES = [4, 8, 12, 16, 20] as const;
export const DEFAULT_COOLDOWN_MS = 160;
export const DEFAULT_OVERHEAD_COOLDOWN_MS = 140;
export const DEFAULT_REARM_VELOCITY = -0.1;
export const DEFAULT_MAX_DT_SECONDS = 0.15;
export const OVERHEAD_TRIGGER_LINE_RATIO = 0.6;
export const OVERHEAD_MIN_HYSTERESIS_RATIO = 0.03;
export const OVERHEAD_MAX_HYSTERESIS_RATIO = 0.07;
export const OVERHEAD_RESTING_BOTTOM_MARGIN_RATIO = 0.6;

export type FingertipIndex = (typeof FINGERTIP_LANDMARK_INDICES)[number];

export type TouchMode = 'frontal' | 'overhead';

export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

export interface HandLandmarksInput {
  id: string;
  landmarks: readonly LandmarkPoint[];
}

export type FingerTouchState = 'IDLE' | 'PRESSED' | 'COOLDOWN' | 'OUTSIDE' | 'RESTING' | 'ACTIVE';

export interface OverheadTriggerZone {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
  triggerY: number;
  rearmY: number;
  restingBottomY: number;
  hysteresisRatio: number;
}

export interface FingerSnapshot {
  id: string;
  handId: string;
  landmarkIndex: FingertipIndex;
  x: number;
  y: number;
  vyRel: number;
  state: FingerTouchState;
  armed: boolean;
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
  overheadCooldownMs?: number;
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

export function computeOverheadHysteresisRatio(touchSensitivity: number): number {
  const safeSensitivity = Number.isFinite(touchSensitivity) ? touchSensitivity : 0.35;
  const t = Math.min(1, Math.max(0, (safeSensitivity - 0.15) / (0.85 - 0.15)));
  return (
    OVERHEAD_MIN_HYSTERESIS_RATIO +
    t * (OVERHEAD_MAX_HYSTERESIS_RATIO - OVERHEAD_MIN_HYSTERESIS_RATIO)
  );
}

function buildOverheadZoneFromBounds(
  left: number,
  right: number,
  top: number,
  bottom: number,
  touchSensitivity: number,
): OverheadTriggerZone {
  const width = right - left;
  const height = bottom - top;
  const hysteresisRatio = computeOverheadHysteresisRatio(touchSensitivity);
  const triggerY = top + height * OVERHEAD_TRIGGER_LINE_RATIO;
  const rearmY = triggerY + height * hysteresisRatio;
  const restingBottomY = bottom + height * OVERHEAD_RESTING_BOTTOM_MARGIN_RATIO;

  return {
    left,
    right,
    top,
    bottom,
    width,
    height,
    triggerY,
    rearmY,
    restingBottomY,
    hysteresisRatio,
  };
}

export function computeOverheadTriggerZone(
  box: PianoBox,
  touchSensitivity: number,
): OverheadTriggerZone {
  const clamped = clampPianoBox(box);
  const left = clamped.cx - clamped.w / 2;
  const right = clamped.cx + clamped.w / 2;
  const top = clamped.cy - clamped.h / 2;
  const bottom = clamped.cy + clamped.h / 2;
  return buildOverheadZoneFromBounds(left, right, top, bottom, touchSensitivity);
}

export function computeOverheadTriggerZoneFromKeys(
  keys: readonly PianoKey[],
  touchSensitivity: number,
): OverheadTriggerZone | null {
  if (keys.length === 0) {
    return null;
  }

  let left = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;

  for (const key of keys) {
    if (key.x < left) {
      left = key.x;
    }
    if (key.x + key.w > right) {
      right = key.x + key.w;
    }
    if (key.y < top) {
      top = key.y;
    }
    if (key.y + key.h > bottom) {
      bottom = key.y + key.h;
    }
  }

  if (
    !Number.isFinite(left) ||
    !Number.isFinite(right) ||
    !Number.isFinite(top) ||
    !Number.isFinite(bottom) ||
    right <= left ||
    bottom <= top
  ) {
    return null;
  }

  return buildOverheadZoneFromBounds(left, right, top, bottom, touchSensitivity);
}

function isInOverheadRestingZone(x: number, y: number, zone: OverheadTriggerZone): boolean {
  return x >= zone.left && x <= zone.right && y >= zone.rearmY && y <= zone.restingBottomY;
}

export class TouchDetector {
  private readonly cooldownMs: number;
  private readonly overheadCooldownMs: number;
  private readonly rearmVelocity: number;
  private readonly maxDtSeconds: number;
  private readonly filterOptions: OneEuroFilterOptions;
  private readonly handStates = new Map<string, InternalHandState>();
  private activeMode: TouchMode | null = null;

  constructor(options: TouchDetectorOptions = {}) {
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    this.overheadCooldownMs = options.overheadCooldownMs ?? DEFAULT_OVERHEAD_COOLDOWN_MS;
    this.rearmVelocity = options.rearmVelocity ?? DEFAULT_REARM_VELOCITY;
    this.maxDtSeconds = options.maxDtSeconds ?? DEFAULT_MAX_DT_SECONDS;
    this.filterOptions = options.filter ?? {};
  }

  update(
    hands: readonly HandLandmarksInput[],
    keys: readonly PianoKey[],
    timestampMs: number,
    touchSensitivity: number,
    touchMode: TouchMode = 'frontal',
  ): TouchUpdateResult {
    if (this.activeMode !== null && this.activeMode !== touchMode) {
      this.reset();
    }
    this.activeMode = touchMode;

    const events: NoteTriggerEvent[] = [];
    const fingers: FingerSnapshot[] = [];

    if (!Number.isFinite(timestampMs)) {
      return { events, fingers };
    }

    const activeHandIds = new Set<string>();
    const overheadZone =
      touchMode === 'overhead' ? computeOverheadTriggerZoneFromKeys(keys, touchSensitivity) : null;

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
        const initialized = this.initializeHand(hand, keys, timestampMs, touchMode, overheadZone);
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
        const resetHand = this.initializeHand(hand, keys, timestampMs, touchMode, overheadZone);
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

        if (touchMode === 'overhead') {
          if (overheadZone === null) {
            fingerState.state = 'OUTSIDE';
            fingerState.activeNote = null;
          } else {
            const alignedX = smoothed.x >= overheadZone.left && smoothed.x <= overheadZone.right;
            const inResting = isInOverheadRestingZone(smoothed.x, smoothed.y, overheadZone);

            if (fingerState.state === 'OUTSIDE') {
              if (inResting) {
                fingerState.state = 'RESTING';
                fingerState.activeNote = null;
              }
            } else if (fingerState.state === 'RESTING') {
              if (
                !alignedX ||
                smoothed.y > overheadZone.restingBottomY ||
                smoothed.y < overheadZone.top
              ) {
                fingerState.state = 'OUTSIDE';
                fingerState.activeNote = null;
              } else if (smoothed.y <= overheadZone.triggerY) {
                fingerState.state = 'ACTIVE';
                if (hoveredKey !== null && timestampMs >= fingerState.cooldownUntilMs) {
                  events.push({
                    note: hoveredKey.note,
                    midi: hoveredKey.midi,
                    fingerId: fingerState.id,
                    handId: hand.id,
                    landmarkIndex: tipIndex,
                    timestampMs,
                  });
                  fingerState.activeNote = hoveredKey.note;
                  fingerState.cooldownUntilMs = timestampMs + this.overheadCooldownMs;
                  triggeredThisFrame = true;
                } else {
                  fingerState.activeNote = hoveredKey ? hoveredKey.note : null;
                }
              }
            } else if (fingerState.state === 'ACTIVE') {
              if (smoothed.y >= overheadZone.rearmY) {
                fingerState.state = inResting ? 'RESTING' : 'OUTSIDE';
                fingerState.activeNote = null;
              } else if (!alignedX || smoothed.y < overheadZone.top) {
                fingerState.state = 'OUTSIDE';
                fingerState.activeNote = null;
              }
            } else {
              fingerState.state = inResting ? 'RESTING' : 'OUTSIDE';
              fingerState.activeNote = null;
            }
          }
        } else {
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
        }

        const snapshot: FingerSnapshot = {
          id: fingerState.id,
          handId: hand.id,
          landmarkIndex: tipIndex,
          x: smoothed.x,
          y: smoothed.y,
          vyRel,
          state: fingerState.state,
          armed: touchMode === 'overhead' && fingerState.state === 'RESTING',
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
    this.activeMode = null;
  }

  private initializeHand(
    hand: HandLandmarksInput,
    keys: readonly PianoKey[],
    timestampMs: number,
    touchMode: TouchMode,
    overheadZone: OverheadTriggerZone | null,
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
      const initialState: FingerTouchState =
        touchMode === 'overhead'
          ? overheadZone !== null && isInOverheadRestingZone(smoothed.x, smoothed.y, overheadZone)
            ? 'RESTING'
            : 'OUTSIDE'
          : 'IDLE';

      const snapshot: FingerSnapshot = {
        id,
        handId: hand.id,
        landmarkIndex: tipIndex,
        x: smoothed.x,
        y: smoothed.y,
        vyRel: 0,
        state: initialState,
        armed: touchMode === 'overhead' && initialState === 'RESTING',
        hoveredNote: hoveredKey ? hoveredKey.note : null,
        triggeredThisFrame: false,
      };

      fingers.set(tipIndex, {
        id,
        landmarkIndex: tipIndex,
        filter,
        prevY: smoothed.y,
        state: initialState,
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
