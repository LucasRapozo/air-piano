import { create } from 'zustand';
import type { TouchMode } from '@/core/gestures';
import type { MidiOutputInfo } from '@/core/midi';
import type { DetectedChord, ScaleRoot, ScaleType } from '@/core/music';
import { DEFAULT_PIANO_BOX, clampPianoBox, type PianoBox } from '@/core/piano';
import type { RecordingMode } from '@/core/recorder';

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
  flipCameraVertical: boolean;
  touchMode: TouchMode;
  showHandSkeleton: boolean;
  touchSensitivity: number;
  theme: PianoThemeId;
  samplerStatus: SamplerStatus;
  menuGestureEnabled: boolean;
  scaleRoot: ScaleRoot;
  scaleType: ScaleType;
  detectedChord: DetectedChord;
  pianoBox: PianoBox;
  layoutLocked: boolean;
  recordingMode: RecordingMode;
  isRecording: boolean;
  recordingStartedAt: number | null;
  midiSupported: boolean;
  midiConnected: boolean;
  midiOutputs: MidiOutputInfo[];
  selectedMidiOutputId: string | null;
  muteLocalAudio: boolean;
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
  setFlipCameraVertical: (flipCameraVertical: boolean) => void;
  toggleFlipCameraVertical: () => void;
  setTouchMode: (touchMode: TouchMode) => void;
  setShowHandSkeleton: (showHandSkeleton: boolean) => void;
  toggleShowHandSkeleton: () => void;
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
  setLayoutLocked: (layoutLocked: boolean) => void;
  toggleLayoutLocked: () => void;
  setRecordingMode: (recordingMode: RecordingMode) => void;
  setRecordingState: (isRecording: boolean, startedAt?: number | null) => void;
  setMidiSupported: (midiSupported: boolean) => void;
  setMidiConnected: (midiConnected: boolean) => void;
  setMidiOutputs: (outputs: readonly MidiOutputInfo[]) => void;
  setSelectedMidiOutputId: (id: string | null) => void;
  setMuteLocalAudio: (muteLocalAudio: boolean) => void;
  toggleMuteLocalAudio: () => void;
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
  flipCameraVertical: false,
  touchMode: 'frontal',
  showHandSkeleton: false,
  touchSensitivity: 0.35,
  theme: 'ocean',
  samplerStatus: 'idle',
  menuGestureEnabled: true,
  scaleRoot: 'C',
  scaleType: 'off',
  detectedChord: { symbol: null, notes: [] },
  pianoBox: { ...DEFAULT_PIANO_BOX },
  layoutLocked: false,
  recordingMode: 'video',
  isRecording: false,
  recordingStartedAt: null,
  midiSupported: false,
  midiConnected: false,
  midiOutputs: [],
  selectedMidiOutputId: null,
  muteLocalAudio: false,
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
  setFlipCameraVertical: (flipCameraVertical) => set({ flipCameraVertical }),
  toggleFlipCameraVertical: () =>
    set((state) => ({ flipCameraVertical: !state.flipCameraVertical })),
  setTouchMode: (touchMode) => set({ touchMode }),
  setShowHandSkeleton: (showHandSkeleton) => set({ showHandSkeleton }),
  toggleShowHandSkeleton: () => set((state) => ({ showHandSkeleton: !state.showHandSkeleton })),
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
  setLayoutLocked: (layoutLocked) => set({ layoutLocked }),
  toggleLayoutLocked: () => set((state) => ({ layoutLocked: !state.layoutLocked })),
  setRecordingMode: (recordingMode) => set({ recordingMode }),
  setRecordingState: (isRecording, startedAt) =>
    set({
      isRecording,
      recordingStartedAt: isRecording ? (startedAt ?? Date.now()) : null,
    }),
  setMidiSupported: (midiSupported) => set({ midiSupported }),
  setMidiConnected: (midiConnected) => set({ midiConnected }),
  setMidiOutputs: (outputs) =>
    set((state) => {
      const copiedOutputs = outputs.map((output) => ({ ...output }));
      const selectedStillExists =
        state.selectedMidiOutputId !== null &&
        copiedOutputs.some((output) => output.id === state.selectedMidiOutputId);
      return {
        midiOutputs: copiedOutputs,
        selectedMidiOutputId: selectedStillExists ? state.selectedMidiOutputId : null,
        muteLocalAudio: selectedStillExists ? state.muteLocalAudio : false,
      };
    }),
  setSelectedMidiOutputId: (selectedMidiOutputId) =>
    set((state) => ({
      selectedMidiOutputId,
      muteLocalAudio: selectedMidiOutputId === null ? false : state.muteLocalAudio,
    })),
  setMuteLocalAudio: (muteLocalAudio) => set({ muteLocalAudio }),
  toggleMuteLocalAudio: () => set((state) => ({ muteLocalAudio: !state.muteLocalAudio })),
  resetConfig: () =>
    set((state) => ({
      ...DEFAULT_PIANO_CONFIG,
      detectedChord: { symbol: null, notes: [] },
      pianoBox: { ...DEFAULT_PIANO_BOX },
      midiSupported: state.midiSupported,
      midiConnected: state.midiConnected,
      midiOutputs: state.midiOutputs.map((output) => ({ ...output })),
    })),
}));
