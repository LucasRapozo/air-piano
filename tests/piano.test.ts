import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PIANO_BOX,
  MAX_PIANO_BOX_WIDTH,
  PIANO_BOX_HORIZONTAL_MARGIN,
  buildKeyboardLayout,
  clampPianoBox,
  hitTestKey,
} from '@/core/piano';

describe('keyboardLayout', () => {
  it('builds a 2-octave layout (C3 to C5) with 15 white and 10 black keys', () => {
    const keys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
      baseOctave: 3,
      numOctaves: 2,
      invertKeys: false,
    });

    const whiteKeys = keys.filter((key) => !key.isBlack);
    const blackKeys = keys.filter((key) => key.isBlack);

    expect(keys).toHaveLength(25);
    expect(whiteKeys).toHaveLength(15);
    expect(blackKeys).toHaveLength(10);

    expect(whiteKeys[0]?.note).toBe('C3');
    expect(whiteKeys[0]?.midi).toBe(48);
    expect(whiteKeys[whiteKeys.length - 1]?.note).toBe('C5');
    expect(whiteKeys[whiteKeys.length - 1]?.midi).toBe(72);

    for (const key of keys) {
      expect(key.x).toBeGreaterThanOrEqual(0);
      expect(key.y).toBeGreaterThanOrEqual(0);
      expect(key.x + key.w).toBeLessThanOrEqual(1);
      expect(key.y + key.h).toBeLessThanOrEqual(1);
    }

    for (let i = 1; i < whiteKeys.length; i += 1) {
      const prev = whiteKeys[i - 1];
      const curr = whiteKeys[i];
      expect(prev).toBeDefined();
      expect(curr).toBeDefined();
      if (prev && curr) {
        expect(curr.x).toBeGreaterThan(prev.x);
      }
    }
  });

  it('builds a 1-octave layout with 8 white and 5 black keys', () => {
    const keys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
      baseOctave: 3,
      numOctaves: 1,
      invertKeys: false,
    });

    const whiteKeys = keys.filter((key) => !key.isBlack);
    const blackKeys = keys.filter((key) => key.isBlack);

    expect(keys).toHaveLength(13);
    expect(whiteKeys).toHaveLength(8);
    expect(blackKeys).toHaveLength(5);
    expect(whiteKeys[0]?.note).toBe('C3');
    expect(whiteKeys[whiteKeys.length - 1]?.note).toBe('C4');
  });

  it('clamps overflowing PianoBox values so all keys remain within normalized screen bounds', () => {
    const clamped = clampPianoBox({ cx: 0.98, cy: 0.02, w: 0.5, h: 0.4 });
    expect(clamped.cx - clamped.w / 2).toBeGreaterThanOrEqual(PIANO_BOX_HORIZONTAL_MARGIN - 1e-9);
    expect(clamped.cx + clamped.w / 2).toBeLessThanOrEqual(1 - PIANO_BOX_HORIZONTAL_MARGIN + 1e-9);
    expect(clamped.cy - clamped.h / 2).toBeGreaterThanOrEqual(0);
    expect(clamped.cy + clamped.h / 2).toBeLessThanOrEqual(1);

    const wideClamped = clampPianoBox({ cx: 0.5, cy: 0.5, w: 1.4, h: 0.3 });
    expect(wideClamped.w).toBeCloseTo(MAX_PIANO_BOX_WIDTH, 6);

    const keys = buildKeyboardLayout(
      { cx: -0.2, cy: 1.3, w: 1.4, h: 0.4 },
      { baseOctave: 3, numOctaves: 2, invertKeys: false },
    );

    for (const key of keys) {
      expect(key.x).toBeGreaterThanOrEqual(PIANO_BOX_HORIZONTAL_MARGIN - 1e-9);
      expect(key.y).toBeGreaterThanOrEqual(-1e-9);
      expect(key.x + key.w).toBeLessThanOrEqual(1 - PIANO_BOX_HORIZONTAL_MARGIN + 1e-9);
      expect(key.y + key.h).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('reverses key horizontal ordering when invertKeys is enabled and aligns black keys', () => {
    const keys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
      baseOctave: 3,
      numOctaves: 2,
      invertKeys: true,
    });

    const c3 = keys.find((key) => key.note === 'C3');
    const cSharp3 = keys.find((key) => key.note === 'C#3');
    const d3 = keys.find((key) => key.note === 'D3');
    const c5 = keys.find((key) => key.note === 'C5');

    expect(c3).toBeDefined();
    expect(cSharp3).toBeDefined();
    expect(d3).toBeDefined();
    expect(c5).toBeDefined();

    if (c3 && cSharp3 && d3 && c5) {
      expect(c5.x).toBeLessThan(c3.x);
      expect(d3.x + d3.w).toBeCloseTo(c3.x, 6);
      const cSharpCenter = cSharp3.x + cSharp3.w / 2;
      expect(cSharpCenter).toBeCloseTo(c3.x, 6);
    }
  });
});

describe('hitTestKey', () => {
  it('prioritizes black keys over white keys in overlapping upper regions', () => {
    const keys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
      baseOctave: 3,
      numOctaves: 2,
      invertKeys: false,
    });

    const c3 = keys.find((key) => key.note === 'C3');
    const cSharp3 = keys.find((key) => key.note === 'C#3');

    expect(c3).toBeDefined();
    expect(cSharp3).toBeDefined();

    if (c3 && cSharp3) {
      // Point inside C#3 overlap region (near left half of C#3 which overlaps C3)
      const blackHit = hitTestKey(cSharp3.x + cSharp3.w * 0.25, cSharp3.y + cSharp3.h * 0.5, keys);
      expect(blackHit?.note).toBe('C#3');

      // Point in lower non-overlapping section of C3
      const whiteHit = hitTestKey(c3.x + c3.w * 0.5, c3.y + c3.h * 0.85, keys);
      expect(whiteHit?.note).toBe('C3');
    }
  });

  it('prioritizes black keys even when invertKeys is enabled', () => {
    const keys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
      baseOctave: 3,
      numOctaves: 2,
      invertKeys: true,
    });

    const fSharp4 = keys.find((key) => key.note === 'F#4');
    const f4 = keys.find((key) => key.note === 'F4');

    expect(fSharp4).toBeDefined();
    expect(f4).toBeDefined();

    if (fSharp4 && f4) {
      const blackHit = hitTestKey(fSharp4.x + fSharp4.w * 0.5, fSharp4.y + fSharp4.h * 0.5, keys);
      expect(blackHit?.note).toBe('F#4');

      const whiteHit = hitTestKey(f4.x + f4.w * 0.5, f4.y + f4.h * 0.9, keys);
      expect(whiteHit?.note).toBe('F4');
    }
  });

  it('returns null outside the keyboard bounds or on non-finite coordinates', () => {
    const keys = buildKeyboardLayout(DEFAULT_PIANO_BOX, {
      baseOctave: 3,
      numOctaves: 2,
      invertKeys: false,
    });

    const top = DEFAULT_PIANO_BOX.cy - DEFAULT_PIANO_BOX.h / 2;
    const bottom = DEFAULT_PIANO_BOX.cy + DEFAULT_PIANO_BOX.h / 2;
    const left = DEFAULT_PIANO_BOX.cx - DEFAULT_PIANO_BOX.w / 2;
    const right = DEFAULT_PIANO_BOX.cx + DEFAULT_PIANO_BOX.w / 2;

    expect(hitTestKey(0.5, top - 0.02, keys)).toBeNull();
    expect(hitTestKey(0.5, bottom + 0.02, keys)).toBeNull();
    expect(hitTestKey(left - 0.02, 0.68, keys)).toBeNull();
    expect(hitTestKey(right + 0.02, 0.68, keys)).toBeNull();
    expect(hitTestKey(Number.NaN, 0.68, keys)).toBeNull();
    expect(hitTestKey(0.5, Number.POSITIVE_INFINITY, keys)).toBeNull();
  });
});
