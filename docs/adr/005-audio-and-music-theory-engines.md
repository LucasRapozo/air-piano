# ADR-005: Motor de Áudio (Tone.js) e Teoria Musical (Tonal)

* **Status:** Aceita
* **Data:** 2026-12-17

## Contexto

O projeto precisa oferecer múltiplos timbres (piano acústico/clássico, piano elétrico estilo Rhodes e synth), efeito de *reverb* ajustável, guia visual de escalas e detecção de acordes em tempo real. Implementar tabelas manuais de escalas, intervalos e regras de reconhecimento de acordes aumentaria a complexidade de manutenção e a chance de erros teóricos.

## Decisão

1. Utilizar **`Tone.js`** como motor de áudio, com suporte a **`Tone.Sampler`** (para timbres realistas baseados em *samples* leves hospedados ou pré-carregados) e **`Tone.PolySynth`** como sintetizador imediato e *fallback* caso os *samples* ainda estejam carregando ou offline.
2. Encadear um nó `Tone.Reverb` controlável pelo menu flutuante.
3. Utilizar a biblioteca **`tonal`** para geração de notas de escalas (Maior, Menor, Pentatônica, Blues, etc.) e detecção de acordes (`Chord.detect`) a partir do conjunto de notas atualmente ativas.

## Justificativa

* `Tone.js` abstrai temporização precisa da Web Audio API, polifonia e roteamento de efeitos com API madura.
* `tonal` é modular, *tree-shakeable*, sem dependências externas e cobre inversões e nomenclatura padrão de cifras musicais.

## Consequências

* **Positivas:** Timbre superior ao de osciladores básicos, menos código de domínio musical para manter e base sólida para recursos educacionais.
* **Negativas:** `Tone.Sampler` exige gerenciamento de estado de carregamento de assets de áudio e política de desbloqueio de áudio via interação inicial do usuário (*browser autoplay policy*).
