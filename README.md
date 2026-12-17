# Air Piano

Piano virtual espacial *client-side* controlado por visão computacional em tempo real via webcam. Todo o processamento de vídeo, detecção de gestos, síntese de áudio, saída MIDI e gravação ocorre localmente no navegador, sem necessidade de servidor backend.

## Visão Geral da Arquitetura

O projeto foi desenhado para manter baixa latência, privacidade por padrão e separação estrita entre o motor em tempo real e a interface React:

- **Visão e Rastreamento (`src/core/vision/`):** captura local da webcam e inferência em tempo real com rastreamento bimanual.
- **Gestos Espaciais e Toque (`src/core/gestures/`):** suavização temporal de landmarks, detecção de toque baseada em velocidade vertical relativa ao pulso e gestos bimanuais para ancoragem (*Praying*) e redimensionamento (*Pinça Dupla*).
- **Geometria e Hit-Test (`src/core/piano/`):** layout proporcional do teclado com prioridade de colisão para teclas pretas, suporte a inversão grave/agudo e espelhamento de câmera.
- **Motor Musical e Áudio (`src/core/music/`, `src/core/audio/`):** teoria musical para escalas e identificação de acordes em tempo real, combinada com síntese polifônica e efeitos no navegador.
- **MIDI e Gravação Local (`src/core/midi/`, `src/core/recorder/`):** integração com a Web MIDI API e exportação local de áudio ou vídeo + áudio sincronizados.
- **Estado e HUD (`src/store/`, `src/ui/`):** store Zustand lida de forma síncrona pelo loop de renderização (`usePianoStore.getState()`) e interface React + Tailwind CSS atualizada apenas em eventos discretos.

Para detalhes técnicos e registros de decisões arquiteturais, consulte [docs/architecture.md](docs/architecture.md) e as ADRs em [docs/adr/](docs/adr/).

## Stack Tecnológica

| Camada | Tecnologia |
| :--- | :--- |
| **Interface & Build** | React 19, Vite, TypeScript (`strict`), Tailwind CSS |
| **Gerenciamento de Estado** | Zustand |
| **Qualidade & Testes** | ESLint, Prettier, Vitest |
| **Visão, Áudio & Música (planejados na arquitetura)** | `@mediapipe/tasks-vision`, `Tone.js`, `tonal`, Web MIDI API, `MediaRecorder` |

## Como Executar Localmente

### Pré-requisitos

- Node.js 20+
- npm

### Instalação e Uso

```bash
git clone https://github.com/LucasRapozo/air-piano.git
cd air-piano
npm install
npm run dev
```

### Scripts Disponíveis

| Comando | Descrição |
| :--- | :--- |
| `npm run dev` | Inicia o servidor de desenvolvimento do Vite |
| `npm run build` | Executa checagem de tipos (`tsc --noEmit`) e build de produção |
| `npm run preview` | Visualiza localmente o build gerado em `dist/` |
| `npm run lint` | Executa o ESLint em todo o repositório |
| `npm run format` | Formata os arquivos de código com Prettier |
| `npm run format:check` | Verifica a formatação com Prettier |
| `npm run test` | Executa o Vitest em modo interativo (*watch*) |
| `npm run test:run` | Executa toda a suíte de testes unitários uma única vez |

## Estrutura de Diretórios

```text
air-piano/
├── docs/
│   ├── architecture.md
│   └── adr/
├── src/
│   ├── core/
│   │   ├── audio/
│   │   ├── gestures/
│   │   ├── midi/
│   │   ├── music/
│   │   ├── piano/
│   │   ├── recorder/
│   │   └── vision/
│   ├── renderer/
│   ├── store/
│   └── ui/
├── tests/
├── CONTRIBUTING.md
├── LICENSE
└── README.md
```

## Contribuindo

Contribuições são muito bem-vindas! Leia o guia [CONTRIBUTING.md](CONTRIBUTING.md) para conhecer as regras de arquitetura, testes e padrão de commits do projeto.

## Licença

Este projeto está licenciado sob a licença MIT — consulte o arquivo [LICENSE](LICENSE) para mais detalhes.
