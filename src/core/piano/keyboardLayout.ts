export interface PianoBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

export interface KeyboardConfig {
  baseOctave: number;
  numOctaves: 1 | 2;
  invertKeys: boolean;
}

export interface PianoKey {
  note: string;
  midi: number;
  pitchClass: string;
  octave: number;
  isBlack: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const DEFAULT_PIANO_BOX: PianoBox = {
  cx: 0.5,
  cy: 0.68,
  w: 0.78,
  h: 0.28,
};

export const PIANO_BOX_HORIZONTAL_MARGIN = 0.02;
export const MAX_PIANO_BOX_WIDTH = 1 - PIANO_BOX_HORIZONTAL_MARGIN * 2;

const MIN_BOX_WIDTH = 0.1;
const MIN_BOX_HEIGHT = 0.08;
const BLACK_KEY_WIDTH_RATIO = 0.62;
const BLACK_KEY_HEIGHT_RATIO = 0.62;

interface SemitoneSpec {
  readonly pitchClass: string;
  readonly isBlack: boolean;
}

const CHROMATIC_SCALE: readonly SemitoneSpec[] = [
  { pitchClass: 'C', isBlack: false },
  { pitchClass: 'C#', isBlack: true },
  { pitchClass: 'D', isBlack: false },
  { pitchClass: 'D#', isBlack: true },
  { pitchClass: 'E', isBlack: false },
  { pitchClass: 'F', isBlack: false },
  { pitchClass: 'F#', isBlack: true },
  { pitchClass: 'G', isBlack: false },
  { pitchClass: 'G#', isBlack: true },
  { pitchClass: 'A', isBlack: false },
  { pitchClass: 'A#', isBlack: true },
  { pitchClass: 'B', isBlack: false },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampPianoBox(box: PianoBox): PianoBox {
  const rawW = Number.isFinite(box.w) ? box.w : DEFAULT_PIANO_BOX.w;
  const rawH = Number.isFinite(box.h) ? box.h : DEFAULT_PIANO_BOX.h;
  const rawCx = Number.isFinite(box.cx) ? box.cx : DEFAULT_PIANO_BOX.cx;
  const rawCy = Number.isFinite(box.cy) ? box.cy : DEFAULT_PIANO_BOX.cy;

  const w = clamp(rawW, MIN_BOX_WIDTH, MAX_PIANO_BOX_WIDTH);
  const h = clamp(rawH, MIN_BOX_HEIGHT, 1);
  const cx = clamp(
    rawCx,
    PIANO_BOX_HORIZONTAL_MARGIN + w / 2,
    1 - PIANO_BOX_HORIZONTAL_MARGIN - w / 2,
  );
  const cy = clamp(rawCy, h / 2, 1 - h / 2);

  return { cx, cy, w, h };
}

export function buildKeyboardLayout(box: PianoBox, config: KeyboardConfig): PianoKey[] {
  const clamped = clampPianoBox(box);
  const left = clamped.cx - clamped.w / 2;
  const right = clamped.cx + clamped.w / 2;
  const top = clamped.cy - clamped.h / 2;

  const baseOctave = Number.isFinite(config.baseOctave) ? Math.round(config.baseOctave) : 3;
  const totalSemitones = config.numOctaves * 12;
  const whiteCount = config.numOctaves * 7 + 1;
  const whiteWidth = clamped.w / whiteCount;
  const blackWidth = whiteWidth * BLACK_KEY_WIDTH_RATIO;
  const blackHeight = clamped.h * BLACK_KEY_HEIGHT_RATIO;

  const keys: PianoKey[] = [];
  let whiteIndex = 0;

  for (let offset = 0; offset <= totalSemitones; offset += 1) {
    const semitoneIndex = offset % 12;
    const spec = CHROMATIC_SCALE[semitoneIndex];
    if (!spec) {
      continue;
    }

    const octave = baseOctave + Math.floor(offset / 12);
    const note = `${spec.pitchClass}${octave}`;
    const midi = (octave + 1) * 12 + semitoneIndex;

    let x: number;
    let w: number;
    let h: number;

    if (spec.isBlack) {
      x = left + whiteIndex * whiteWidth - blackWidth / 2;
      w = blackWidth;
      h = blackHeight;
    } else {
      x = left + whiteIndex * whiteWidth;
      w = whiteWidth;
      h = clamped.h;
      whiteIndex += 1;
    }

    if (config.invertKeys) {
      x = left + right - (x + w);
    }

    keys.push({
      note,
      midi,
      pitchClass: spec.pitchClass,
      octave,
      isBlack: spec.isBlack,
      x,
      y: top,
      w,
      h,
    });
  }

  return keys;
}

function isPointInsideKey(nx: number, ny: number, key: PianoKey): boolean {
  return nx >= key.x && nx <= key.x + key.w && ny >= key.y && ny <= key.y + key.h;
}

export function hitTestKey(nx: number, ny: number, keys: readonly PianoKey[]): PianoKey | null {
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
    return null;
  }

  for (const key of keys) {
    if (key.isBlack && isPointInsideKey(nx, ny, key)) {
      return key;
    }
  }

  for (const key of keys) {
    if (!key.isBlack && isPointInsideKey(nx, ny, key)) {
      return key;
    }
  }

  return null;
}
