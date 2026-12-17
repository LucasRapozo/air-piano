# ADR-007: Linha de Gatilho 2D com Histerese no Modo Overhead

* **Status:** Aceita (Complementa e atualiza a [ADR-003](003-relative-velocity-touch-detection.md) no modo `overhead`)
* **Data:** 2026-12-17

## Contexto

Nos testes iniciais em câmera posicionada a 90° de cima para baixo (ângulo *overhead* sobre mesa), foram avaliadas abordagens baseadas em profundidade monocular: primeiro a combinação de flexão 2D com velocidade relativa no eixo `z` (`vz_rel`) e, em seguida, o cálculo de altura perpendicular ao plano da palma em 3D usando `worldLandmarks` do MediaPipe (*lift-and-tap*).

Na prática, ambas as heurísticas 3D mostraram fragilidade estrutural em webcams RGB comuns:

1. **Notas fantasmas em repouso:** mãos paradas com leve arqueamento natural oscilavam no ruído de `z` / `worldLandmarks`, disparando notas sem intenção de toque.
2. **Falhas e assimetria:** mãos mais planas sobre a mesa ou pequenas diferenças de postura entre mão esquerda e mão direita alteravam o vetor normal da palma, impedindo o reconhecimento consistente de levantamentos curtos e acordes simultâneos.

## Decisão

Adotar no modo `touchMode: 'overhead'` (`src/core/gestures/touchDetector.ts`) uma mecânica determinística 100% 2D baseada em **Linha de Gatilho com Histerese**, mantendo o modo `frontal` (`vy_rel = vy_tip - vy_wrist > touchSensitivity`, *cooldown* de `160 ms`) da [ADR-003](003-relative-velocity-touch-detection.md) para câmeras frontais ou inclinadas (~35°–50°):

1. **Geometria compartilhada da linha (`computeOverheadTriggerZone`):**
   * Linha de gatilho horizontal fixada em `triggerY = top + height * 0.60` (`OVERHEAD_TRIGGER_LINE_RATIO = 0.6`), posicionada logo acima da borda inferior das teclas pretas (`0.62 * height`) para permitir atingir teclas pretas diretamente sem esbarrar na branca anterior.
   * Faixa de histerese em `rearmY = triggerY + height * hysteresisRatio`, onde `hysteresisRatio` escala conforme `touchSensitivity` entre `0.03` (sensibilidade máxima) e `0.07` (sensibilidade mínima).
   * Zona de descanso estendendo-se de `rearmY` até `bottom + height * 0.60`, alinhada horizontalmente à largura do teclado.
2. **Máquina de estados por dedo (`OUTSIDE -> RESTING -> ACTIVE`):**
   * `RESTING`: dedo posicionado na Zona de Descanso fica armado (`armed: true`) e exibe anel visual ao redor da ponta.
   * `RESTING -> ACTIVE`: ao avançar cruzando `y <= triggerY` sobre uma tecla válida (`hitTestKey`, mantendo prioridade absoluta para teclas pretas) fora do *cooldown* (`140 ms`), dispara exatamente uma nota e transita para `ACTIVE`.
   * **Bloqueio de deslize lateral e entrada pelo topo:** enquanto em `ACTIVE`, movimentos horizontais não disparam teclas adjacentes; o rearme só ocorre ao recuar para `y >= rearmY`. Dedos entrando pela borda superior (`y < top`) permanecem em `OUTSIDE` até passarem pela Zona de Descanso, evitando disparos acidentais ao baixar a mão do HUD.
3. **Feedback visual no Canvas (`src/renderer/canvasRenderer.ts`):** renderizar a linha de gatilho translúcida, sombreamento discreto da Zona de Descanso e o anel de estado armado quando `touchMode === 'overhead'`.

## Justificativa

* Remover completamente a dependência de profundidade monocular elimina a fonte principal de ruído em câmeras superiores sem sensores infravermelhos/estereoscópicos.
* A transição geométrica discreta com histerese é invariante ao arqueamento da mão, produz resposta idêntica entre mão esquerda e mão direita e sustenta acordes simultâneos com previsibilidade.

## Consequências

* **Positivas:** Zero notas fantasmas com as mãos paradas, simetria bimanual confiável em mesa, pipeline de visão mais enxuto (apenas landmarks 2D suavizados pelo `OneEuroFilter`) e curva de aprendizado intuitiva apoiada pelo guia visual no Canvas.
* **Negativas:** Diferente de um piano físico percutido na vertical, o usuário precisa posicionar as pontas dos dedos abaixo da linha visual de descanso antes de avançar para cada ataque ou repetição de nota.
