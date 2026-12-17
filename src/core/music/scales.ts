import { Note, Scale } from 'tonal';

export const SCALE_ROOTS = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

export type ScaleRoot = (typeof SCALE_ROOTS)[number];

export const SCALE_TYPES = [
  'off',
  'major',
  'minor',
  'major pentatonic',
  'minor pentatonic',
  'blues',
] as const;

export type ScaleType = (typeof SCALE_TYPES)[number];

export interface ScaleChromaInfo {
  readonly enabled: boolean;
  readonly rootChroma: number | null;
  readonly chromas: ReadonlySet<number>;
}

export type KeyScaleRole = 'root' | 'in-scale' | 'none';

const DISABLED_SCALE_INFO: ScaleChromaInfo = {
  enabled: false,
  rootChroma: null,
  chromas: new Set<number>(),
};

export function getScaleChromaSet(root: ScaleRoot, type: ScaleType): ScaleChromaInfo {
  if (type === 'off') {
    return DISABLED_SCALE_INFO;
  }

  const rootChroma = Note.chroma(root);
  const scale = Scale.get(`${root} ${type}`);
  if (scale.empty || typeof rootChroma !== 'number') {
    return DISABLED_SCALE_INFO;
  }

  const chromas = new Set<number>();
  for (const scaleNote of scale.notes) {
    const chroma = Note.chroma(scaleNote);
    if (typeof chroma === 'number') {
      chromas.add(chroma);
    }
  }

  if (chromas.size === 0) {
    return DISABLED_SCALE_INFO;
  }

  return {
    enabled: true,
    rootChroma,
    chromas,
  };
}

export function getKeyScaleRole(note: string, scaleInfo: ScaleChromaInfo): KeyScaleRole {
  if (!scaleInfo.enabled) {
    return 'none';
  }

  const chroma = Note.chroma(note);
  if (typeof chroma !== 'number') {
    return 'none';
  }

  if (chroma === scaleInfo.rootChroma) {
    return 'root';
  }

  if (scaleInfo.chromas.has(chroma)) {
    return 'in-scale';
  }

  return 'none';
}
