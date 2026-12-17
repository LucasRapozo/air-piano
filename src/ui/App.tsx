import {
  MAX_BASE_OCTAVE,
  MAX_TOUCH_SENSITIVITY,
  MIN_BASE_OCTAVE,
  MIN_TOUCH_SENSITIVITY,
  type NumOctaves,
  type PianoPreset,
  usePianoStore,
} from '@/store/usePianoStore';

const PRESET_OPTIONS: ReadonlyArray<{ id: PianoPreset; label: string }> = [
  { id: 'classic', label: 'Clássico' },
  { id: 'electric', label: 'Elétrico' },
  { id: 'synth', label: 'Synth Pad' },
];

const OCTAVE_COUNT_OPTIONS: ReadonlyArray<NumOctaves> = [1, 2];

export function App() {
  const baseOctave = usePianoStore((state) => state.baseOctave);
  const numOctaves = usePianoStore((state) => state.numOctaves);
  const preset = usePianoStore((state) => state.preset);
  const reverbOn = usePianoStore((state) => state.reverbOn);
  const invertKeys = usePianoStore((state) => state.invertKeys);
  const mirrorCamera = usePianoStore((state) => state.mirrorCamera);
  const touchSensitivity = usePianoStore((state) => state.touchSensitivity);

  const shiftOctave = usePianoStore((state) => state.shiftOctave);
  const setNumOctaves = usePianoStore((state) => state.setNumOctaves);
  const setPreset = usePianoStore((state) => state.setPreset);
  const toggleReverb = usePianoStore((state) => state.toggleReverb);
  const toggleInvertKeys = usePianoStore((state) => state.toggleInvertKeys);
  const toggleMirrorCamera = usePianoStore((state) => state.toggleMirrorCamera);
  const setTouchSensitivity = usePianoStore((state) => state.setTouchSensitivity);
  const resetConfig = usePianoStore((state) => state.resetConfig);

  const topOctave = baseOctave + numOctaves;
  const totalKeys = numOctaves * 12 + 1;
  const rangeLabel = `C${baseOctave}–C${topOctave} (${totalKeys} teclas)`;

  const toggleItems: ReadonlyArray<{
    id: string;
    label: string;
    active: boolean;
    onToggle: () => void;
  }> = [
    { id: 'reverb', label: 'Reverb', active: reverbOn, onToggle: toggleReverb },
    { id: 'mirror', label: 'Espelhar câmera', active: mirrorCamera, onToggle: toggleMirrorCamera },
    { id: 'invert', label: 'Inverter piano', active: invertKeys, onToggle: toggleInvertKeys },
  ];

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 px-4 py-10 text-slate-100">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(56,189,248,0.16),_transparent_52%),radial-gradient(circle_at_bottom_right,_rgba(168,85,247,0.14),_transparent_45%)]"
      />

      <section className="relative w-full max-w-xl rounded-2xl border border-white/10 bg-slate-900/70 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <p className="text-xs font-medium tracking-widest text-sky-400 uppercase">
              Piano Virtual Espacial
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Air Piano
            </h1>
          </div>

          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Setup ativo
          </span>
        </header>

        <div className="mt-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/60 px-4 py-3">
            <div>
              <p className="text-xs text-slate-400">Extensão configurada</p>
              <p className="text-base font-medium text-white">{rangeLabel}</p>
            </div>
            <button
              type="button"
              onClick={resetConfig}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              Restaurar padrão
            </button>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium tracking-wide text-slate-400 uppercase">
              Timbre
            </p>
            <div className="grid grid-cols-3 gap-2">
              {PRESET_OPTIONS.map((option) => {
                const isSelected = preset === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setPreset(option.id)}
                    aria-pressed={isSelected}
                    className={`rounded-lg border px-3 py-2 text-sm font-medium transition ${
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

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-medium tracking-wide text-slate-400 uppercase">
                Oitava base
              </p>
              <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 p-1">
                <button
                  type="button"
                  onClick={() => shiftOctave(-1)}
                  disabled={baseOctave <= MIN_BASE_OCTAVE}
                  className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Oitava -
                </button>
                <span className="text-sm font-semibold text-white">C{baseOctave}</span>
                <button
                  type="button"
                  onClick={() => shiftOctave(1)}
                  disabled={baseOctave >= MAX_BASE_OCTAVE}
                  className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Oitava +
                </button>
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium tracking-wide text-slate-400 uppercase">
                Oitavas exibidas
              </p>
              <div className="grid grid-cols-2 gap-2">
                {OCTAVE_COUNT_OPTIONS.map((count) => {
                  const isSelected = numOctaves === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      onClick={() => setNumOctaves(count)}
                      aria-pressed={isSelected}
                      className={`rounded-lg border px-3 py-2 text-sm font-medium transition ${
                        isSelected
                          ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {count} {count === 1 ? 'oitava' : 'oitavas'}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <label
                htmlFor="touch-sensitivity"
                className="text-xs font-medium tracking-wide text-slate-400 uppercase"
              >
                Sensibilidade de toque
              </label>
              <span className="font-mono text-xs text-sky-300">{touchSensitivity.toFixed(2)}</span>
            </div>
            <input
              id="touch-sensitivity"
              type="range"
              min={MIN_TOUCH_SENSITIVITY}
              max={MAX_TOUCH_SENSITIVITY}
              step={0.05}
              value={touchSensitivity}
              onChange={(event) => setTouchSensitivity(Number(event.target.value))}
              className="h-2 w-full cursor-pointer accent-sky-400"
            />
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            {toggleItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.onToggle}
                aria-pressed={item.active}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition ${
                  item.active
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/10 bg-white/5 text-slate-400 hover:bg-white/10 hover:text-slate-200'
                }`}
              >
                <span>{item.label}</span>
                <span>{item.active ? 'ON' : 'OFF'}</span>
              </button>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
