import type { HandLandmarksInput, LandmarkPoint } from './touchDetector';

export const DEFAULT_MENU_DWELL_MS = 700;
export const DEFAULT_MENU_PINCH_MIN_HOVER_MS = 120;
export const DEFAULT_MENU_COOLDOWN_MS = 650;
export const DEFAULT_MENU_PINCH_THRESHOLD_RATIO = 0.38;

const WRIST_INDEX = 0;
const THUMB_TIP_INDEX = 4;
const INDEX_TIP_INDEX = 8;
const MIDDLE_MCP_INDEX = 9;
const MIN_REQUIRED_LANDMARKS = 21;
const MIN_HAND_SCALE = 1e-4;

export interface MenuTargetRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MenuBoundsRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MenuGestureCursor {
  x: number;
  y: number;
}

export interface MenuGestureResult {
  activeTargetId: string | null;
  progress: number;
  triggeredTargetId: string | null;
  cursor: MenuGestureCursor | null;
  isOverMenu: boolean;
  suppressTouch: boolean;
}

export interface MenuGestureControllerOptions {
  dwellMs?: number;
  pinchMinHoverMs?: number;
  cooldownMs?: number;
  pinchThresholdRatio?: number;
}

export interface MenuGestureUpdateParams {
  hands: readonly HandLandmarksInput[];
  targets: readonly MenuTargetRect[];
  menuBounds?: MenuBoundsRect | null;
  timestampMs: number;
  enabled: boolean;
  spatialGestureActive: boolean;
}

interface ParsedMenuCandidate {
  readonly cursor: MenuGestureCursor;
  readonly isPinching: boolean;
  readonly hitTarget: MenuTargetRect | null;
  readonly isOverMenu: boolean;
}

const INACTIVE_RESULT: MenuGestureResult = {
  activeTargetId: null,
  progress: 0,
  triggeredTargetId: null,
  cursor: null,
  isOverMenu: false,
  suppressTouch: false,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isFinitePoint(point: LandmarkPoint | undefined): point is LandmarkPoint {
  return point !== undefined && Number.isFinite(point.x) && Number.isFinite(point.y);
}

function isPointInRect(point: MenuGestureCursor, rect: MenuBoundsRect | null | undefined): boolean {
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    return false;
  }
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

function findHitTarget(
  cursor: MenuGestureCursor,
  targets: readonly MenuTargetRect[],
): MenuTargetRect | null {
  for (const target of targets) {
    if (isPointInRect(cursor, target)) {
      return target;
    }
  }
  return null;
}

function parseMenuCandidate(
  hand: HandLandmarksInput,
  targets: readonly MenuTargetRect[],
  menuBounds: MenuBoundsRect | null | undefined,
  pinchThresholdRatio: number,
): ParsedMenuCandidate | null {
  if (hand.landmarks.length < MIN_REQUIRED_LANDMARKS) {
    return null;
  }

  const wrist = hand.landmarks[WRIST_INDEX];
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

  const handScale = Math.hypot(wrist.x - middleMcp.x, wrist.y - middleMcp.y);
  if (handScale < MIN_HAND_SCALE) {
    return null;
  }

  const cursor: MenuGestureCursor = { x: indexTip.x, y: indexTip.y };
  const pinchDist = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y);
  const isPinching = pinchDist < pinchThresholdRatio * handScale;
  const hitTarget = findHitTarget(cursor, targets);
  const isOverMenu = hitTarget !== null || isPointInRect(cursor, menuBounds);

  return {
    cursor,
    isPinching,
    hitTarget,
    isOverMenu,
  };
}

function pickHighestCandidate(
  candidates: readonly ParsedMenuCandidate[],
): ParsedMenuCandidate | null {
  let best: ParsedMenuCandidate | null = null;
  for (const candidate of candidates) {
    if (!best || candidate.cursor.y < best.cursor.y) {
      best = candidate;
    }
  }
  return best;
}

export class MenuGestureController {
  private readonly dwellMs: number;
  private readonly pinchMinHoverMs: number;
  private readonly cooldownMs: number;
  private readonly pinchThresholdRatio: number;

  private hoveredTargetId: string | null = null;
  private hoverStartMs: number | null = null;
  private cooldownUntilMs = Number.NEGATIVE_INFINITY;
  private lastTimestampMs: number | null = null;

  constructor(options: MenuGestureControllerOptions = {}) {
    this.dwellMs = options.dwellMs ?? DEFAULT_MENU_DWELL_MS;
    this.pinchMinHoverMs = options.pinchMinHoverMs ?? DEFAULT_MENU_PINCH_MIN_HOVER_MS;
    this.cooldownMs = options.cooldownMs ?? DEFAULT_MENU_COOLDOWN_MS;
    this.pinchThresholdRatio = options.pinchThresholdRatio ?? DEFAULT_MENU_PINCH_THRESHOLD_RATIO;
  }

  update(params: MenuGestureUpdateParams): MenuGestureResult {
    const { hands, targets, menuBounds, timestampMs, enabled, spatialGestureActive } = params;

    if (!enabled || spatialGestureActive) {
      this.hoveredTargetId = null;
      this.hoverStartMs = null;
      return INACTIVE_RESULT;
    }

    if (
      !Number.isFinite(timestampMs) ||
      (this.lastTimestampMs !== null && timestampMs < this.lastTimestampMs)
    ) {
      return INACTIVE_RESULT;
    }

    this.lastTimestampMs = timestampMs;

    const candidates: ParsedMenuCandidate[] = [];
    for (const hand of hands) {
      const parsed = parseMenuCandidate(hand, targets, menuBounds, this.pinchThresholdRatio);
      if (parsed) {
        candidates.push(parsed);
      }
    }

    if (candidates.length === 0) {
      this.hoveredTargetId = null;
      this.hoverStartMs = null;
      return INACTIVE_RESULT;
    }

    const overMenuCandidates = candidates.filter((candidate) => candidate.isOverMenu);
    const active = pickHighestCandidate(
      overMenuCandidates.length > 0 ? overMenuCandidates : candidates,
    );

    if (!active) {
      this.hoveredTargetId = null;
      this.hoverStartMs = null;
      return INACTIVE_RESULT;
    }

    if (!active.isOverMenu) {
      this.hoveredTargetId = null;
      this.hoverStartMs = null;
      return {
        activeTargetId: null,
        progress: 0,
        triggeredTargetId: null,
        cursor: active.cursor,
        isOverMenu: false,
        suppressTouch: false,
      };
    }

    if (!active.hitTarget) {
      this.hoveredTargetId = null;
      this.hoverStartMs = null;
      return {
        activeTargetId: null,
        progress: 0,
        triggeredTargetId: null,
        cursor: active.cursor,
        isOverMenu: true,
        suppressTouch: true,
      };
    }

    if (timestampMs < this.cooldownUntilMs) {
      this.hoveredTargetId = null;
      this.hoverStartMs = null;
      return {
        activeTargetId: active.hitTarget.id,
        progress: 0,
        triggeredTargetId: null,
        cursor: active.cursor,
        isOverMenu: true,
        suppressTouch: true,
      };
    }

    if (this.hoveredTargetId !== active.hitTarget.id || this.hoverStartMs === null) {
      this.hoveredTargetId = active.hitTarget.id;
      this.hoverStartMs = timestampMs;

      if (this.dwellMs <= 0 || (this.pinchMinHoverMs <= 0 && active.isPinching)) {
        const triggeredId = active.hitTarget.id;
        this.hoveredTargetId = null;
        this.hoverStartMs = null;
        this.cooldownUntilMs = timestampMs + this.cooldownMs;
        return {
          activeTargetId: triggeredId,
          progress: 1,
          triggeredTargetId: triggeredId,
          cursor: active.cursor,
          isOverMenu: true,
          suppressTouch: true,
        };
      }

      return {
        activeTargetId: active.hitTarget.id,
        progress: 0,
        triggeredTargetId: null,
        cursor: active.cursor,
        isOverMenu: true,
        suppressTouch: true,
      };
    }

    const elapsed = timestampMs - this.hoverStartMs;
    const progress = clamp(this.dwellMs > 0 ? elapsed / this.dwellMs : 1, 0, 1);
    const shouldTrigger =
      elapsed >= this.dwellMs || (active.isPinching && elapsed >= this.pinchMinHoverMs);

    if (shouldTrigger) {
      const triggeredId = active.hitTarget.id;
      this.hoveredTargetId = null;
      this.hoverStartMs = null;
      this.cooldownUntilMs = timestampMs + this.cooldownMs;
      return {
        activeTargetId: triggeredId,
        progress: 1,
        triggeredTargetId: triggeredId,
        cursor: active.cursor,
        isOverMenu: true,
        suppressTouch: true,
      };
    }

    return {
      activeTargetId: active.hitTarget.id,
      progress,
      triggeredTargetId: null,
      cursor: active.cursor,
      isOverMenu: true,
      suppressTouch: true,
    };
  }

  reset(): void {
    this.hoveredTargetId = null;
    this.hoverStartMs = null;
    this.cooldownUntilMs = Number.NEGATIVE_INFINITY;
    this.lastTimestampMs = null;
  }
}
