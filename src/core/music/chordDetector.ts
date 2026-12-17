import { Chord, Note } from 'tonal';

export const DEFAULT_CHORD_WINDOW_MS = 700;
export const DEFAULT_CHORD_HOLD_MS = 1400;
export const DEFAULT_MIN_CHORD_PITCH_CLASSES = 3;

export interface DetectedChord {
  readonly symbol: string | null;
  readonly notes: readonly string[];
}

export interface ChordDetectorOptions {
  chordWindowMs?: number;
  holdMs?: number;
  minPitchClasses?: number;
}

interface RecordedNoteEntry {
  readonly note: string;
  readonly midi: number;
  readonly chroma: number;
  readonly timestampMs: number;
}

interface CachedDetectedChord {
  readonly symbol: string;
  readonly notes: readonly string[];
  readonly lastNoteAtMs: number;
}

const EMPTY_CHORD: DetectedChord = {
  symbol: null,
  notes: [],
};

function formatChordSymbol(raw: string): string {
  return raw.replace(/^([A-G][#b]?)M(\/[A-G][#b]?)?$/, '$1$2');
}

export class ChordDetector {
  private readonly chordWindowMs: number;
  private readonly holdMs: number;
  private readonly minPitchClasses: number;

  private readonly recentNotes = new Map<string, RecordedNoteEntry>();
  private lastDetected: CachedDetectedChord | null = null;

  constructor(options: ChordDetectorOptions = {}) {
    this.chordWindowMs = options.chordWindowMs ?? DEFAULT_CHORD_WINDOW_MS;
    this.holdMs = options.holdMs ?? DEFAULT_CHORD_HOLD_MS;
    this.minPitchClasses = options.minPitchClasses ?? DEFAULT_MIN_CHORD_PITCH_CLASSES;
  }

  recordNote(note: string, nowMs: number): void {
    if (!Number.isFinite(nowMs)) {
      return;
    }

    const midi = Note.midi(note);
    const chroma = Note.chroma(note);
    if (typeof midi !== 'number' || typeof chroma !== 'number') {
      return;
    }

    this.recentNotes.set(note, {
      note,
      midi,
      chroma,
      timestampMs: nowMs,
    });
  }

  evaluate(nowMs: number): DetectedChord {
    if (!Number.isFinite(nowMs)) {
      return EMPTY_CHORD;
    }

    const activeEntries: RecordedNoteEntry[] = [];
    for (const [key, entry] of this.recentNotes.entries()) {
      const ageMs = nowMs - entry.timestampMs;
      if (ageMs < 0 || ageMs > this.chordWindowMs) {
        this.recentNotes.delete(key);
        continue;
      }
      activeEntries.push(entry);
    }

    activeEntries.sort((a, b) => a.midi - b.midi);

    const distinctChromas = new Set<number>();
    let latestNoteAtMs = Number.NEGATIVE_INFINITY;
    const sortedNotes: string[] = [];

    for (const entry of activeEntries) {
      distinctChromas.add(entry.chroma);
      sortedNotes.push(entry.note);
      if (entry.timestampMs > latestNoteAtMs) {
        latestNoteAtMs = entry.timestampMs;
      }
    }

    if (distinctChromas.size >= this.minPitchClasses) {
      const detectedSymbols = Chord.detect(sortedNotes);
      const rawSymbol = detectedSymbols[0];
      if (rawSymbol) {
        const symbol = formatChordSymbol(rawSymbol);
        this.lastDetected = {
          symbol,
          notes: sortedNotes,
          lastNoteAtMs: latestNoteAtMs,
        };
        return {
          symbol,
          notes: [...sortedNotes],
        };
      }
    }

    if (
      this.lastDetected !== null &&
      nowMs >= this.lastDetected.lastNoteAtMs &&
      nowMs - this.lastDetected.lastNoteAtMs <= this.holdMs
    ) {
      return {
        symbol: this.lastDetected.symbol,
        notes: [...this.lastDetected.notes],
      };
    }

    this.lastDetected = null;
    return EMPTY_CHORD;
  }

  reset(): void {
    this.recentNotes.clear();
    this.lastDetected = null;
  }
}
