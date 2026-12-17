import { useState } from 'react';
import type { TouchMode } from '@/core/gestures';
import type { MidiOutputInfo } from '@/core/midi';
import { SCALE_ROOTS, type ScaleRoot, type ScaleType } from '@/core/music';
import type { RecordingMode } from '@/core/recorder';
import { PIANO_THEME_LIST } from '@/renderer';
import {
  MAX_BASE_OCTAVE,
  MAX_REVERB_WET,
  MAX_TOUCH_SENSITIVITY,
  MIN_BASE_OCTAVE,
  MIN_REVERB_WET,
  MIN_TOUCH_SENSITIVITY,
  type NumOctaves,
  type PianoPreset,
  type SamplerStatus,
  usePianoStore,
} from '@/store/usePianoStore';

interface FloatingMenuProps {
  onStop: () => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onConnectMidi: () => void;
  recordingNotice: string | null;
  midiNotice: string | null;
  fps?: number | null;
}

const PRESET_OPTIONS: ReadonlyArray<{ id: PianoPreset; label: string }> = [
  { id: 'classic', label: 'Clássico' },
  { id: 'electric', label: 'Elétrico' },
  { id: 'synth', label: 'Synth' },
];

const OCTAVE_OPTIONS: ReadonlyArray<{ count: NumOctaves; label: string }> = [
  { count: 1, label: '1 Oitava (13)' },
  { count: 2, label: '2 Oitavas (25)' },
];

const TOUCH_MODE_OPTIONS: ReadonlyArray<{ id: TouchMode; label: string }> = [
  { id: 'frontal', label: 'Frontal' },
  { id: 'overhead', label: 'De Cima (Mesa)' },
];

const SCALE_TYPE_OPTIONS: ReadonlyArray<{ id: ScaleType; label: string; slug: string }> = [
  { id: 'off', label: 'Off', slug: 'off' },
  { id: 'major', label: 'Maior', slug: 'major' },
  { id: 'minor', label: 'Menor', slug: 'minor' },
  { id: 'major pentatonic', label: 'Pent. Maior', slug: 'major-pentatonic' },
  { id: 'minor pentatonic', label: 'Pent. Menor', slug: 'minor-pentatonic' },
  { id: 'blues', label: 'Blues', slug: 'blues' },
];

const RECORDING_MODE_OPTIONS: ReadonlyArray<{ id: RecordingMode; label: string }> = [
  { id: 'video', label: 'Vídeo + Áudio' },
  { id: 'audio', label: 'Somente Áudio' },
];

const REVERB_GESTURE_STEP = 0.15;
const SENSITIVITY_STEP = 0.05;

function roundTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

function cycleScaleRoot(current: ScaleRoot, delta: -1 | 1): ScaleRoot {
  const index = SCALE_ROOTS.indexOf(current);
  const currentIndex = index >= 0 ? index : 0;
  const nextIndex = (currentIndex + delta + SCALE_ROOTS.length) % SCALE_ROOTS.length;
  return SCALE_ROOTS[nextIndex] ?? 'C';
}

function getNextMidiOutputId(
  outputs: readonly MidiOutputInfo[],
  selectedId: string | null,
): string | null {
  if (outputs.length === 0) {
    return null;
  }
  if (selectedId === null) {
    return outputs[0]?.id ?? null;
  }
  const index = outputs.findIndex((output) => output.id === selectedId);
  if (index < 0 || index >= outputs.length - 1) {
    return null;
  }
  return outputs[index + 1]?.id ?? null;
}

function getSamplerBadge(status: SamplerStatus): { label: string; className: string } | null {
  switch (status) {
    case 'loading':
      return {
        label: 'Carregando samples...',
        className: 'border-amber-400/30 bg-amber-500/10 text-amber-200',
      };
    case 'ready':
      return {
        label: 'Samples prontos',
        className: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200',
      };
    case 'fallback':
      return {
        label: 'Synth fallback',
        className: 'border-slate-400/30 bg-slate-500/15 text-slate-300',
      };
    default:
      return null;
  }
}

export function FloatingMenu({
  onStop,
  onStartRecording,
  onStopRecording,
  onConnectMidi,
  recordingNotice,
  midiNotice,
  fps = null,
}: FloatingMenuProps) {
  const [expanded, setExpanded] = useState(true);

  const baseOctave = usePianoStore((state) => state.baseOctave);
  const numOctaves = usePianoStore((state) => state.numOctaves);
  const preset = usePianoStore((state) => state.preset);
  const reverbOn = usePianoStore((state) => state.reverbOn);
  const reverbWet = usePianoStore((state) => state.reverbWet);
  const invertKeys = usePianoStore((state) => state.invertKeys);
  const mirrorCamera = usePianoStore((state) => state.mirrorCamera);
  const flipCameraVertical = usePianoStore((state) => state.flipCameraVertical);
  const touchSensitivity = usePianoStore((state) => state.touchSensitivity);
  const touchMode = usePianoStore((state) => state.touchMode);
  const showHandSkeleton = usePianoStore((state) => state.showHandSkeleton);
  const theme = usePianoStore((state) => state.theme);
  const samplerStatus = usePianoStore((state) => state.samplerStatus);
  const menuGestureEnabled = usePianoStore((state) => state.menuGestureEnabled);
  const scaleRoot = usePianoStore((state) => state.scaleRoot);
  const scaleType = usePianoStore((state) => state.scaleType);
  const recordingMode = usePianoStore((state) => state.recordingMode);
  const isRecording = usePianoStore((state) => state.isRecording);
  const midiSupported = usePianoStore((state) => state.midiSupported);
  const midiConnected = usePianoStore((state) => state.midiConnected);
  const midiOutputs = usePianoStore((state) => state.midiOutputs);
  const selectedMidiOutputId = usePianoStore((state) => state.selectedMidiOutputId);
  const muteLocalAudio = usePianoStore((state) => state.muteLocalAudio);

  const shiftOctave = usePianoStore((state) => state.shiftOctave);
  const setNumOctaves = usePianoStore((state) => state.setNumOctaves);
  const setPreset = usePianoStore((state) => state.setPreset);
  const toggleReverb = usePianoStore((state) => state.toggleReverb);
  const setReverbWet = usePianoStore((state) => state.setReverbWet);
  const toggleInvertKeys = usePianoStore((state) => state.toggleInvertKeys);
  const toggleMirrorCamera = usePianoStore((state) => state.toggleMirrorCamera);
  const toggleFlipCameraVertical = usePianoStore((state) => state.toggleFlipCameraVertical);
  const setTouchSensitivity = usePianoStore((state) => state.setTouchSensitivity);
  const setTouchMode = usePianoStore((state) => state.setTouchMode);
  const toggleShowHandSkeleton = usePianoStore((state) => state.toggleShowHandSkeleton);
  const setTheme = usePianoStore((state) => state.setTheme);
  const toggleMenuGestureEnabled = usePianoStore((state) => state.toggleMenuGestureEnabled);
  const setScaleRoot = usePianoStore((state) => state.setScaleRoot);
  const setScaleType = usePianoStore((state) => state.setScaleType);
  const resetPianoBox = usePianoStore((state) => state.resetPianoBox);
  const setRecordingMode = usePianoStore((state) => state.setRecordingMode);
  const setSelectedMidiOutputId = usePianoStore((state) => state.setSelectedMidiOutputId);
  const toggleMuteLocalAudio = usePianoStore((state) => state.toggleMuteLocalAudio);

  const samplerBadge = getSamplerBadge(samplerStatus);
  const totalKeys = numOctaves * 12 + 1;
  const rangeLabel = `C${baseOctave}–C${baseOctave + numOctaves} (${totalKeys})`;
  const activeScaleOption = SCALE_TYPE_OPTIONS.find((option) => option.id === scaleType);
  const activeScaleLabel =
    scaleType !== 'off' && activeScaleOption ? `${scaleRoot} ${activeScaleOption.label}` : null;
  const activeMidiOutput = midiOutputs.find((output) => output.id === selectedMidiOutputId) ?? null;

  if (!expanded) {
    return (
      <header className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-3">
        <div
          data-gesture-menu="true"
          className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-white/15 bg-slate-900/75 px-3 py-2 shadow-xl backdrop-blur-md"
        >
          <span className="px-1.5 text-xs font-semibold text-white">Air Piano</span>
          {isRecording && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/40 bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold text-rose-200">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" aria-hidden="true" />
              REC
            </span>
          )}
          <button
            type="button"
            data-gesture-id="menu-toggle"
            onClick={() => setExpanded(true)}
            className="min-h-9 cursor-pointer rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:bg-sky-500/25"
          >
            Expandir Menu
          </button>
          <button
            type="button"
            data-gesture-id="pause-camera"
            onClick={onStop}
            className="min-h-9 cursor-pointer rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:bg-white/20"
          >
            Pausar Câmera
          </button>
        </div>
      </header>
    );
  }

  return (
    <header className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-3">
      <div
        data-gesture-menu="true"
        className="pointer-events-auto w-full max-w-5xl rounded-2xl border border-white/15 bg-slate-900/75 p-3 shadow-2xl backdrop-blur-xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold tracking-wide text-white">Air Piano</span>
            <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[11px] text-slate-200">
              {rangeLabel}
            </span>
            {!isRecording && fps !== null && (
              <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                {fps} FPS
              </span>
            )}
            {activeScaleLabel && (
              <span className="rounded-full border border-sky-400/30 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-medium text-sky-200">
                Escala: {activeScaleLabel}
              </span>
            )}
            {samplerBadge && (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${samplerBadge.className}`}
              >
                {samplerBadge.label}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-gesture-id="menu-toggle"
              onClick={() => setExpanded(false)}
              className="min-h-9 cursor-pointer rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/15 hover:text-white"
            >
              Recolher Menu
            </button>
            <button
              type="button"
              data-gesture-id="pause-camera"
              onClick={onStop}
              className="min-h-9 cursor-pointer rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25"
            >
              Pausar Câmera
            </button>
          </div>
        </div>

        <div className="mt-2.5 grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
          {/* Timbre */}
          <section className="rounded-xl border border-white/10 bg-slate-950/45 p-2.5">
            <p className="mb-1.5 text-[11px] font-medium tracking-wider text-slate-400 uppercase">
              Timbre
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              {PRESET_OPTIONS.map((option) => {
                const isSelected = preset === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    data-gesture-id={`preset-${option.id}`}
                    aria-pressed={isSelected}
                    onClick={() => setPreset(option.id)}
                    className={`min-h-9 cursor-pointer rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                      isSelected
                        ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Reverb */}
          <section className="rounded-xl border border-white/10 bg-slate-950/45 p-2.5">
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-[11px] font-medium tracking-wider text-slate-400 uppercase">
                Reverb
              </p>
              <span className="font-mono text-[11px] text-sky-300">
                {reverbOn ? `${Math.round(reverbWet * 100)}%` : 'OFF'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-gesture-id="reverb-toggle"
                aria-pressed={reverbOn}
                onClick={toggleReverb}
                className={`min-h-9 cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  reverbOn
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/10 bg-white/5 text-slate-400 hover:bg-white/10'
                }`}
              >
                {reverbOn ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                data-gesture-id="reverb-dec"
                aria-label="Diminuir reverb"
                disabled={reverbWet <= MIN_REVERB_WET}
                onClick={() => setReverbWet(roundTwoDecimals(reverbWet - REVERB_GESTURE_STEP))}
                className="min-h-9 min-w-9 cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2 text-xs font-semibold text-slate-200 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                -
              </button>
              <input
                type="range"
                aria-label="Intensidade do reverb"
                min={MIN_REVERB_WET}
                max={MAX_REVERB_WET}
                step={0.05}
                value={reverbWet}
                onChange={(event) => setReverbWet(Number(event.target.value))}
                className="h-1.5 min-w-0 flex-1 cursor-pointer accent-sky-400"
              />
              <button
                type="button"
                data-gesture-id="reverb-inc"
                aria-label="Aumentar reverb"
                disabled={reverbWet >= MAX_REVERB_WET}
                onClick={() => setReverbWet(roundTwoDecimals(reverbWet + REVERB_GESTURE_STEP))}
                className="min-h-9 min-w-9 cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2 text-xs font-semibold text-slate-200 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                +
              </button>
            </div>
          </section>

          {/* Teclado e Oitavas */}
          <section className="rounded-xl border border-white/10 bg-slate-950/45 p-2.5">
            <p className="mb-1.5 text-[11px] font-medium tracking-wider text-slate-400 uppercase">
              Teclado e Oitavas
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {OCTAVE_OPTIONS.map((option) => {
                const isSelected = numOctaves === option.count;
                return (
                  <button
                    key={option.count}
                    type="button"
                    data-gesture-id={`octaves-${option.count}`}
                    aria-pressed={isSelected}
                    onClick={() => setNumOctaves(option.count)}
                    className={`min-h-9 flex-1 cursor-pointer rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                      isSelected
                        ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-gesture-id="octave-down"
                  disabled={baseOctave <= MIN_BASE_OCTAVE}
                  onClick={() => shiftOctave(-1)}
                  className="min-h-9 cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs font-medium text-slate-200 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Oitava -
                </button>
                <span className="min-w-7 text-center font-mono text-xs font-semibold text-white">
                  C{baseOctave}
                </span>
                <button
                  type="button"
                  data-gesture-id="octave-up"
                  disabled={baseOctave >= MAX_BASE_OCTAVE}
                  onClick={() => shiftOctave(1)}
                  className="min-h-9 cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs font-medium text-slate-200 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Oitava +
                </button>
              </div>
            </div>
          </section>

          {/* Temas */}
          <section className="rounded-xl border border-white/10 bg-slate-950/45 p-2.5">
            <p className="mb-1.5 text-[11px] font-medium tracking-wider text-slate-400 uppercase">
              Tema do Teclado
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {PIANO_THEME_LIST.map((palette) => {
                const isSelected = theme === palette.id;
                return (
                  <button
                    key={palette.id}
                    type="button"
                    data-gesture-id={`theme-${palette.id}`}
                    aria-label={`Tema ${palette.label}`}
                    aria-pressed={isSelected}
                    onClick={() => setTheme(palette.id)}
                    className={`flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                      isSelected
                        ? 'border-white/50 bg-white/15 text-white'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="h-3 w-3 shrink-0 rounded-full border border-white/40"
                      style={{ backgroundColor: palette.swatchHex }}
                    />
                    <span className="truncate">{palette.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Sensibilidade */}
          <section className="rounded-xl border border-white/10 bg-slate-950/45 p-2.5">
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-[11px] font-medium tracking-wider text-slate-400 uppercase">
                Sensibilidade
              </p>
              <span className="font-mono text-[11px] text-sky-300">
                {touchSensitivity.toFixed(2)}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-gesture-id="sensitivity-dec"
                aria-label="Diminuir sensibilidade"
                disabled={touchSensitivity <= MIN_TOUCH_SENSITIVITY}
                onClick={() =>
                  setTouchSensitivity(roundTwoDecimals(touchSensitivity - SENSITIVITY_STEP))
                }
                className="min-h-9 min-w-9 cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2 text-xs font-semibold text-slate-200 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                -
              </button>
              <input
                type="range"
                aria-label="Sensibilidade de toque"
                min={MIN_TOUCH_SENSITIVITY}
                max={MAX_TOUCH_SENSITIVITY}
                step={SENSITIVITY_STEP}
                value={touchSensitivity}
                onChange={(event) => setTouchSensitivity(Number(event.target.value))}
                className="h-1.5 min-w-0 flex-1 cursor-pointer accent-sky-400"
              />
              <button
                type="button"
                data-gesture-id="sensitivity-inc"
                aria-label="Aumentar sensibilidade"
                disabled={touchSensitivity >= MAX_TOUCH_SENSITIVITY}
                onClick={() =>
                  setTouchSensitivity(roundTwoDecimals(touchSensitivity + SENSITIVITY_STEP))
                }
                className="min-h-9 min-w-9 cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2 text-xs font-semibold text-slate-200 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                +
              </button>
            </div>
            <div className="mt-2 border-t border-white/10 pt-2">
              <p className="mb-1 text-[10px] font-medium tracking-wider text-slate-400 uppercase">
                Modo de Toque
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {TOUCH_MODE_OPTIONS.map((option) => {
                  const active = touchMode === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      data-gesture-id={`touch-mode-${option.id}`}
                      aria-pressed={active}
                      onClick={() => setTouchMode(option.id)}
                      className={`min-h-9 cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                        active
                          ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Ajustes Espaciais e Câmera */}
          <section className="rounded-xl border border-white/10 bg-slate-950/45 p-2.5">
            <p className="mb-1.5 text-[11px] font-medium tracking-wider text-slate-400 uppercase">
              Câmera e Espacial
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-gesture-id="mirror-toggle"
                aria-pressed={mirrorCamera}
                onClick={toggleMirrorCamera}
                className={`min-h-9 cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  mirrorCamera
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                Espelhar Horizontal
              </button>
              <button
                type="button"
                data-gesture-id="flip-vertical-toggle"
                aria-pressed={flipCameraVertical}
                onClick={toggleFlipCameraVertical}
                className={`min-h-9 cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  flipCameraVertical
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                Inverter Vertical
              </button>
              <button
                type="button"
                data-gesture-id="invert-toggle"
                aria-pressed={invertKeys}
                onClick={toggleInvertKeys}
                className={`min-h-9 cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  invertKeys
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                Inverter Piano
              </button>
              <button
                type="button"
                data-gesture-id="reset-position"
                onClick={resetPianoBox}
                className="min-h-9 cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-white/15"
              >
                Resetar Posição
              </button>
              <button
                type="button"
                data-gesture-id="skeleton-toggle"
                aria-pressed={showHandSkeleton}
                onClick={toggleShowHandSkeleton}
                className={`min-h-9 cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  showHandSkeleton
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                Esqueleto 21 pts
              </button>
              <button
                type="button"
                data-gesture-id="menu-gesture-toggle"
                aria-pressed={menuGestureEnabled}
                onClick={toggleMenuGestureEnabled}
                className={`min-h-9 cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  menuGestureEnabled
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/10 bg-white/5 text-slate-400 hover:bg-white/10'
                }`}
              >
                Menu Gestos: {menuGestureEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </section>

          {/* Guia de Escala */}
          <section className="rounded-xl border border-white/10 bg-slate-950/45 p-2.5 md:col-span-2 lg:col-span-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <p className="mr-1 text-[11px] font-medium tracking-wider text-slate-400 uppercase">
                  Guia de Escala
                </p>
                <button
                  type="button"
                  data-gesture-id="scale-root-prev"
                  aria-label="Tônica anterior"
                  onClick={() => setScaleRoot(cycleScaleRoot(scaleRoot, -1))}
                  className="min-h-9 cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs font-medium text-slate-200 transition hover:bg-white/15"
                >
                  Anterior
                </button>
                <span className="min-w-8 text-center font-mono text-xs font-semibold text-white">
                  {scaleRoot}
                </span>
                <button
                  type="button"
                  data-gesture-id="scale-root-next"
                  aria-label="Próxima tônica"
                  onClick={() => setScaleRoot(cycleScaleRoot(scaleRoot, 1))}
                  className="min-h-9 cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs font-medium text-slate-200 transition hover:bg-white/15"
                >
                  Próxima
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {SCALE_TYPE_OPTIONS.map((option) => {
                  const isSelected = scaleType === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      data-gesture-id={`scale-type-${option.slug}`}
                      aria-pressed={isSelected}
                      onClick={() => setScaleType(option.id)}
                      className={`min-h-9 cursor-pointer rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                        isSelected
                          ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Gravação Local */}
          <section className="rounded-xl border border-white/10 bg-slate-950/45 p-2.5 lg:col-span-1">
            <p className="mb-1.5 text-[11px] font-medium tracking-wider text-slate-400 uppercase">
              Gravação Local
            </p>
            <div className="flex items-center gap-1.5">
              {RECORDING_MODE_OPTIONS.map((option) => {
                const isSelected = recordingMode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    data-gesture-id={`recording-mode-${option.id}`}
                    aria-pressed={isSelected}
                    disabled={isRecording}
                    onClick={() => setRecordingMode(option.id)}
                    className={`min-h-9 flex-1 cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      isSelected
                        ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
              <button
                type="button"
                data-gesture-id="recording-toggle"
                onClick={isRecording ? onStopRecording : onStartRecording}
                className={`min-h-9 cursor-pointer rounded-lg border px-3 py-1 text-xs font-semibold transition ${
                  isRecording
                    ? 'border-rose-400/50 bg-rose-500/25 text-rose-100 hover:bg-rose-500/35'
                    : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                }`}
              >
                {isRecording ? 'Parar' : 'Gravar'}
              </button>
            </div>
            {recordingNotice && (
              <p className="mt-1.5 truncate text-[11px] text-emerald-300">{recordingNotice}</p>
            )}
          </section>

          {/* Saída Web MIDI */}
          <section className="rounded-xl border border-white/10 bg-slate-950/45 p-2.5 md:col-span-2 lg:col-span-2">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="text-[11px] font-medium tracking-wider text-slate-400 uppercase">
                Saída Web MIDI
              </p>
              {activeMidiOutput && (
                <span className="truncate font-mono text-[11px] text-sky-300">
                  {activeMidiOutput.name}
                </span>
              )}
            </div>

            {!midiSupported ? (
              <p className="py-1.5 text-[11px] text-slate-400">
                Web MIDI indisponível neste navegador.
              </p>
            ) : !midiConnected ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-gesture-id="midi-connect"
                  onClick={onConnectMidi}
                  className="min-h-9 cursor-pointer rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:bg-sky-500/25"
                >
                  Conectar MIDI
                </button>
                {midiNotice && <span className="text-[11px] text-amber-200">{midiNotice}</span>}
              </div>
            ) : midiOutputs.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">Nenhuma porta MIDI encontrada.</span>
                <button
                  type="button"
                  data-gesture-id="midi-connect"
                  onClick={onConnectMidi}
                  className="min-h-9 cursor-pointer rounded-lg border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-white/15"
                >
                  Atualizar
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Porta de saída MIDI"
                  value={selectedMidiOutputId ?? ''}
                  onChange={(event) => setSelectedMidiOutputId(event.target.value || null)}
                  className="min-h-9 min-w-0 flex-1 rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                >
                  <option value="">Desativada</option>
                  {midiOutputs.map((output) => (
                    <option key={output.id} value={output.id}>
                      {output.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  data-gesture-id="midi-output-cycle"
                  onClick={() =>
                    setSelectedMidiOutputId(getNextMidiOutputId(midiOutputs, selectedMidiOutputId))
                  }
                  className="min-h-9 cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-white/15"
                >
                  Trocar Porta
                </button>
                {selectedMidiOutputId !== null && (
                  <button
                    type="button"
                    data-gesture-id="midi-mute-toggle"
                    aria-pressed={muteLocalAudio}
                    onClick={toggleMuteLocalAudio}
                    className={`min-h-9 cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      muteLocalAudio
                        ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    Mutar Áudio Local
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </header>
  );
}
