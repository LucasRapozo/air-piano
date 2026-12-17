import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS,
  DEFAULT_PRAYING_COOLDOWN_MS,
  DEFAULT_PRAYING_HOLD_MS,
  MAX_RESIZE_HEIGHT,
  MAX_RESIZE_WIDTH,
  MIN_RESIZE_HEIGHT,
  MIN_RESIZE_WIDTH,
  SpatialGestureDetector,
  type HandLandmarksInput,
  type LandmarkPoint,
} from '@/core/gestures';
import { DEFAULT_PIANO_BOX, type PianoBox } from '@/core/piano';

interface SpatialHandSpec {
  id: string;
  wristX: number;
  wristY: number;
  pinchX?: number;
  pinchY?: number;
  pinching?: boolean;
  upright?: boolean;
  handScale?: number;
}

function createSpatialHand(spec: SpatialHandSpec): HandLandmarksInput {
  const handScale = spec.handScale ?? 0.12;
  const upright = spec.upright ?? true;
  const pinching = spec.pinching ?? false;
  const pinchX = spec.pinchX ?? spec.wristX;
  const pinchY = spec.pinchY ?? spec.wristY - handScale;
  const pinchGap = pinching ? handScale * 0.12 : handScale * 0.75;

  const landmarks: LandmarkPoint[] = Array.from({ length: 21 }, () => ({
    x: spec.wristX,
    y: spec.wristY,
    z: 0,
  }));

  landmarks[0] = { x: spec.wristX, y: spec.wristY, z: 0 };
  landmarks[4] = { x: pinchX - pinchGap / 2, y: pinchY, z: 0 };
  landmarks[8] = { x: pinchX + pinchGap / 2, y: pinchY, z: 0 };
  landmarks[9] = {
    x: spec.wristX,
    y: upright ? spec.wristY - handScale : spec.wristY + handScale,
    z: 0,
  };
  landmarks[12] = {
    x: spec.wristX,
    y: upright ? spec.wristY - handScale * 1.75 : spec.wristY + handScale * 1.75,
    z: 0,
  };

  return { id: spec.id, landmarks };
}

function createPrayingHands(centerX = 0.45, wristY = 0.62, spacing = 0.08): HandLandmarksInput[] {
  return [
    createSpatialHand({ id: 'Left', wristX: centerX - spacing / 2, wristY }),
    createSpatialHand({ id: 'Right', wristX: centerX + spacing / 2, wristY }),
  ];
}

describe('SpatialGestureDetector', () => {
  it('accumulates praying progress with occlusion-tolerant spacing and anchors PianoBox after 600ms', () => {
    const detector = new SpatialGestureDetector();
    const hands = createPrayingHands(0.42, 0.58, 0.08);
    const startBox: PianoBox = { ...DEFAULT_PIANO_BOX };

    const startRes = detector.update(hands, startBox, 0);
    expect(startRes.praying.active).toBe(true);
    expect(startRes.praying.progress).toBe(0);
    expect(startRes.praying.confirmedThisFrame).toBe(false);
    expect(startRes.suppressTouch).toBe(true);

    const midRes = detector.update(hands, startBox, DEFAULT_PRAYING_HOLD_MS / 2);
    expect(midRes.praying.active).toBe(true);
    expect(midRes.praying.progress).toBeCloseTo(0.5, 5);
    expect(midRes.praying.confirmedThisFrame).toBe(false);
    expect(midRes.suppressTouch).toBe(true);

    const confirmRes = detector.update(hands, startBox, DEFAULT_PRAYING_HOLD_MS);
    expect(confirmRes.praying.active).toBe(false);
    expect(confirmRes.praying.progress).toBe(1);
    expect(confirmRes.praying.confirmedThisFrame).toBe(true);
    expect(confirmRes.suppressTouch).toBe(true);
    expect(confirmRes.nextBox).not.toBeNull();
    expect(confirmRes.committedBox).toEqual(confirmRes.nextBox);

    if (confirmRes.committedBox) {
      expect(confirmRes.committedBox.w).toBe(startBox.w);
      expect(confirmRes.committedBox.h).toBe(startBox.h);
      expect(confirmRes.committedBox.cx).toBeCloseTo(0.42, 5);
      expect(confirmRes.committedBox.cy).toBeCloseTo(0.475, 5);
    }

    // Anchoring near screen boundary clamps the PianoBox inside [0, 1]
    const edgeDetector = new SpatialGestureDetector();
    const edgeHands = createPrayingHands(0.95, 0.98, 0.06);
    edgeDetector.update(edgeHands, startBox, 0);
    const edgeConfirm = edgeDetector.update(edgeHands, startBox, DEFAULT_PRAYING_HOLD_MS);
    expect(edgeConfirm.committedBox).not.toBeNull();
    if (edgeConfirm.committedBox) {
      expect(edgeConfirm.committedBox.cx + edgeConfirm.committedBox.w / 2).toBeLessThanOrEqual(1);
      expect(edgeConfirm.committedBox.cy + edgeConfirm.committedBox.h / 2).toBeLessThanOrEqual(1);
    }
  });

  it('resets praying progress when hands separate, invert, or drop to one hand before 600ms', () => {
    const detector = new SpatialGestureDetector();
    const closeHands = createPrayingHands(0.5, 0.6, 0.07);

    detector.update(closeHands, DEFAULT_PIANO_BOX, 0);
    const halfway = detector.update(closeHands, DEFAULT_PIANO_BOX, 350);
    expect(halfway.praying.progress).toBeGreaterThan(0.5);

    // Hands move apart before 600ms
    const apartHands = createPrayingHands(0.5, 0.6, 0.4);
    const separated = detector.update(apartHands, DEFAULT_PIANO_BOX, 450);
    expect(separated.praying.active).toBe(false);
    expect(separated.praying.progress).toBe(0);
    expect(separated.suppressTouch).toBe(false);

    // Restart and invert hands
    detector.update(closeHands, DEFAULT_PIANO_BOX, 500);
    const invertedHands = [
      createSpatialHand({ id: 'Left', wristX: 0.46, wristY: 0.5, upright: false }),
      createSpatialHand({ id: 'Right', wristX: 0.54, wristY: 0.5, upright: false }),
    ];
    const inverted = detector.update(invertedHands, DEFAULT_PIANO_BOX, 700);
    expect(inverted.praying.active).toBe(false);
    expect(inverted.praying.progress).toBe(0);

    // Restart and drop to a single hand
    detector.update(closeHands, DEFAULT_PIANO_BOX, 800);
    const singleHandOnly = closeHands.slice(0, 1);
    const oneHand = detector.update(singleHandOnly, DEFAULT_PIANO_BOX, 950);
    expect(oneHand.praying.active).toBe(false);
    expect(oneHand.praying.progress).toBe(0);
  });

  it('enforces post-confirmation praying cooldown before allowing a new hold', () => {
    const detector = new SpatialGestureDetector();
    const hands = createPrayingHands(0.5, 0.6, 0.06);

    detector.update(hands, DEFAULT_PIANO_BOX, 0);
    const confirmed = detector.update(hands, DEFAULT_PIANO_BOX, DEFAULT_PRAYING_HOLD_MS);
    expect(confirmed.praying.confirmedThisFrame).toBe(true);

    // Inside cooldown window: must not restart praying, keeps touch suppressed
    const inCooldown = detector.update(
      hands,
      confirmed.committedBox ?? DEFAULT_PIANO_BOX,
      DEFAULT_PRAYING_HOLD_MS + DEFAULT_PRAYING_COOLDOWN_MS - 50,
    );
    expect(inCooldown.praying.active).toBe(false);
    expect(inCooldown.praying.confirmedThisFrame).toBe(false);
    expect(inCooldown.suppressTouch).toBe(true);

    // After cooldown expires: fresh praying hold starts cleanly
    const afterCooldown = detector.update(
      hands,
      confirmed.committedBox ?? DEFAULT_PIANO_BOX,
      DEFAULT_PRAYING_HOLD_MS + DEFAULT_PRAYING_COOLDOWN_MS + 10,
    );
    expect(afterCooldown.praying.active).toBe(true);
    expect(afterCooldown.praying.progress).toBe(0);
  });

  it('activates double pinch with both hands pinching, resizes and centers box, and commits on release', () => {
    const detector = new SpatialGestureDetector();
    const leftHand = createSpatialHand({
      id: 'Left',
      wristX: 0.25,
      wristY: 0.65,
      pinchX: 0.25,
      pinchY: 0.52,
      pinching: true,
    });
    const rightHand = createSpatialHand({
      id: 'Right',
      wristX: 0.75,
      wristY: 0.65,
      pinchX: 0.75,
      pinchY: 0.52,
      pinching: true,
    });

    // Debounce start frame
    const initial = detector.update([leftHand, rightHand], DEFAULT_PIANO_BOX, 0);
    expect(initial.doublePinch.active).toBe(false);
    expect(initial.nextBox).toBeNull();
    expect(initial.committedBox).toBeNull();

    // Past debounce threshold -> active drag
    const activeStart = detector.update(
      [leftHand, rightHand],
      DEFAULT_PIANO_BOX,
      DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS,
    );
    expect(activeStart.doublePinch.active).toBe(true);
    expect(activeStart.suppressTouch).toBe(true);
    expect(activeStart.nextBox).not.toBeNull();
    expect(activeStart.committedBox).toBeNull();

    // Move pinches closer and higher over several frames to verify smoothing & width/height bounds
    let currentBox = activeStart.nextBox ?? DEFAULT_PIANO_BOX;
    let t = DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS;
    const narrowLeft = createSpatialHand({
      id: 'Left',
      wristX: 0.35,
      wristY: 0.58,
      pinchX: 0.36,
      pinchY: 0.44,
      pinching: true,
    });
    const narrowRight = createSpatialHand({
      id: 'Right',
      wristX: 0.52,
      wristY: 0.58,
      pinchX: 0.5,
      pinchY: 0.44,
      pinching: true,
    });

    for (let step = 0; step < 12; step += 1) {
      t += 16;
      const dragRes = detector.update([narrowLeft, narrowRight], currentBox, t);
      expect(dragRes.doublePinch.active).toBe(true);
      expect(dragRes.suppressTouch).toBe(true);
      expect(dragRes.committedBox).toBeNull();
      expect(dragRes.nextBox).not.toBeNull();
      if (dragRes.nextBox) {
        currentBox = dragRes.nextBox;
      }
    }

    expect(currentBox.w).toBeGreaterThanOrEqual(MIN_RESIZE_WIDTH);
    expect(currentBox.w).toBeLessThanOrEqual(MAX_RESIZE_WIDTH);
    expect(currentBox.h).toBeGreaterThanOrEqual(MIN_RESIZE_HEIGHT);
    expect(currentBox.h).toBeLessThanOrEqual(MAX_RESIZE_HEIGHT);
    expect(currentBox.cx).toBeLessThan(0.5);
    expect(currentBox.cy).toBeLessThan(DEFAULT_PIANO_BOX.cy);

    // Release pinch -> commits final box once
    const released = detector.update(
      [
        createSpatialHand({ id: 'Left', wristX: 0.35, wristY: 0.58, pinching: false }),
        createSpatialHand({ id: 'Right', wristX: 0.52, wristY: 0.58, pinching: false }),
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
      wristX: 0.6,
      wristY: 0.6,
      pinching: true,
    });
    const nonPinchHand = createSpatialHand({
      id: 'Left',
      wristX: 0.3,
      wristY: 0.6,
      pinching: false,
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

  it('enforces mutual exclusion between active double pinch and in-progress praying', () => {
    // 1. Active double pinch ignores praying even when hands come close together
    const pinchDetector = new SpatialGestureDetector();
    const widePinch = [
      createSpatialHand({
        id: 'Left',
        wristX: 0.25,
        wristY: 0.6,
        pinchX: 0.25,
        pinchY: 0.5,
        pinching: true,
      }),
      createSpatialHand({
        id: 'Right',
        wristX: 0.75,
        wristY: 0.6,
        pinchX: 0.75,
        pinchY: 0.5,
        pinching: true,
      }),
    ];
    pinchDetector.update(widePinch, DEFAULT_PIANO_BOX, 0);
    const activePinch = pinchDetector.update(
      widePinch,
      DEFAULT_PIANO_BOX,
      DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS,
    );
    expect(activePinch.doublePinch.active).toBe(true);

    const closePinch = [
      createSpatialHand({
        id: 'Left',
        wristX: 0.47,
        wristY: 0.6,
        pinchX: 0.47,
        pinchY: 0.5,
        pinching: true,
      }),
      createSpatialHand({
        id: 'Right',
        wristX: 0.53,
        wristY: 0.6,
        pinchX: 0.53,
        pinchY: 0.5,
        pinching: true,
      }),
    ];
    const duringPinch = pinchDetector.update(
      closePinch,
      activePinch.nextBox ?? DEFAULT_PIANO_BOX,
      DEFAULT_DOUBLE_PINCH_DEBOUNCE_MS + 700,
    );
    expect(duringPinch.doublePinch.active).toBe(true);
    expect(duringPinch.praying.active).toBe(false);
    expect(duringPinch.praying.confirmedThisFrame).toBe(false);

    // 2. In-progress praying ignores double pinch even if both hands pinch while staying close
    const prayingDetector = new SpatialGestureDetector();
    const startPraying = createPrayingHands(0.5, 0.6, 0.06);
    const p0 = prayingDetector.update(startPraying, DEFAULT_PIANO_BOX, 0);
    expect(p0.praying.active).toBe(true);

    const closePinchPraying = [
      createSpatialHand({
        id: 'Left',
        wristX: 0.47,
        wristY: 0.6,
        pinching: true,
      }),
      createSpatialHand({
        id: 'Right',
        wristX: 0.53,
        wristY: 0.6,
        pinching: true,
      }),
    ];
    const pMid = prayingDetector.update(closePinchPraying, DEFAULT_PIANO_BOX, 300);
    expect(pMid.praying.active).toBe(true);
    expect(pMid.doublePinch.active).toBe(false);

    const pDone = prayingDetector.update(
      closePinchPraying,
      DEFAULT_PIANO_BOX,
      DEFAULT_PRAYING_HOLD_MS,
    );
    expect(pDone.praying.confirmedThisFrame).toBe(true);
    expect(pDone.doublePinch.active).toBe(false);
  });
});
