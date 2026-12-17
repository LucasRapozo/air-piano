import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS,
  MAX_RESIZE_HEIGHT,
  MAX_RESIZE_WIDTH,
  MIN_RESIZE_HEIGHT,
  MIN_RESIZE_WIDTH,
  SpatialGestureDetector,
  type HandLandmarksInput,
  type LandmarkPoint,
} from '@/core/gestures';
import { DEFAULT_PIANO_BOX, type PianoBox } from '@/core/piano';

type PinchPosture = 'ok' | 'curledOthers' | 'curledPinky' | 'clusteredOnPinch' | 'nonPinch';

interface OkHandSpec {
  id: string;
  posture: PinchPosture;
  pinchX: number;
  pinchY: number;
  rotationRad?: number;
  handScale?: number;
}

function rotateOffset(dx: number, dy: number, angleRad: number): { x: number; y: number } {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return {
    x: dx * cos - dy * sin,
    y: dx * sin + dy * cos,
  };
}

function createOkHand(spec: OkHandSpec): HandLandmarksInput {
  const hs = spec.handScale ?? 0.12;
  const angle = spec.rotationRad ?? 0;
  const localPinchX = -0.35 * hs;
  const localPinchY = -0.35 * hs;
  const rotatedPinchOffset = rotateOffset(localPinchX, localPinchY, angle);
  const palmOriginX = spec.pinchX - rotatedPinchOffset.x;
  const palmOriginY = spec.pinchY - rotatedPinchOffset.y;

  const toWorld = (lx: number, ly: number): LandmarkPoint => {
    const r = rotateOffset(lx * hs, ly * hs, angle);
    return {
      x: palmOriginX + r.x,
      y: palmOriginY + r.y,
      z: 0,
    };
  };

  const landmarks: LandmarkPoint[] = Array.from({ length: 21 }, () => toWorld(0, 1));
  landmarks[0] = toWorld(0, 1);
  landmarks[9] = toWorld(0, 0);

  const pinchHalfGap = spec.posture === 'nonPinch' ? 0.35 : 0.06;
  landmarks[4] = toWorld(-0.35 - pinchHalfGap, -0.35);
  landmarks[8] = toWorld(-0.35 + pinchHalfGap, -0.35);

  const fingerColumns: ReadonlyArray<
    readonly [
      mcp: number,
      pip: number,
      tip: number,
      mx: number,
      my: number,
      px: number,
      py: number,
      tx: number,
      ty: number,
    ]
  > = [
    [9, 10, 12, 0, 0, 0.15, -0.55, 0.3, -1.05],
    [13, 14, 16, 0.32, 0.04, 0.45, -0.5, 0.58, -1.0],
    [17, 18, 20, 0.62, 0.12, 0.72, -0.4, 0.82, -0.9],
  ];

  for (const [mcpIdx, pipIdx, tipIdx, mx, my, px, py, tx, ty] of fingerColumns) {
    landmarks[mcpIdx] = toWorld(mx, my);
    landmarks[pipIdx] = toWorld(px, py);
    if (spec.posture === 'curledOthers') {
      landmarks[tipIdx] = toWorld(mx, my + 0.15);
    } else if (spec.posture === 'curledPinky' && tipIdx === 20) {
      landmarks[tipIdx] = toWorld(mx, my + 0.15);
    } else if (spec.posture === 'clusteredOnPinch') {
      landmarks[mcpIdx] = toWorld(-0.3, 0.25);
      landmarks[pipIdx] = toWorld(-0.32, -0.05);
      landmarks[tipIdx] = toWorld(-0.33, -0.32);
    } else {
      landmarks[tipIdx] = toWorld(tx, ty);
    }
  }

  return { id: spec.id, landmarks };
}

describe('SpatialGestureDetector', () => {
  it('maps double pinch across safe camera bounds up to max edge-to-edge width (0.96) and commits on release', () => {
    const detector = new SpatialGestureDetector();
    const leftSafeEdge = createOkHand({
      id: 'Left',
      posture: 'ok',
      pinchX: 0.16,
      pinchY: 0.62,
    });
    const rightSafeEdge = createOkHand({
      id: 'Right',
      posture: 'ok',
      pinchX: 0.84,
      pinchY: 0.62,
    });

    const initial = detector.update([leftSafeEdge, rightSafeEdge], DEFAULT_PIANO_BOX, 0);
    expect(initial.doublePinch.active).toBe(false);
    expect(initial.nextBox).toBeNull();
    expect(initial.committedBox).toBeNull();

    let t = DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS;
    const activeStart = detector.update([leftSafeEdge, rightSafeEdge], DEFAULT_PIANO_BOX, t);
    expect(activeStart.doublePinch.active).toBe(true);
    expect(activeStart.suppressTouch).toBe(true);
    expect(activeStart.nextBox).not.toBeNull();
    expect(activeStart.committedBox).toBeNull();

    let currentBox = activeStart.nextBox ?? DEFAULT_PIANO_BOX;
    for (let step = 0; step < 30; step += 1) {
      t += 16;
      const dragRes = detector.update([leftSafeEdge, rightSafeEdge], currentBox, t);
      expect(dragRes.doublePinch.active).toBe(true);
      expect(dragRes.committedBox).toBeNull();
      if (dragRes.nextBox) {
        currentBox = dragRes.nextBox;
      }
    }

    // Reaches max edge-to-edge width 0.96 even with pinches at 0.16 and 0.84 (span = 0.68)
    expect(currentBox.w).toBeCloseTo(MAX_RESIZE_WIDTH, 3);
    expect(currentBox.w).toBeLessThanOrEqual(0.96);
    expect(currentBox.cx).toBeCloseTo(0.5, 3);
    expect(currentBox.h).toBeGreaterThanOrEqual(MIN_RESIZE_HEIGHT);
    expect(currentBox.h).toBeLessThanOrEqual(MAX_RESIZE_HEIGHT);

    // Move pinches narrow and higher to shrink within MIN_RESIZE_WIDTH
    const narrowLeft = createOkHand({
      id: 'Left',
      posture: 'ok',
      pinchX: 0.36,
      pinchY: 0.44,
    });
    const narrowRight = createOkHand({
      id: 'Right',
      posture: 'ok',
      pinchX: 0.5,
      pinchY: 0.44,
    });
    for (let step = 0; step < 25; step += 1) {
      t += 16;
      const shrinkRes = detector.update([narrowLeft, narrowRight], currentBox, t);
      if (shrinkRes.nextBox) {
        currentBox = shrinkRes.nextBox;
      }
    }
    expect(currentBox.w).toBeCloseTo(MIN_RESIZE_WIDTH, 3);
    expect(currentBox.cx).toBeLessThan(0.5);
    expect(currentBox.cy).toBeLessThan(0.5);

    const released = detector.update(
      [
        createOkHand({ id: 'Left', posture: 'nonPinch', pinchX: 0.36, pinchY: 0.44 }),
        createOkHand({ id: 'Right', posture: 'nonPinch', pinchX: 0.5, pinchY: 0.44 }),
      ],
      currentBox,
      t + 16,
    );
    expect(released.doublePinch.active).toBe(false);
    expect(released.doublePinch.endedThisFrame).toBe(true);
    expect(released.committedBox).toEqual(currentBox);
    expect(released.suppressTouch).toBe(false);
  });

  it('does not activate double pinch when only one hand is pinching or only one hand is present', () => {
    const detector = new SpatialGestureDetector();

    const oneHandPinch = createOkHand({
      id: 'Right',
      posture: 'ok',
      pinchX: 0.6,
      pinchY: 0.6,
    });
    const nonPinchHand = createOkHand({
      id: 'Left',
      posture: 'nonPinch',
      pinchX: 0.3,
      pinchY: 0.6,
    });

    const singleHandRes = detector.update([oneHandPinch], DEFAULT_PIANO_BOX, 0);
    const singleHandLater = detector.update([oneHandPinch], DEFAULT_PIANO_BOX, 200);
    expect(singleHandRes.doublePinch.active).toBe(false);
    expect(singleHandLater.doublePinch.active).toBe(false);
    expect(singleHandLater.suppressTouch).toBe(false);

    const twoHandsOnePinch = detector.update([nonPinchHand, oneHandPinch], DEFAULT_PIANO_BOX, 400);
    const twoHandsOnePinchLater = detector.update(
      [nonPinchHand, oneHandPinch],
      DEFAULT_PIANO_BOX,
      600,
    );
    expect(twoHandsOnePinch.doublePinch.active).toBe(false);
    expect(twoHandsOnePinchLater.doublePinch.active).toBe(false);
    expect(twoHandsOnePinchLater.suppressTouch).toBe(false);
  });

  it('handles backward timestamps, large time gaps during active drag, and reset()', () => {
    const detector = new SpatialGestureDetector({ maxGapMs: 500 });
    const pinchPair = [
      createOkHand({ id: 'Left', posture: 'ok', pinchX: 0.25, pinchY: 0.55 }),
      createOkHand({ id: 'Right', posture: 'ok', pinchX: 0.75, pinchY: 0.55 }),
    ];

    detector.update(pinchPair, DEFAULT_PIANO_BOX, 100);
    const active = detector.update(pinchPair, DEFAULT_PIANO_BOX, 220);
    expect(active.doublePinch.active).toBe(true);

    // Out-of-order timestamp preserves suppression without corrupting state
    const backward = detector.update(pinchPair, active.nextBox ?? DEFAULT_PIANO_BOX, 200);
    expect(backward.doublePinch.active).toBe(false);
    expect(backward.suppressTouch).toBe(true);

    // Large timestamp gap commits active drag cleanly
    const afterGap = detector.update([], active.nextBox ?? DEFAULT_PIANO_BOX, 1200);
    expect(afterGap.doublePinch.endedThisFrame).toBe(true);
    expect(afterGap.committedBox).toEqual(active.nextBox);

    // reset() clears active drag cleanly
    let box: PianoBox = DEFAULT_PIANO_BOX;
    detector.update(pinchPair, box, 1300);
    const restarted = detector.update(pinchPair, box, 1450);
    expect(restarted.doublePinch.active).toBe(true);
    box = restarted.nextBox ?? box;
    detector.reset();
    const afterReset = detector.update(pinchPair, box, 50);
    expect(afterReset.doublePinch.active).toBe(false);
    expect(afterReset.suppressTouch).toBe(false);
  });

  it('activates OK-sign double pinch regardless of hand rotation (frontal, 90deg, and 180deg overhead)', () => {
    for (const angle of [0, Math.PI / 2, Math.PI]) {
      const detector = new SpatialGestureDetector();
      const rotatedHands = [
        createOkHand({
          id: 'Left',
          posture: 'ok',
          pinchX: 0.25,
          pinchY: 0.52,
          rotationRad: angle,
        }),
        createOkHand({
          id: 'Right',
          posture: 'ok',
          pinchX: 0.75,
          pinchY: 0.52,
          rotationRad: angle,
        }),
      ];

      detector.update(rotatedHands, DEFAULT_PIANO_BOX, 0);
      const active = detector.update(
        rotatedHands,
        DEFAULT_PIANO_BOX,
        DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS,
      );
      expect(active.doublePinch.active).toBe(true);
      expect(active.suppressTouch).toBe(true);
      expect(active.doublePinch.midpoint?.x).toBeCloseTo(0.5, 5);
      expect(active.doublePinch.midpoint?.y).toBeCloseTo(0.52, 5);
    }
  });

  it('rejects double pinch when middle, ring, or pinky fingers are closed or clustered on the pinch point', () => {
    const invalidPostures: PinchPosture[] = ['curledOthers', 'curledPinky', 'clusteredOnPinch'];

    for (const invalidPosture of invalidPostures) {
      const detector = new SpatialGestureDetector();
      const leftOk = createOkHand({ id: 'Left', posture: 'ok', pinchX: 0.28, pinchY: 0.55 });
      const rightInvalid = createOkHand({
        id: 'Right',
        posture: invalidPosture,
        pinchX: 0.72,
        pinchY: 0.55,
      });

      const bothInvalid = [
        createOkHand({ id: 'Left', posture: invalidPosture, pinchX: 0.28, pinchY: 0.55 }),
        rightInvalid,
      ];

      detector.update(bothInvalid, DEFAULT_PIANO_BOX, 0);
      const resBoth = detector.update(
        bothInvalid,
        DEFAULT_PIANO_BOX,
        DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS + 100,
      );
      expect(resBoth.doublePinch.active).toBe(false);
      expect(resBoth.suppressTouch).toBe(false);

      // Even if one hand forms OK and the other hand has one curled/clustered finger, stays inactive
      detector.update([leftOk, rightInvalid], DEFAULT_PIANO_BOX, 300);
      const resMixed = detector.update(
        [leftOk, rightInvalid],
        DEFAULT_PIANO_BOX,
        300 + DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS + 100,
      );
      expect(resMixed.doublePinch.active).toBe(false);
      expect(resMixed.suppressTouch).toBe(false);
    }
  });
});
