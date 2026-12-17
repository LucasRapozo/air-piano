# ADR-006: Saída Web MIDI e Gravação Local de Áudio e Vídeo

* **Status:** Parcialmente substituída pela [ADR-008](008-webcodecs-mp4-worker-recording.md) (Web MIDI vigente; gravação evoluída para WebCodecs + Worker)
* **Data:** 2026-12-17

> **Nota de evolução:** A seção 1 (**Saída Web MIDI API**) permanece integralmente vigente. A seção 2 (**Gravação Local**) foi evoluída pela [ADR-008](008-webcodecs-mp4-worker-recording.md), que introduziu **WebCodecs (`VideoEncoder` H.264 + `AudioEncoder` AAC) + `mp4-muxer` em Web Worker** com captura PCM contínua via `AudioWorklet`, mantendo o caminho baseado em `MediaRecorder` descrito abaixo como registro da decisão inicial e rota automática de *fallback* (somada ao oscilador *keep-alive*).

## Contexto

Para ampliar a utilidade do projeto tanto para músicos quanto para divulgação da ferramenta open source, surgiram dois requisitos de saída: controlar instrumentos/DAWs externos via MIDI e permitir gravar performances diretamente pelo menu flutuante (em áudio ou vídeo com áudio).

## Decisão

1. **Saída MIDI:** Implementar um módulo opcional sobre a **Web MIDI API** (`navigator.requestMIDIAccess`), listando portas de saída disponíveis e enviando mensagens padrão de `Note On` (`0x90`) e `Note Off` (`0x80`) em paralelo ao motor de áudio interno (com opção de silenciar o som local).
2. **Gravação Local (WebCodecs MP4 Worker + Fallback `MediaRecorder`):** Implementar um controlador unificado (`RecordingController`) operando nos modos **Vídeo + Áudio** e **Somente Áudio** selecionáveis no menu:
   * **Caminho Principal (`WebCodecsMp4Recorder` + `mp4-muxer` em Web Worker):**
     * Em navegadores compatíveis (`VideoEncoder`, `AudioEncoder`, `VideoFrame`, `AudioData`, `Worker`), toda codificação e *muxing* ocorre fora da *thread* principal em `mp4Encoder.worker.ts` usando **`mp4-muxer`** (`ArrayBufferTarget`, `fastStart: 'in-memory'`, `firstTimestampBehavior: 'offset'`).
     * **Captura contínua de PCM (`AudioWorklet`):** `pcmCapture.ts` conecta um `AudioWorkletProcessor` ao barramento master do `AudioEngine` apenas enquanto a gravação está ativa, enviando blocos estéreo contínuos de `2048` frames em `f32-planar` desde `t = 0` — inclusive durante silêncio inicial — para que `AudioEncoder` (`mp4a.40.2`, `128 kbps`) mantenha sincronia exata com o relógio de vídeo.
     * **Vídeo H.264 com proteção de fila:** `VideoEncoder` (preferindo `prefer-hardware` com fallback para `no-preference`, perfis `avc1.42001f` / `avc1.4d002a`) recebe `VideoFrame` de um canvas auxiliar reutilizado com dimensões pares limitadas a **`1280×720`** a **`30 FPS`** (`2.5 Mbps`), *keyframes* a cada `2 s`, descarte por *backpressure* quando `encodeQueueSize >= 3` e fechamento garantido (`frame.close()` / `audioData.close()` em `finally`).
     * **Alívio de CPU na visão:** durante gravação em modo `'video'`, o loop real-time limita a cadência de inferência do `HandLandmarker` para no máximo `~20 Hz` (`50 ms` de intervalo mínimo) enquanto mantém a renderização e captura de quadros fluidas.
   * **Fallback Automático (`LocalMediaRecorder` + Keep-Alive):** Em navegadores sem WebCodecs/AudioWorklet ou erro de codec (ex.: Firefox/Safari), recorre automaticamente ao `MediaRecorder` (`≤ 1280×720 @ 24 FPS` em canvas auxiliar, `2.5 Mbps` / `128 kbps`, `timeslice = 1000 ms`, negociação de H.264/MP4/VP8/Opus via `isTypeSupported`) com oscilador *keep-alive* inaudível (`20 Hz`, ganho `0.00001`) conectado ao `MediaStreamAudioDestinationNode` para evitar adiantamento de áudio após silêncio inicial.

## Justificativa

* Em um projeto de Computação Gráfica / Visão Computacional, exportar vídeos curtos mostrando as mãos interagindo com o piano sincronizado ao som é o principal vetor de demonstração e compartilhamento na comunidade.
* Mover a codificação H.264/AAC e o *muxing* MP4 para um Web Worker libera a *thread* de renderização/UI, enquanto a captura contínua de PCM via `AudioWorklet` elimina a dessincronização causada pelo `MediaStreamAudioDestinationNode` omitir silêncio antes da primeira nota.
* Ambas as capacidades usam APIs executadas localmente no navegador, mantendo custo zero de infraestrutura e total privacidade.

## Consequências

* **Positivas:** Arquivos `.mp4` *seekable* e compatíveis por padrão em navegadores Chromium sem quedas severas de FPS na interface, sincronia áudio/vídeo estável desde o início em silêncio e degradação automática e transparente em outros navegadores.
* **Negativas:** A disponibilidade da aceleração por hardware H.264 e de APIs WebCodecs/AudioWorklet varia conforme navegador/SO, exigindo o fallback mantido em `LocalMediaRecorder`.
