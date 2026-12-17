import { describe, expect, it } from 'vitest';
import {
  ChordDetector,
  DEFAULT_CHORD_HOLD_MS,
  DEFAULT_CHORD_WINDOW_MS,
  getKeyScaleRole,
  getScaleChromaSet,
} from '@/core/music';

describe('music scales', () => {
  it('returns disabled state with empty chromas when scale type is off', () => {
    const info = getScaleChromaSet('C', 'off');

    expect(info.enabled).toBe(false);
    expect(info.rootChroma).toBeNull();
    expect(info.chromas.size).toBe(0);
    expect(getKeyScaleRole('C4', info)).toBe('none');
  });

  it('matches flat scale degrees against sharp-labeled keyboard notes via chroma', () => {
    const fMajor = getScaleChromaSet('F', 'major');
    expect(fMajor.enabled).toBe(true);
    expect(getKeyScaleRole('F4', fMajor)).toBe('root');
    // F major contains Bb, which maps to A# on keyboard keys
    expect(getKeyScaleRole('A#4', fMajor)).toBe('in-scale');
    expect(getKeyScaleRole('A#3', fMajor)).toBe('in-scale');
    expect(getKeyScaleRole('F#4', fMajor)).toBe('none');

    const cMinor = getScaleChromaSet('C', 'minor');
    // C minor contains Eb (D#), Ab (G#), Bb (A#)
    expect(getKeyScaleRole('D#4', cMinor)).toBe('in-scale');
    expect(getKeyScaleRole('G#4', cMinor)).toBe('in-scale');
    expect(getKeyScaleRole('A#4', cMinor)).toBe('in-scale');
    expect(getKeyScaleRole('E4', cMinor)).toBe('none');

    const cBlues = getScaleChromaSet('C', 'blues');
    // C blues contains Eb (D#), Gb (F#), Bb (A#)
    expect(getKeyScaleRole('F#4', cBlues)).toBe('in-scale');
    expect(getKeyScaleRole('D#4', cBlues)).toBe('in-scale');
    expect(getKeyScaleRole('A#4', cBlues)).toBe('in-scale');
  });

  it('distinguishes root, in-scale, and non-scale keys across multiple octaves', () => {
    const cMajor = getScaleChromaSet('C', 'major');

    expect(getKeyScaleRole('C3', cMajor)).toBe('root');
    expect(getKeyScaleRole('C5', cMajor)).toBe('root');
    expect(getKeyScaleRole('E4', cMajor)).toBe('in-scale');
    expect(getKeyScaleRole('G3', cMajor)).toBe('in-scale');
    expect(getKeyScaleRole('F#4', cMajor)).toBe('none');
    expect(getKeyScaleRole('C#4', cMajor)).toBe('none');
    expect(getKeyScaleRole('INVALID', cMajor)).toBe('none');
  });
});

describe('ChordDetector', () => {
  it('detects triads, seventh chords, and inversions across staggered arrivals within the window', () => {
    const detector = new ChordDetector();

    detector.recordNote('C4', 0);
    expect(detector.evaluate(0)).toEqual({ symbol: null, notes: [] });

    detector.recordNote('E4', 120);
    expect(detector.evaluate(120)).toEqual({ symbol: null, notes: [] });

    detector.recordNote('G4', 240);
    expect(detector.evaluate(240)).toEqual({
      symbol: 'C',
      notes: ['C4', 'E4', 'G4'],
    });

    // Adding B4 forms Cmaj7 within the same chord window
    detector.recordNote('B4', 360);
    expect(detector.evaluate(360)).toEqual({
      symbol: 'Cmaj7',
      notes: ['C4', 'E4', 'G4', 'B4'],
    });

    detector.reset();
    detector.recordNote('A3', 1000);
    detector.recordNote('C4', 1080);
    detector.recordNote('E4', 1150);
    expect(detector.evaluate(1150)).toEqual({
      symbol: 'Am',
      notes: ['A3', 'C4', 'E4'],
    });

    // Out-of-order notes sort by ascending MIDI to preserve inversion slash chords
    detector.reset();
    detector.recordNote('G4', 2000);
    detector.recordNote('D4', 2040);
    detector.recordNote('B3', 2080);
    expect(detector.evaluate(2080)).toEqual({
      symbol: 'G/B',
      notes: ['B3', 'D4', 'G4'],
    });
  });

  it('ignores isolated single or two-note inputs and clears after hold expiration or reset', () => {
    const detector = new ChordDetector();

    // Two notes only -> no chord
    detector.recordNote('C4', 0);
    detector.recordNote('E4', 100);
    expect(detector.evaluate(100)).toEqual({ symbol: null, notes: [] });

    // Add third note to form C major
    detector.recordNote('G4', 200);
    expect(detector.evaluate(200)).toEqual({
      symbol: 'C',
      notes: ['C4', 'E4', 'G4'],
    });

    // Even after chordWindowMs elapses, holdMs retains the chord smoothly
    const pastWindowWithinHold = 200 + DEFAULT_CHORD_WINDOW_MS + 100;
    expect(pastWindowWithinHold - 200).toBeLessThan(DEFAULT_CHORD_HOLD_MS);
    expect(detector.evaluate(pastWindowWithinHold)).toEqual({
      symbol: 'C',
      notes: ['C4', 'E4', 'G4'],
    });

    // Once holdMs elapses after the last note, chord clears
    const afterHold = 200 + DEFAULT_CHORD_HOLD_MS + 1;
    expect(detector.evaluate(afterHold)).toEqual({ symbol: null, notes: [] });

    // Reset clears any active or held chord immediately
    detector.recordNote('A3', 3000);
    detector.recordNote('C4', 3010);
    detector.recordNote('E4', 3020);
    expect(detector.evaluate(3020).symbol).toBe('Am');

    detector.reset();
    expect(detector.evaluate(3030)).toEqual({ symbol: null, notes: [] });
  });
});
