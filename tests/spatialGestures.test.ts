import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS,
  DEFAULT_OPEN_PALM_COOLDOWN_MS,
  DEFAULT_OPEN_PALM_HOLD_MS,
  MAX_RESIZE_HEIGHT,
  MAX_RESIZE_WIDTH,
  MIN_RESIZE_HEIGHT,
  MIN_RESIZE_WIDTH,
  SpatialGestureDetector,
  type HandLandmarksInput,
  type LandmarkPoint,
} from '@/core/gestures';
import { DEFAULT_PIANO_BOX, PIANO_BOX_HORIZONTAL_MARGIN, type PianoBox } from '@/core/piano';

type HandPosture = 'openPalm' | 'curled' | 'tuckedThumb' | 'inverted' | 'pinch';

interface SpatialHandSpec {
  id: string;
  posture: HandPosture;
  palmX?: number;
  palmY?: number;
  pinchX?: number;
  pinchY?: number;
  handScale?: number;
}

function createSpatialHand(spec: SpatialHandSpec): HandLandmarksInput {
  const hs = spec.handScale ?? 0.12;
  const palmX = spec.palmX ?? spec.pinchX ?? 0.5;
  const palmY = spec.palmY ?? spec.pinchY ?? 0.5;
  const wristY = spec.posture === 'inverted' ? palmY - hs : palmY + hs;

  const landmarks: LandmarkPoint[] = Array.from({ length: 21 }, () => ({
    x: palmX,
    y: wristY,
    z: 0,
  }));

  landmarks[0] = { x: palmX, y: wristY, z: 0 };
  landmarks[9] = { x: palmX, y: palmY, z: 0 };

  if (spec.posture === 'pinch') {
    const px = spec.pinchX ?? palmX;
    const py = spec.pinchY ?? palmY;
    const gap = hs * 0.12;
    landmarks[4] = { x: px - gap / 2, y: py, z: 0 };
    landmarks[5] = { x: px - 0.3 * hs, y: py + 0.04 * hs, z: 0 };
    landmarks[8] = { x: px + gap / 2, y: py, z: 0 };
    landmarks[12] = { x: px, y: py - 0.3 * hs, z: 0 };
    return { id: spec.id, landmarks };
  }

  const fingerColumns: ReadonlyArray<
    readonly [mcp: number, pip: number, tip: number, dx: number, dy: number]
  > = [
    [5, 6, 8, -0.32, 0.04],
    [9, 10, 12, 0, 0],
    [13, 14, 16, 0.32, 0.04],
    [17, 18, 20, 0.62, 0.12],
  ];

  for (const [mcpIdx, pipIdx, tipIdx, dx, dy] of fingerColumns) {
    const mcpX = palmX + dx * hs;
    const mcpY = spec.posture === 'inverted' ? palmY - dy * hs : palmY + dy * hs;
    landmarks[mcpIdx] = { x: mcpX, y: mcpY, z: 0 };

    if (spec.posture === 'inverted') {
      landmarks[pipIdx] = { x: mcpX, y: mcpY + 0.55 * hs, z: 0 };
      landmarks[tipIdx] = { x: mcpX, y: mcpY + 1.05 * hs, z: 0 };
    } else if (spec.posture === 'curled') {
      const pipY = mcpY - 0.25 * hs;
      landmarks[pipIdx] = { x: mcpX, y: pipY, z: 0 };
      landmarks[tipIdx] = { x: mcpX, y: pipY + 0.32 * hs, z: 0 };
    } else {
      landmarks[pipIdx] = { x: mcpX, y: mcpY - 0.55 * hs, z: 0 };
      landmarks[tipIdx] = { x: mcpX, y: mcpY - 1.05 * hs, z: 0 };
    }
  }

  if (spec.posture === 'tuckedThumb') {
    landmarks[4] = { x: palmX + 0.05 * hs, y: palmY - 0.02 * hs, z: 0 };
  } else if (spec.posture === 'inverted') {
    landmarks[4] = { x: palmX - 0.95 * hs, y: palmY - 0.25 * hs, z: 0 };
  } else {
    landmarks[4] = { x: palmX - 0.95 * hs, y: palmY + 0.25 * hs, z: 0 };
  }

  return { id: spec.id, landmarks };
}

describe('SpatialGestureDetector', () => {
  it('anchors PianoBox cleanly after holding a steady single open palm for 750ms', () => {
    const detector = new SpatialGestureDetector();
    const startBox: PianoBox = { ...DEFAULT_PIANO_BOX };
    const palmHand = createSpatialHand({
      id: 'Right',
      posture: 'openPalm',
      palmX: 0.42,
      palmY: 0.54,
    });

    const startRes = detector.update([palmHand], startBox, 0);
    expect(startRes.openPalm.active).toBe(true);
    expect(startRes.openPalm.progress).toBe(0);
    expect(startRes.openPalm.confirmedThisFrame).toBe(false);
    expect(startRes.suppressTouch).toBe(true);

    // Tolerate tiny sensor micro-jitter well within stability thresholds
    const jitteredPalm = createSpatialHand({
      id: 'Right',
      posture: 'openPalm',
      palmX: 0.424,
      palmY: 0.543,
    });
    const midRes = detector.update([jitteredPalm], startBox, DEFAULT_OPEN_PALM_HOLD_MS / 2);
    expect(midRes.openPalm.active).toBe(true);
    expect(midRes.openPalm.progress).toBeCloseTo(0.5, 5);
    expect(midRes.openPalm.confirmedThisFrame).toBe(false);
    expect(midRes.suppressTouch).toBe(true);

    // Also tolerate a second relaxed non-pinching hand in the frame
    const relaxedSecondHand = createSpatialHand({
      id: 'Left',
      posture: 'curled',
      palmX: 0.25,
      palmY: 0.65,
    });
    const confirmRes = detector.update(
      [relaxedSecondHand, jitteredPalm],
      startBox,
      DEFAULT_OPEN_PALM_HOLD_MS,
    );
    expect(confirmRes.openPalm.active).toBe(false);
    expect(confirmRes.openPalm.progress).toBe(1);
    expect(confirmRes.openPalm.confirmedThisFrame).toBe(true);
    expect(confirmRes.suppressTouch).toBe(true);
    expect(confirmRes.nextBox).not.toBeNull();
    expect(confirmRes.committedBox).toEqual(confirmRes.nextBox);

    if (confirmRes.committedBox) {
      expect(confirmRes.committedBox.w).toBe(startBox.w);
      expect(confirmRes.committedBox.h).toBe(startBox.h);
      expect(confirmRes.committedBox.cx).toBeCloseTo(0.424, 5);
      expect(confirmRes.committedBox.cy).toBeCloseTo(0.543, 5);
    }

    // Anchoring near screen edges respects clampPianoBox horizontal & vertical margins
    const edgeDetector = new SpatialGestureDetector();
    const edgePalm = createSpatialHand({
      id: 'Right',
      posture: 'openPalm',
      palmX: 0.96,
      palmY: 0.98,
    });
    edgeDetector.update([edgePalm], startBox, 0);
    const edgeConfirm = edgeDetector.update([edgePalm], startBox, DEFAULT_OPEN_PALM_HOLD_MS);
    expect(edgeConfirm.committedBox).not.toBeNull();
    if (edgeConfirm.committedBox) {
      expect(edgeConfirm.committedBox.cx + edgeConfirm.committedBox.w / 2).toBeLessThanOrEqual(
        1 - PIANO_BOX_HORIZONTAL_MARGIN + 1e-9,
      );
      expect(edgeConfirm.committedBox.cy + edgeConfirm.committedBox.h / 2).toBeLessThanOrEqual(1);
    }
  });

  it('rejects curled fingers, tucked thumb, inverted hand, and moving open palm', () => {
    const detector = new SpatialGestureDetector();

    const curled = createSpatialHand({ id: 'Right', posture: 'curled', palmX: 0.5, palmY: 0.55 });
    expect(detector.update([curled], DEFAULT_PIANO_BOX, 0).openPalm.active).toBe(false);
    expect(detector.update([curled], DEFAULT_PIANO_BOX, 800).openPalm.confirmedThisFrame).toBe(
      false,
    );

    const tucked = createSpatialHand({
      id: 'Right',
      posture: 'tuckedThumb',
      palmX: 0.5,
      palmY: 0.55,
    });
    expect(detector.update([tucked], DEFAULT_PIANO_BOX, 900).openPalm.active).toBe(false);

    const inverted = createSpatialHand({
      id: 'Right',
      posture: 'inverted',
      palmX: 0.5,
      palmY: 0.55,
    });
    expect(detector.update([inverted], DEFAULT_PIANO_BOX, 1000).openPalm.active).toBe(false);

    // Moving open palm with rapid steps resets progress and never confirms
    const rapidDetector = new SpatialGestureDetector();
    for (let step = 0; step <= 10; step += 1) {
      const movingHand = createSpatialHand({
        id: 'Right',
        posture: 'openPalm',
        palmX: 0.2 + step * 0.04,
        palmY: 0.5,
      });
      const res = rapidDetector.update([movingHand], DEFAULT_PIANO_BOX, step * 100);
      expect(res.openPalm.confirmedThisFrame).toBe(false);
      if (step > 0) {
        expect(res.openPalm.active).toBe(false);
        expect(res.openPalm.progress).toBe(0);
      }
    }

    // Gradual drift beyond maxDrift also resets hold before 750ms
    const driftDetector = new SpatialGestureDetector();
    for (let step = 0; step <= 10; step += 1) {
      const driftingHand = createSpatialHand({
        id: 'Right',
        posture: 'openPalm',
        palmX: 0.2 + step * 0.015,
        palmY: 0.5,
      });
      const res = driftDetector.update([driftingHand], DEFAULT_PIANO_BOX, step * 100);
      expect(res.openPalm.confirmedThisFrame).toBe(false);
    }
  });

  it('enforces post-confirmation open palm cooldown before starting a new hold', () => {
    const detector = new SpatialGestureDetector();
    const palm = createSpatialHand({
      id: 'Right',
      posture: 'openPalm',
      palmX: 0.5,
      palmY: 0.56,
    });

    detector.update([palm], DEFAULT_PIANO_BOX, 0);
    const confirmed = detector.update([palm], DEFAULT_PIANO_BOX, DEFAULT_OPEN_PALM_HOLD_MS);
    expect(confirmed.openPalm.confirmedThisFrame).toBe(true);

    const committedBox = confirmed.committedBox ?? DEFAULT_PIANO_BOX;
    const inCooldown = detector.update(
      [palm],
      committedBox,
      DEFAULT_OPEN_PALM_HOLD_MS + DEFAULT_OPEN_PALM_COOLDOWN_MS - 50,
    );
    expect(inCooldown.openPalm.active).toBe(false);
    expect(inCooldown.openPalm.confirmedThisFrame).toBe(false);
    expect(inCooldown.suppressTouch).toBe(true);

    const afterCooldown = detector.update(
      [palm],
      committedBox,
      DEFAULT_OPEN_PALM_HOLD_MS + DEFAULT_OPEN_PALM_COOLDOWN_MS + 10,
    );
    expect(afterCooldown.openPalm.active).toBe(true);
    expect(afterCooldown.openPalm.progress).toBe(0);
    expect(afterCooldown.suppressTouch).toBe(true);
  });

  it('maps double pinch across safe camera bounds up to max edge-to-edge width (0.96) and commits on release', () => {
    const detector = new SpatialGestureDetector();
    const leftSafeEdge = createSpatialHand({
      id: 'Left',
      posture: 'pinch',
      pinchX: 0.16,
      pinchY: 0.62,
    });
    const rightSafeEdge = createSpatialHand({
      id: 'Right',
      posture: 'pinch',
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
    const narrowLeft = createSpatialHand({
      id: 'Left',
      posture: 'pinch',
      pinchX: 0.36,
      pinchY: 0.44,
    });
    const narrowRight = createSpatialHand({
      id: 'Right',
      posture: 'pinch',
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
        createSpatialHand({ id: 'Left', posture: 'curled', palmX: 0.36, palmY: 0.52 }),
        createSpatialHand({ id: 'Right', posture: 'curled', palmX: 0.5, palmY: 0.52 }),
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

    const oneHandPinch = createSpatialHand({
      id: 'Right',
      posture: 'pinch',
      pinchX: 0.6,
      pinchY: 0.6,
    });
    const curledHand = createSpatialHand({
      id: 'Left',
      posture: 'curled',
      palmX: 0.3,
      palmY: 0.6,
    });

    const singleHandRes = detector.update([oneHandPinch], DEFAULT_PIANO_BOX, 0);
    const singleHandLater = detector.update([oneHandPinch], DEFAULT_PIANO_BOX, 200);
    expect(singleHandRes.doublePinch.active).toBe(false);
    expect(singleHandLater.doublePinch.active).toBe(false);
    expect(singleHandLater.suppressTouch).toBe(false);

    const twoHandsOnePinch = detector.update([curledHand, oneHandPinch], DEFAULT_PIANO_BOX, 400);
    const twoHandsOnePinchLater = detector.update(
      [curledHand, oneHandPinch],
      DEFAULT_PIANO_BOX,
      600,
    );
    expect(twoHandsOnePinch.doublePinch.active).toBe(false);
    expect(twoHandsOnePinchLater.doublePinch.active).toBe(false);
    expect(twoHandsOnePinchLater.suppressTouch).toBe(false);
  });

  it('enforces mutual exclusion between double pinch and open palm', () => {
    // 1. Active double pinch cancels/ignores open palm even across transition frames
    const pinchDetector = new SpatialGestureDetector();
    const pinchPair = [
      createSpatialHand({ id: 'Left', posture: 'pinch', pinchX: 0.25, pinchY: 0.55 }),
      createSpatialHand({ id: 'Right', posture: 'pinch', pinchX: 0.75, pinchY: 0.55 }),
    ];
    pinchDetector.update(pinchPair, DEFAULT_PIANO_BOX, 0);
    const activePinch = pinchDetector.update(
      pinchPair,
      DEFAULT_PIANO_BOX,
      DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS,
    );
    expect(activePinch.doublePinch.active).toBe(true);
    expect(activePinch.openPalm.active).toBe(false);

    // Releasing double pinch directly to an open palm must end double pinch cleanly without starting open palm on that same frame
    const releaseToOpenPalm = [
      createSpatialHand({ id: 'Left', posture: 'curled', palmX: 0.25, palmY: 0.55 }),
      createSpatialHand({ id: 'Right', posture: 'openPalm', palmX: 0.75, palmY: 0.55 }),
    ];
    const onRelease = pinchDetector.update(
      releaseToOpenPalm,
      activePinch.nextBox ?? DEFAULT_PIANO_BOX,
      DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS + 50,
    );
    expect(onRelease.doublePinch.endedThisFrame).toBe(true);
    expect(onRelease.openPalm.active).toBe(false);

    // 2. Two-hand pinch overrides an in-progress open palm hold and enters double pinch after debounce
    const palmDetector = new SpatialGestureDetector();
    const singlePalm = createSpatialHand({
      id: 'Right',
      posture: 'openPalm',
      palmX: 0.5,
      palmY: 0.55,
    });
    const palmStart = palmDetector.update([singlePalm], DEFAULT_PIANO_BOX, 0);
    expect(palmStart.openPalm.active).toBe(true);

    const switchToPinch = palmDetector.update(pinchPair, DEFAULT_PIANO_BOX, 200);
    expect(switchToPinch.openPalm.active).toBe(false);
    expect(switchToPinch.openPalm.progress).toBe(0);

    const pinchEngaged = palmDetector.update(
      pinchPair,
      DEFAULT_PIANO_BOX,
      200 + DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS,
    );
    expect(pinchEngaged.doublePinch.active).toBe(true);
    expect(pinchEngaged.openPalm.active).toBe(false);
  });

  it('handles backward timestamps, large time gaps during active drag, and reset()', () => {
    const detector = new SpatialGestureDetector({ maxGapMs: 500 });
    const pinchPair = [
      createSpatialHand({ id: 'Left', posture: 'pinch', pinchX: 0.25, pinchY: 0.55 }),
      createSpatialHand({ id: 'Right', posture: 'pinch', pinchX: 0.75, pinchY: 0.55 }),
    ];

    detector.update(pinchPair, DEFAULT_PIANO_BOX, 100);
    const active = detector.update(pinchPair, DEFAULT_PIANO_BOX, 220);
    expect(active.doublePinch.active).toBe(true);

    // Out-of-order / non-finite timestamp preserves suppression without corrupting state
    const backward = detector.update(pinchPair, active.nextBox ?? DEFAULT_PIANO_BOX, 200);
    expect(backward.doublePinch.active).toBe(false);
    expect(backward.suppressTouch).toBe(true);

    // Large timestamp gap commits active drag cleanly
    const afterGap = detector.update([], active.nextBox ?? DEFAULT_PIANO_BOX, 1200);
    expect(afterGap.doublePinch.endedThisFrame).toBe(true);
    expect(afterGap.committedBox).toEqual(active.nextBox);

    // reset() clears cooldowns and in-flight state
    const palm = createSpatialHand({ id: 'Right', posture: 'openPalm', palmX: 0.5, palmY: 0.55 });
    detector.update([palm], DEFAULT_PIANO_BOX, 1300);
    detector.reset();
    const fresh = detector.update([palm], DEFAULT_PIANO_BOX, 50);
    expect(fresh.openPalm.active).toBe(true);
    expect(fresh.openPalm.progress).toBe(0);
  });
});
