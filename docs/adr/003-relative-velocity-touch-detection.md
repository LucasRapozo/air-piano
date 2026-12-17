# ADR-003: Detecção de Toque por Threshold de Velocidade Relativa e Modo Overhead (Sem Velocity Contínuo na v1.0)

* **Status:** Aceita (Estendida para modo *overhead*)
* **Data:** 2026-12-17

## Contexto

Webcams RGB comuns não possuem sensor de profundidade real; no uso frontal, a coordenada `z` estimada pelo MediaPipe apresenta ruído elevado para detectar "pressão" fina isoladamente. Além disso, testes práticos demonstraram que, devido ao acoplamento biomecânico dos tendões da mão, abaixar intencionalmente um dedo provoca leve descida involuntária dos dedos adjacentes. Usar variação contínua de volume (*MIDI velocity*) nesse cenário amplifica toques fantasmas e inconsistência sonora.

Já em posicionamentos com câmera de cima para baixo (*overhead*/mesa), a mão costuma repousar apoiada na superfície, de modo que o deslocamento vertical 2D (`vy`) na imagem é mínimo e o toque intencional acontece como um gesto explícito de **levantar o dedo da mesa e bater de volta**. O `HandLandmarker` fornece `worldLandmarks` em coordenadas métricas 3D, permitindo medir a altura perpendicular real da ponta do dedo em relação ao plano da própria palma.

## Decisão

1. **Modo `frontal` (padrão):** adotar disparo baseado em **velocidade vertical descendente (`vy_rel = vy_tip - vy_wrist`) relativa ao pulso**, precedido por **suavização temporal** (`OneEuroFilter`) das pontas dos dedos (`4, 8, 12, 16, 20`) e do pulso (`0`).
2. **Modo `overhead` (câmera de cima / mesa):** adotar detecção em **duas fases baseada no plano 3D da palma (`worldLandmarks`)**:
   * A partir de `W = worldLandmarks[0]`, `I = worldLandmarks[5]` e `P = worldLandmarks[17]`, calcula-se a normal unitária `n = normalize((I - W) × (P - W))`, orientada de forma simétrica em direção à câmera (`if (n.z > 0) n = -n`) para igual comportamento entre mão esquerda e direita.
   * Calcula-se a altura perpendicular `h = dot(tip - W, n)` em metros com suavização `OneEuroFilter` e linha de base adaptativa lenta (`baselineH`) enquanto o dedo está apoiado (`RESTING`).
   * **Máquina de estados (`RESTING -> LIFTED -> COOLDOWN`):**
     * **`RESTING -> LIFTED`:** quando `h - baselineH` ultrapassa o limiar de elevação (`~1.0–2.5 cm`, escalado por `touchSensitivity`), o dedo é marcado como armado (`armed: true`, exibindo anel sutil ao redor da ponta no Canvas).
     * **`LIFTED -> COOLDOWN`:** ao retornar rapidamente em direção à mesa dentro da janela (`1500 ms`, com `dh/dt < -tapVelThreshold` e retorno significativo rumo a `baselineH`) sobre uma tecla válida (`hitTestKey`), dispara a nota no impacto e entra em `COOLDOWN` (`160 ms`).
   * **Fallback:** se `worldLandmarks` não estiver presente, utiliza `-(z_tip - z_wrist)` como aproximação da altura relativa.
3. Exigir que o sinal de disparo ultrapasse o **threshold calibrável** (`touchSensitivity` no HUD) para filtrar movimentos involuntários lentos e oscilações em repouso.
4. Aplicar máquina de estados por dedo com *cooldown* (`160 ms`) e **prioridade de colisão para teclas pretas** sobre brancas, resetando o detector automaticamente ao alternar modos.
5. Manter o volume das notas uniforme (sem mapeamento contínuo de *velocity*) na v1.0, movendo *velocity* dinâmico para o backlog pós-v1.0.

## Justificativa

* No modo frontal, subtrair a velocidade vertical do pulso (landmark `0`) distingue dobrar/abaixar um dedo de apenas abaixar o braço inteiro.
* No modo *overhead*, projetar os `worldLandmarks` na normal do plano da palma elimina dependência da inclinação do pulso ou orientação lateral da mão, e exigir o ciclo completo **levantar (`LIFTED`) -> bater** impede toques acidentais com dedos repousando ou deslizando sobre a mesa.
* Um *threshold* claro elimina rajadas de notas acidentais causadas por dedos vizinhos se movendo lentamente.

## Consequências

* **Positivas:** Execução previsível em câmeras frontais e *overhead*, baixa taxa de falsos positivos e algoritmo determinístico fácil de calibrar e testar.
* **Negativas:** Menor expressividade dinâmica inicial até que algoritmos mais avançados de compensação interdigital sejam investigados no futuro.
