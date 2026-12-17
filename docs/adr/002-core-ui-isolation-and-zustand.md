# ADR-002: Isolamento do Core Real-Time e Gerenciamento de Estado com Zustand

* **Status:** Aceita
* **Data:** 2026-12-17

## Contexto

O rastreamento de mãos e a renderização do piano rodam em um loop contínuo de 30 a 60 FPS. Armazenar coordenadas de landmarks ou estado quadro a quadro dentro de `useState` ou React Context causaria dezenas de *re-renders* por segundo na árvore DOM, degradando FPS e elevando a latência de áudio.

## Decisão

1. Isolar toda a lógica de visão, gestos, geometria, música, áudio, MIDI e gravação em `src/core/` como módulos **TypeScript puros** (sem dependência de React).
2. Renderizar vídeo, piano e feedback dos dedos exclusivamente em **HTML5 Canvas 2D** (`src/renderer/`).
3. Usar **Zustand** (`src/store/`) como ponte leve entre o motor real-time e o HUD em React.

## Justificativa

* O motor real-time acessa configurações de forma síncrona via `store.getState()` com custo desprezível.
* A UI em React assina apenas fatias discretas do estado (timbre, oitava, escala ativa, acorde detectado, modo de gravação), mantendo o DOM estável durante a execução musical.
* O desacoplamento permite testar `src/core/` com Vitest em milissegundos usando *fixtures* sintéticas de landmarks.

## Consequências

* **Positivas:** 60 FPS estáveis mesmo em notebooks sem GPU dedicada, alta cobertura de testes unitários e arquitetura clara para contribuidores.
* **Negativas:** Exige disciplina de revisão para impedir que código de `src/core/` importe módulos de UI ou dispare mutações de store em alta frequência.
