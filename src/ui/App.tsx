import { useEffect, useRef, useState } from 'react';
import { AirPianoLoop } from '@/renderer';
import { ChordBadge } from '@/ui/ChordBadge';
import { FloatingMenu } from '@/ui/FloatingMenu';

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

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loopRef = useRef<AirPianoLoop | null>(null);
  const startRequestRef = useRef(0);

  const [status, setStatus] = useState<AppStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const startRef = startRequestRef;
    return () => {
      startRef.current += 1;
      loopRef.current?.stop();
    };
  }, []);

  const handleStart = async () => {
    const canvas = canvasRef.current;
    if (!canvas || status === 'loading') {
      return;
    }

    const requestId = ++startRequestRef.current;
    setStatus('loading');
    setErrorMessage(null);

    if (!loopRef.current) {
      loopRef.current = new AirPianoLoop();
    }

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

  const handleStop = () => {
    startRequestRef.current += 1;
    loopRef.current?.stop();
    setErrorMessage(null);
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
          <FloatingMenu onStop={handleStop} />
          <ChordBadge />

          <footer className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-4">
            <p className="rounded-full border border-white/10 bg-slate-900/70 px-4 py-1 text-xs text-slate-200 backdrop-blur-md">
              Segure a palma aberta (✋) para centralizar • Pinça dupla para redimensionar • Aponte
              no menu para ajustar
            </p>
          </footer>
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
