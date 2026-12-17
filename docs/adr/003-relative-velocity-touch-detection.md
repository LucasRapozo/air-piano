# ADR-003: Detecção de Toque por Threshold de Velocidade Relativa e Modo Overhead (Sem Velocity Contínuo na v1.0)

* **Status:** Aceita (Complementada pela [ADR-007](007-2d-overhead-trigger-line.md) no modo `overhead`)
* **Data:** 2026-12-17

> **Referência cruzada:** Os achados empíricos em câmera superior 90° (ruído de profundidade monocular em `z` e plano 3D via `worldLandmarks`) e a especificação detalhada da **Linha de Gatilho 2D com Histerese** no modo `overhead` estão documentados na [ADR-007](007-2d-overhead-trigger-line.md). Esta ADR permanece vigente para o modo `frontal` (`vy_rel` relativo ao pulso) e para a decisão de não adotar *velocity* contínuo na v1.0.

## Contexto

Webcams RGB comuns não possuem sensor de profundidade real; no uso frontal, a coordenada `z` estimada pelo MediaPipe apresenta ruído elevado para detectar "pressão" fina isoladamente. Além disso, testes práticos demonstraram que, devido ao acoplamento biomecânico dos tendões da mão, abaixar intencionalmente um dedo provoca leve descida involuntária dos dedos adjacentes. Usar variação contínua de volume (*MIDI velocity*) nesse cenário amplifica toques fantasmas e inconsistência sonora.

Já em posicionamentos com câmera de cima para baixo (*overhead*/mesa), a mão repousa apoiada sobre a superfície e os movimentos verticais de profundidade em webcam RGB apresentam ruído significativo ou dependência do ângulo de pulso. Por outro lado, o deslocamento 2D no plano horizontal da mesa — posicionar os dedos abaixo de uma linha de descanso e avançar para frente sobre a tecla — é determinístico, simétrico entre mão esquerda e mão direita e imune a vibrações de mão parada.

## Decisão

1. **Modo `frontal` (padrão):** adotar disparo baseado em **velocidade vertical descendente (`vy_rel = vy_tip - vy_wrist`) relativa ao pulso**, precedido por **suavização temporal** (`OneEuroFilter`) das pontas dos dedos (`4, 8, 12, 16, 20`) e do pulso (`0`).
2. **Modo `overhead` (câmera de cima / mesa):** adotar mecânica determinística 100% 2D por **Linha de Gatilho com Histerese (`OUTSIDE -> RESTING -> ACTIVE`)** sobre as coordenadas suavizadas `(x, y)`:
   * **Geometria compartilhada:** `triggerY = top + height * 0.60` (alinhada logo acima da borda inferior das teclas pretas em `0.62`, permitindo atingir teclas pretas diretamente sem esbarrar na branca) e `rearmY = triggerY + height * hysteresisRatio`, onde `hysteresisRatio` escala com `touchSensitivity` entre `0.03` e `0.07`.
   * **Zona de Descanso (`RESTING`):** dedos com `y >= rearmY` até `bottom + height * 0.60` e alinhados horizontalmente à largura do teclado ficam armados (`armed: true`), exibindo anel discreto ao redor da ponta.
   * **Disparo (`RESTING -> ACTIVE`):** cruzar a linha para cima (`y <= triggerY`) sobre uma tecla válida (`hitTestKey`) após o *cooldown* (`140 ms`) dispara exatamente uma nota e transita para `ACTIVE`.
   * **Histerese, deslize lateral e proteção pelo topo:** dedos em `ACTIVE` nunca disparam notas vizinhas ao deslizar lateralmente nem oscilam na faixa `(triggerY, rearmY)`; só rearmam ao recuar para `y >= rearmY`. Dedos entrando pela borda superior (`y < top`) permanecem em `OUTSIDE` até passar pela Zona de Descanso.
3. Exigir limiares calibráveis (`touchSensitivity` no HUD) tanto no threshold frontal quanto na faixa de histerese *overhead*.
4. Aplicar máquina de estados por dedo com *cooldown* (`160 ms` frontal / `140 ms` *overhead*) e **prioridade de colisão para teclas pretas** sobre brancas, resetando o detector automaticamente ao alternar modos.
5. Manter o volume das notas uniforme (sem mapeamento contínuo de *velocity*) na v1.0, movendo *velocity* dinâmico para o backlog pós-v1.0.

## Justificativa

* No modo frontal, subtrair a velocidade vertical do pulso (landmark `0`) distingue dobrar/abaixar um dedo de apenas abaixar o braço inteiro.
* No modo *overhead*, usar cruzamento geométrico 2D com histerese e proteção pelo topo elimina completamente notas fantasmas com as mãos paradas, independe do formato ou altura relativa das mãos esquerda e direita e preserva precisão nas teclas pretas.
* Um *threshold* claro com histerese evita rajadas acidentais e oscilações na borda da tecla.

## Consequências

* **Positivas:** Execução previsível e determinística em câmeras frontais e *overhead*, zero notas fantasmas com a mão em repouso e pipeline de visão enxuto (apenas coordenadas 2D).
* **Negativas:** No modo *overhead*, o usuário precisa alinhar as pontas dos dedos à área visual da linha de descanso abaixo das teclas antes de avançar para tocar.
