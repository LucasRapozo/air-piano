import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PIANO_BOX } from '@/core/piano';
import {
  DEFAULT_PIANO_CONFIG,
  MAX_BASE_OCTAVE,
  MAX_REVERB_WET,
  MAX_TOUCH_SENSITIVITY,
  MIN_BASE_OCTAVE,
  MIN_REVERB_WET,
  MIN_TOUCH_SENSITIVITY,
  type NumOctaves,
  usePianoStore,
} from '@/store/usePianoStore';

describe('usePianoStore', () => {
  beforeEach(() => {
    usePianoStore.getState().resetConfig();
  });

  it('initializes with the expected default configuration', () => {
    const state = usePianoStore.getState();

    expect(state.baseOctave).toBe(3);
    expect(state.numOctaves).toBe(2);
    expect(state.preset).toBe('classic');
    expect(state.reverbOn).toBe(true);
    expect(state.reverbWet).toBe(0.35);
    expect(state.invertKeys).toBe(false);
    expect(state.mirrorCamera).toBe(true);
    expect(state.touchSensitivity).toBe(0.35);
    expect(state.theme).toBe('ocean');
    expect(state.samplerStatus).toBe('idle');
    expect(state.menuGestureEnabled).toBe(true);
    expect(state.scaleRoot).toBe('C');
    expect(state.scaleType).toBe('off');
    expect(state.detectedChord).toEqual({ symbol: null, notes: [] });
    expect(state.pianoBox).toEqual(DEFAULT_PIANO_BOX);
  });

  it('updates and clamps baseOctave within supported bounds', () => {
    const { setBaseOctave, shiftOctave } = usePianoStore.getState();

    setBaseOctave(4.6);
    expect(usePianoStore.getState().baseOctave).toBe(5);

    setBaseOctave(0);
    expect(usePianoStore.getState().baseOctave).toBe(MIN_BASE_OCTAVE);

    shiftOctave(-1);
    expect(usePianoStore.getState().baseOctave).toBe(MIN_BASE_OCTAVE);

    setBaseOctave(10);
    expect(usePianoStore.getState().baseOctave).toBe(MAX_BASE_OCTAVE);

    shiftOctave(1);
    expect(usePianoStore.getState().baseOctave).toBe(MAX_BASE_OCTAVE);

    shiftOctave(-1);
    expect(usePianoStore.getState().baseOctave).toBe(MAX_BASE_OCTAVE - 1);

    setBaseOctave(Number.NaN);
    expect(usePianoStore.getState().baseOctave).toBe(MAX_BASE_OCTAVE - 1);

    setBaseOctave(Number.POSITIVE_INFINITY);
    expect(usePianoStore.getState().baseOctave).toBe(MAX_BASE_OCTAVE - 1);
  });

  it('updates and clamps octave count and updates sound preset', () => {
    const { setNumOctaves, setPreset } = usePianoStore.getState();

    setNumOctaves(1);
    expect(usePianoStore.getState().numOctaves).toBe(1);

    setNumOctaves(5 as NumOctaves);
    expect(usePianoStore.getState().numOctaves).toBe(2);

    setNumOctaves(0 as NumOctaves);
    expect(usePianoStore.getState().numOctaves).toBe(1);

    setNumOctaves(Number.NaN as NumOctaves);
    expect(usePianoStore.getState().numOctaves).toBe(1);

    setPreset('electric');
    expect(usePianoStore.getState().preset).toBe('electric');

    setPreset('synth');
    expect(usePianoStore.getState().preset).toBe('synth');
  });

  it('sets and toggles boolean flags cleanly', () => {
    const {
      setReverbOn,
      toggleReverb,
      setInvertKeys,
      toggleInvertKeys,
      setMirrorCamera,
      toggleMirrorCamera,
      setMenuGestureEnabled,
      toggleMenuGestureEnabled,
    } = usePianoStore.getState();

    setReverbOn(false);
    expect(usePianoStore.getState().reverbOn).toBe(false);
    toggleReverb();
    expect(usePianoStore.getState().reverbOn).toBe(true);

    setInvertKeys(true);
    expect(usePianoStore.getState().invertKeys).toBe(true);
    toggleInvertKeys();
    expect(usePianoStore.getState().invertKeys).toBe(false);

    setMirrorCamera(false);
    expect(usePianoStore.getState().mirrorCamera).toBe(false);
    toggleMirrorCamera();
    expect(usePianoStore.getState().mirrorCamera).toBe(true);

    setMenuGestureEnabled(false);
    expect(usePianoStore.getState().menuGestureEnabled).toBe(false);
    toggleMenuGestureEnabled();
    expect(usePianoStore.getState().menuGestureEnabled).toBe(true);
  });

  it('updates and clamps reverbWet, theme, samplerStatus, and touchSensitivity', () => {
    const { setReverbWet, setTheme, setSamplerStatus, setTouchSensitivity } =
      usePianoStore.getState();

    setReverbWet(0.65);
    expect(usePianoStore.getState().reverbWet).toBe(0.65);

    setReverbWet(-0.4);
    expect(usePianoStore.getState().reverbWet).toBe(MIN_REVERB_WET);

    setReverbWet(1.8);
    expect(usePianoStore.getState().reverbWet).toBe(MAX_REVERB_WET);

    setReverbWet(Number.NaN);
    expect(usePianoStore.getState().reverbWet).toBe(MAX_REVERB_WET);

    setTheme('violet');
    expect(usePianoStore.getState().theme).toBe('violet');

    setSamplerStatus('loading');
    expect(usePianoStore.getState().samplerStatus).toBe('loading');
    setSamplerStatus('ready');
    expect(usePianoStore.getState().samplerStatus).toBe('ready');

    setTouchSensitivity(0.6);
    expect(usePianoStore.getState().touchSensitivity).toBe(0.6);

    setTouchSensitivity(0.001);
    expect(usePianoStore.getState().touchSensitivity).toBe(MIN_TOUCH_SENSITIVITY);

    setTouchSensitivity(2.5);
    expect(usePianoStore.getState().touchSensitivity).toBe(MAX_TOUCH_SENSITIVITY);

    setTouchSensitivity(Number.NaN);
    expect(usePianoStore.getState().touchSensitivity).toBe(MAX_TOUCH_SENSITIVITY);

    setTouchSensitivity(Number.NEGATIVE_INFINITY);
    expect(usePianoStore.getState().touchSensitivity).toBe(MAX_TOUCH_SENSITIVITY);
  });

  it('updates, clamps, and resets pianoBox independently of other settings', () => {
    const { setBaseOctave, setPreset, setPianoBox, resetPianoBox } = usePianoStore.getState();

    setBaseOctave(4);
    setPreset('electric');

    setPianoBox({ cx: 0.42, cy: 0.55, w: 0.6, h: 0.24 });
    expect(usePianoStore.getState().pianoBox).toEqual({
      cx: 0.42,
      cy: 0.55,
      w: 0.6,
      h: 0.24,
    });

    setPianoBox({ cx: 0.99, cy: -0.2, w: 0.5, h: 0.3 });
    expect(usePianoStore.getState().pianoBox).toEqual({
      cx: 0.75,
      cy: 0.15,
      w: 0.5,
      h: 0.3,
    });

    setPianoBox({ cx: Number.NaN, cy: 0.5, w: Number.POSITIVE_INFINITY, h: 0.2 });
    const finiteBox = usePianoStore.getState().pianoBox;
    expect(Number.isFinite(finiteBox.cx)).toBe(true);
    expect(Number.isFinite(finiteBox.w)).toBe(true);

    resetPianoBox();
    expect(usePianoStore.getState().pianoBox).toEqual(DEFAULT_PIANO_BOX);
    expect(usePianoStore.getState().baseOctave).toBe(4);
    expect(usePianoStore.getState().preset).toBe('electric');
  });

  it('updates scaleRoot, scaleType, and detectedChord with defensive note array copying', () => {
    const { setScaleRoot, setScaleType, setDetectedChord } = usePianoStore.getState();

    setScaleRoot('F#');
    setScaleType('minor pentatonic');
    expect(usePianoStore.getState().scaleRoot).toBe('F#');
    expect(usePianoStore.getState().scaleType).toBe('minor pentatonic');

    const sourceNotes = ['A3', 'C4', 'E4'];
    setDetectedChord({ symbol: 'Am', notes: sourceNotes });
    sourceNotes.push('G4');

    expect(usePianoStore.getState().detectedChord).toEqual({
      symbol: 'Am',
      notes: ['A3', 'C4', 'E4'],
    });
  });

  it('restores default configuration via resetConfig', () => {
    const store = usePianoStore.getState();
    store.setBaseOctave(5);
    store.setNumOctaves(1);
    store.setPreset('synth');
    store.setReverbOn(false);
    store.setReverbWet(0.9);
    store.setInvertKeys(true);
    store.setMirrorCamera(false);
    store.setTouchSensitivity(0.8);
    store.setTheme('emerald');
    store.setSamplerStatus('fallback');
    store.setMenuGestureEnabled(false);
    store.setScaleRoot('G');
    store.setScaleType('blues');
    store.setDetectedChord({ symbol: 'G7', notes: ['G3', 'B3', 'D4', 'F4'] });
    store.setPianoBox({ cx: 0.4, cy: 0.5, w: 0.5, h: 0.2 });

    store.resetConfig();

    const resetState = usePianoStore.getState();
    expect({
      baseOctave: resetState.baseOctave,
      numOctaves: resetState.numOctaves,
      preset: resetState.preset,
      reverbOn: resetState.reverbOn,
      reverbWet: resetState.reverbWet,
      invertKeys: resetState.invertKeys,
      mirrorCamera: resetState.mirrorCamera,
      touchSensitivity: resetState.touchSensitivity,
      theme: resetState.theme,
      samplerStatus: resetState.samplerStatus,
      menuGestureEnabled: resetState.menuGestureEnabled,
      scaleRoot: resetState.scaleRoot,
      scaleType: resetState.scaleType,
      detectedChord: resetState.detectedChord,
      pianoBox: resetState.pianoBox,
    }).toEqual(DEFAULT_PIANO_CONFIG);
  });
});
