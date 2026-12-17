# ADR-008: Gravação Local MP4 via WebCodecs, Web Worker e AudioWorklet PCM

* **Status:** Aceita (Substitui a seção de gravação local da [ADR-006](006-web-midi-and-local-recording.md))
* **Data:** 2026-12-17

## Contexto

Nos testes reais de gravação longa e em resoluções HiDPI utilizando apenas `MediaRecorder` conectado diretamente ao Canvas principal e a um `MediaStreamAudioDestinationNode`, surgiram dois problemas críticos:

1. **Queda severa de FPS e quadros descartados/corrompidos:** quando o navegador escolhia codificação VP9 por software na *thread* principal em paralelo à inferência do MediaPipe, o pipeline real-time sofria engasgos e arquivos WebM finais perdiam consistência temporal.
2. **Dessincronização A/V em silêncio inicial:** `MediaStreamAudioDestinationNode` omite pacotes de áudio enquanto nenhum oscilador ou sample está ativo antes da primeira nota tocada, fazendo com que o *muxer* adiantasse a trilha sonora em relação ao vídeo assim que a primeira tecla era pressionada.

## Decisão

Migrar o caminho principal de gravação em `src/core/recorder/` para um pipeline baseado em **WebCodecs + `mp4-muxer` em Web Worker**, mantendo `LocalMediaRecorder` como *fallback* automático via `RecordingController`:

1. **Codificação e *Muxing* fora da *thread* principal (`mp4Encoder.worker.ts` + `mp4EncoderSession.ts`):**
   * Executar `VideoEncoder` (H.264, `prefer-hardware` com *fallback* para `no-preference`, perfis `avc1.42001f` / `avc1.4d002a` a `2.5 Mbps` e *keyframes* a cada `2 s`) e `AudioEncoder` (AAC `mp4a.40.2` a `128 kbps`) dentro de um Web Worker dedicado.
   * Realizar o empacotamento com **`mp4-muxer`** (`ArrayBufferTarget`, `fastStart: 'in-memory'`, `firstTimestampBehavior: 'offset'`), suportando modo `'video'` (`video/mp4`) e `'audio'` (`audio/mp4`).
2. **Controle de resolução, fila e memória (`webCodecsUtils.ts` + `webCodecsRecorder.ts`):**
   * Copiar o Canvas principal em um canvas auxiliar reutilizado limitado a dimensões pares de até **`1280×720`** a **`30 FPS`** (`computeRecordingDimensions`, sem *upscale* e com piso seguro `2×2`), transferindo `VideoFrame` via *zero-copy*.
   * Aplicar *backpressure* descartando novos quadros de vídeo quando `videoEncoder.encodeQueueSize >= 3` (`shouldDropVideoFrame`) e garantir `frame.close()` / `audioData.close()` em blocos `finally`.
3. **Captura PCM contínua via `AudioWorklet` (`src/core/audio/pcmCapture.ts`):**
   * Conectar um `AudioWorkletProcessor` ao barramento master do `AudioEngine` apenas enquanto há gravação ativa, capturando blocos estéreo contínuos de `2048` frames em `f32-planar` desde `t = 0` — incluindo silêncio puro — com *timestamps* monotônicos calculados pelo cursor acumulado de amostras.
4. **Fallback automático (`LocalMediaRecorder` + *keep-alive*):**
   * Quando WebCodecs (`VideoEncoder`, `AudioEncoder`, `VideoFrame`, `AudioData`, `Worker`) ou `AudioWorklet` não estiverem disponíveis ou falharem na inicialização, `RecordingController` aciona automaticamente `LocalMediaRecorder` (`≤ 1280×720 @ 24 FPS`, `timeslice = 1000 ms`, codecs prioritários H.264/MP4/VP8/Opus) somado a um oscilador *keep-alive* inaudível (`20 Hz`, ganho `0.00001`) conectado ao `MediaStreamAudioDestinationNode` para evitar avanço de áudio em silêncio inicial.

## Justificativa

* Isolar codificação H.264/AAC e *muxing* MP4 em um Web Worker evita bloqueios na *thread* de renderização e mantém a interface responsiva durante toda a performance.
* Alimentar o `AudioEncoder` com PCM contínuo a partir de um `AudioWorklet` garante relógio contínuo de áudio desde o primeiro milissegundo, eliminando o *drift* observado em gravações que iniciam em silêncio.
* Configurar `fastStart: 'in-memory'` no `mp4-muxer` coloca os átomos de índice (`moov`) no início do arquivo, tornando o `.mp4` imediatamente *seekable* em players e redes sociais sem depender de pós-processamento em servidor.

## Consequências

* **Positivas:** Exportação nativa `.mp4` com sincronia áudio/vídeo estável desde o silêncio inicial, compatibilidade ampla em players sem re-codificação e menor impacto de FPS no loop visual.
* **Negativas:** Aumenta a complexidade interna da camada de gravação ao manter duas rotas (`WebCodecsMp4Recorder` e `LocalMediaRecorder` para Firefox/Safari ou ambientes sem aceleração/APIs WebCodecs), além de depender de buffer em memória durante a gravação.
