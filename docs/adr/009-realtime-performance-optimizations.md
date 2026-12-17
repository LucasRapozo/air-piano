# ADR-009: Otimizações de Performance no Pipeline Real-Time

* **Status:** Aceita (Complementa as [ADR-002](002-core-ui-isolation-and-zustand.md) e [ADR-008](008-webcodecs-mp4-worker-recording.md))
* **Data:** 2026-12-17

## Contexto

Executar rastreamento simultâneo de 2 mãos (`HandLandmarker` do `@mediapipe/tasks-vision`), renderização em Canvas 2D a 60 FPS, detecção contínua de hover/pinça sobre botões do DOM e gravação local em vídeo HD no navegador — especialmente em notebooks com GPU integrada ou apenas CPU — gera pressão elevada de banda de memória, CPU e ciclos de *layout* do navegador.

## Decisão

Formalizar três otimizações determinísticas e testáveis dentro das camadas `src/core/vision/` e `src/renderer/`:

1. **Redução proporcional para inferência em `<canvas>` *offscreen* reutilizável (`src/core/vision/handTracker.ts`):**
   * Reduzir cada quadro novo do `<video>` antes da chamada a `handLandmarker.detectForVideo(...)` usando `computeInferenceDimensions(videoWidth, videoHeight, 640)` (largura máxima `640 px`, dimensões pares proporcionais, sem *upscale* se a câmera já for menor).
   * Reutilizar uma única instância interna de `<canvas>` *offscreen* (zero alocações por frame, liberada no `dispose()`), mantendo o Canvas principal visível em resolução nativa/HiDPI graças aos landmarks normalizados (`0..1`).
2. **Limitação (*cap*) da cadência de inferência durante gravação de vídeo (`src/renderer/realtimeLoop.ts`):**
   * Aplicar `shouldRunHandInference(isVideoRecording, nowMs, lastInferenceMs)` com intervalo mínimo `RECORDING_VIDEO_INFERENCE_MIN_INTERVAL_MS = 50` ms (`~20 Hz`) exclusivamente enquanto `recordingMode === 'video'` estiver ativo.
   * Nos frames intermediários entre inferências, o loop continua renderizando vídeo ao vivo e reaproveita os últimos landmarks projetados (`lastProjectedHands` / `lastFingers`) para alimentar a captura de vídeo a 30 FPS sem engasgos.
3. **Cache de geometria do menu por gestos (`src/renderer/realtimeLoop.ts`):**
   * Armazenar os `MenuTargetRect` e `menuBounds` em cache (`getMenuLayoutSnapshot`), invalidando apenas em eventos de `resize`, mutações relevantes observadas via `MutationObserver` no container do HUD ou expiração controlada por TTL de `250 ms` (`MENU_GEOMETRY_CACHE_TTL_MS`), e somente enquanto `menuGestureEnabled === true`.
   * Eliminar leituras síncronas repetidas de `document.querySelectorAll('[data-gesture-id]')` e `getBoundingClientRect()` no ciclo de 60 FPS (*layout thrashing*).

## Justificativa

* Diminuir o raster de entrada do `HandLandmarker` de 1280×720 para 640×360 reduz ~75% os pixels processados pela rede neural sem perda perceptível de precisão nas teclas ou gestos espaciais.
* Separar a cadência de inferência (~20 Hz) da taxa de desenho e captura (30–60 FPS) durante gravações evita que a CPU engasgue ao alimentar o codificador WebCodecs simultaneamente.
* Cachear retângulos do menu impede recálculos forçados de estilo e layout pelo navegador em toda iteração do `requestAnimationFrame`.

## Consequências

* **Positivas:** FPS visivelmente mais estável em hardware modesto, menor aquecimento e uso de memória/GC e gravações de vídeo fluidas mantendo UI nítida.
* **Negativas:** Durante gravações em vídeo há um intervalo máximo de ~50 ms na atualização dos landmarks de mão, e alterações puramente CSS na posição do menu sem mutação DOM levam até `250 ms` para atualizar as coordenadas de colisão por gesto.
