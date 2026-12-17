import { create } from 'zustand';
import { DEFAULT_PIANO_BOX, clampPianoBox, type PianoBox } from '@/core/piano';

export type PianoPreset = 'classic' | 'electric' | 'synth';

export type NumOctaves = 1 | 2;

export interface PianoConfig {
  baseOctave: number;
  numOctaves: NumOctaves;
  preset: PianoPreset;
  reverbOn: boolean;
  invertKeys: boolean;
  mirrorCamera: boolean;
  touchSensitivity: number;
  pianoBox: PianoBox;
}

export interface PianoActions {
  setBaseOctave: (octave: number) => void;
  shiftOctave: (delta: -1 | 1) => void;
  setNumOctaves: (numOctaves: NumOctaves) => void;
  setPreset: (preset: PianoPreset) => void;
  setReverbOn: (reverbOn: boolean) => void;
  toggleReverb: () => void;
  setInvertKeys: (invertKeys: boolean) => void;
  toggleInvertKeys: () => void;
  setMirrorCamera: (mirrorCamera: boolean) => void;
  toggleMirrorCamera: () => void;
  setTouchSensitivity: (sensitivity: number) => void;
  setPianoBox: (box: PianoBox) => void;
  resetPianoBox: () => void;
  resetConfig: () => void;
}

export type PianoStore = PianoConfig & PianoActions;

export const MIN_BASE_OCTAVE = 1;
export const MAX_BASE_OCTAVE = 6;
export const MIN_TOUCH_SENSITIVITY = 0.05;
export const MAX_TOUCH_SENSITIVITY = 1;

export const DEFAULT_PIANO_CONFIG: PianoConfig = {
  baseOctave: 3,
  numOctaves: 2,
  preset: 'classic',
  reverbOn: true,
  invertKeys: false,
  mirrorCamera: true,
  touchSensitivity: 0.35,
  pianoBox: { ...DEFAULT_PIANO_BOX },
};

function clampBaseOctave(octave: number, current: number): number {
  if (!Number.isFinite(octave)) {
    return current;
  }
  return Math.min(MAX_BASE_OCTAVE, Math.max(MIN_BASE_OCTAVE, Math.round(octave)));
}

function clampTouchSensitivity(sensitivity: number, current: number): number {
  if (!Number.isFinite(sensitivity)) {
    return current;
  }
  return Math.min(MAX_TOUCH_SENSITIVITY, Math.max(MIN_TOUCH_SENSITIVITY, sensitivity));
}

export const usePianoStore = create<PianoStore>((set) => ({
  ...DEFAULT_PIANO_CONFIG,
  setBaseOctave: (octave) =>
    set((state) => ({ baseOctave: clampBaseOctave(octave, state.baseOctave) })),
  shiftOctave: (delta) =>
    set((state) => ({ baseOctave: clampBaseOctave(state.baseOctave + delta, state.baseOctave) })),
  setNumOctaves: (numOctaves) => set({ numOctaves }),
  setPreset: (preset) => set({ preset }),
  setReverbOn: (reverbOn) => set({ reverbOn }),
  toggleReverb: () => set((state) => ({ reverbOn: !state.reverbOn })),
  setInvertKeys: (invertKeys) => set({ invertKeys }),
  toggleInvertKeys: () => set((state) => ({ invertKeys: !state.invertKeys })),
  setMirrorCamera: (mirrorCamera) => set({ mirrorCamera }),
  toggleMirrorCamera: () => set((state) => ({ mirrorCamera: !state.mirrorCamera })),
  setTouchSensitivity: (sensitivity) =>
    set((state) => ({
      touchSensitivity: clampTouchSensitivity(sensitivity, state.touchSensitivity),
    })),
  setPianoBox: (box) => set({ pianoBox: clampPianoBox(box) }),
  resetPianoBox: () => set({ pianoBox: { ...DEFAULT_PIANO_BOX } }),
  resetConfig: () =>
    set({
      ...DEFAULT_PIANO_CONFIG,
      pianoBox: { ...DEFAULT_PIANO_BOX },
    }),
}));
