import { create } from 'zustand';
import type { DetectedChord, ScaleRoot, ScaleType } from '@/core/music';
import { DEFAULT_PIANO_BOX, clampPianoBox, type PianoBox } from '@/core/piano';

export type PianoPreset = 'classic' | 'electric' | 'synth';

export type NumOctaves = 1 | 2;

export type PianoThemeId = 'ocean' | 'amber' | 'violet' | 'emerald';

export type SamplerStatus = 'idle' | 'loading' | 'ready' | 'fallback';

export interface PianoConfig {
  baseOctave: number;
  numOctaves: NumOctaves;
  preset: PianoPreset;
  reverbOn: boolean;
  reverbWet: number;
  invertKeys: boolean;
  mirrorCamera: boolean;
  touchSensitivity: number;
  theme: PianoThemeId;
  samplerStatus: SamplerStatus;
  menuGestureEnabled: boolean;
  scaleRoot: ScaleRoot;
  scaleType: ScaleType;
  detectedChord: DetectedChord;
  pianoBox: PianoBox;
}

export interface PianoActions {
  setBaseOctave: (octave: number) => void;
  shiftOctave: (delta: -1 | 1) => void;
  setNumOctaves: (numOctaves: NumOctaves) => void;
  setPreset: (preset: PianoPreset) => void;
  setReverbOn: (reverbOn: boolean) => void;
  toggleReverb: () => void;
  setReverbWet: (wet: number) => void;
  setInvertKeys: (invertKeys: boolean) => void;
  toggleInvertKeys: () => void;
  setMirrorCamera: (mirrorCamera: boolean) => void;
  toggleMirrorCamera: () => void;
  setTouchSensitivity: (sensitivity: number) => void;
  setTheme: (theme: PianoThemeId) => void;
  setSamplerStatus: (status: SamplerStatus) => void;
  setMenuGestureEnabled: (enabled: boolean) => void;
  toggleMenuGestureEnabled: () => void;
  setScaleRoot: (scaleRoot: ScaleRoot) => void;
  setScaleType: (scaleType: ScaleType) => void;
  setDetectedChord: (chord: DetectedChord) => void;
  setPianoBox: (box: PianoBox) => void;
  resetPianoBox: () => void;
  resetConfig: () => void;
}

export type PianoStore = PianoConfig & PianoActions;

export const MIN_BASE_OCTAVE = 1;
export const MAX_BASE_OCTAVE = 6;
export const MIN_REVERB_WET = 0;
export const MAX_REVERB_WET = 1;
export const MIN_TOUCH_SENSITIVITY = 0.15;
export const MAX_TOUCH_SENSITIVITY = 0.85;

export const DEFAULT_PIANO_CONFIG: PianoConfig = {
  baseOctave: 3,
  numOctaves: 2,
  preset: 'classic',
  reverbOn: true,
  reverbWet: 0.35,
  invertKeys: false,
  mirrorCamera: true,
  touchSensitivity: 0.35,
  theme: 'ocean',
  samplerStatus: 'idle',
  menuGestureEnabled: true,
  scaleRoot: 'C',
  scaleType: 'off',
  detectedChord: { symbol: null, notes: [] },
  pianoBox: { ...DEFAULT_PIANO_BOX },
};

function clampBaseOctave(octave: number, current: number): number {
  if (!Number.isFinite(octave)) {
    return current;
  }
  return Math.min(MAX_BASE_OCTAVE, Math.max(MIN_BASE_OCTAVE, Math.round(octave)));
}

function clampNumOctaves(numOctaves: number, current: NumOctaves): NumOctaves {
  if (!Number.isFinite(numOctaves)) {
    return current;
  }
  return Math.round(numOctaves) <= 1 ? 1 : 2;
}

function clampReverbWet(wet: number, current: number): number {
  if (!Number.isFinite(wet)) {
    return current;
  }
  return Math.min(MAX_REVERB_WET, Math.max(MIN_REVERB_WET, wet));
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
  setNumOctaves: (numOctaves) =>
    set((state) => ({ numOctaves: clampNumOctaves(numOctaves, state.numOctaves) })),
  setPreset: (preset) => set({ preset }),
  setReverbOn: (reverbOn) => set({ reverbOn }),
  toggleReverb: () => set((state) => ({ reverbOn: !state.reverbOn })),
  setReverbWet: (wet) => set((state) => ({ reverbWet: clampReverbWet(wet, state.reverbWet) })),
  setInvertKeys: (invertKeys) => set({ invertKeys }),
  toggleInvertKeys: () => set((state) => ({ invertKeys: !state.invertKeys })),
  setMirrorCamera: (mirrorCamera) => set({ mirrorCamera }),
  toggleMirrorCamera: () => set((state) => ({ mirrorCamera: !state.mirrorCamera })),
  setTouchSensitivity: (sensitivity) =>
    set((state) => ({
      touchSensitivity: clampTouchSensitivity(sensitivity, state.touchSensitivity),
    })),
  setTheme: (theme) => set({ theme }),
  setSamplerStatus: (samplerStatus) => set({ samplerStatus }),
  setMenuGestureEnabled: (menuGestureEnabled) => set({ menuGestureEnabled }),
  toggleMenuGestureEnabled: () =>
    set((state) => ({ menuGestureEnabled: !state.menuGestureEnabled })),
  setScaleRoot: (scaleRoot) => set({ scaleRoot }),
  setScaleType: (scaleType) => set({ scaleType }),
  setDetectedChord: (chord) =>
    set({
      detectedChord: {
        symbol: chord.symbol,
        notes: [...chord.notes],
      },
    }),
  setPianoBox: (box) => set({ pianoBox: clampPianoBox(box) }),
  resetPianoBox: () => set({ pianoBox: { ...DEFAULT_PIANO_BOX } }),
  resetConfig: () =>
    set({
      ...DEFAULT_PIANO_CONFIG,
      detectedChord: { symbol: null, notes: [] },
      pianoBox: { ...DEFAULT_PIANO_BOX },
    }),
}));
