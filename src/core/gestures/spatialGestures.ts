import { DEFAULT_PIANO_BOX, clampPianoBox, type PianoBox } from '@/core/piano';
import type { HandLandmarksInput, LandmarkPoint } from './touchDetector';

export const SPATIAL_WRIST_INDEX = 0;
export const THUMB_TIP_INDEX = 4;
export const INDEX_TIP_INDEX = 8;
export const MIDDLE_MCP_INDEX = 9;
export const MIDDLE_TIP_INDEX = 12;

export const DEFAULT_PRAYING_HOLD_MS = 600;
export const DEFAULT_PRAYING_COOLDOWN_MS = 500;
export const DEFAULT_PRAYING_MAX_WRIST_RATIO = 1.25;
export const DEFAULT_PRAYING_MAX_TIP_RATIO = 1.25;
export const DEFAULT_PINCH_THRESHOLD_RATIO = 0.38;
export const DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS = 100;
export const DEFAULT_DRAG_SMOOTHING_ALPHA = 0.35;
export const MIN_RESIZE_WIDTH = 0.35;
export const MAX_RESIZE_WIDTH = 0.94;
export const MIN_RESIZE_HEIGHT = 0.18;
export const MAX_RESIZE_HEIGHT = 0.42;
export const DEFAULT_MAX_GAP_MS = 1000;

const DEFAULT_HEIGHT_RATIO = DEFAULT_PIANO_BOX.h / DEFAULT_PIANO_BOX.w;
const MIN_REQUIRED_LANDMARKS = 21;
const MIN_HAND_SCALE = 1e-4;

export interface SpatialPoint {
  x: number;
  y: number;
}

export interface PrayingGestureState {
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
  praying: PrayingGestureState;
  doublePinch: DoublePinchGestureState;
  nextBox: PianoBox | null;
  committedBox: PianoBox | null;
  suppressTouch: boolean;
}

export interface SpatialGestureOptions {
  prayingHoldMs?: number;
  prayingCooldownMs?: number;
  prayingMaxWristRatio?: number;
  prayingMaxTipRatio?: number;
  pinchThresholdRatio?: number;
  doublePinchDebounceMs?: number;
  dragSmoothingAlpha?: number;
  maxGapMs?: number;
}

interface ParsedHandMetrics {
  readonly wrist: LandmarkPoint;
  readonly thumbTip: LandmarkPoint;
  readonly indexTip: LandmarkPoint;
  readonly middleTip: LandmarkPoint;
  readonly handScale: number;
  readonly isPinching: boolean;
  readonly pinchPoint: SpatialPoint;
}

const INACTIVE_PRAYING: PrayingGestureState = {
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

function isUprightHand(hand: ParsedHandMetrics): boolean {
  const verticalRise = hand.wrist.y - hand.middleTip.y;
  const horizontalOffset = Math.abs(hand.middleTip.x - hand.wrist.x);
  return verticalRise > 0 && verticalRise > horizontalOffset * 0.5;
}

function parseHandMetrics(
  hand: HandLandmarksInput,
  pinchThresholdRatio: number,
): ParsedHandMetrics | null {
  if (hand.landmarks.length < MIN_REQUIRED_LANDMARKS) {
    return null;
  }

  const wrist = hand.landmarks[SPATIAL_WRIST_INDEX];
  const thumbTip = hand.landmarks[THUMB_TIP_INDEX];
  const indexTip = hand.landmarks[INDEX_TIP_INDEX];
  const middleMcp = hand.landmarks[MIDDLE_MCP_INDEX];
  const middleTip = hand.landmarks[MIDDLE_TIP_INDEX];

  if (
    !isFinitePoint(wrist) ||
    !isFinitePoint(thumbTip) ||
    !isFinitePoint(indexTip) ||
    !isFinitePoint(middleMcp) ||
    !isFinitePoint(middleTip)
  ) {
    return null;
  }

  const handScale = distance2D(wrist, middleMcp);
  if (handScale < MIN_HAND_SCALE) {
    return null;
  }

  const pinchDistance = distance2D(thumbTip, indexTip);
  const isPinching = pinchDistance < pinchThresholdRatio * handScale;
  const pinchPoint: SpatialPoint = {
    x: (thumbTip.x + indexTip.x) / 2,
    y: (thumbTip.y + indexTip.y) / 2,
  };

  return {
    wrist,
    thumbTip,
    indexTip,
    middleTip,
    handScale,
    isPinching,
    pinchPoint,
  };
}

export class SpatialGestureDetector {
  private readonly prayingHoldMs: number;
  private readonly prayingCooldownMs: number;
  private readonly prayingMaxWristRatio: number;
  private readonly prayingMaxTipRatio: number;
  private readonly pinchThresholdRatio: number;
  private readonly doublePinchDebounceMs: number;
  private readonly dragSmoothingAlpha: number;
  private readonly maxGapMs: number;

  private prayingStartMs: number | null = null;
  private prayingCooldownUntilMs = Number.NEGATIVE_INFINITY;
  private doublePinchCandidateStartMs: number | null = null;
  private doublePinchActive = false;
  private lastDragBox: PianoBox | null = null;
  private lastTimestampMs: number | null = null;

  constructor(options: SpatialGestureOptions = {}) {
    this.prayingHoldMs = options.prayingHoldMs ?? DEFAULT_PRAYING_HOLD_MS;
    this.prayingCooldownMs = options.prayingCooldownMs ?? DEFAULT_PRAYING_COOLDOWN_MS;
    this.prayingMaxWristRatio = options.prayingMaxWristRatio ?? DEFAULT_PRAYING_MAX_WRIST_RATIO;
    this.prayingMaxTipRatio = options.prayingMaxTipRatio ?? DEFAULT_PRAYING_MAX_TIP_RATIO;
    this.pinchThresholdRatio = options.pinchThresholdRatio ?? DEFAULT_PINCH_THRESHOLD_RATIO;
    this.doublePinchDebounceMs = options.doublePinchDebounceMs ?? DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS;
    this.dragSmoothingAlpha = clamp(
      options.dragSmoothingAlpha ?? DEFAULT_DRAG_SMOOTHING_ALPHA,
      0.05,
      1,
    );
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
        praying: INACTIVE_PRAYING,
        doublePinch: INACTIVE_DOUBLE_PINCH,
        nextBox: null,
        committedBox: null,
        suppressTouch:
          this.doublePinchActive ||
          this.prayingStartMs !== null ||
          (this.lastTimestampMs !== null && this.lastTimestampMs < this.prayingCooldownUntilMs),
      };
    }

    let gapCommittedBox: PianoBox | null = null;
    let gapEndedPinch = false;

    if (this.lastTimestampMs !== null && timestampMs - this.lastTimestampMs > this.maxGapMs) {
      this.prayingStartMs = null;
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
      const metrics = parseHandMetrics(hand, this.pinchThresholdRatio);
      if (metrics) {
        parsedHands.push(metrics);
      }
    }

    if (parsedHands.length !== 2) {
      return this.handleNonTwoHands(timestampMs, gapEndedPinch, gapCommittedBox);
    }

    const firstHand = parsedHands[0];
    const secondHand = parsedHands[1];
    if (!firstHand || !secondHand) {
      return this.handleNonTwoHands(timestampMs, gapEndedPinch, gapCommittedBox);
    }

    const inPrayingCooldown = timestampMs < this.prayingCooldownUntilMs;
    const isBothPinching = firstHand.isPinching && secondHand.isPinching;
    const [leftPinch, rightPinch] =
      firstHand.pinchPoint.x <= secondHand.pinchPoint.x
        ? [firstHand.pinchPoint, secondHand.pinchPoint]
        : [secondHand.pinchPoint, firstHand.pinchPoint];
    const pinchMidpoint: SpatialPoint = {
      x: (leftPinch.x + rightPinch.x) / 2,
      y: (leftPinch.y + rightPinch.y) / 2,
    };

    const avgHandScale = (firstHand.handScale + secondHand.handScale) / 2;
    const wristDist = distance2D(firstHand.wrist, secondHand.wrist);
    const tipDist = distance2D(firstHand.middleTip, secondHand.middleTip);
    const isPrayingPosture =
      isUprightHand(firstHand) &&
      isUprightHand(secondHand) &&
      wristDist <= this.prayingMaxWristRatio * avgHandScale &&
      tipDist <= this.prayingMaxTipRatio * avgHandScale;

    const prayingCenter: SpatialPoint = {
      x:
        (firstHand.wrist.x + secondHand.wrist.x + firstHand.middleTip.x + secondHand.middleTip.x) /
        4,
      y:
        (firstHand.wrist.y + secondHand.wrist.y + firstHand.middleTip.y + secondHand.middleTip.y) /
        4,
    };

    if (this.doublePinchActive) {
      this.prayingStartMs = null;

      if (isBothPinching) {
        const nextBox = this.computeSmoothedDragBox(
          currentBox,
          leftPinch,
          rightPinch,
          pinchMidpoint,
        );
        return {
          praying: INACTIVE_PRAYING,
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
        praying: INACTIVE_PRAYING,
        doublePinch: {
          active: false,
          endedThisFrame: true,
          leftPinch: null,
          rightPinch: null,
          midpoint: null,
        },
        nextBox: null,
        committedBox: finalBox,
        suppressTouch: inPrayingCooldown,
      };
    }

    if (this.prayingStartMs !== null) {
      this.doublePinchCandidateStartMs = null;

      if (!isPrayingPosture) {
        this.prayingStartMs = null;
        return {
          praying: INACTIVE_PRAYING,
          doublePinch: gapEndedPinch
            ? { ...INACTIVE_DOUBLE_PINCH, endedThisFrame: true }
            : INACTIVE_DOUBLE_PINCH,
          nextBox: null,
          committedBox: gapCommittedBox,
          suppressTouch: inPrayingCooldown,
        };
      }

      const elapsed = timestampMs - this.prayingStartMs;
      const progress = clamp(this.prayingHoldMs > 0 ? elapsed / this.prayingHoldMs : 1, 0, 1);

      if (elapsed >= this.prayingHoldMs) {
        const anchoredBox = clampPianoBox({
          cx: prayingCenter.x,
          cy: prayingCenter.y,
          w: currentBox.w,
          h: currentBox.h,
        });
        this.prayingStartMs = null;
        this.prayingCooldownUntilMs = timestampMs + this.prayingCooldownMs;

        return {
          praying: {
            active: false,
            progress: 1,
            center: prayingCenter,
            confirmedThisFrame: true,
          },
          doublePinch: gapEndedPinch
            ? { ...INACTIVE_DOUBLE_PINCH, endedThisFrame: true }
            : INACTIVE_DOUBLE_PINCH,
          nextBox: anchoredBox,
          committedBox: anchoredBox,
          suppressTouch: true,
        };
      }

      return {
        praying: {
          active: true,
          progress,
          center: prayingCenter,
          confirmedThisFrame: false,
        },
        doublePinch: gapEndedPinch
          ? { ...INACTIVE_DOUBLE_PINCH, endedThisFrame: true }
          : INACTIVE_DOUBLE_PINCH,
        nextBox: null,
        committedBox: gapCommittedBox,
        suppressTouch: true,
      };
    }

    if (isBothPinching) {
      this.prayingStartMs = null;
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
          praying: INACTIVE_PRAYING,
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
        praying: INACTIVE_PRAYING,
        doublePinch: gapEndedPinch
          ? { ...INACTIVE_DOUBLE_PINCH, endedThisFrame: true }
          : INACTIVE_DOUBLE_PINCH,
        nextBox: null,
        committedBox: gapCommittedBox,
        suppressTouch: inPrayingCooldown,
      };
    }

    this.doublePinchCandidateStartMs = null;

    if (isPrayingPosture && !inPrayingCooldown) {
      this.prayingStartMs = timestampMs;
      const immediateConfirm = this.prayingHoldMs <= 0;
      if (immediateConfirm) {
        const anchoredBox = clampPianoBox({
          cx: prayingCenter.x,
          cy: prayingCenter.y,
          w: currentBox.w,
          h: currentBox.h,
        });
        this.prayingStartMs = null;
        this.prayingCooldownUntilMs = timestampMs + this.prayingCooldownMs;
        return {
          praying: {
            active: false,
            progress: 1,
            center: prayingCenter,
            confirmedThisFrame: true,
          },
          doublePinch: INACTIVE_DOUBLE_PINCH,
          nextBox: anchoredBox,
          committedBox: anchoredBox,
          suppressTouch: true,
        };
      }

      return {
        praying: {
          active: true,
          progress: 0,
          center: prayingCenter,
          confirmedThisFrame: false,
        },
        doublePinch: gapEndedPinch
          ? { ...INACTIVE_DOUBLE_PINCH, endedThisFrame: true }
          : INACTIVE_DOUBLE_PINCH,
        nextBox: null,
        committedBox: gapCommittedBox,
        suppressTouch: true,
      };
    }

    return {
      praying: INACTIVE_PRAYING,
      doublePinch: gapEndedPinch
        ? { ...INACTIVE_DOUBLE_PINCH, endedThisFrame: true }
        : INACTIVE_DOUBLE_PINCH,
      nextBox: null,
      committedBox: gapCommittedBox,
      suppressTouch: inPrayingCooldown,
    };
  }

  reset(): void {
    this.prayingStartMs = null;
    this.prayingCooldownUntilMs = Number.NEGATIVE_INFINITY;
    this.doublePinchCandidateStartMs = null;
    this.doublePinchActive = false;
    this.lastDragBox = null;
    this.lastTimestampMs = null;
  }

  private handleNonTwoHands(
    timestampMs: number,
    gapEndedPinch: boolean,
    gapCommittedBox: PianoBox | null,
  ): SpatialGestureResult {
    this.prayingStartMs = null;
    this.doublePinchCandidateStartMs = null;

    let endedThisFrame = gapEndedPinch;
    let committedBox = gapCommittedBox;

    if (this.doublePinchActive) {
      this.doublePinchActive = false;
      endedThisFrame = true;
      committedBox = this.lastDragBox;
      this.lastDragBox = null;
    }

    return {
      praying: INACTIVE_PRAYING,
      doublePinch: endedThisFrame
        ? { ...INACTIVE_DOUBLE_PINCH, endedThisFrame: true }
        : INACTIVE_DOUBLE_PINCH,
      nextBox: null,
      committedBox,
      suppressTouch: timestampMs < this.prayingCooldownUntilMs,
    };
  }

  private computeSmoothedDragBox(
    currentBox: PianoBox,
    leftPinch: SpatialPoint,
    rightPinch: SpatialPoint,
    midpoint: SpatialPoint,
  ): PianoBox {
    const spanX = Math.abs(rightPinch.x - leftPinch.x);
    const targetW = clamp(spanX, MIN_RESIZE_WIDTH, MAX_RESIZE_WIDTH);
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
