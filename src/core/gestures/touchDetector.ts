import { hitTestKey, type PianoKey } from '@/core/piano';
import { OneEuroFilter, Point2DFilter, type OneEuroFilterOptions } from './smoothing';

export const WRIST_LANDMARK_INDEX = 0;
export const PALM_WRIST_INDEX = 0;
export const PALM_INDEX_MCP_INDEX = 5;
export const PALM_PINKY_MCP_INDEX = 17;
export const FINGERTIP_LANDMARK_INDICES = [4, 8, 12, 16, 20] as const;
export const DEFAULT_COOLDOWN_MS = 160;
export const DEFAULT_REARM_VELOCITY = -0.1;
export const DEFAULT_MAX_DT_SECONDS = 0.15;
export const DEFAULT_OVERHEAD_LIFT_TIMEOUT_MS = 1500;
export const DEFAULT_OVERHEAD_RETURN_RATIO = 0.5;
export const DEFAULT_OVERHEAD_BASELINE_TAU_SECONDS = 1.2;
export const DEFAULT_OVERHEAD_BASELINE_SETTLE_TAU_SECONDS = 0.25;
export const OVERHEAD_MIN_LIFT_METERS = 0.01;
export const OVERHEAD_MAX_LIFT_METERS = 0.025;
export const OVERHEAD_MIN_TAP_VELOCITY_MPS = 0.06;
export const OVERHEAD_MAX_TAP_VELOCITY_MPS = 0.24;

export type FingertipIndex = (typeof FINGERTIP_LANDMARK_INDICES)[number];

export type TouchMode = 'frontal' | 'overhead';

export interface Vector3D {
  x: number;
  y: number;
  z: number;
}

export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

export interface HandLandmarksInput {
  id: string;
  landmarks: readonly LandmarkPoint[];
  worldLandmarks?: readonly LandmarkPoint[];
}

export type FingerTouchState = 'IDLE' | 'RESTING' | 'LIFTED' | 'PRESSED' | 'COOLDOWN';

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
  rearmVelocity?: number;
  maxDtSeconds?: number;
  overheadLiftTimeoutMs?: number;
  overheadReturnRatio?: number;
  filter?: OneEuroFilterOptions;
  overheadHeightFilter?: OneEuroFilterOptions;
}

interface InternalFingerState {
  readonly id: string;
  readonly landmarkIndex: FingertipIndex;
  readonly filter: Point2DFilter;
  readonly overheadHeightFilter: OneEuroFilter;
  prevY: number;
  prevOverheadH: number;
  baselineH: number;
  peakH: number;
  liftedAtMs: number;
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
const MIN_PALM_CROSS_NORM = 1e-6;
const DEFAULT_OVERHEAD_HEIGHT_FILTER_OPTIONS: OneEuroFilterOptions = {
  minCutoff: 3.0,
  beta: 6.0,
  dCutoff: 1.5,
};

function isFinitePoint(point: LandmarkPoint | undefined): point is LandmarkPoint {
  return point !== undefined && Number.isFinite(point.x) && Number.isFinite(point.y);
}

interface FinitePoint3D {
  x: number;
  y: number;
  z: number;
}

function isFinitePoint3D(point: LandmarkPoint | undefined): point is FinitePoint3D {
  return (
    point !== undefined &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.y) &&
    typeof point.z === 'number' &&
    Number.isFinite(point.z)
  );
}

function getFiniteZ(point: LandmarkPoint | undefined): number {
  return point !== undefined && typeof point.z === 'number' && Number.isFinite(point.z)
    ? point.z
    : 0;
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

export function computePalmPlaneNormal(
  worldLandmarks: readonly LandmarkPoint[] | undefined,
): Vector3D | null {
  if (!worldLandmarks || worldLandmarks.length < MIN_REQUIRED_LANDMARKS) {
    return null;
  }

  const wrist = worldLandmarks[PALM_WRIST_INDEX];
  const indexMcp = worldLandmarks[PALM_INDEX_MCP_INDEX];
  const pinkyMcp = worldLandmarks[PALM_PINKY_MCP_INDEX];

  if (!isFinitePoint3D(wrist) || !isFinitePoint3D(indexMcp) || !isFinitePoint3D(pinkyMcp)) {
    return null;
  }

  const ux = indexMcp.x - wrist.x;
  const uy = indexMcp.y - wrist.y;
  const uz = indexMcp.z - wrist.z;

  const vx = pinkyMcp.x - wrist.x;
  const vy = pinkyMcp.y - wrist.y;
  const vz = pinkyMcp.z - wrist.z;

  const cx = uy * vz - uz * vy;
  const cy = uz * vx - ux * vz;
  const cz = ux * vy - uy * vx;

  const len = Math.hypot(cx, cy, cz);
  if (len < MIN_PALM_CROSS_NORM) {
    return null;
  }

  let nx = cx / len;
  let ny = cy / len;
  let nz = cz / len;

  // In MediaPipe world coordinates -Z points toward the camera, so orient left/right palms symmetrically
  if (nz > 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }

  return {
    x: normalizeZero(nx),
    y: normalizeZero(ny),
    z: normalizeZero(nz),
  };
}

export function computeOverheadThresholds(touchSensitivity: number): {
  liftThreshold: number;
  tapVelThreshold: number;
} {
  const safeSensitivity = Number.isFinite(touchSensitivity) ? touchSensitivity : 0.35;
  const t = Math.min(1, Math.max(0, (safeSensitivity - 0.15) / (0.85 - 0.15)));
  return {
    liftThreshold:
      OVERHEAD_MIN_LIFT_METERS + t * (OVERHEAD_MAX_LIFT_METERS - OVERHEAD_MIN_LIFT_METERS),
    tapVelThreshold:
      OVERHEAD_MIN_TAP_VELOCITY_MPS +
      t * (OVERHEAD_MAX_TAP_VELOCITY_MPS - OVERHEAD_MIN_TAP_VELOCITY_MPS),
  };
}

function computeOverheadFingerHeight(
  hand: HandLandmarksInput,
  tipIndex: FingertipIndex,
  palmNormal: Vector3D | null,
): number {
  if (palmNormal !== null && hand.worldLandmarks) {
    const wristWorld = hand.worldLandmarks[PALM_WRIST_INDEX];
    const tipWorld = hand.worldLandmarks[tipIndex];
    if (isFinitePoint3D(wristWorld) && isFinitePoint3D(tipWorld)) {
      return (
        (tipWorld.x - wristWorld.x) * palmNormal.x +
        (tipWorld.y - wristWorld.y) * palmNormal.y +
        (tipWorld.z - wristWorld.z) * palmNormal.z
      );
    }
  }

  const wrist = hand.landmarks[WRIST_LANDMARK_INDEX];
  const tip = hand.landmarks[tipIndex];
  return -(getFiniteZ(tip) - getFiniteZ(wrist));
}

function computeBaselineAlpha(dtSeconds: number, tauSeconds: number): number {
  return 1 - Math.exp(-dtSeconds / tauSeconds);
}

export class TouchDetector {
  private readonly cooldownMs: number;
  private readonly rearmVelocity: number;
  private readonly maxDtSeconds: number;
  private readonly overheadLiftTimeoutMs: number;
  private readonly overheadReturnRatio: number;
  private readonly filterOptions: OneEuroFilterOptions;
  private readonly overheadHeightFilterOptions: OneEuroFilterOptions;
  private readonly handStates = new Map<string, InternalHandState>();
  private activeMode: TouchMode | null = null;

  constructor(options: TouchDetectorOptions = {}) {
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    this.rearmVelocity = options.rearmVelocity ?? DEFAULT_REARM_VELOCITY;
    this.maxDtSeconds = options.maxDtSeconds ?? DEFAULT_MAX_DT_SECONDS;
    this.overheadLiftTimeoutMs = options.overheadLiftTimeoutMs ?? DEFAULT_OVERHEAD_LIFT_TIMEOUT_MS;
    this.overheadReturnRatio = options.overheadReturnRatio ?? DEFAULT_OVERHEAD_RETURN_RATIO;
    this.filterOptions = options.filter ?? {};
    this.overheadHeightFilterOptions =
      options.overheadHeightFilter ?? DEFAULT_OVERHEAD_HEIGHT_FILTER_OPTIONS;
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
    const overheadThresholds =
      touchMode === 'overhead' ? computeOverheadThresholds(touchSensitivity) : null;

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
        const initialized = this.initializeHand(hand, keys, timestampMs, touchMode);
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
        const resetHand = this.initializeHand(hand, keys, timestampMs, touchMode);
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

      const palmNormal =
        touchMode === 'overhead' ? computePalmPlaneNormal(hand.worldLandmarks) : null;

      for (const tipIndex of FINGERTIP_LANDMARK_INDICES) {
        const tip = hand.landmarks[tipIndex];
        const fingerState = existingHand.fingers.get(tipIndex);
        if (!tip || !fingerState) {
          continue;
        }

        const smoothed = fingerState.filter.filter(tip.x, tip.y, dtSeconds);
        const vyTip = (smoothed.y - fingerState.prevY) / dtSeconds;
        fingerState.prevY = smoothed.y;

        const hoveredKey = hitTestKey(smoothed.x, smoothed.y, keys);
        const hoveredNote = hoveredKey ? hoveredKey.note : null;

        let vyRel = vyTip - vyWrist;
        let triggeredThisFrame = false;

        if (touchMode === 'overhead' && overheadThresholds !== null) {
          const rawH = computeOverheadFingerHeight(hand, tipIndex, palmNormal);
          const filteredH = fingerState.overheadHeightFilter.filter(rawH, dtSeconds);
          const dhDt = (filteredH - fingerState.prevOverheadH) / dtSeconds;
          fingerState.prevOverheadH = filteredH;
          vyRel = -dhDt;

          const { liftThreshold, tapVelThreshold } = overheadThresholds;

          if (fingerState.state === 'COOLDOWN') {
            if (timestampMs >= fingerState.cooldownUntilMs) {
              fingerState.state = 'RESTING';
              fingerState.activeNote = null;
              if (filteredH < fingerState.baselineH) {
                fingerState.baselineH = filteredH;
              }
            }
          } else if (fingerState.state === 'RESTING') {
            if (filteredH - fingerState.baselineH >= liftThreshold) {
              fingerState.state = 'LIFTED';
              fingerState.peakH = filteredH;
              fingerState.liftedAtMs = timestampMs;
            } else if (filteredH < fingerState.baselineH) {
              const settleAlpha = computeBaselineAlpha(
                dtSeconds,
                DEFAULT_OVERHEAD_BASELINE_SETTLE_TAU_SECONDS,
              );
              fingerState.baselineH += settleAlpha * (filteredH - fingerState.baselineH);
            } else if (Math.abs(dhDt) < tapVelThreshold * 0.5) {
              const adaptAlpha = computeBaselineAlpha(
                dtSeconds,
                DEFAULT_OVERHEAD_BASELINE_TAU_SECONDS,
              );
              fingerState.baselineH += adaptAlpha * (filteredH - fingerState.baselineH);
            }
          } else if (fingerState.state === 'LIFTED') {
            fingerState.peakH = Math.max(fingerState.peakH, filteredH);
            const excursion = Math.max(liftThreshold, fingerState.peakH - fingerState.baselineH);
            const returnedTowardTable =
              filteredH <= fingerState.baselineH + excursion * this.overheadReturnRatio;

            if (dhDt < -tapVelThreshold && returnedTowardTable) {
              if (hoveredKey !== null) {
                events.push({
                  note: hoveredKey.note,
                  midi: hoveredKey.midi,
                  fingerId: fingerState.id,
                  handId: hand.id,
                  landmarkIndex: tipIndex,
                  timestampMs,
                });
                fingerState.state = 'COOLDOWN';
                fingerState.activeNote = hoveredKey.note;
                fingerState.cooldownUntilMs = timestampMs + this.cooldownMs;
                triggeredThisFrame = true;
              } else {
                fingerState.state = 'RESTING';
                fingerState.activeNote = null;
              }
            } else if (timestampMs - fingerState.liftedAtMs > this.overheadLiftTimeoutMs) {
              fingerState.state = 'RESTING';
              fingerState.activeNote = null;
              fingerState.baselineH = filteredH;
            } else if (
              filteredH <= fingerState.baselineH + liftThreshold * 0.25 &&
              dhDt > -tapVelThreshold * 0.5
            ) {
              fingerState.state = 'RESTING';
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
          armed: touchMode === 'overhead' && fingerState.state === 'LIFTED',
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
  ): InternalHandState {
    const wrist = hand.landmarks[WRIST_LANDMARK_INDEX];
    const wristYFilter = new OneEuroFilter(this.filterOptions);
    const wristY = wristYFilter.filter(wrist?.y ?? 0, 0);
    const palmNormal =
      touchMode === 'overhead' ? computePalmPlaneNormal(hand.worldLandmarks) : null;

    const fingers = new Map<FingertipIndex, InternalFingerState>();

    for (const tipIndex of FINGERTIP_LANDMARK_INDICES) {
      const tip = hand.landmarks[tipIndex];

      const filter = new Point2DFilter(this.filterOptions);
      const smoothed = filter.filter(tip?.x ?? 0, tip?.y ?? 0, 0);

      const overheadHeightFilter = new OneEuroFilter(this.overheadHeightFilterOptions);
      const rawH =
        touchMode === 'overhead' ? computeOverheadFingerHeight(hand, tipIndex, palmNormal) : 0;
      const initialH = overheadHeightFilter.filter(rawH, 0);

      const hoveredKey = hitTestKey(smoothed.x, smoothed.y, keys);
      const id = `${hand.id}:${tipIndex}`;
      const initialState: FingerTouchState = touchMode === 'overhead' ? 'RESTING' : 'IDLE';

      const snapshot: FingerSnapshot = {
        id,
        handId: hand.id,
        landmarkIndex: tipIndex,
        x: smoothed.x,
        y: smoothed.y,
        vyRel: 0,
        state: initialState,
        armed: false,
        hoveredNote: hoveredKey ? hoveredKey.note : null,
        triggeredThisFrame: false,
      };

      fingers.set(tipIndex, {
        id,
        landmarkIndex: tipIndex,
        filter,
        overheadHeightFilter,
        prevY: smoothed.y,
        prevOverheadH: initialH,
        baselineH: initialH,
        peakH: initialH,
        liftedAtMs: timestampMs,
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
