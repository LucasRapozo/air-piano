# ADR-006: Saída Web MIDI e Gravação Local de Áudio e Vídeo

* **Status:** Aceita
* **Data:** 2026-12-17

## Contexto

Para ampliar a utilidade do projeto tanto para músicos quanto para divulgação da ferramenta open source, surgiram dois requisitos de saída: controlar instrumentos/DAWs externos via MIDI e permitir gravar performances diretamente pelo menu flutuante (em áudio ou vídeo com áudio).

## Decisão

1. **Saída MIDI:** Implementar um módulo opcional sobre a **Web MIDI API** (`navigator.requestMIDIAccess`), listando portas de saída disponíveis e enviando mensagens padrão de `Note On` (`0x90`) e `Note Off` (`0x80`) em paralelo ao motor de áudio interno (com opção de silenciar o som local).
2. **Gravação Local:** Implementar um módulo baseado em **`MediaRecorder`** capaz de operar em dois modos selecionáveis no menu:
   * **Somente Áudio:** Captura o `MediaStreamDestination` conectado à saída master do `Tone.js` (`128 kbps`, `.webm`/`.ogg`).
   * **Vídeo + Áudio:** Captura um canvas auxiliar limitado a no máximo **`1280×720`** (dimensões pares preservando a proporção do Canvas principal) a **`24 FPS`**, combinado à trilha de áudio do `Tone.js` com `videoBitsPerSecond: 2_500_000` e `audioBitsPerSecond: 128_000`.
   * **Prioridade de codecs e timeslice:** priorizar codecs aceleráveis por hardware (`video/mp4;codecs=avc1.42E01E,mp4a.40.2`, `video/mp4`, `video/webm;codecs=h264,opus`, `video/webm;codecs=vp8,opus`, `video/webm`) evitando VP9 por software, gravar com `timeslice` de `1000 ms` e nomear automaticamente o download como `.mp4`, `.webm` ou `.ogg` após o último `ondataavailable`.

## Justificativa

* Em um projeto de Computação Gráfica / Visão Computacional, exportar vídeos curtos mostrando as mãos interagindo com o piano sincronizado ao som é o principal vetor de demonstração e compartilhamento na comunidade.
* Limitar a captura de vídeo a `720p @ 24 FPS` evita que a codificação em tempo real compita com o loop de inferência do MediaPipe em telas HiDPI/1080p, enquanto `timeslice = 1000 ms` evita acúmulo em memória e corrupção de cabeçalho no `stop()`.
* Ambas as capacidades usam APIs nativas do navegador, mantendo custo zero de infraestrutura e total privacidade.

## Consequências

* **Positivas:** Gravações estáveis sem quedas severas de FPS na visão, menor uso de CPU com H.264/VP8 e funcionamento 100% offline após carregamento.
* **Negativas:** O formato nativo de saída do `MediaRecorder` varia conforme suporte do navegador (`.mp4` em builds Chromium recentes ou `.webm`/`.ogg`), devendo ser negociado via `MediaRecorder.isTypeSupported`.
