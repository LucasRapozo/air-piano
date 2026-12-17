# Arquitetura — Air Piano

## 1. Visão Geral

O **Air Piano** é uma aplicação web 100% *client-side* que transforma a webcam em um piano virtual espacial interativo usando Visão Computacional em tempo real. Todo o processamento de vídeo, detecção de gestos, síntese de áudio, saída MIDI e gravação ocorre localmente no navegador do usuário, sem dependência de servidor backend.

## 2. Princípios Arquiteturais

1. **Separação estrita entre Motor Real-Time e UI:** O loop de 60 FPS (`requestAnimationFrame`) executa inteiramente em TypeScript puro dentro de `src/core/` e `src/renderer/`, sem disparar *re-renders* do React a cada frame.
2. **Testabilidade do Domínio:** Regras de geometria, *hit-test*, suavização de landmarks, detecção de gestos, teoria musical, Web MIDI, gravação e redução de resolução de vídeo são funções ou classes puras, testáveis de forma determinística via Vitest.
3. **Privacidade by Design:** Frames da câmera e áudio gerado nunca deixam o dispositivo do usuário.
4. **Eficiência e Baixa Latência:** Inferência do MediaPipe executada sobre `<canvas>` *offscreen* reutilizável com largura máxima limitada a `640 px` (mantendo o Canvas principal nítido), limitação para `~20 Hz` durante gravação em vídeo, cache de geometria do menu por gestos contra *layout thrashing* e áudio sobre Web Audio API (`Tone.js`) com captura PCM contínua via `AudioWorklet`.

## 3. Pipeline de Dados por Frame

```mermaid
flowchart LR
    A["Webcam HD"] --> B["Vision: Offscreen <= 640px + HandLandmarker"]
    B --> C["Gestures: OneEuroFilter + Pinça OK (layoutLocked) / Toque (touchMode)"]
    C --> D["Piano: Layout Normalizado & Hit-Test"]
    D --> E["Music: Escalas & Acordes"]
    D --> F["Audio: Tone.Sampler / PolySynth + Reverb + AudioWorklet PCM Tap"]
    D --> G["MIDI: Web MIDI API"]
    F --> H["Recorder: WebCodecs MP4 Worker (mp4Encoder.worker.ts) / MediaRecorder Fallback"]
    C --> I["Renderer: Canvas 2D + Temas + ~20 Hz Cap em Vídeo"]
    D --> I
    I --> H
    E -. "Eventos discretos" .-> J["Zustand Store"]
    J -. "Configurações (touchMode, layoutLocked, etc.)" .-> C
    J -. "Configurações" .-> D
    J -. "Configurações" .-> F
    J -. "Configurações" .-> G
    J -. "Configurações e Vídeo" .-> I
    J <--> K["UI: React + Tailwind HUD"]
```

### Responsabilidade de Cada Camada

| Camada | Diretório | Responsabilidade |
| :--- | :--- | :--- |
| **Visão** | `src/core/vision/` | Gerencia webcam (`getUserMedia`), reduz frames proporcionalmente em canvas *offscreen* reutilizável (`computeInferenceDimensions`) e executa `HandLandmarker` (`GPU` com fallback para `CPU`, até 2 mãos), expondo landmarks 2D suavizáveis. |
| **Gestos** | `src/core/gestures/` | Suavização adaptativa (`OneEuroFilter`), detecção de toque no modo **Frontal** (`vy_rel` ao pulso) e no modo **De Cima / Overhead** por **Linha de Gatilho 2D com Histerese** (`OUTSIDE -> RESTING -> ACTIVE`), mover/redimensionar por **Pinça Dupla em sinal OK (👌👌)** com ganho de escala e navegação por gestos no HUD (`MenuGestureController`). |
| **Geometria do Piano** | `src/core/piano/` | Cálculo da *bounding box* normalizada (margem lateral `0.02`, largura até `0.96`), geração de 1 ou 2 oitavas (`C1`–`C6`), inversão grave/agudo e *hit-test* com prioridade absoluta para teclas pretas. |
| **Teoria Musical** | `src/core/music/` | Wrapper sobre `tonal` com correspondência enarmônica por croma para destaque de escalas no teclado e detector de acordes por janela temporal (`ChordDetector`). |
| **Áudio** | `src/core/audio/` | `Tone.Sampler` (Piano Clássico) com *fallback* imediato para `Tone.PolySynth`, Piano Elétrico FM (`Chorus`) e Synth Pad, conectados a `Tone.Reverb` contínuo, controle independente de mute local, captura PCM contínua via `AudioWorklet` (`pcmCapture.ts`) para WebCodecs e `MediaStreamAudioDestinationNode` com oscilador *keep-alive* inaudível (`20 Hz`) para o fallback `MediaRecorder`. |
| **MIDI** | `src/core/midi/` | Integração opcional com a Web MIDI API (`Note On` / `Note Off`), detecção automática de portas via `onstatechange`, troca segura de saída e limpeza de notas ativas no `dispose()`. |
| **Gravação** | `src/core/recorder/` | Controlador unificado (`RecordingController`) nos modos **Vídeo + Áudio** e **Somente Áudio**: caminho principal via WebCodecs (`VideoEncoder` H.264 + `AudioEncoder` AAC) + `mp4-muxer` em Web Worker dedicado (`mp4Encoder.worker.ts`) com dimensões pares `≤ 1280×720 @ 30 FPS`, *keyframes* a cada `2 s`, *backpressure* (`encodeQueueSize >= 3`) e MP4 *fast-start* em memória; *fallback* automático para `LocalMediaRecorder` (`≤ 720p @ 24 FPS`, `timeslice = 1000 ms`, codecs H.264/VP8/Opus). |
| **Renderização** | `src/renderer/` | Loop `requestAnimationFrame` em Canvas 2D (`canvasRenderer.ts`), linha de gatilho translúcida e faixa de descanso sombreada no modo *overhead*, estados visuais de dedos armados (`RESTING`) e ativos (`ACTIVE`), bloqueio de gestos espaciais quando `layoutLocked` está ativo, envio de quadros para o gravador apenas durante captura de vídeo com limitação de inferência de mãos (`~20 Hz`) para manter o fluxo suave, sobreposição opcional das 21 conexões anatômicas da mão (`showHandSkeleton`), 4 paletas de tema (`themes.ts`), normalização unificada de orientação da câmera (`mirrorCamera` + `flipCameraVertical` mantendo teclas e HUD sempre em pé), cache de geometria do menu (`MutationObserver` + resize + TTL) para evitar leituras síncronas de DOM a 60 FPS e cálculo suavizado de FPS. |
| **Estado Compartilhado** | `src/store/` | Store Zustand lida de forma síncrona (`getState()`) pelo loop em tempo real e assinada de forma reativa pela UI apenas em eventos discretos. |
| **Interface (HUD)** | `src/ui/` | Menu flutuante recolhível (`FloatingMenu.tsx`), badge de acorde em tempo real (`ChordBadge.tsx`), indicador/timer de gravação (`RecordingBadge.tsx`), botão externo de trava de layout com atalho `L` e dica contextual de rodapé (`App.tsx`) em React + Tailwind CSS. |

## 4. Estrutura de Diretórios

```text
air-piano/
├── .github/
│   └── workflows/
│       ├── ci.yml
│       └── deploy.yml
├── docs/
│   ├── architecture.md
│   └── adr/
│       ├── 001-web-client-side-stack.md
│       ├── 002-core-ui-isolation-and-zustand.md
│       ├── 003-relative-velocity-touch-detection.md
│       ├── 004-bimanual-spatial-gestures.md
│       ├── 005-audio-and-music-theory-engines.md
│       ├── 006-web-midi-and-local-recording.md
│       ├── 007-2d-overhead-trigger-line.md
│       ├── 008-webcodecs-mp4-worker-recording.md
│       └── 009-realtime-performance-optimizations.md
├── src/
│   ├── core/
│   │   ├── audio/
│   │   │   ├── audioEngine.ts
│   │   │   ├── index.ts
│   │   │   └── pcmCapture.ts
│   │   ├── gestures/
│   │   │   ├── index.ts
│   │   │   ├── menuGesture.ts
│   │   │   ├── smoothing.ts
│   │   │   ├── spatialGestures.ts
│   │   │   └── touchDetector.ts
│   │   ├── midi/
│   │   │   ├── index.ts
│   │   │   └── midiController.ts
│   │   ├── music/
│   │   │   ├── chordDetector.ts
│   │   │   ├── index.ts
│   │   │   └── scales.ts
│   │   ├── piano/
│   │   │   ├── index.ts
│   │   │   └── keyboardLayout.ts
│   │   ├── recorder/
│   │   │   ├── index.ts
│   │   │   ├── mediaRecorder.ts
│   │   │   ├── mp4Encoder.worker.ts
│   │   │   ├── mp4EncoderSession.ts
│   │   │   ├── recordingController.ts
│   │   │   ├── webCodecsRecorder.ts
│   │   │   └── webCodecsUtils.ts
│   │   └── vision/
│   │       ├── handTracker.ts
│   │       └── index.ts
│   ├── renderer/
│   │   ├── canvasRenderer.ts
│   │   ├── index.ts
│   │   ├── realtimeLoop.ts
│   │   └── themes.ts
│   ├── store/
│   │   └── usePianoStore.ts
│   ├── ui/
│   │   ├── App.tsx
│   │   ├── ChordBadge.tsx
│   │   ├── FloatingMenu.tsx
│   │   └── RecordingBadge.tsx
│   ├── index.css
│   ├── main.tsx
│   └── vite-env.d.ts
├── tests/
│   ├── audio.test.ts
│   ├── gestures.test.ts
│   ├── menuGesture.test.ts
│   ├── midi.test.ts
│   ├── music.test.ts
│   ├── piano.test.ts
│   ├── recorder.test.ts
│   ├── renderer.test.ts
│   ├── spatialGestures.test.ts
│   ├── store.test.ts
│   └── vision.test.ts
├── .gitignore
├── .prettierignore
├── .prettierrc
├── CONTRIBUTING.md
├── LICENSE
├── README.md
├── eslint.config.js
├── index.html
├── package-lock.json
├── package.json
├── tsconfig.json
├── vite.config.ts
└── vitest.config.ts
```

## 5. Limites de Acoplamento (Regras do Repositório)

* Arquivos em `src/core/` **não podem importar** `react`, `react-dom` ou módulos de `src/ui/` (regra aplicada automaticamente via ESLint).
* O loop de renderização em `src/renderer/` deve ler configurações via `usePianoStore.getState()`, evitando *hooks* do React dentro do ciclo de frame.
* Atualizações do motor para a store Zustand devem ser **discretas** (ex.: mudança de acorde detectado, nova posição ancorada do piano, início/fim de gravação, troca de portas MIDI), nunca coordenadas de dedos frame a frame.
