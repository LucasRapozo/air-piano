import { useEffect, useState } from 'react';
import { usePianoStore } from '@/store/usePianoStore';

interface RecordingBadgeProps {
  onStopRecording: () => void;
}

function formatDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function RecordingBadge({ onStopRecording }: RecordingBadgeProps) {
  const isRecording = usePianoStore((state) => state.isRecording);
  const recordingStartedAt = usePianoStore((state) => state.recordingStartedAt);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isRecording || recordingStartedAt === null) {
      return;
    }

    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isRecording, recordingStartedAt]);

  if (!isRecording || recordingStartedAt === null) {
    return null;
  }

  const elapsedSeconds = Math.max(0, Math.floor((nowMs - recordingStartedAt) / 1000));

  return (
    <aside
      role="status"
      aria-live="polite"
      className="pointer-events-auto absolute bottom-12 left-4 z-20 flex items-center gap-2.5 rounded-full border border-rose-400/40 bg-slate-900/85 px-3 py-1.5 shadow-xl backdrop-blur-md"
    >
      <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500" aria-hidden="true" />
      <span className="font-mono text-xs font-semibold tracking-wider text-rose-100">
        REC {formatDuration(elapsedSeconds)}
      </span>
      <button
        type="button"
        data-gesture-id="rec-badge-stop"
        onClick={onStopRecording}
        className="min-h-7 cursor-pointer rounded-full border border-rose-400/40 bg-rose-500/20 px-2.5 py-0.5 text-[11px] font-medium text-rose-100 transition hover:bg-rose-500/35"
      >
        Parar
      </button>
    </aside>
  );
}
