# Arquitetura — Air Piano

## 1. Visão Geral

O **Air Piano** é uma aplicação web *client-side* que transforma a webcam em um piano virtual espacial interativo usando Visão Computacional em tempo real. Todo o processamento de vídeo, detecção de gestos, síntese de áudio, saída MIDI e gravação ocorre localmente no navegador do usuário, sem dependência de servidor backend.

## 2. Princípios Arquiteturais

1. **Separação estrita entre Motor Real-Time e UI:** O loop de 60 FPS (`requestAnimationFrame`) executa inteiramente em TypeScript puro dentro de `src/core/` e `src/renderer/`, sem disparar *re-renders* do React a cada frame.
2. **Testabilidade do Domínio:** Regras de geometria, *hit-test*, filtragem de sinal, reconhecimento de gestos e teoria musical são funções ou classes puras, testáveis de forma determinística via Vitest sem necessidade de webcam ou DOM.
3. **Privacidade by Design:** Frames da câmera e áudio gerado nunca deixam o dispositivo do usuário.
4. **Baixa Latência:** Inferência em WebAssembly/WebGL (MediaPipe), renderização direta em Canvas 2D e áudio sobre a Web Audio API (Tone.js).

## 3. Pipeline de Dados por Frame

```mermaid
flowchart LR
    A[Webcam] --> B[Vision: HandLandmarker]
    B --> C[Gestures: Filtro + Máquina de Estados]
    C --> D[Piano: Layout & Hit-Test]
    D --> E[Music: Escalas & Acordes]
    D --> F[Audio: Tone.js]
    D --> G[MIDI: Web MIDI API]
    F --> H[Recorder: Audio / Video]
    C --> I[Renderer: Canvas 2D]
    D --> I
    I --> H
    E -. Eventos discretos .-> J[Zustand Store]
    J -. Configurações .-> C
    J -. Configurações .-> D
    J -. Configurações .-> F
    J <--> K[UI: React + Tailwind HUD]
```

### Responsabilidade de Cada Camada

| Camada | Diretório | Responsabilidade |
| :--- | :--- | :--- |
| **Visão** | `src/core/vision/` | Gerencia permissões da webcam, *frames* e inferência do `@mediapipe/tasks-vision` (`HandLandmarker`, até 2 mãos). |
| **Gestos** | `src/core/gestures/` | Suavização temporal das coordenadas das pontas dos dedos, cálculo de velocidade vertical relativa ao pulso, detecção de toque com *threshold* e *cooldown*, gesto *Praying* (ancoragem) e *Pinça Dupla* (redimensionamento). |
| **Geometria do Piano** | `src/core/piano/` | Cálculo da *bounding box* normalizada, geração de teclas (brancas e pretas), suporte a inversão (graves/agudos), espelhamento e *hit-test* com prioridade para teclas pretas. |
| **Teoria Musical** | `src/core/music/` | Wrapper sobre `tonal` para mapear notas válidas da escala selecionada e identificar acordes em tempo real a partir do conjunto de notas ativas. |
| **Áudio** | `src/core/audio/` | Orquestração do `Tone.js` (`Sampler` com *fallback* para `PolySynth`), presets de timbre (clássico, elétrico, synth) e cadeia de efeitos (`Reverb`). |
| **MIDI** | `src/core/midi/` | Gerenciamento de dispositivos da Web MIDI API e disparo de mensagens `Note On` / `Note Off`. |
| **Gravação** | `src/core/recorder/` | Captura local via `MediaRecorder` em dois modos: somente áudio (stream do Tone.js) ou vídeo + áudio (Canvas 2D + Tone.js sincronizados). |
| **Renderização** | `src/renderer/` | Loop de desenho no HTML5 Canvas 2D: vídeo da câmera, teclas semitransparentes, realce de notas/escalas, marcadores dos dedos e indicadores visuais de gestos. |
| **Estado Compartilhado** | `src/store/` | Store Zustand lida de forma síncrona (`getState()`) pelo motor de 60 FPS e assinada de forma reativa pela UI para eventos discretos (configurações, acorde atual, status de gravação). |
| **Interface (HUD)** | `src/ui/` | Menu flutuante e controles em React + Tailwind CSS, operáveis por mouse ou gestos (*hover* com barra de progresso / pinça). |

## 4. Estrutura de Diretórios

```text
air-piano/
├── docs/
│   ├── architecture.md
│   └── adr/
│       ├── 001-web-client-side-stack.md
│       ├── 002-core-ui-isolation-and-zustand.md
│       ├── 003-relative-velocity-touch-detection.md
│       ├── 004-bimanual-spatial-gestures.md
│       ├── 005-audio-and-music-theory-engines.md
│       └── 006-web-midi-and-local-recording.md
├── src/
│   ├── core/
│   │   ├── vision/
│   │   ├── gestures/
│   │   ├── piano/
│   │   ├── music/
│   │   ├── audio/
│   │   ├── midi/
│   │   └── recorder/
│   ├── renderer/
│   ├── store/
│   ├── ui/
│   └── main.tsx
├── tests/
├── CONTRIBUTING.md
├── LICENSE
└── README.md
```

## 5. Limites de Acoplamento (Regras do Repositório)

*   Arquivos em `src/core/` **não podem importar** `react`, `react-dom` ou componentes de `src/ui/`.
*   O loop de renderização em `src/renderer/` deve ler configurações via `usePianoStore.getState()`, evitando *hooks* do React dentro do ciclo de frame.
*   Atualizações do motor para a store Zustand devem ser **discretas** (ex.: mudança de acorde detectado, nova posição ancorada do piano, início/fim de gravação), nunca coordenadas de dedos frame a frame.