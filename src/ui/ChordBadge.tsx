import { usePianoStore } from '@/store/usePianoStore';

export function ChordBadge() {
  const detectedChord = usePianoStore((state) => state.detectedChord);
  const hasChord = detectedChord.symbol !== null;

  return (
    <aside
      aria-live="polite"
      className="pointer-events-none absolute inset-x-0 bottom-11 z-10 flex justify-center px-4"
    >
      <div
        className={`flex min-h-12 items-center gap-3 rounded-2xl border border-white/15 bg-slate-900/80 px-4 py-2 shadow-xl backdrop-blur-md transition duration-200 ${
          hasChord ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
        }`}
      >
        <span className="text-[11px] font-medium tracking-wider text-slate-400 uppercase">
          Acorde
        </span>
        <span className="text-2xl font-bold tracking-tight text-sky-300">
          {detectedChord.symbol ?? '—'}
        </span>
        {detectedChord.notes.length > 0 && (
          <div className="flex items-center gap-1 border-l border-white/10 pl-3">
            {detectedChord.notes.map((note) => (
              <span
                key={note}
                className="rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-slate-200"
              >
                {note}
              </span>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
