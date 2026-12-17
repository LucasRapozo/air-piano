import { DEFAULT_PIANO_BOX, MAX_PIANO_BOX_WIDTH, clampPianoBox, type PianoBox } from '@/core/piano';
import type { HandLandmarksInput, LandmarkPoint } from './touchDetector';

export const SPATIAL_WRIST_INDEX = 0;
export const THUMB_TIP_INDEX = 4;
export const INDEX_MCP_INDEX = 5;
export const INDEX_PIP_INDEX = 6;
export const INDEX_TIP_INDEX = 8;
export const MIDDLE_MCP_INDEX = 9;
export const MIDDLE_PIP_INDEX = 10;
export const MIDDLE_TIP_INDEX = 12;
export const RING_MCP_INDEX = 13;
export const RING_PIP_INDEX = 14;
export const RING_TIP_INDEX = 16;
export const PINKY_MCP_INDEX = 17;
export const PINKY_PIP_INDEX = 18;
export const PINKY_TIP_INDEX = 20;

export const DEFAULT_OPEN_PALM_HOLD_MS = 750;
export const DEFAULT_OPEN_PALM_COOLDOWN_MS = 700;
export const DEFAULT_OPEN_PALM_FINGER_EXTENSION_RATIO = 1.15;
export const DEFAULT_OPEN_PALM_THUMB_INDEX_RATIO = 0.42;
export const DEFAULT_OPEN_PALM_THUMB_PALM_RATIO = 0.58;
export const DEFAULT_OPEN_PALM_MAX_STEP = 0.025;
export const DEFAULT_OPEN_PALM_MAX_DRIFT = 0.055;

export const DEFAULT_PINCH_THRESHOLD_RATIO = 0.38;
export const DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS = 100;
export const DEFAULT_DRAG_SMOOTHING_ALPHA = 0.35;
export const DEFAULT_PINCH_MIN_SPAN_X = 0.18;
export const DEFAULT_PINCH_MAX_SPAN_X = 0.68;
export const MIN_RESIZE_WIDTH = 0.35;
export const MAX_RESIZE_WIDTH = MAX_PIANO_BOX_WIDTH;
export const MIN_RESIZE_HEIGHT = 0.18;
export const MAX_RESIZE_HEIGHT = 0.42;
export const DEFAULT_MAX_GAP_MS = 1000;

const DEFAULT_HEIGHT_RATIO = DEFAULT_PIANO_BOX.h / DEFAULT_PIANO_BOX.w;
const MIN_REQUIRED_LANDMARKS = 21;
const MIN_HAND_SCALE = 1e-4;

const FINGER_JOINT_CHAINS: ReadonlyArray<readonly [number, number, number]> = [
  [INDEX_MCP_INDEX, INDEX_PIP_INDEX, INDEX_TIP_INDEX],
  [MIDDLE_MCP_INDEX, MIDDLE_PIP_INDEX, MIDDLE_TIP_INDEX],
  [RING_MCP_INDEX, RING_PIP_INDEX, RING_TIP_INDEX],
  [PINKY_MCP_INDEX, PINKY_PIP_INDEX, PINKY_TIP_INDEX],
];

export interface SpatialPoint {
  x: number;
  y: number;
}

export interface OpenPalmGestureState {
  active: boolean;
  progress: number;
  center: SpatialPoint | null;
  confirmedThisFrame: boolean;
}

export interface DoublePinchGestureState {
  active: boolean;
  endedThisFrame: boolean;
  leftPinch: SpatialPoint | null;
  rightPinch: SpatialPoint | null;
  midpoint: SpatialPoint | null;
}

export interface SpatialGestureResult {
  openPalm: OpenPalmGestureState;
  doublePinch: DoublePinchGestureState;
  nextBox: PianoBox | null;
  committedBox: PianoBox | null;
  suppressTouch: boolean;
}

export interface SpatialGestureOptions {
  openPalmHoldMs?: number;
  openPalmCooldownMs?: number;
  openPalmFingerExtensionRatio?: number;
  openPalmThumbIndexRatio?: number;
  openPalmThumbPalmRatio?: number;
  openPalmMaxStep?: number;
  openPalmMaxDrift?: number;
  pinchThresholdRatio?: number;
  doublePinchDebounceMs?: number;
  dragSmoothingAlpha?: number;
  pinchMinSpanX?: number;
  pinchMaxSpanX?: number;
  maxGapMs?: number;
}

interface ParsedHandMetrics {
  readonly id: string;
  readonly palmCenter: SpatialPoint;
  readonly handScale: number;
  readonly isPinching: boolean;
  readonly pinchPoint: SpatialPoint;
  readonly isOpenPalm: boolean;
}

const INACTIVE_OPEN_PALM: OpenPalmGestureState = {
  active: false,
  progress: 0,
  center: null,
  confirmedThisFrame: false,
};

const INACTIVE_DOUBLE_PINCH: DoublePinchGestureState = {
  active: false,
  endedThisFrame: false,
  leftPinch: null,
  rightPinch: null,
  midpoint: null,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function lerp(from: number, to: number, alpha: number): number {
  return from + (to - from) * alpha;
}

function distance2D(a: SpatialPoint, b: SpatialPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function isFinitePoint(point: LandmarkPoint | undefined): point is LandmarkPoint {
  return point !== undefined && Number.isFinite(point.x) && Number.isFinite(point.y);
}

function isFourFingersExtendedUpward(
  landmarks: readonly LandmarkPoint[],
  wrist: LandmarkPoint,
  extensionRatio: number,
): boolean {
  for (const [mcpIdx, pipIdx, tipIdx] of FINGER_JOINT_CHAINS) {
    const mcp = landmarks[mcpIdx];
    const pip = landmarks[pipIdx];
    const tip = landmarks[tipIdx];
    if (!isFinitePoint(mcp) || !isFinitePoint(pip) || !isFinitePoint(tip)) {
      return false;
    }

    if (!(tip.y < pip.y && pip.y < mcp.y && mcp.y < wrist.y)) {
      return false;
    }

    const tipWristDist = distance2D(tip, wrist);
    const pipWristDist = distance2D(pip, wrist);
    if (tipWristDist <= pipWristDist * extensionRatio) {
      return false;
    }
  }

  return true;
}

function parseHandMetrics(
  hand: HandLandmarksInput,
  options: {
    pinchThresholdRatio: number;
    openPalmFingerExtensionRatio: number;
    openPalmThumbIndexRatio: number;
    openPalmThumbPalmRatio: number;
  },
): ParsedHandMetrics | null {
  if (hand.landmarks.length < MIN_REQUIRED_LANDMARKS) {
    return null;
  }

  const wrist = hand.landmarks[SPATIAL_WRIST_INDEX];
  const thumbTip = hand.landmarks[THUMB_TIP_INDEX];
  const indexMcp = hand.landmarks[INDEX_MCP_INDEX];
  const indexTip = hand.landmarks[INDEX_TIP_INDEX];
  const middleMcp = hand.landmarks[MIDDLE_MCP_INDEX];

  if (
    !isFinitePoint(wrist) ||
    !isFinitePoint(thumbTip) ||
    !isFinitePoint(indexMcp) ||
    !isFinitePoint(indexTip) ||
    !isFinitePoint(middleMcp)
  ) {
    return null;
  }

  const handScale = distance2D(wrist, middleMcp);
  if (handScale < MIN_HAND_SCALE) {
    return null;
  }

  const pinchDistance = distance2D(thumbTip, indexTip);
  const isPinching = pinchDistance < options.pinchThresholdRatio * handScale;
  const pinchPoint: SpatialPoint = {
    x: (thumbTip.x + indexTip.x) / 2,
    y: (thumbTip.y + indexTip.y) / 2,
  };
  const palmCenter: SpatialPoint = { x: middleMcp.x, y: middleMcp.y };

  const thumbSpreadFromIndex =
    distance2D(thumbTip, indexMcp) >= options.openPalmThumbIndexRatio * handScale;
  const thumbSpreadFromPalm =
    distance2D(thumbTip, middleMcp) >= options.openPalmThumbPalmRatio * handScale;
  const isOpenPalm =
    !isPinching &&
    thumbSpreadFromIndex &&
    thumbSpreadFromPalm &&
    isFourFingersExtendedUpward(hand.landmarks, wrist, options.openPalmFingerExtensionRatio);

  return {
    id: hand.id,
    palmCenter,
    handScale,
    isPinching,
    pinchPoint,
    isOpenPalm,
  };
}

export class SpatialGestureDetector {
  private readonly openPalmHoldMs: number;
  private readonly openPalmCooldownMs: number;
  private readonly openPalmFingerExtensionRatio: number;
  private readonly openPalmThumbIndexRatio: number;
  private readonly openPalmThumbPalmRatio: number;
  private readonly openPalmMaxStep: number;
  private readonly openPalmMaxDrift: number;
  private readonly pinchThresholdRatio: number;
  private readonly doublePinchDebounceMs: number;
  private readonly dragSmoothingAlpha: number;
  private readonly pinchMinSpanX: number;
  private readonly pinchMaxSpanX: number;
  private readonly maxGapMs: number;

  private openPalmStartMs: number | null = null;
  private openPalmHandId: string | null = null;
  private openPalmAnchorCenter: SpatialPoint | null = null;
  private openPalmPrevCenter: SpatialPoint | null = null;
  private openPalmCooldownUntilMs = Number.NEGATIVE_INFINITY;

  private doublePinchCandidateStartMs: number | null = null;
  private doublePinchActive = false;
  private lastDragBox: PianoBox | null = null;
  private lastTimestampMs: number | null = null;

  constructor(options: SpatialGestureOptions = {}) {
    this.openPalmHoldMs = options.openPalmHoldMs ?? DEFAULT_OPEN_PALM_HOLD_MS;
    this.openPalmCooldownMs = options.openPalmCooldownMs ?? DEFAULT_OPEN_PALM_COOLDOWN_MS;
    this.openPalmFingerExtensionRatio =
      options.openPalmFingerExtensionRatio ?? DEFAULT_OPEN_PALM_FINGER_EXTENSION_RATIO;
    this.openPalmThumbIndexRatio =
      options.openPalmThumbIndexRatio ?? DEFAULT_OPEN_PALM_THUMB_INDEX_RATIO;
    this.openPalmThumbPalmRatio =
      options.openPalmThumbPalmRatio ?? DEFAULT_OPEN_PALM_THUMB_PALM_RATIO;
    this.openPalmMaxStep = options.openPalmMaxStep ?? DEFAULT_OPEN_PALM_MAX_STEP;
    this.openPalmMaxDrift = options.openPalmMaxDrift ?? DEFAULT_OPEN_PALM_MAX_DRIFT;
    this.pinchThresholdRatio = options.pinchThresholdRatio ?? DEFAULT_PINCH_THRESHOLD_RATIO;
    this.doublePinchDebounceMs = options.doublePinchDebounceMs ?? DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS;
    this.dragSmoothingAlpha = clamp(
      options.dragSmoothingAlpha ?? DEFAULT_DRAG_SMOOTHING_ALPHA,
      0.05,
      1,
    );
    this.pinchMinSpanX = options.pinchMinSpanX ?? DEFAULT_PINCH_MIN_SPAN_X;
    this.pinchMaxSpanX = options.pinchMaxSpanX ?? DEFAULT_PINCH_MAX_SPAN_X;
    this.maxGapMs = options.maxGapMs ?? DEFAULT_MAX_GAP_MS;
  }

  update(
    hands: readonly HandLandmarksInput[],
    currentBox: PianoBox,
    timestampMs: number,
  ): SpatialGestureResult {
    if (
      !Number.isFinite(timestampMs) ||
      (this.lastTimestampMs !== null && timestampMs < this.lastTimestampMs)
    ) {
      return {
        openPalm: INACTIVE_OPEN_PALM,
        doublePinch: INACTIVE_DOUBLE_PINCH,
        nextBox: null,
        committedBox: null,
        suppressTouch:
          this.doublePinchActive ||
          this.openPalmStartMs !== null ||
          (this.lastTimestampMs !== null && this.lastTimestampMs < this.openPalmCooldownUntilMs),
      };
    }

    let gapCommittedBox: PianoBox | null = null;
    let gapEndedPinch = false;

    if (this.lastTimestampMs !== null && timestampMs - this.lastTimestampMs > this.maxGapMs) {
      this.clearOpenPalmState();
      this.doublePinchCandidateStartMs = null;
      if (this.doublePinchActive) {
        this.doublePinchActive = false;
        gapEndedPinch = true;
        gapCommittedBox = this.lastDragBox;
        this.lastDragBox = null;
      }
    }

    this.lastTimestampMs = timestampMs;

    const parsedHands: ParsedHandMetrics[] = [];
    for (const hand of hands) {
      const metrics = parseHandMetrics(hand, {
        pinchThresholdRatio: this.pinchThresholdRatio,
        openPalmFingerExtensionRatio: this.openPalmFingerExtensionRatio,
        openPalmThumbIndexRatio: this.openPalmThumbIndexRatio,
        openPalmThumbPalmRatio: this.openPalmThumbPalmRatio,
      });
      if (metrics) {
        parsedHands.push(metrics);
      }
    }

    const inOpenPalmCooldown = timestampMs < this.openPalmCooldownUntilMs;

    if (parsedHands.length === 2) {
      const firstHand = parsedHands[0];
      const secondHand = parsedHands[1];
      if (firstHand && secondHand) {
        const isBothPinching = firstHand.isPinching && secondHand.isPinching;
        const [leftPinch, rightPinch] =
          firstHand.pinchPoint.x <= secondHand.pinchPoint.x
            ? [firstHand.pinchPoint, secondHand.pinchPoint]
            : [secondHand.pinchPoint, firstHand.pinchPoint];
        const pinchMidpoint: SpatialPoint = {
          x: (leftPinch.x + rightPinch.x) / 2,
          y: (leftPinch.y + rightPinch.y) / 2,
        };

        if (this.doublePinchActive) {
          this.clearOpenPalmState();

          if (isBothPinching) {
            const nextBox = this.computeSmoothedDragBox(
              currentBox,
              leftPinch,
              rightPinch,
              pinchMidpoint,
            );
            return {
              openPalm: INACTIVE_OPEN_PALM,
              doublePinch: {
                active: true,
                endedThisFrame: false,
                leftPinch,
                rightPinch,
                midpoint: pinchMidpoint,
              },
              nextBox,
              committedBox: null,
              suppressTouch: true,
            };
          }

          const finalBox = this.lastDragBox;
          this.doublePinchActive = false;
          this.doublePinchCandidateStartMs = null;
          this.lastDragBox = null;

          return {
            openPalm: INACTIVE_OPEN_PALM,
            doublePinch: {
              active: false,
              endedThisFrame: true,
              leftPinch: null,
              rightPinch: null,
              midpoint: null,
            },
            nextBox: null,
            committedBox: finalBox,
            suppressTouch: inOpenPalmCooldown,
          };
        }

        if (isBothPinching) {
          this.clearOpenPalmState();
          if (this.doublePinchCandidateStartMs === null) {
            this.doublePinchCandidateStartMs = timestampMs;
          }

          if (timestampMs - this.doublePinchCandidateStartMs >= this.doublePinchDebounceMs) {
            this.doublePinchActive = true;
            const nextBox = this.computeSmoothedDragBox(
              currentBox,
              leftPinch,
              rightPinch,
              pinchMidpoint,
            );
            return {
              openPalm: INACTIVE_OPEN_PALM,
              doublePinch: {
                active: true,
                endedThisFrame: false,
                leftPinch,
                rightPinch,
                midpoint: pinchMidpoint,
              },
              nextBox,
              committedBox: null,
              suppressTouch: true,
            };
          }

          return {
            openPalm: INACTIVE_OPEN_PALM,
            doublePinch: gapEndedPinch
              ? { ...INACTIVE_DOUBLE_PINCH, endedThisFrame: true }
              : INACTIVE_DOUBLE_PINCH,
            nextBox: null,
            committedBox: gapCommittedBox,
            suppressTouch: inOpenPalmCooldown,
          };
        }
      }
    }

    this.doublePinchCandidateStartMs = null;

    if (this.doublePinchActive) {
      const finalBox = this.lastDragBox;
      this.doublePinchActive = false;
      this.lastDragBox = null;
      this.clearOpenPalmState();

      return {
        openPalm: INACTIVE_OPEN_PALM,
        doublePinch: { ...INACTIVE_DOUBLE_PINCH, endedThisFrame: true },
        nextBox: null,
        committedBox: finalBox,
        suppressTouch: inOpenPalmCooldown,
      };
    }

    const baseDoublePinchState = gapEndedPinch
      ? { ...INACTIVE_DOUBLE_PINCH, endedThisFrame: true }
      : INACTIVE_DOUBLE_PINCH;

    if (inOpenPalmCooldown) {
      this.clearOpenPalmState();
      return {
        openPalm: INACTIVE_OPEN_PALM,
        doublePinch: baseDoublePinchState,
        nextBox: null,
        committedBox: gapCommittedBox,
        suppressTouch: true,
      };
    }

    const candidateHand = this.selectOpenPalmHand(parsedHands);
    if (!candidateHand) {
      this.clearOpenPalmState();
      return {
        openPalm: INACTIVE_OPEN_PALM,
        doublePinch: baseDoublePinchState,
        nextBox: null,
        committedBox: gapCommittedBox,
        suppressTouch: false,
      };
    }

    if (this.openPalmStartMs === null || this.openPalmHandId !== candidateHand.id) {
      this.openPalmHandId = candidateHand.id;
      this.openPalmStartMs = timestampMs;
      this.openPalmAnchorCenter = candidateHand.palmCenter;
      this.openPalmPrevCenter = candidateHand.palmCenter;

      if (this.openPalmHoldMs <= 0) {
        return this.confirmOpenPalm(
          candidateHand.palmCenter,
          currentBox,
          timestampMs,
          baseDoublePinchState,
        );
      }

      return {
        openPalm: {
          active: true,
          progress: 0,
          center: candidateHand.palmCenter,
          confirmedThisFrame: false,
        },
        doublePinch: baseDoublePinchState,
        nextBox: null,
        committedBox: gapCommittedBox,
        suppressTouch: true,
      };
    }

    const stepDist = this.openPalmPrevCenter
      ? distance2D(candidateHand.palmCenter, this.openPalmPrevCenter)
      : 0;
    const driftDist = this.openPalmAnchorCenter
      ? distance2D(candidateHand.palmCenter, this.openPalmAnchorCenter)
      : 0;
    this.openPalmPrevCenter = candidateHand.palmCenter;

    if (stepDist > this.openPalmMaxStep || driftDist > this.openPalmMaxDrift) {
      this.openPalmStartMs = timestampMs;
      this.openPalmAnchorCenter = candidateHand.palmCenter;
      return {
        openPalm: INACTIVE_OPEN_PALM,
        doublePinch: baseDoublePinchState,
        nextBox: null,
        committedBox: gapCommittedBox,
        suppressTouch: false,
      };
    }

    const elapsed = timestampMs - this.openPalmStartMs;
    const progress = clamp(this.openPalmHoldMs > 0 ? elapsed / this.openPalmHoldMs : 1, 0, 1);

    if (elapsed >= this.openPalmHoldMs) {
      return this.confirmOpenPalm(
        candidateHand.palmCenter,
        currentBox,
        timestampMs,
        baseDoublePinchState,
      );
    }

    return {
      openPalm: {
        active: true,
        progress,
        center: candidateHand.palmCenter,
        confirmedThisFrame: false,
      },
      doublePinch: baseDoublePinchState,
      nextBox: null,
      committedBox: gapCommittedBox,
      suppressTouch: true,
    };
  }

  reset(): void {
    this.clearOpenPalmState();
    this.openPalmCooldownUntilMs = Number.NEGATIVE_INFINITY;
    this.doublePinchCandidateStartMs = null;
    this.doublePinchActive = false;
    this.lastDragBox = null;
    this.lastTimestampMs = null;
  }

  private clearOpenPalmState(): void {
    this.openPalmStartMs = null;
    this.openPalmHandId = null;
    this.openPalmAnchorCenter = null;
    this.openPalmPrevCenter = null;
  }

  private selectOpenPalmHand(parsedHands: readonly ParsedHandMetrics[]): ParsedHandMetrics | null {
    if (this.openPalmHandId !== null) {
      const tracked = parsedHands.find(
        (hand) => hand.id === this.openPalmHandId && hand.isOpenPalm,
      );
      if (tracked) {
        return tracked;
      }
    }

    return parsedHands.find((hand) => hand.isOpenPalm) ?? null;
  }

  private confirmOpenPalm(
    palmCenter: SpatialPoint,
    currentBox: PianoBox,
    timestampMs: number,
    doublePinchState: DoublePinchGestureState,
  ): SpatialGestureResult {
    const anchoredBox = clampPianoBox({
      cx: palmCenter.x,
      cy: palmCenter.y,
      w: currentBox.w,
      h: currentBox.h,
    });
    this.clearOpenPalmState();
    this.openPalmCooldownUntilMs = timestampMs + this.openPalmCooldownMs;

    return {
      openPalm: {
        active: false,
        progress: 1,
        center: palmCenter,
        confirmedThisFrame: true,
      },
      doublePinch: doublePinchState,
      nextBox: anchoredBox,
      committedBox: anchoredBox,
      suppressTouch: true,
    };
  }

  private computeSmoothedDragBox(
    currentBox: PianoBox,
    leftPinch: SpatialPoint,
    rightPinch: SpatialPoint,
    midpoint: SpatialPoint,
  ): PianoBox {
    const spanX = Math.abs(rightPinch.x - leftPinch.x);
    const spanRange = Math.max(1e-4, this.pinchMaxSpanX - this.pinchMinSpanX);
    const spanRatio = clamp((spanX - this.pinchMinSpanX) / spanRange, 0, 1);
    const targetW = MIN_RESIZE_WIDTH + spanRatio * (MAX_RESIZE_WIDTH - MIN_RESIZE_WIDTH);
    const targetH = clamp(targetW * DEFAULT_HEIGHT_RATIO, MIN_RESIZE_HEIGHT, MAX_RESIZE_HEIGHT);
    const targetBox = clampPianoBox({
      cx: midpoint.x,
      cy: midpoint.y,
      w: targetW,
      h: targetH,
    });

    const prevBox = this.lastDragBox ?? currentBox;
    const smoothedBox = clampPianoBox({
      cx: lerp(prevBox.cx, targetBox.cx, this.dragSmoothingAlpha),
      cy: lerp(prevBox.cy, targetBox.cy, this.dragSmoothingAlpha),
      w: lerp(prevBox.w, targetBox.w, this.dragSmoothingAlpha),
      h: lerp(prevBox.h, targetBox.h, this.dragSmoothingAlpha),
    });

    this.lastDragBox = smoothedBox;
    return smoothedBox;
  }
}
