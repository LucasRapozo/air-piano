# Air Piano

[![CI](https://github.com/LucasRapozo/air-piano/actions/workflows/ci.yml/badge.svg)](https://github.com/LucasRapozo/air-piano/actions/workflows/ci.yml)
[![Deploy to GitHub Pages](https://github.com/LucasRapozo/air-piano/actions/workflows/deploy.yml/badge.svg)](https://github.com/LucasRapozo/air-piano/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-sky.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6)
![React](https://img.shields.io/badge/React-19-61DAFB)
![Vite](https://img.shields.io/badge/Vite-8-646CFF)

Piano virtual espacial **100% client-side** controlado por visão computacional em tempo real via webcam. Todo o rastreamento de mãos, detecção de toques, síntese de áudio, saída MIDI e gravação local roda diretamente no navegador, sem backend nem telemetria externa.

## Demo

- **Aplicação online (GitHub Pages):** [lucasrapozo.github.io/air-piano](https://lucasrapozo.github.io/air-piano/)

<!-- Substitua o comentário abaixo por um GIF ou vídeo curto gravado diretamente com o Air Piano:
![Air Piano Demo](docs/assets/demo.gif)
-->

## Funcionalidades (v1.0)

- **Visão computacional para 2 mãos:** rastreamento via `@mediapipe/tasks-vision` (`HandLandmarker`) sobre canvas *offscreen* reduzido (`<= 640 px`) para manter FPS fluido mesmo em notebooks sem GPU dedicada, preservando a nitidez HD do Canvas principal.
- **Toque confiável (Frontal e De Cima):** suavização adaptativa com `OneEuroFilter`, modo **Frontal** com velocidade vertical relativa ao pulso (`vy_rel = vy_tip - vy_wrist`) e modo **De Cima (Mesa)** com **Linha de Gatilho 2D e histerese** (`OUTSIDE -> RESTING -> ACTIVE`: descanse os dedos abaixo da linha e avance sobre a tecla branca ou preta para disparar sem notas fantasmas), com sensibilidade calibrável e prioridade de colisão para teclas pretas.
- **Controle espacial e trava de layout:**
  - **Pinça Dupla em sinal OK (👌👌)** (polegar + indicador fechados e 3 dedos livres estendidos) com ganho de escala para mover e redimensionar o piano de ponta a ponta mantendo as mãos na zona segura da câmera.
  - Botão externo **Travar Layout** (ou atalho de teclado `L`) para congelar posição e tamanho do teclado durante a execução ou gravação.
  - Visualização opcional do **esqueleto anatômico de 21 pontos** sobre o vídeo no Canvas.
- **Áudio realista e efeitos:** `Tone.Sampler` (Piano Clássico) com *fallback* imediato para `Tone.PolySynth`, Piano Elétrico FM (Rhodes), Synth Pad, `Tone.Reverb` contínuo e 4 temas visuais (`Ocean`, `Amber`, `Violet`, `Emerald`).
- **HUD flutuante operável por mouse ou gestos:** seleção por *hover dwell* com anel de progresso ou confirmação rápida por pinça.
- **Inteligência musical (`tonal`):** guia visual de escalas enarmônico diretamente nas teclas (`Maior`, `Menor`, `Pent. Maior`, `Pent. Menor`, `Blues`) e detector de acordes em tempo real.
- **Gravação local e Web MIDI:** exportação em **Vídeo + Áudio** ou **Somente Áudio** via **WebCodecs (`H.264` + `AAC`) + `mp4-muxer` em Web Worker** com captura PCM contínua via `AudioWorklet` (sincronia A/V exata desde o silêncio inicial em `.mp4` *fast-start* até `≤ 720p @ 30 FPS`), fallback automático para `MediaRecorder` com oscilador *keep-alive*, e envio de notas para DAWs/sintetizadores via **Web MIDI API** com opção de mutar o áudio local.

## Gestos & Controles

| Ação | Como Executar | Resultado |
| :--- | :--- | :--- |
| **Tocar uma nota** | No modo **Frontal**, desça rapidamente o dedo sobre a tecla; no modo **De Cima (Mesa)**, posicione o dedo na **Zona de Descanso** abaixo da linha e avance cruzando a linha sobre a tecla | Dispara uma nota por cruzamento (e envia via MIDI se conectado) com destaque visual |
| **Mover e redimensionar** | Faça **Pinça Dupla em sinal OK (👌👌)** (polegar + indicador unidos e 3 dedos estendidos nas duas mãos) | Arrasta o centro e ajusta a largura (`0.35` até `0.96` da tela), salvo se o layout estiver travado |
| **Travar / destravar layout** | Clique em **Travar Layout** no canto inferior direito ou pressione a tecla `L` | Bloqueia/desbloqueia ajustes por pinça dupla sem interromper o toque |
| **Navegar no menu por gestos** | Aponte o dedo indicador sobre um botão (`700 ms`) ou faça pinça rápida | Aciona botões e controles do HUD sem usar o mouse |
| **Orientação, Esqueleto & Alcance** | Controles do menu (`Oitava -/+`, `1/2 Oitavas`, `Frontal / De Cima`, `Espelhar Horizontal`, `Inverter Vertical`, `Inverter Piano`, `Esqueleto 21 pts`) | Adapta o piano entre `C1` e `C6` para câmera frontal, traseira ou *overhead* (mesa), mantendo o teclado sempre em pé |

## Compatibilidade de Navegadores

| Navegador / Plataforma | Webcam + MediaPipe + Áudio (`Tone.js`) | Gravação Local (WebCodecs MP4 / `MediaRecorder`) | Saída Web MIDI |
| :--- | :--- | :--- | :--- |
| **Google Chrome / Edge / Brave (Desktop)** | Suporte completo | Suporte completo via WebCodecs + `mp4-muxer` em Worker (`.mp4` H.264/AAC com captura PCM `AudioWorklet`) e fallback `MediaRecorder` | Suporte completo (`requestMIDIAccess`) |
| **Firefox (Desktop)** | Suporte completo | Fallback automático via `MediaRecorder` com *keep-alive* (`.webm` / `.ogg`) | Indisponível na maioria das builds padrão (degradação graciosa no HUD) |
| **Safari (macOS / iOS)** | Webcam e áudio suportados | Suporte via fallback `MediaRecorder` / MP4 conforme suporte do Safari | Não suportado nativamente (mensagem informativa no HUD) |

> **Nota:** Webcams exigem contexto seguro (`https://` em produção ou `http://localhost` durante desenvolvimento local).

## Como Executar Localmente

### Pré-requisitos

- Node.js 22+ (compatível com Node 20+)
- npm
- Webcam conectada

### Instalação e Uso

```bash
git clone https://github.com/LucasRapozo/air-piano.git
cd air-piano
npm install
npm run dev
```

Abra o endereço exibido no terminal (em geral `http://localhost:5173`), clique em **"Iniciar Câmera e Áudio"** e autorize o acesso à webcam.

### Scripts Disponíveis

| Comando | Descrição |
| :--- | :--- |
| `npm run dev` | Inicia o servidor de desenvolvimento do Vite |
| `npm run build` | Executa checagem de tipos (`tsc --noEmit`) e build de produção em `dist/` |
| `npm run preview` | Visualiza localmente o bundle de produção gerado em `dist/` |
| `npm run lint` | Executa o ESLint (incluindo isolamento estrito de `src/core/`) |
| `npm run format` | Formata os arquivos do repositório com Prettier |
| `npm run format:check` | Verifica a formatação com Prettier |
| `npm run test` | Executa o Vitest em modo interativo (*watch*) |
| `npm run test:run` | Executa toda a suíte de testes unitários uma única vez |
| `npm run test:coverage` | Gera relatório de cobertura V8 (`text` e `lcov`) dos módulos de `src/core/` |

## Documentação e Arquitetura

- Visão técnica completa e pipeline 60 FPS: [docs/architecture.md](docs/architecture.md)
- Registros de Decisão Arquitetural: [docs/adr/](docs/adr/)
- Guia para contribuidores: [CONTRIBUTING.md](CONTRIBUTING.md)

## Roadmap (Pós-v1.0)

Funcionalidades previstas para versões futuras após a v1.0:

- Controle de **Sustain** (atalho de teclado, pedal USB ou gesto dedicado livre de falsos positivos).
- **Velocity dinâmico experimental** com compensação biomecânica interdigital.
- **Modo de calibração física** apoiado na borda de mesa.

## Licença

Este projeto está licenciado sob a licença MIT — consulte o arquivo [LICENSE](LICENSE) para mais detalhes.
