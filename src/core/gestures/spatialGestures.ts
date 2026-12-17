import { DEFAULT_PIANO_BOX, MAX_PIANO_BOX_WIDTH, clampPianoBox, type PianoBox } from '@/core/piano';
import type { HandLandmarksInput, LandmarkPoint } from './touchDetector';

export const SPATIAL_WRIST_INDEX = 0;
export const THUMB_TIP_INDEX = 4;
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

export const DEFAULT_PINCH_THRESHOLD_RATIO = 0.38;
export const DEFAULT_OK_FINGER_WRIST_EXTENSION_RATIO = 1.15;
export const DEFAULT_OK_FINGER_MCP_EXTENSION_RATIO = 1.35;
export const DEFAULT_OK_FINGER_PINCH_CLEARANCE_RATIO = 0.45;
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

const OK_EXTENDED_FINGER_CHAINS: ReadonlyArray<readonly [number, number, number]> = [
  [MIDDLE_MCP_INDEX, MIDDLE_PIP_INDEX, MIDDLE_TIP_INDEX],
  [RING_MCP_INDEX, RING_PIP_INDEX, RING_TIP_INDEX],
  [PINKY_MCP_INDEX, PINKY_PIP_INDEX, PINKY_TIP_INDEX],
];

export interface SpatialPoint {
  x: number;
  y: number;
}

export interface DoublePinchGestureState {
  active: boolean;
  endedThisFrame: boolean;
  leftPinch: SpatialPoint | null;
  rightPinch: SpatialPoint | null;
  midpoint: SpatialPoint | null;
}

export interface SpatialGestureResult {
  doublePinch: DoublePinchGestureState;
  nextBox: PianoBox | null;
  committedBox: PianoBox | null;
  suppressTouch: boolean;
}

export interface SpatialGestureOptions {
  pinchThresholdRatio?: number;
  okFingerWristExtensionRatio?: number;
  okFingerMcpExtensionRatio?: number;
  okFingerPinchClearanceRatio?: number;
  doublePinchDebounceMs?: number;
  dragSmoothingAlpha?: number;
  pinchMinSpanX?: number;
  pinchMaxSpanX?: number;
  maxGapMs?: number;
}

interface ParsedHandMetrics {
  readonly isPinching: boolean;
  readonly pinchPoint: SpatialPoint;
}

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

function areThreeOpenFingersExtended(
  landmarks: readonly LandmarkPoint[],
  wrist: LandmarkPoint,
  pinchPoint: SpatialPoint,
  handScale: number,
  options: {
    wristExtensionRatio: number;
    mcpExtensionRatio: number;
    pinchClearanceRatio: number;
  },
): boolean {
  for (const [mcpIdx, pipIdx, tipIdx] of OK_EXTENDED_FINGER_CHAINS) {
    const mcp = landmarks[mcpIdx];
    const pip = landmarks[pipIdx];
    const tip = landmarks[tipIdx];
    if (!isFinitePoint(mcp) || !isFinitePoint(pip) || !isFinitePoint(tip)) {
      return false;
    }

    const tipWristDist = distance2D(tip, wrist);
    const pipWristDist = distance2D(pip, wrist);
    if (tipWristDist <= pipWristDist * options.wristExtensionRatio) {
      return false;
    }

    const tipMcpDist = distance2D(tip, mcp);
    const pipMcpDist = distance2D(pip, mcp);
    if (tipMcpDist <= pipMcpDist * options.mcpExtensionRatio) {
      return false;
    }

    if (distance2D(tip, pinchPoint) <= options.pinchClearanceRatio * handScale) {
      return false;
    }
  }

  return true;
}

function parseHandMetrics(
  hand: HandLandmarksInput,
  options: {
    pinchThresholdRatio: number;
    wristExtensionRatio: number;
    mcpExtensionRatio: number;
    pinchClearanceRatio: number;
  },
): ParsedHandMetrics | null {
  if (hand.landmarks.length < MIN_REQUIRED_LANDMARKS) {
    return null;
  }

  const wrist = hand.landmarks[SPATIAL_WRIST_INDEX];
  const thumbTip = hand.landmarks[THUMB_TIP_INDEX];
  const indexTip = hand.landmarks[INDEX_TIP_INDEX];
  const middleMcp = hand.landmarks[MIDDLE_MCP_INDEX];

  if (
    !isFinitePoint(wrist) ||
    !isFinitePoint(thumbTip) ||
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
  const isThumbIndexPinched = pinchDistance < options.pinchThresholdRatio * handScale;
  const pinchPoint: SpatialPoint = {
    x: (thumbTip.x + indexTip.x) / 2,
    y: (thumbTip.y + indexTip.y) / 2,
  };

  const isPinching =
    isThumbIndexPinched &&
    areThreeOpenFingersExtended(hand.landmarks, wrist, pinchPoint, handScale, {
      wristExtensionRatio: options.wristExtensionRatio,
      mcpExtensionRatio: options.mcpExtensionRatio,
      pinchClearanceRatio: options.pinchClearanceRatio,
    });

  return {
    isPinching,
    pinchPoint,
  };
}

export class SpatialGestureDetector {
  private readonly pinchThresholdRatio: number;
  private readonly wristExtensionRatio: number;
  private readonly mcpExtensionRatio: number;
  private readonly pinchClearanceRatio: number;
  private readonly doublePinchDebounceMs: number;
  private readonly dragSmoothingAlpha: number;
  private readonly pinchMinSpanX: number;
  private readonly pinchMaxSpanX: number;
  private readonly maxGapMs: number;

  private doublePinchCandidateStartMs: number | null = null;
  private doublePinchActive = false;
  private lastDragBox: PianoBox | null = null;
  private lastTimestampMs: number | null = null;

  constructor(options: SpatialGestureOptions = {}) {
    this.pinchThresholdRatio = options.pinchThresholdRatio ?? DEFAULT_PINCH_THRESHOLD_RATIO;
    this.wristExtensionRatio =
      options.okFingerWristExtensionRatio ?? DEFAULT_OK_FINGER_WRIST_EXTENSION_RATIO;
    this.mcpExtensionRatio =
      options.okFingerMcpExtensionRatio ?? DEFAULT_OK_FINGER_MCP_EXTENSION_RATIO;
    this.pinchClearanceRatio =
      options.okFingerPinchClearanceRatio ?? DEFAULT_OK_FINGER_PINCH_CLEARANCE_RATIO;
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
        doublePinch: INACTIVE_DOUBLE_PINCH,
        nextBox: null,
        committedBox: null,
        suppressTouch: this.doublePinchActive,
      };
    }

    let gapCommittedBox: PianoBox | null = null;
    let gapEndedPinch = false;

    if (this.lastTimestampMs !== null && timestampMs - this.lastTimestampMs > this.maxGapMs) {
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
        wristExtensionRatio: this.wristExtensionRatio,
        mcpExtensionRatio: this.mcpExtensionRatio,
        pinchClearanceRatio: this.pinchClearanceRatio,
      });
      if (metrics) {
        parsedHands.push(metrics);
      }
    }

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
          if (isBothPinching) {
            const nextBox = this.computeSmoothedDragBox(
              currentBox,
              leftPinch,
              rightPinch,
              pinchMidpoint,
            );
            return {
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
            doublePinch: {
              active: false,
              endedThisFrame: true,
              leftPinch: null,
              rightPinch: null,
              midpoint: null,
            },
            nextBox: null,
            committedBox: finalBox,
            suppressTouch: false,
          };
        }

        if (isBothPinching) {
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
            doublePinch: gapEndedPinch
              ? { ...INACTIVE_DOUBLE_PINCH, endedThisFrame: true }
              : INACTIVE_DOUBLE_PINCH,
            nextBox: null,
            committedBox: gapCommittedBox,
            suppressTouch: false,
          };
        }
      }
    }

    this.doublePinchCandidateStartMs = null;

    if (this.doublePinchActive) {
      const finalBox = this.lastDragBox;
      this.doublePinchActive = false;
      this.lastDragBox = null;

      return {
        doublePinch: { ...INACTIVE_DOUBLE_PINCH, endedThisFrame: true },
        nextBox: null,
        committedBox: finalBox,
        suppressTouch: false,
      };
    }

    return {
      doublePinch: gapEndedPinch
        ? { ...INACTIVE_DOUBLE_PINCH, endedThisFrame: true }
        : INACTIVE_DOUBLE_PINCH,
      nextBox: null,
      committedBox: gapCommittedBox,
      suppressTouch: false,
    };
  }

  reset(): void {
    this.doublePinchCandidateStartMs = null;
    this.doublePinchActive = false;
    this.lastDragBox = null;
    this.lastTimestampMs = null;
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
