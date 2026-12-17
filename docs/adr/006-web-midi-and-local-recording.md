# ADR-006: Saída Web MIDI e Gravação Local de Áudio e Vídeo

* **Status:** Aceita
* **Data:** 2026-12-17

## Contexto

Para ampliar a utilidade do projeto tanto para músicos quanto para divulgação da ferramenta open source, surgiram dois requisitos de saída: controlar instrumentos/DAWs externos via MIDI e permitir gravar performances diretamente pelo menu flutuante (em áudio ou vídeo com áudio).

## Decisão

1. **Saída MIDI:** Implementar um módulo opcional sobre a **Web MIDI API** (`navigator.requestMIDIAccess`), listando portas de saída disponíveis e enviando mensagens padrão de `Note On` (`0x90`) e `Note Off` (`0x80`) em paralelo ao motor de áudio interno (com opção de silenciar o som local).
2. **Gravação Local:** Implementar um módulo baseado em **`MediaRecorder`** capaz de operar em dois modos selecionáveis no menu:
   * **Somente Áudio:** Captura o `MediaStreamDestination` conectado à saída master do `Tone.js`.
   * **Vídeo + Áudio:** Combina `canvas.captureStream(30)` com a trilha de áudio do `Tone.js` em um único `MediaStream`, gerando download direto (`.webm`) no navegador.

## Justificativa

* Em um projeto de Computação Gráfica / Visão Computacional, exportar vídeos curtos mostrando as mãos interagindo com o piano sincronizado ao som é o principal vetor de demonstração e compartilhamento na comunidade.
* Ambas as capacidades usam APIs nativas do navegador, mantendo custo zero de infraestrutura e total privacidade.

## Consequências

* **Positivas:** Zero dependências pesadas de transcodificação no cliente e funcionamento 100% offline após carregamento.
* **Negativas:** O formato nativo de saída do `MediaRecorder` varia conforme o navegador (predominantemente `.webm` com VP8/VP9 + Opus), devendo ser detectado via `MediaRecorder.isTypeSupported`.
