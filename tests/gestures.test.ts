import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COOLDOWN_MS,
  DEFAULT_OVERHEAD_COOLDOWN_MS,
  OVERHEAD_TRIGGER_LINE_RATIO,
  OneEuroFilter,
  Point2DFilter,
  TouchDetector,
  computeOverheadHysteresisRatio,
  computeOverheadTriggerZone,
  computeOverheadTriggerZoneFromKeys,
  type FingertipIndex,
  type HandLandmarksInput,
  type LandmarkPoint,
  type NoteTriggerEvent,
} from '@/core/gestures';
import { DEFAULT_PIANO_BOX, buildKeyboardLayout } from '@/core/piano';

function createSyntheticHand(
  id: string,
  wristY: number,
  indexTipX: number,
  indexTipY: number,
  baseTipY = 0.3,
): HandLandmarksInput {
  const landmarks: LandmarkPoint[] = Array.from({ length: 21 }, () => ({
    x: indexTipX,
    y: baseTipY,
    z: 0,
  }));

  landmarks[0] = { x: indexTipX, y: wristY, z: 0 };
  landmarks[8] = { x: indexTipX, y: indexTipY, z: 0 };

  return { id, landmarks };
}

describe('TouchDetector', () => {
  const keys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
    baseOctave: 3,
    numOctaves: 2,
    invertKeys: false,
  });

  const c4 = keys.find((key) => key.note === 'C4');
  const d4 = keys.find((key) => key.note === 'D4');

  if (!c4 || !d4) {
    throw new Error('Expected C4 and D4 keys in default 2-octave layout.');
  }

  const c4X = c4.x + c4.w * 0.4;
  const d4X = d4.x + d4.w * 0.5;
  const keyTopY = c4.y + c4.h * 0.15;

  it('does not trigger a note on slow downward movement below touchSensitivity', () => {
    const detector = new TouchDetector();
    const events: NoteTriggerEvent[] = [];
    const dtMs = 16;
    const slowSpeed = 0.15;

    for (let step = 0; step < 12; step += 1) {
      const t = step * dtMs;
      const tipY = keyTopY + slowSpeed * (t / 1000);
      const result = detector.update([createSyntheticHand('Right', 0.4, c4X, tipY)], keys, t, 0.35);
      events.push(...result.events);
    }

    expect(events).toHaveLength(0);
  });

  it('compensates for whole-hand movement when fingertip and wrist descend together', () => {
    const detector = new TouchDetector();
    const events: NoteTriggerEvent[] = [];
    const dtMs = 16;
    const handDropSpeed = 1.2;

    for (let step = 0; step < 12; step += 1) {
      const t = step * dtMs;
      const deltaY = handDropSpeed * (t / 1000);
      const result = detector.update(
        [createSyntheticHand('Right', 0.35 + deltaY, c4X, keyTopY + deltaY, 0.3 + deltaY)],
        keys,
        t,
        0.35,
      );
      events.push(...result.events);

      for (const finger of result.fingers) {
        expect(Math.abs(finger.vyRel)).toBeLessThan(1e-9);
      }
    }

    expect(events).toHaveLength(0);
  });

  it('triggers exactly once on a deliberate downward strike exceeding touchSensitivity', () => {
    const detector = new TouchDetector();
    const events: NoteTriggerEvent[] = [];
    const dtMs = 16;
    const strikeSpeed = 1.2;
    let triggerSnapshotFound = false;

    for (let step = 0; step < 8; step += 1) {
      const t = step * dtMs;
      const tipY = keyTopY + strikeSpeed * (t / 1000);
      const result = detector.update([createSyntheticHand('Right', 0.4, c4X, tipY)], keys, t, 0.35);
      events.push(...result.events);

      const indexFinger = result.fingers.find((finger) => finger.landmarkIndex === 8);
      if (indexFinger?.triggeredThisFrame) {
        triggerSnapshotFound = true;
        expect(indexFinger.state).toBe('PRESSED');
        expect(indexFinger.hoveredNote).toBe('C4');
        expect(indexFinger.vyRel).toBeGreaterThan(0.35);
      }
    }

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      note: 'C4',
      midi: 60,
      handId: 'Right',
      landmarkIndex: 8,
    });
    expect(triggerSnapshotFound).toBe(true);
  });

  it('blocks repeated triggers during cooldown and stays disarmed while remaining on the key', () => {
    const detector = new TouchDetector();
    const dtMs = 16;
    let t = 0;

    detector.update([createSyntheticHand('Right', 0.4, c4X, keyTopY)], keys, t, 0.35);

    const allEvents: NoteTriggerEvent[] = [];
    let tipY = keyTopY;

    // Strike down to trigger C4, then continue pressing gently across cooldown boundary
    for (let step = 1; step <= 15; step += 1) {
      t = step * dtMs;
      tipY += step <= 4 ? 0.02 : 0.002;
      const result = detector.update([createSyntheticHand('Right', 0.4, c4X, tipY)], keys, t, 0.35);
      allEvents.push(...result.events);
    }

    expect(allEvents).toHaveLength(1);
    const triggerTime = allEvents[0]?.timestampMs ?? 0;
    expect(t - triggerTime).toBeGreaterThan(DEFAULT_COOLDOWN_MS);

    // Even after cooldown elapses, moving downward again without lifting or leaving stays COOLDOWN
    const lateDownResult = detector.update(
      [createSyntheticHand('Right', 0.4, c4X, tipY + 0.02)],
      keys,
      t + dtMs,
      0.35,
    );
    expect(lateDownResult.events).toHaveLength(0);
    const indexFinger = lateDownResult.fingers.find((finger) => finger.landmarkIndex === 8);
    expect(indexFinger?.state).toBe('COOLDOWN');
  });

  it('rearms after cooldown when lifting the finger and allows a second strike', () => {
    const detector = new TouchDetector();
    const dtMs = 16;
    let t = 0;
    let tipY = keyTopY;

    detector.update([createSyntheticHand('Right', 0.4, c4X, tipY)], keys, t, 0.35);

    const events: NoteTriggerEvent[] = [];
    for (let step = 1; step <= 12; step += 1) {
      t = step * dtMs;
      tipY += step <= 4 ? 0.02 : 0;
      const res = detector.update([createSyntheticHand('Right', 0.4, c4X, tipY)], keys, t, 0.35);
      events.push(...res.events);
    }
    expect(events).toHaveLength(1);

    // Lift finger cleanly after cooldown (> 160 ms)
    for (let step = 0; step < 4; step += 1) {
      t += dtMs;
      tipY -= 0.02;
      const res = detector.update([createSyntheticHand('Right', 0.4, c4X, tipY)], keys, t, 0.35);
      expect(res.events).toHaveLength(0);
    }

    const liftedFinger = detector
      .update([createSyntheticHand('Right', 0.4, c4X, tipY)], keys, t + dtMs, 0.35)
      .fingers.find((finger) => finger.landmarkIndex === 8);
    expect(liftedFinger?.state).toBe('IDLE');
    t += dtMs;

    // Strike again downward on C4
    for (let step = 0; step < 5; step += 1) {
      t += dtMs;
      tipY += 0.02;
      const res = detector.update([createSyntheticHand('Right', 0.4, c4X, tipY)], keys, t, 0.35);
      events.push(...res.events);
    }

    expect(events).toHaveLength(2);
    expect(events[1]?.note).toBe('C4');
  });

  it('rearms after cooldown when moving off the active key onto another key', () => {
    const detector = new TouchDetector();
    const dtMs = 16;
    let t = 0;
    let tipY = keyTopY;

    detector.update([createSyntheticHand('Right', 0.4, c4X, tipY)], keys, t, 0.35);

    const events: NoteTriggerEvent[] = [];
    for (let step = 1; step <= 12; step += 1) {
      t = step * dtMs;
      tipY += step <= 4 ? 0.02 : 0;
      const res = detector.update([createSyntheticHand('Right', 0.4, c4X, tipY)], keys, t, 0.35);
      events.push(...res.events);
    }
    expect(events).toHaveLength(1);

    // Move horizontally onto D4 at constant tipY while letting the filter settle onto D4
    let switchRes = detector.update(
      [createSyntheticHand('Right', 0.4, d4X, tipY)],
      keys,
      t + dtMs,
      0.35,
    );
    t += dtMs;
    expect(switchRes.events).toHaveLength(0);

    for (let step = 0; step < 5; step += 1) {
      t += dtMs;
      switchRes = detector.update([createSyntheticHand('Right', 0.4, d4X, tipY)], keys, t, 0.35);
      expect(switchRes.events).toHaveLength(0);
    }
    const switchedFinger = switchRes.fingers.find((finger) => finger.landmarkIndex === 8);
    expect(switchedFinger?.state).toBe('IDLE');
    expect(switchedFinger?.hoveredNote).toBe('D4');

    // Now strike D4 downward
    for (let step = 0; step < 5; step += 1) {
      t += dtMs;
      tipY += 0.02;
      const res = detector.update([createSyntheticHand('Right', 0.4, d4X, tipY)], keys, t, 0.35);
      events.push(...res.events);
    }

    expect(events).toHaveLength(2);
    expect(events[1]?.note).toBe('D4');
  });

  it('clears hand history on exit and avoids phantom triggers upon re-entry or large frame gaps', () => {
    const detector = new TouchDetector();

    // Hand enters over C4 near top
    detector.update([createSyntheticHand('Right', 0.4, c4X, keyTopY)], keys, 16, 0.35);

    // Hand leaves frame
    const emptyResult = detector.update([], keys, 32, 0.35);
    expect(emptyResult.events).toHaveLength(0);
    expect(emptyResult.fingers).toHaveLength(0);

    // Hand re-enters much lower inside C4 — must not fire a phantom strike
    const reentryResult = detector.update(
      [createSyntheticHand('Right', 0.4, c4X, c4.y + c4.h * 0.9)],
      keys,
      48,
      0.35,
    );
    expect(reentryResult.events).toHaveLength(0);

    // Large timestamp gap (> maxDtSeconds) resets filter and produces zero phantom strikes
    const gapResult = detector.update(
      [createSyntheticHand('Right', 0.4, c4X, c4.y + c4.h * 0.95)],
      keys,
      400,
      0.35,
    );
    expect(gapResult.events).toHaveLength(0);
  });

  it('handles non-positive dt safely without triggers or NaN coordinates', () => {
    const detector = new TouchDetector();

    detector.update([createSyntheticHand('Right', 0.4, c4X, keyTopY)], keys, 100, 0.35);

    const sameTimestampResult = detector.update(
      [createSyntheticHand('Right', 0.4, c4X, c4.y + c4.h * 0.8)],
      keys,
      100,
      0.35,
    );
    expect(sameTimestampResult.events).toHaveLength(0);

    const backwardTimestampResult = detector.update(
      [createSyntheticHand('Right', 0.4, c4X, c4.y + c4.h * 0.9)],
      keys,
      90,
      0.35,
    );
    expect(backwardTimestampResult.events).toHaveLength(0);

    for (const finger of backwardTimestampResult.fingers) {
      expect(Number.isFinite(finger.x)).toBe(true);
      expect(Number.isFinite(finger.y)).toBe(true);
      expect(Number.isFinite(finger.vyRel)).toBe(true);
    }

    // Non-finite timestamp, incomplete landmarks, and reset()
    expect(detector.update([], keys, Number.NaN, 0.35)).toEqual({ events: [], fingers: [] });
    expect(
      detector.update([{ id: 'Short', landmarks: [{ x: 0.5, y: 0.5 }] }], keys, 120, 0.35).fingers,
    ).toHaveLength(0);
    expect(
      detector.update([createSyntheticHand('BadWrist', Number.NaN, c4X, keyTopY)], keys, 130, 0.35)
        .fingers,
    ).toHaveLength(0);

    detector.reset();
    expect(detector.update([], keys, 140, 0.35).fingers).toHaveLength(0);
  });
});

describe('OneEuroFilter and Point2DFilter', () => {
  it('filters signals smoothly, guards non-finite or non-positive inputs, and supports reset()', () => {
    const filter = new OneEuroFilter({ minCutoff: 2.0, beta: 4.0, dCutoff: 1.0 });

    // Non-finite initial value returns 0
    expect(filter.filter(Number.NaN, 0.016)).toBe(0);

    // First valid sample passes through untouched
    expect(filter.filter(1.0, 0.016)).toBe(1.0);

    // Non-positive dt returns previous filtered value
    expect(filter.filter(2.0, 0)).toBe(1.0);

    // Non-finite sample falls back to previous filtered value
    expect(filter.filter(Number.POSITIVE_INFINITY, 0.016)).toBe(1.0);

    // Valid step moves toward target smoothly
    const next = filter.filter(2.0, 0.016);
    expect(next).toBeGreaterThan(1.0);
    expect(next).toBeLessThan(2.0);

    filter.reset();
    expect(filter.filter(5.0, 0.016)).toBe(5.0);

    const pointFilter = new Point2DFilter();
    expect(pointFilter.filter(0.2, 0.8, 0.016)).toEqual({ x: 0.2, y: 0.8 });
    const moved = pointFilter.filter(0.6, 0.4, 0.016);
    expect(moved.x).toBeGreaterThan(0.2);
    expect(moved.y).toBeLessThan(0.8);

    pointFilter.reset();
    expect(pointFilter.filter(0.9, 0.1, 0.016)).toEqual({ x: 0.9, y: 0.1 });
  });
});

function createOverhead2DHand(
  id: string,
  positionedFingers: ReadonlyArray<readonly [tipIndex: FingertipIndex, x: number, y: number]>,
): HandLandmarksInput {
  const landmarks: LandmarkPoint[] = Array.from({ length: 21 }, () => ({
    x: 0.005,
    y: 0.99,
    z: 0,
  }));
  landmarks[0] = { x: 0.5, y: 0.96, z: 0 };

  for (const [tipIndex, x, y] of positionedFingers) {
    landmarks[tipIndex] = { x, y, z: 0 };
  }

  return { id, landmarks };
}

describe('TouchDetector (overhead mode — 2D trigger line)', () => {
  const keys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
    baseOctave: 3,
    numOctaves: 2,
    invertKeys: false,
  });
  const c3 = keys.find((key) => key.note === 'C3');
  const e3 = keys.find((key) => key.note === 'E3');
  const g3 = keys.find((key) => key.note === 'G3');
  const c4 = keys.find((key) => key.note === 'C4');
  const cSharp4 = keys.find((key) => key.note === 'C#4');
  const d4 = keys.find((key) => key.note === 'D4');
  const e4 = keys.find((key) => key.note === 'E4');
  const g4 = keys.find((key) => key.note === 'G4');

  if (!c3 || !e3 || !g3 || !c4 || !cSharp4 || !d4 || !e4 || !g4) {
    throw new Error('Expected C3..G4 keys in default 2-octave layout.');
  }

  const zone = computeOverheadTriggerZone(DEFAULT_PIANO_BOX, 0.35);
  const c4X = c4.x + c4.w * 0.35;
  const cSharp4X = cSharp4.x + cSharp4.w * 0.5;
  const d4X = d4.x + d4.w * 0.5;
  const e4X = e4.x + e4.w * 0.65;

  it('computes trigger line above black-key bottom edge and scales hysteresis with sensitivity', () => {
    expect(computeOverheadHysteresisRatio(0.15)).toBeCloseTo(0.03, 6);
    expect(computeOverheadHysteresisRatio(0.85)).toBeCloseTo(0.07, 6);
    expect(computeOverheadTriggerZoneFromKeys([], 0.35)).toBeNull();

    const lowZone = computeOverheadTriggerZone(DEFAULT_PIANO_BOX, 0.15);
    const highZone = computeOverheadTriggerZone(DEFAULT_PIANO_BOX, 0.85);
    const keyZone = computeOverheadTriggerZoneFromKeys(keys, 0.35);

    expect(lowZone.triggerY).toBeCloseTo(
      lowZone.top + lowZone.height * OVERHEAD_TRIGGER_LINE_RATIO,
    );
    expect(cSharp4.y + cSharp4.h).toBeGreaterThan(lowZone.triggerY);
    expect(highZone.triggerY).toBeCloseTo(lowZone.triggerY, 6);
    expect(highZone.rearmY - highZone.triggerY).toBeGreaterThan(lowZone.rearmY - lowZone.triggerY);
    expect(keyZone).not.toBeNull();
    if (keyZone) {
      expect(keyZone.triggerY).toBeCloseTo(zone.triggerY, 6);
      expect(keyZone.rearmY).toBeCloseTo(zone.rearmY, 6);
      expect(keyZone.left).toBeCloseTo(zone.left, 6);
      expect(keyZone.right).toBeCloseTo(zone.right, 6);
    }
  });

  it('never fires when both hands stay stationary or jitter inside the resting zone', () => {
    const detector = new TouchDetector();

    for (let step = 0; step < 12; step += 1) {
      const t = step * 16;
      const jitter = (step % 2 === 0 ? 1 : -1) * 0.004;
      const leftHand = createOverhead2DHand('Left', [
        [8, c3.x + c3.w * 0.4, zone.rearmY + 0.04 + jitter],
      ]);
      const rightHand = createOverhead2DHand('Right', [[8, c4X, zone.rearmY + 0.04 - jitter]]);

      const res = detector.update([leftHand, rightHand], keys, t, 0.35, 'overhead');
      expect(res.events).toHaveLength(0);

      const leftIndex = res.fingers.find((f) => f.handId === 'Left' && f.landmarkIndex === 8);
      const rightIndex = res.fingers.find((f) => f.handId === 'Right' && f.landmarkIndex === 8);
      expect(leftIndex?.state).toBe('RESTING');
      expect(leftIndex?.armed).toBe(true);
      expect(rightIndex?.state).toBe('RESTING');
      expect(rightIndex?.armed).toBe(true);
    }
  });

  it('triggers white and black keys directly on crossing, stays silent while held active, and blocks lateral slide', () => {
    const detector = new TouchDetector();
    let t = 0;
    let tipY = zone.rearmY + 0.03;

    // Initial frame resting under C4
    detector.update([createOverhead2DHand('Right', [[8, c4X, tipY]])], keys, t, 0.35, 'overhead');

    // Advance steadily across triggerY into C4 active zone
    const whiteEvents: NoteTriggerEvent[] = [];
    for (let step = 1; step <= 8; step += 1) {
      t += 16;
      tipY -= 0.012;
      const res = detector.update(
        [createOverhead2DHand('Right', [[8, c4X, tipY]])],
        keys,
        t,
        0.35,
        'overhead',
      );
      whiteEvents.push(...res.events);
    }
    expect(whiteEvents).toHaveLength(1);
    expect(whiteEvents[0]).toMatchObject({ note: 'C4', midi: 60, landmarkIndex: 8 });

    // Holding stationary above trigger line never re-triggers
    for (let step = 0; step < 6; step += 1) {
      t += 16;
      const heldRes = detector.update(
        [createOverhead2DHand('Right', [[8, c4X, tipY]])],
        keys,
        t,
        0.35,
        'overhead',
      );
      expect(heldRes.events).toHaveLength(0);
      const indexFinger = heldRes.fingers.find((f) => f.landmarkIndex === 8);
      expect(indexFinger?.state).toBe('ACTIVE');
      expect(indexFinger?.armed).toBe(false);
    }

    // Sliding laterally across D4 and E4 while remaining ACTIVE never triggers neighbor keys
    for (const targetX of [d4X, e4X]) {
      for (let step = 0; step < 4; step += 1) {
        t += 16;
        const slideRes = detector.update(
          [createOverhead2DHand('Right', [[8, targetX, tipY]])],
          keys,
          t,
          0.35,
          'overhead',
        );
        expect(slideRes.events).toHaveLength(0);
      }
    }

    // Separate finger directly under black key C#4 crosses just past triggerY and hits C#4 directly
    const blackDetector = new TouchDetector();
    const blackY = zone.rearmY + 0.02;
    const blackEvents: NoteTriggerEvent[] = [];
    for (let step = 0; step <= 14; step += 1) {
      const targetY = Math.max(zone.triggerY - 0.005, blackY - step * 0.005);
      const res = blackDetector.update(
        [createOverhead2DHand('Right', [[8, cSharp4X, targetY]])],
        keys,
        step * 16,
        0.35,
        'overhead',
      );
      blackEvents.push(...res.events);
    }
    expect(blackEvents).toHaveLength(1);
    expect(blackEvents[0]).toMatchObject({ note: 'C#4', midi: 61, landmarkIndex: 8 });
  });

  it('ignores jitter inside hysteresis band, blocks within cooldown, and rearms after retreating past rearmY', () => {
    const detector = new TouchDetector();
    const wideZone = computeOverheadTriggerZone(DEFAULT_PIANO_BOX, 0.85);
    let t = 0;
    const events: NoteTriggerEvent[] = [];

    // Rest below rearmY, then advance cleanly past triggerY
    detector.update(
      [createOverhead2DHand('Right', [[8, c4X, wideZone.rearmY + 0.025]])],
      keys,
      t,
      0.85,
      'overhead',
    );
    for (let step = 1; step <= 6; step += 1) {
      t += 16;
      const res = detector.update(
        [createOverhead2DHand('Right', [[8, c4X, wideZone.triggerY - 0.02]])],
        keys,
        t,
        0.85,
        'overhead',
      );
      events.push(...res.events);
    }
    expect(events).toHaveLength(1);
    const firstTriggerMs = events[0]?.timestampMs ?? t;

    // Oscillate strictly inside (triggerY, rearmY) well beyond cooldown: must stay ACTIVE without re-arming
    for (let step = 0; step < 12; step += 1) {
      t += 16;
      const bandY = step % 2 === 0 ? wideZone.rearmY - 0.003 : wideZone.triggerY + 0.003;
      const res = detector.update(
        [createOverhead2DHand('Right', [[8, c4X, bandY]])],
        keys,
        t,
        0.85,
        'overhead',
      );
      expect(res.events).toHaveLength(0);
      const indexFinger = res.fingers.find((f) => f.landmarkIndex === 8);
      expect(indexFinger?.state).toBe('ACTIVE');
      expect(indexFinger?.armed).toBe(false);
    }

    // Fast retreat + immediate re-cross inside a short cooldown window (< 140 ms) is suppressed by cooldown
    const fastDetector = new TouchDetector();
    let ft = 0;
    fastDetector.update(
      [createOverhead2DHand('Right', [[8, c4X, wideZone.rearmY + 0.04]])],
      keys,
      ft,
      0.85,
      'overhead',
    );
    const fastEvents: NoteTriggerEvent[] = [];
    for (let step = 1; step <= 3; step += 1) {
      ft += 16;
      fastEvents.push(
        ...fastDetector.update(
          [createOverhead2DHand('Right', [[8, c4X, wideZone.triggerY - 0.04]])],
          keys,
          ft,
          0.85,
          'overhead',
        ).events,
      );
    }
    expect(fastEvents).toHaveLength(1);

    // Quick bounce across rearmY and back above triggerY within ~80ms (< 140ms cooldown)
    for (let step = 0; step < 3; step += 1) {
      ft += 16;
      fastEvents.push(
        ...fastDetector.update(
          [createOverhead2DHand('Right', [[8, c4X, wideZone.rearmY + 0.06]])],
          keys,
          ft,
          0.85,
          'overhead',
        ).events,
      );
    }
    for (let step = 0; step < 3; step += 1) {
      ft += 16;
      fastEvents.push(
        ...fastDetector.update(
          [createOverhead2DHand('Right', [[8, c4X, wideZone.triggerY - 0.06]])],
          keys,
          ft,
          0.85,
          'overhead',
        ).events,
      );
    }
    expect(ft - (fastEvents[0]?.timestampMs ?? ft)).toBeGreaterThan(0);
    expect(ft - (fastEvents[0]?.timestampMs ?? ft)).toBeLessThan(DEFAULT_OVERHEAD_COOLDOWN_MS);
    expect(fastEvents).toHaveLength(1);

    // Now on main detector (well past cooldown), retreat beyond rearmY -> RESTING, then cross again -> 2nd note
    let rearmed = false;
    for (let step = 0; step < 6; step += 1) {
      t += 16;
      const res = detector.update(
        [createOverhead2DHand('Right', [[8, c4X, wideZone.rearmY + 0.03]])],
        keys,
        t,
        0.85,
        'overhead',
      );
      expect(res.events).toHaveLength(0);
      const indexFinger = res.fingers.find((f) => f.landmarkIndex === 8);
      if (indexFinger?.state === 'RESTING' && indexFinger.armed) {
        rearmed = true;
      }
    }
    expect(rearmed).toBe(true);
    expect(t - firstTriggerMs).toBeGreaterThan(DEFAULT_OVERHEAD_COOLDOWN_MS);

    for (let step = 0; step < 6; step += 1) {
      t += 16;
      const res = detector.update(
        [createOverhead2DHand('Right', [[8, c4X, wideZone.triggerY - 0.025]])],
        keys,
        t,
        0.85,
        'overhead',
      );
      events.push(...res.events);
    }
    expect(events).toHaveLength(2);
    expect(events[1]?.note).toBe('C4');
  });

  it('triggers simultaneous chords symmetrically across multiple fingers on left and right hands', () => {
    const detector = new TouchDetector();
    let t = 0;
    const chordEvents: NoteTriggerEvent[] = [];

    const leftChordXs = [c3.x + c3.w * 0.4, e3.x + e3.w * 0.5, g3.x + g3.w * 0.5] as const;
    const rightChordXs = [c4.x + c4.w * 0.4, e4.x + e4.w * 0.5, g4.x + g4.w * 0.5] as const;

    const makeHands = (y: number): HandLandmarksInput[] => [
      createOverhead2DHand('Left', [
        [4, leftChordXs[0], y],
        [8, leftChordXs[1], y],
        [12, leftChordXs[2], y],
      ]),
      createOverhead2DHand('Right', [
        [4, rightChordXs[0], y],
        [8, rightChordXs[1], y],
        [12, rightChordXs[2], y],
      ]),
    ];

    detector.update(makeHands(zone.rearmY + 0.03), keys, t, 0.35, 'overhead');

    for (let step = 1; step <= 8; step += 1) {
      t += 16;
      const res = detector.update(
        makeHands(zone.rearmY + 0.03 - step * 0.01),
        keys,
        t,
        0.35,
        'overhead',
      );
      chordEvents.push(...res.events);
    }

    const notes = chordEvents.map((event) => event.note).sort();
    expect(notes).toEqual(['C3', 'C4', 'E3', 'E4', 'G3', 'G4']);
  });

  it('protects against top-edge entry without arming first and resets cleanly on mode switch', () => {
    const detector = new TouchDetector();
    let t = 0;
    let tipY = zone.top - 0.04;

    // Enter from top edge (e.g. descending from floating menu) down into resting zone
    detector.update([createOverhead2DHand('Right', [[8, c4X, tipY]])], keys, t, 0.35, 'overhead');

    for (let step = 1; step <= 18; step += 1) {
      t += 16;
      tipY += 0.018;
      const res = detector.update(
        [createOverhead2DHand('Right', [[8, c4X, tipY]])],
        keys,
        t,
        0.35,
        'overhead',
      );
      expect(res.events).toHaveLength(0);
    }

    // Settle inside RESTING zone
    let armedAfterSettle = false;
    for (let step = 0; step < 5; step += 1) {
      t += 16;
      const res = detector.update(
        [createOverhead2DHand('Right', [[8, c4X, zone.rearmY + 0.03]])],
        keys,
        t,
        0.35,
        'overhead',
      );
      expect(res.events).toHaveLength(0);
      const indexFinger = res.fingers.find((f) => f.landmarkIndex === 8);
      if (indexFinger?.state === 'RESTING' && indexFinger.armed) {
        armedAfterSettle = true;
      }
    }
    expect(armedAfterSettle).toBe(true);

    // Advance cleanly from RESTING across triggerY -> fires C4
    const advanceEvents: NoteTriggerEvent[] = [];
    for (let step = 0; step < 6; step += 1) {
      t += 16;
      const res = detector.update(
        [createOverhead2DHand('Right', [[8, c4X, zone.triggerY - 0.02]])],
        keys,
        t,
        0.35,
        'overhead',
      );
      advanceEvents.push(...res.events);
    }
    expect(advanceEvents).toHaveLength(1);
    expect(advanceEvents[0]?.note).toBe('C4');

    // Switching touchMode to 'frontal' resets cleanly without phantom triggers
    const switchFrame = detector.update(
      [createSyntheticHand('Right', 0.4, c4X, c4.y + c4.h * 0.85)],
      keys,
      t + 16,
      0.35,
      'frontal',
    );
    expect(switchFrame.events).toHaveLength(0);
    const frontalFinger = switchFrame.fingers.find((finger) => finger.landmarkIndex === 8);
    expect(frontalFinger?.state).toBe('IDLE');
    expect(frontalFinger?.armed).toBe(false);
  });
});
