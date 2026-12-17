import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COOLDOWN_MS,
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
  });
});
