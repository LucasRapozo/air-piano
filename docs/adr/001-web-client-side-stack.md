# ADR-001: Stack Web Client-Side (React, Vite, TypeScript e Tailwind CSS)

* **Status:** Aceita
* **Data:** 2026-12-17

## Contexto

O projeto precisa capturar vídeo da webcam, executar inferência de visão computacional em tempo real, renderizar um piano semitransparente com menu flutuante responsivo e reproduzir áudio polifônico com baixa latência. Além disso, o projeto será mantido como software open source no GitHub, priorizando facilidade de uso e de contribuição.

As duas alternativas principais avaliadas foram:

1. **Desktop em Python** (`OpenCV` + `MediaPipe` + `FluidSynth`/`python-rtmidi`).
2. **Web Client-Side** (`React` + `Vite` + `TypeScript` + `Tailwind CSS` + `@mediapipe/tasks-vision` + `Tone.js`).

## Decisão

Adotar a stack **Web Client-Side** com **TypeScript**, **React**, **Vite** e **Tailwind CSS**, executando toda a aplicação estaticamente no navegador (deploy via GitHub Pages ou Vercel).

## Justificativa

* **Zero fricção para usuários:** Qualquer pessoa testa o instrumento abrindo uma URL, sem instalar Python, bibliotecas nativas ou SoundFonts (`.sf2`).
* **Áudio multiplataforma confiável:** A Web Audio API via `Tone.js` evita problemas frequentes de compilação e vinculação de DLLs do `FluidSynth` no Windows/macOS.
* **Produtividade na UI flutuante:** Tailwind CSS acelera a construção de menus modernos com transparência (*glassmorphism*), temas e responsividade, eliminando desenho manual de botões no OpenCV.
* **Tipagem para matemática espacial:** TypeScript reduz erros em coordenadas normalizadas, estados de gestos e contratos entre módulos.
* **Simplicidade de build:** Vite oferece inicialização instantânea e bundle enxuto, sem complexidade de SSR desnecessária para uma aplicação puramente local.

## Consequências

* **Positivas:** Alta acessibilidade, distribuição gratuita de demos online e excelente experiência de desenvolvimento (DX) para contribuidores.
* **Negativas:** Suporte à Web MIDI API varia entre navegadores (melhor em navegadores baseados em Chromium), exigindo detecção de suporte e degradação graciosa na UI.
