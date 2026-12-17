import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COOLDOWN_MS,
  OneEuroFilter,
  Point2DFilter,
  TouchDetector,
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

function createOverheadSyntheticHand(options: {
  id: string;
  indexX: number;
  indexMcpY: number;
  indexTipY: number;
  indexTipZ?: number;
  wristZ?: number;
  translateX?: number;
  translateY?: number;
  translateZ?: number;
}): HandLandmarksInput {
  const hs = 0.12;
  const dx = options.translateX ?? 0;
  const dy = options.translateY ?? 0;
  const dz = options.translateZ ?? 0;
  const wristZ = (options.wristZ ?? 0) + dz;

  const landmarks: LandmarkPoint[] = Array.from({ length: 21 }, () => ({
    x: options.indexX + dx,
    y: options.indexMcpY + 0.14 + dy,
    z: wristZ,
  }));

  landmarks[0] = { x: options.indexX + dx, y: options.indexMcpY + hs + dy, z: wristZ };
  landmarks[9] = { x: options.indexX + dx, y: options.indexMcpY + dy, z: wristZ };

  // Non-index fingers positioned neutrally away from piano trigger velocity
  const passiveChains: ReadonlyArray<readonly [mcp: number, pip: number, tip: number, ox: number]> =
    [
      [2, 3, 4, -0.04],
      [9, 10, 12, 0.02],
      [13, 14, 16, 0.05],
      [17, 18, 20, 0.08],
    ];
  for (const [mcp, pip, tip, ox] of passiveChains) {
    landmarks[mcp] = { x: options.indexX + ox + dx, y: options.indexMcpY + dy, z: wristZ };
    landmarks[pip] = {
      x: options.indexX + ox + dx,
      y: options.indexMcpY - 0.06 + dy,
      z: wristZ,
    };
    landmarks[tip] = {
      x: options.indexX + ox + dx,
      y: options.indexMcpY - 0.12 + dy,
      z: wristZ,
    };
  }

  landmarks[5] = { x: options.indexX + dx, y: options.indexMcpY + dy, z: wristZ };
  landmarks[6] = {
    x: options.indexX + dx,
    y: (options.indexMcpY + options.indexTipY) / 2 + dy,
    z: (options.indexTipZ ?? 0) / 2 + wristZ,
  };
  landmarks[8] = {
    x: options.indexX + dx,
    y: options.indexTipY + dy,
    z: (options.indexTipZ ?? 0) + dz,
  };

  return { id: options.id, landmarks };
}

describe('TouchDetector (overhead mode)', () => {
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
  const indexMcpY = c4.y + c4.h * 0.85;
  const extendedTipY = c4.y + c4.h * 0.25;

  it('triggers a note when flexing and pushing deeper in Z over a key, and handles pure Z press', () => {
    const detector = new TouchDetector();
    const events: NoteTriggerEvent[] = [];

    for (let step = 0; step < 8; step += 1) {
      const t = step * 16;
      const tipY = extendedTipY + step * 0.014;
      const tipZ = step * 0.012;
      const hand = createOverheadSyntheticHand({
        id: 'Right',
        indexX: c4X,
        indexMcpY,
        indexTipY: tipY,
        indexTipZ: tipZ,
      });
      const res = detector.update([hand], keys, t, 0.35, 'overhead');
      events.push(...res.events);
    }

    expect(events).toHaveLength(1);
    expect(events[0]?.note).toBe('C4');
    expect(events[0]?.landmarkIndex).toBe(8);

    // Relative Z depth push alone (while finger 2D projection remains straight) also triggers cleanly
    const zDetector = new TouchDetector();
    const zEvents: NoteTriggerEvent[] = [];
    for (let step = 0; step < 8; step += 1) {
      const t = step * 16;
      const hand = createOverheadSyntheticHand({
        id: 'Right',
        indexX: c4X,
        indexMcpY,
        indexTipY: extendedTipY,
        indexTipZ: step * 0.03,
      });
      const res = zDetector.update([hand], keys, t, 0.35, 'overhead');
      zEvents.push(...res.events);
    }

    expect(zEvents).toHaveLength(1);
    expect(zEvents[0]?.note).toBe('C4');
  });

  it('rejects slow motion, stationary hands, and rigid whole-hand translation in overhead mode', () => {
    const detector = new TouchDetector();

    // Slow flexion/Z well below touchSensitivity (~0.10 handScale/s + ~0.04/s Z)
    for (let step = 0; step < 10; step += 1) {
      const hand = createOverheadSyntheticHand({
        id: 'Right',
        indexX: c4X,
        indexMcpY,
        indexTipY: extendedTipY + step * 0.0002,
        indexTipZ: step * 0.0005,
      });
      const res = detector.update([hand], keys, step * 16, 0.35, 'overhead');
      expect(res.events).toHaveLength(0);
    }

    // Translating the whole hand uniformly in X/Y/Z without flexing relative to MCP or wrist Z
    const rigidDetector = new TouchDetector();
    for (let step = 0; step < 10; step += 1) {
      const hand = createOverheadSyntheticHand({
        id: 'Right',
        indexX: c4X,
        indexMcpY,
        indexTipY: extendedTipY,
        translateX: step * 0.002,
        translateY: step * 0.015,
        translateZ: step * 0.03,
      });
      const res = rigidDetector.update([hand], keys, step * 16, 0.35, 'overhead');
      expect(res.events).toHaveLength(0);
    }
  });

  it('respects cooldown, rearms upon finger extension or key exit, and resets on mode switch', () => {
    const detector = new TouchDetector();
    let t = 0;
    let tipY = extendedTipY;
    let tipZ = 0;
    const events: NoteTriggerEvent[] = [];

    for (let step = 0; step < 12; step += 1) {
      t = step * 16;
      if (step > 0 && step <= 5) {
        tipY += 0.014;
        tipZ += 0.012;
      }
      const hand = createOverheadSyntheticHand({
        id: 'Right',
        indexX: c4X,
        indexMcpY,
        indexTipY: tipY,
        indexTipZ: tipZ,
      });
      const res = detector.update([hand], keys, t, 0.35, 'overhead');
      events.push(...res.events);
    }
    expect(events).toHaveLength(1);
    expect(t).toBeGreaterThan(DEFAULT_COOLDOWN_MS);

    // Extending finger back out rearms to IDLE after cooldown
    for (let step = 0; step < 5; step += 1) {
      t += 16;
      tipY -= 0.015;
      tipZ -= 0.012;
      const hand = createOverheadSyntheticHand({
        id: 'Right',
        indexX: c4X,
        indexMcpY,
        indexTipY: tipY,
        indexTipZ: tipZ,
      });
      detector.update([hand], keys, t, 0.35, 'overhead');
    }

    const rearmedSnapshot = detector
      .update(
        [
          createOverheadSyntheticHand({
            id: 'Right',
            indexX: c4X,
            indexMcpY,
            indexTipY: tipY,
            indexTipZ: tipZ,
          }),
        ],
        keys,
        t + 16,
        0.35,
        'overhead',
      )
      .fingers.find((finger) => finger.landmarkIndex === 8);
    expect(rearmedSnapshot?.state).toBe('IDLE');
    t += 16;

    // Slide laterally onto D4 and let the X filter settle before striking D4
    for (let step = 0; step < 5; step += 1) {
      t += 16;
      const slideRes = detector.update(
        [
          createOverheadSyntheticHand({
            id: 'Right',
            indexX: d4X,
            indexMcpY,
            indexTipY: tipY,
            indexTipZ: tipZ,
          }),
        ],
        keys,
        t,
        0.35,
        'overhead',
      );
      expect(slideRes.events).toHaveLength(0);
    }

    // Second strike on D4 after moving/re-flexing
    for (let step = 0; step < 6; step += 1) {
      t += 16;
      tipY += 0.015;
      tipZ += 0.012;
      const hand = createOverheadSyntheticHand({
        id: 'Right',
        indexX: d4X,
        indexMcpY,
        indexTipY: tipY,
        indexTipZ: tipZ,
      });
      const res = detector.update([hand], keys, t, 0.35, 'overhead');
      events.push(...res.events);
    }
    expect(events).toHaveLength(2);
    expect(events[1]?.note).toBe('D4');

    // Switching touchMode between 'overhead' and 'frontal' resets hand state cleanly with zero phantom strike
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
  });
});
