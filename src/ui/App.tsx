import { useEffect, useRef, useState } from 'react';
import type { RecordingResult } from '@/core/recorder';
import { AirPianoLoop } from '@/renderer';
import { usePianoStore } from '@/store/usePianoStore';
import { ChordBadge } from '@/ui/ChordBadge';
import { FloatingMenu } from '@/ui/FloatingMenu';
import { RecordingBadge } from '@/ui/RecordingBadge';

type AppStatus = 'idle' | 'loading' | 'running' | 'error';

function formatStartError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return 'Permissão da câmera negada. Autorize o acesso à webcam no navegador e tente novamente.';
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return 'Nenhuma webcam foi encontrada. Conecte uma câmera e tente novamente.';
    }
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
      return 'A webcam está em uso por outro aplicativo. Feche outros programas e tente novamente.';
    }
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  return 'Não foi possível iniciar a câmera, o modelo de visão ou o áudio.';
}

function downloadRecording(result: RecordingResult): void {
  const url = URL.createObjectURL(result.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = result.filename;
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

function LayoutLockButton() {
  const layoutLocked = usePianoStore((state) => state.layoutLocked);
  const toggleLayoutLocked = usePianoStore((state) => state.toggleLayoutLocked);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }

      if (event.key.toLowerCase() === 'l') {
        event.preventDefault();
        toggleLayoutLocked();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [toggleLayoutLocked]);

  return (
    <button
      type="button"
      aria-pressed={layoutLocked}
      title="Travar ou destravar posição e tamanho do piano (tecla L)"
      onClick={toggleLayoutLocked}
      className={`pointer-events-auto absolute right-4 bottom-12 z-20 inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium shadow-xl backdrop-blur-md transition ${
        layoutLocked
          ? 'border-amber-400/60 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30'
          : 'border-white/15 bg-slate-900/80 text-slate-200 hover:bg-slate-800/85'
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-3.5 w-3.5 shrink-0"
        aria-hidden="true"
      >
        <rect x="4" y="11" width="16" height="10" rx="2" />
        {layoutLocked ? (
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        ) : (
          <path d="M8 11V7a4 4 0 0 1 7.6-1.7" />
        )}
      </svg>
      <span>{layoutLocked ? 'Layout Travado' : 'Travar Layout'}</span>
      <kbd className="rounded border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
        L
      </kbd>
    </button>
  );
}

function FooterHint() {
  const touchMode = usePianoStore((state) => state.touchMode);

  return (
    <footer className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-4">
      <p className="rounded-full border border-white/10 bg-slate-900/70 px-4 py-1 text-xs text-slate-200 backdrop-blur-md">
        {touchMode === 'overhead'
          ? 'Descanse os dedos abaixo da linha e avance para tocar • Pinça dupla (👌👌) para ajustar • Tecla L trava o layout'
          : 'Pinça dupla (👌👌) para mover e redimensionar • Tecla L trava o layout • Aponte no menu para ajustar'}
      </p>
    </footer>
  );
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loopRef = useRef<AirPianoLoop | null>(null);
  const startRequestRef = useRef(0);
  const recordingNoticeTimerRef = useRef<number | null>(null);
  const midiNoticeTimerRef = useRef<number | null>(null);

  const [status, setStatus] = useState<AppStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [recordingNotice, setRecordingNotice] = useState<string | null>(null);
  const [midiNotice, setMidiNotice] = useState<string | null>(null);
  const [fps, setFps] = useState<number | null>(null);

  useEffect(() => {
    const startRef = startRequestRef;
    const recTimerRef = recordingNoticeTimerRef;
    const midiTimerRef = midiNoticeTimerRef;
    return () => {
      startRef.current += 1;
      if (recTimerRef.current !== null) {
        window.clearTimeout(recTimerRef.current);
      }
      if (midiTimerRef.current !== null) {
        window.clearTimeout(midiTimerRef.current);
      }
      loopRef.current?.setFpsListener(null);
      loopRef.current?.stop();
    };
  }, []);

  const showRecordingNotice = (message: string) => {
    if (recordingNoticeTimerRef.current !== null) {
      window.clearTimeout(recordingNoticeTimerRef.current);
    }
    setRecordingNotice(message);
    recordingNoticeTimerRef.current = window.setTimeout(() => {
      recordingNoticeTimerRef.current = null;
      setRecordingNotice(null);
    }, 4000);
  };

  const showMidiNotice = (message: string) => {
    if (midiNoticeTimerRef.current !== null) {
      window.clearTimeout(midiNoticeTimerRef.current);
    }
    setMidiNotice(message);
    midiNoticeTimerRef.current = window.setTimeout(() => {
      midiNoticeTimerRef.current = null;
      setMidiNotice(null);
    }, 4000);
  };

  const handleStart = async () => {
    const canvas = canvasRef.current;
    if (!canvas || status === 'loading') {
      return;
    }

    const requestId = ++startRequestRef.current;
    setStatus('loading');
    setErrorMessage(null);
    setRecordingNotice(null);
    setMidiNotice(null);

    if (!loopRef.current) {
      loopRef.current = new AirPianoLoop();
    }
    loopRef.current.setFpsListener(setFps);
    setFps(null);

    try {
      await loopRef.current.start(canvas, cursorCanvasRef.current);
      if (requestId !== startRequestRef.current) {
        loopRef.current.stop();
        return;
      }
      setStatus('running');
    } catch (error) {
      if (requestId !== startRequestRef.current) {
        return;
      }
      loopRef.current.stop();
      setErrorMessage(formatStartError(error));
      setStatus('error');
    }
  };

  const handleStartRecording = async () => {
    if (!loopRef.current) {
      return;
    }

    try {
      await loopRef.current.startRecording();
      setRecordingNotice(null);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Não foi possível iniciar a gravação local.';
      showRecordingNotice(message);
    }
  };

  const handleStopRecording = async () => {
    if (!loopRef.current) {
      return;
    }

    try {
      const result = await loopRef.current.stopRecording();
      if (result && result.blob.size > 0) {
        downloadRecording(result);
        showRecordingNotice(`Salvo: ${result.filename}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha ao salvar o arquivo gravado.';
      showRecordingNotice(message);
    }
  };

  const handleConnectMidi = async () => {
    if (!loopRef.current) {
      return;
    }

    const outputs = await loopRef.current.connectMidi();
    if (outputs.length === 0) {
      showMidiNotice('Nenhuma porta MIDI encontrada ou acesso negado.');
    } else {
      setMidiNotice(null);
    }
  };

  const handleStop = async () => {
    startRequestRef.current += 1;

    if (loopRef.current?.isRecording()) {
      try {
        const result = await loopRef.current.stopRecording();
        if (result && result.blob.size > 0) {
          downloadRecording(result);
        }
      } catch {
        // Proceed with full teardown even if finalizing active recording fails
      }
    }

    loopRef.current?.stop();
    setFps(null);
    setErrorMessage(null);
    setRecordingNotice(null);
    setMidiNotice(null);
    setStatus('idle');
  };

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-slate-950 text-slate-100">
      <canvas ref={canvasRef} className="block h-full w-full" />
      <canvas
        ref={cursorCanvasRef}
        className="pointer-events-none absolute inset-0 z-20 block h-full w-full"
      />

      {status === 'running' ? (
        <>
          <FloatingMenu
            onStop={() => {
              void handleStop();
            }}
            onStartRecording={() => {
              void handleStartRecording();
            }}
            onStopRecording={() => {
              void handleStopRecording();
            }}
            onConnectMidi={() => {
              void handleConnectMidi();
            }}
            recordingNotice={recordingNotice}
            midiNotice={midiNotice}
            fps={fps}
          />
          <RecordingBadge
            onStopRecording={() => {
              void handleStopRecording();
            }}
          />
          <ChordBadge />
          <LayoutLockButton />
          <FooterHint />
        </>
      ) : (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/80 px-4 backdrop-blur-sm">
          <section className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900/85 p-6 text-center shadow-2xl backdrop-blur-xl sm:p-8">
            <p className="text-xs font-medium tracking-widest text-sky-400 uppercase">
              Piano Virtual Espacial
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-white">Air Piano</h1>
            <p className="mt-2 text-sm text-slate-300">
              Toque piano no ar em tempo real usando sua webcam e síntese de áudio local.
            </p>

            {status === 'loading' && (
              <div
                role="status"
                className="mt-5 flex items-center justify-center gap-2.5 rounded-xl border border-sky-400/25 bg-sky-500/10 px-4 py-3 text-xs text-sky-200"
              >
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-sky-300 border-t-transparent" />
                <span>Carregando modelo MediaPipe e inicializando câmera e áudio...</span>
              </div>
            )}

            {status === 'error' && errorMessage && (
              <div
                role="alert"
                className="mt-5 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-left text-xs text-rose-200"
              >
                {errorMessage}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                void handleStart();
              }}
              disabled={status === 'loading'}
              className="mt-6 w-full cursor-pointer rounded-xl bg-sky-500 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {status === 'loading' ? 'Inicializando...' : 'Iniciar Câmera e Áudio'}
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
