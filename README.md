# Air Piano

[![CI](https://github.com/LucasRapozo/air-piano/actions/workflows/ci.yml/badge.svg)](https://github.com/LucasRapozo/air-piano/actions/workflows/ci.yml)
[![Deploy to GitHub Pages](https://github.com/LucasRapozo/air-piano/actions/workflows/deploy.yml/badge.svg)](https://github.com/LucasRapozo/air-piano/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-sky.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6)
![React](https://img.shields.io/badge/React-19-61DAFB)
![Vite](https://img.shields.io/badge/Vite-8-646CFF)

Piano virtual espacial **100% client-side** controlado por visão computacional em tempo real via webcam. Todo o rastreamento de mãos, detecção de toques, síntese de áudio, saída Web MIDI e gravação MP4 local executa diretamente no navegador, sem backend nem telemetria externa.

## Demo

- **Aplicação online (GitHub Pages):** [lucasrapozo.github.io/air-piano](https://lucasrapozo.github.io/air-piano/)

<!-- Substitua o comentário abaixo por um GIF ou vídeo curto gravado diretamente com o Air Piano:
![Air Piano Demo](docs/assets/demo.gif)
-->

## Modos de Câmera e Setup Recomendado

Escolha no menu flutuante o modo de toque adequado ao ângulo da sua webcam:

| Modo | Posicionamento da Câmera | Orientação Recomendada | Como o Toque Funciona |
| :--- | :--- | :--- | :--- |
| **Frontal** *(padrão)* | Webcam frontal ou inclinada (`~35°–50°`) | `Espelhar Horizontal` ligado | Velocidade vertical descendente relativa ao pulso (`vy_rel = vy_tip - vy_wrist`), filtrando deslocamentos lentos do braço |
| **De Cima (Mesa)** | Câmera superior (`~90°`) apontada para a superfície da mesa | Ajuste `Inverter Vertical` (e `Espelhar Horizontal`, se necessário) | **Linha de Gatilho 2D com Histerese** (`OUTSIDE -> RESTING -> ACTIVE`): descanse os dedos abaixo da linha e avance sobre a tecla branca ou preta |

## Gestos e Atalhos

| Ação | Como Executar | Resultado |
| :--- | :--- | :--- |
| **Tocar nota** | No modo **Frontal**, abaixe o dedo rapidamente sobre a tecla; no modo **De Cima**, posicione na **Zona de Descanso** e cruze a linha para frente | Dispara uma nota por ataque (com prioridade absoluta para teclas pretas) e envia via MIDI se conectado |
| **Mover e redimensionar piano** | Faça **Pinça Dupla em sinal OK (👌👌)** (polegar + indicador unidos e médio, anelar e mínimo estendidos nas duas mãos) | Centraliza e ajusta a largura (`0.35` a `0.96` da tela, com ganho de escala), salvo se o layout estiver travado |
| **Travar / destravar layout** | Clique em **Travar Layout** no canto inferior direito ou pressione **`L`** | Congela posição e tamanho do teclado para tocar ou gravar sem ativações acidentais de pinça |
| **Navegar no menu por gestos** | Mantenha o indicador sobre um botão (`700 ms`) ou faça pinça rápida | Aciona botões e controles do HUD sem usar o mouse |
| **Orientação, Esqueleto & Alcance** | Use `Oitava -/+`, `1/2 Oitavas`, `Espelhar Horizontal`, `Inverter Vertical`, `Inverter Piano` e `Esqueleto 21 pts` | Adapta o teclado entre `C1` e `C6` mantendo piano, rótulos e HUD sempre em pé |

## Funcionalidades (v1.0)

- **Teclado espacial calibrável:** extensão padrão de **2 oitavas (`C3`–`C5`: 25 teclas — 15 brancas e 10 pretas)**, alternância para **1 oitava (13 teclas)**, deslocamento de `C1` a `C6`, inversão graves/agudos e *hit-test* com prioridade absoluta para teclas pretas.
- **Visão computacional otimizada para 2 mãos:** rastreamento via `@mediapipe/tasks-vision` (`HandLandmarker`) sobre `<canvas>` *offscreen* reutilizável (`≤ 640 px`) para manter FPS fluido sem GPU dedicada, além de limitação para `~20 Hz` durante gravação em vídeo.
- **Suavização e visualização opcional:** filtro adaptativo `OneEuroFilter` nas pontas dos dedos e pulso, mais toggle **Esqueleto 21 pts** para exibir as conexões anatômicas da mão sobre o vídeo.
- **Motor de áudio realista (`Tone.js`):** `Tone.Sampler` (Piano Acústico Salamander) com *fallback* imediato para `Tone.PolySynth`, Piano Elétrico FM (Rhodes), Synth Pad, `Tone.Reverb` contínuo (`0%` a `100%`) e 4 temas visuais (`Ocean`, `Amber`, `Violet`, `Emerald`).
- **Inteligência musical (`tonal`):** guia visual de escalas enarmônico nas teclas (`Maior`, `Menor`, `Pent. Maior`, `Pent. Menor`, `Blues`) e badge de detector de acordes em tempo real.
- **Gravação MP4 em Web Worker e Web MIDI:** exportação em **Vídeo + Áudio** (`≤ 1280×720 @ 30 FPS`) ou **Somente Áudio** via **WebCodecs (`H.264` + `AAC`) + `mp4-muxer`** fora da *thread* principal com captura PCM contínua via `AudioWorklet` (sincronia A/V desde o silêncio inicial), *fallback* automático para `MediaRecorder` com oscilador *keep-alive* e saída **Web MIDI API** com opção de mutar o áudio local.

## Compatibilidade de Navegadores

| Navegador / Plataforma | Webcam + MediaPipe + Áudio (`Tone.js`) | Gravação Local (WebCodecs MP4 / `MediaRecorder`) | Saída Web MIDI |
| :--- | :--- | :--- | :--- |
| **Google Chrome / Edge / Brave (Desktop)** | Suporte completo | Suporte completo via **WebCodecs + `mp4-muxer` em Web Worker** (`.mp4` *fast-start* com PCM `AudioWorklet`) e fallback `MediaRecorder` | Suporte completo (`requestMIDIAccess`) |
| **Firefox (Desktop)** | Suporte completo | Fallback automático via `MediaRecorder` com oscilador *keep-alive* (`.webm` / `.ogg`) | Indisponível na maioria das builds padrão (degradação graciosa no HUD) |
| **Safari (macOS / iOS)** | Webcam e áudio suportados | Fallback `MediaRecorder` / MP4 conforme suporte da versão do Safari | Não suportado nativamente (mensagem informativa no HUD) |

> **Nota:** Webcams exigem contexto seguro (`https://` em produção ou `http://localhost` em desenvolvimento local).

## Começando e Scripts

### Pré-requisitos

- **Node.js 22+** (compatível com Node 20+) e **npm**
- Webcam conectada

### Instalação e Execução

```bash
git clone https://github.com/LucasRapozo/air-piano.git
cd air-piano
npm install
npm run dev
```

Abra o endereço exibido no terminal (em geral `http://localhost:5173`), clique em **"Iniciar Câmera e Áudio"** e autorize o acesso à webcam.

### Scripts Disponíveis (`package.json`)

| Comando | Descrição |
| :--- | :--- |
| `npm run dev` | Inicia o servidor de desenvolvimento do Vite |
| `npm run build` | Executa checagem de tipos (`tsc --noEmit`) e gera o bundle de produção em `dist/` |
| `npm run preview` | Visualiza localmente o bundle gerado em `dist/` |
| `npm run lint` | Executa o ESLint (incluindo isolamento estrito de `src/core/`) |
| `npm run format` | Formata os arquivos do repositório com Prettier |
| `npm run format:check` | Verifica a formatação com Prettier |
| `npm run test` | Executa o Vitest em modo interativo (*watch*) |
| `npm run test:run` | Executa toda a suíte de testes unitários uma única vez |
| `npm run test:coverage` | Gera relatório de cobertura V8 (`text` e `lcov`) dos módulos de `src/core/` |

## Arquitetura e Decisões Técnicas (ADRs)

- Visão geral da arquitetura e pipeline real-time: [docs/architecture.md](docs/architecture.md)
- Guia para contribuidores: [CONTRIBUTING.md](CONTRIBUTING.md)

| ADR | Decisão Documentada |
| :--- | :--- |
| [ADR-001](docs/adr/001-web-client-side-stack.md) | Stack Web Client-Side (`React`, `Vite`, `TypeScript`, `Tailwind CSS`) |
| [ADR-002](docs/adr/002-core-ui-isolation-and-zustand.md) | Isolamento estrito de `src/core/` e ponte síncrona/discreta via `Zustand` |
| [ADR-003](docs/adr/003-relative-velocity-touch-detection.md) | Toque por velocidade relativa ao pulso (`frontal`) e ausência de *velocity* contínuo na v1.0 |
| [ADR-004](docs/adr/004-bimanual-spatial-gestures.md) | Vocabulário espacial: Pinça Dupla em sinal OK (`👌👌`), Trava de Layout e orientação |
| [ADR-005](docs/adr/005-audio-and-music-theory-engines.md) | Motor de áudio (`Tone.js`) e teoria musical enarmônica (`tonal`) |
| [ADR-006](docs/adr/006-web-midi-and-local-recording.md) | Saída Web MIDI API e decisão inicial de gravação local (*fallback* `MediaRecorder`) |
| [ADR-007](docs/adr/007-2d-overhead-trigger-line.md) | Linha de Gatilho 2D com Histerese no modo `overhead` (câmera de cima / mesa) |
| [ADR-008](docs/adr/008-webcodecs-mp4-worker-recording.md) | Gravação local `.mp4` via WebCodecs + `mp4-muxer` em Web Worker e captura PCM `AudioWorklet` |
| [ADR-009](docs/adr/009-realtime-performance-optimizations.md) | Otimizações real-time (*downscale offscreen*, cap `~20 Hz` em vídeo e cache de geometria do menu) |

## Roadmap (Pós-v1.0)

Funcionalidades previstas para evoluções futuras após a v1.0:

- Controle de **Sustain** (atalho de teclado, pedal USB ou gesto dedicado livre de falsos positivos).
- **Velocity dinâmico experimental** com compensação biomecânica interdigital.

## Licença

Este projeto está licenciado sob a licença MIT — consulte o arquivo [LICENSE](LICENSE) para mais detalhes.
