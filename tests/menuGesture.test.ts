import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MENU_COOLDOWN_MS,
  DEFAULT_MENU_DWELL_MS,
  DEFAULT_MENU_PINCH_MIN_HOVER_MS,
  MenuGestureController,
  type HandLandmarksInput,
  type LandmarkPoint,
  type MenuBoundsRect,
  type MenuTargetRect,
} from '@/core/gestures';

function createMenuHand(
  id: string,
  tipX: number,
  tipY: number,
  pinching = false,
  handScale = 90,
): HandLandmarksInput {
  const landmarks: LandmarkPoint[] = Array.from({ length: 21 }, () => ({
    x: tipX,
    y: tipY + handScale,
    z: 0,
  }));

  const pinchGap = pinching ? handScale * 0.14 : handScale * 0.75;
  landmarks[0] = { x: tipX, y: tipY + handScale * 1.6, z: 0 };
  landmarks[4] = { x: tipX - pinchGap, y: tipY, z: 0 };
  landmarks[8] = { x: tipX, y: tipY, z: 0 };
  landmarks[9] = { x: tipX, y: tipY + handScale * 0.6, z: 0 };

  return { id, landmarks };
}

describe('MenuGestureController', () => {
  const targets: MenuTargetRect[] = [
    { id: 'preset-classic', x: 100, y: 20, width: 120, height: 44 },
    { id: 'reverb-toggle', x: 240, y: 20, width: 120, height: 44 },
  ];
  const menuBounds: MenuBoundsRect = { x: 80, y: 12, width: 300, height: 64 };

  it('advances dwell progress during continuous hover and triggers at 700ms', () => {
    const controller = new MenuGestureController();
    const hand = createMenuHand('Right', 150, 40);

    const start = controller.update({
      hands: [hand],
      targets,
      menuBounds,
      timestampMs: 0,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(start.activeTargetId).toBe('preset-classic');
    expect(start.progress).toBe(0);
    expect(start.triggeredTargetId).toBeNull();
    expect(start.isOverMenu).toBe(true);
    expect(start.suppressTouch).toBe(true);

    const mid = controller.update({
      hands: [hand],
      targets,
      menuBounds,
      timestampMs: DEFAULT_MENU_DWELL_MS / 2,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(mid.activeTargetId).toBe('preset-classic');
    expect(mid.progress).toBeCloseTo(0.5, 5);
    expect(mid.triggeredTargetId).toBeNull();

    const trigger = controller.update({
      hands: [hand],
      targets,
      menuBounds,
      timestampMs: DEFAULT_MENU_DWELL_MS,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(trigger.triggeredTargetId).toBe('preset-classic');
    expect(trigger.progress).toBe(1);
    expect(trigger.suppressTouch).toBe(true);
  });

  it('resets progress immediately when leaving the button or switching targets before 700ms', () => {
    const controller = new MenuGestureController();

    controller.update({
      hands: [createMenuHand('Right', 150, 40)],
      targets,
      menuBounds,
      timestampMs: 0,
      enabled: true,
      spatialGestureActive: false,
    });

    const half = controller.update({
      hands: [createMenuHand('Right', 150, 40)],
      targets,
      menuBounds,
      timestampMs: 400,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(half.progress).toBeGreaterThan(0.5);

    // Switch directly to second button -> resets progress to 0
    const switched = controller.update({
      hands: [createMenuHand('Right', 300, 40)],
      targets,
      menuBounds,
      timestampMs: 500,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(switched.activeTargetId).toBe('reverb-toggle');
    expect(switched.progress).toBe(0);
    expect(switched.triggeredTargetId).toBeNull();

    // Advance partway on second button then leave menu entirely
    controller.update({
      hands: [createMenuHand('Right', 300, 40)],
      targets,
      menuBounds,
      timestampMs: 900,
      enabled: true,
      spatialGestureActive: false,
    });
    const exited = controller.update({
      hands: [createMenuHand('Right', 300, 450)],
      targets,
      menuBounds,
      timestampMs: 1000,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(exited.activeTargetId).toBeNull();
    expect(exited.progress).toBe(0);
    expect(exited.triggeredTargetId).toBeNull();
    expect(exited.isOverMenu).toBe(false);
    expect(exited.suppressTouch).toBe(false);
  });

  it('confirms quickly on pinch after minimum hover time and enforces 650ms cooldown', () => {
    const controller = new MenuGestureController();

    controller.update({
      hands: [createMenuHand('Right', 150, 40, false)],
      targets,
      menuBounds,
      timestampMs: 0,
      enabled: true,
      spatialGestureActive: false,
    });

    // Pinch before minimum hover time does not trigger
    const tooEarly = controller.update({
      hands: [createMenuHand('Right', 150, 40, true)],
      targets,
      menuBounds,
      timestampMs: DEFAULT_MENU_PINCH_MIN_HOVER_MS - 30,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(tooEarly.triggeredTargetId).toBeNull();

    // Pinch once minimum hover time is reached triggers immediately
    const confirmed = controller.update({
      hands: [createMenuHand('Right', 150, 40, true)],
      targets,
      menuBounds,
      timestampMs: DEFAULT_MENU_PINCH_MIN_HOVER_MS,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(confirmed.triggeredTargetId).toBe('preset-classic');
    expect(confirmed.progress).toBe(1);

    // During cooldown: remains blocked even with pinch held or dwell
    const inCooldown = controller.update({
      hands: [createMenuHand('Right', 150, 40, true)],
      targets,
      menuBounds,
      timestampMs: DEFAULT_MENU_PINCH_MIN_HOVER_MS + DEFAULT_MENU_COOLDOWN_MS - 50,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(inCooldown.triggeredTargetId).toBeNull();
    expect(inCooldown.progress).toBe(0);
    expect(inCooldown.suppressTouch).toBe(true);

    // After cooldown expires: fresh hover starts cleanly and pinch can confirm again
    const afterCooldown = controller.update({
      hands: [createMenuHand('Right', 150, 40, false)],
      targets,
      menuBounds,
      timestampMs: DEFAULT_MENU_PINCH_MIN_HOVER_MS + DEFAULT_MENU_COOLDOWN_MS + 10,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(afterCooldown.activeTargetId).toBe('preset-classic');
    expect(afterCooldown.progress).toBe(0);
  });

  it('sets suppressTouch true inside menu bounds (including padding) and false outside', () => {
    const controller = new MenuGestureController();

    // Inside menuBounds gap between buttons (x = 230, y = 40)
    const inPadding = controller.update({
      hands: [createMenuHand('Right', 230, 40)],
      targets,
      menuBounds,
      timestampMs: 0,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(inPadding.isOverMenu).toBe(true);
    expect(inPadding.suppressTouch).toBe(true);
    expect(inPadding.activeTargetId).toBeNull();

    // Outside menuBounds over keyboard area
    const overKeyboard = controller.update({
      hands: [createMenuHand('Right', 230, 480)],
      targets,
      menuBounds,
      timestampMs: 20,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(overKeyboard.isOverMenu).toBe(false);
    expect(overKeyboard.suppressTouch).toBe(false);
    expect(overKeyboard.cursor).toEqual({ x: 230, y: 480 });
  });

  it('ignores menu interaction when disabled or when a bimanual spatial gesture is active', () => {
    const controller = new MenuGestureController();
    const hand = createMenuHand('Right', 150, 40);

    const disabledRes = controller.update({
      hands: [hand],
      targets,
      menuBounds,
      timestampMs: 0,
      enabled: false,
      spatialGestureActive: false,
    });
    expect(disabledRes.isOverMenu).toBe(false);
    expect(disabledRes.suppressTouch).toBe(false);
    expect(disabledRes.triggeredTargetId).toBeNull();

    // Build up hover then interrupt with spatialGestureActive: true
    controller.update({
      hands: [hand],
      targets,
      menuBounds,
      timestampMs: 100,
      enabled: true,
      spatialGestureActive: false,
    });
    const interrupted = controller.update({
      hands: [hand],
      targets,
      menuBounds,
      timestampMs: 800,
      enabled: true,
      spatialGestureActive: true,
    });
    expect(interrupted.isOverMenu).toBe(false);
    expect(interrupted.suppressTouch).toBe(false);
    expect(interrupted.triggeredTargetId).toBeNull();
  });

  it('handles edge cases: zero dwell trigger, multiple hands, invalid timestamps, incomplete hands, and reset()', () => {
    const instantController = new MenuGestureController({ dwellMs: 0 });
    const handHigh = createMenuHand('Right', 150, 40);
    const handLow = createMenuHand('Left', 300, 120);

    // Invalid timestamp and malformed hand safely return inactive result
    expect(
      instantController.update({
        hands: [{ id: 'Bad', landmarks: [] }],
        targets,
        menuBounds,
        timestampMs: Number.NaN,
        enabled: true,
        spatialGestureActive: false,
      }).isOverMenu,
    ).toBe(false);

    // Malformed hand + no valid candidates resets state
    expect(
      instantController.update({
        hands: [{ id: 'Bad', landmarks: [{ x: 0, y: 0 }] }],
        targets,
        menuBounds,
        timestampMs: 10,
        enabled: true,
        spatialGestureActive: false,
      }).isOverMenu,
    ).toBe(false);

    // When multiple hands are passed, prefers candidate over the menu
    const multiHand = instantController.update({
      hands: [handLow, handHigh],
      targets,
      menuBounds,
      timestampMs: 20,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(multiHand.triggeredTargetId).toBe('preset-classic');
    expect(multiHand.progress).toBe(1);

    // Backward timestamp inside cooldown returns inactive
    expect(
      instantController.update({
        hands: [handHigh],
        targets,
        menuBounds,
        timestampMs: 5,
        enabled: true,
        spatialGestureActive: false,
      }).isOverMenu,
    ).toBe(false);

    // reset() clears cooldown and hover state
    instantController.reset();
    const afterReset = instantController.update({
      hands: [handHigh],
      targets,
      menuBounds,
      timestampMs: 25,
      enabled: true,
      spatialGestureActive: false,
    });
    expect(afterReset.triggeredTargetId).toBe('preset-classic');
  });
});
