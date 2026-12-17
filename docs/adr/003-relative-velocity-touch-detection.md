# ADR-003: Detecção de Toque por Threshold de Velocidade Relativa e Modo Overhead (Sem Velocity Contínuo na v1.0)

* **Status:** Aceita (Estendida para modo *overhead*)
* **Data:** 2026-12-17

## Contexto

Webcams RGB comuns não possuem sensor de profundidade real; no uso frontal, a coordenada `z` estimada pelo MediaPipe apresenta ruído elevado para detectar "pressão" fina isoladamente. Além disso, testes práticos demonstraram que, devido ao acoplamento biomecânico dos tendões da mão, abaixar intencionalmente um dedo provoca leve descida involuntária dos dedos adjacentes. Usar variação contínua de volume (*MIDI velocity*) nesse cenário amplifica toques fantasmas e inconsistência sonora.

Já em posicionamentos com câmera de cima para baixo (*overhead*/mesa), o movimento de ataque do dedo quase não gera deslocamento vertical (`vy`) na imagem 2D, acontecendo sobretudo ao longo do eixo de profundidade (`z`) e pelo encurtamento projetado da flexão do dedo (`tip` aproximando-se do `mcp`).

## Decisão

1. **Modo `frontal` (padrão):** adotar disparo baseado em **velocidade vertical descendente (`vy_rel = vy_tip - vy_wrist`) relativa ao pulso**, precedido por **suavização temporal** (`OneEuroFilter`) das pontas dos dedos (`4, 8, 12, 16, 20`) e do pulso (`0`).
2. **Modo `overhead` (câmera de cima):** combinar suavização temporal da **taxa de encurtamento/flexão 2D normalizada** (`dist(tip, mcp) / handScale`, onde `handScale = dist(0, 9)`, com peso `1.0`) com a **velocidade relativa no eixo Z** (`z_tip - z_wrist` aumentando ao se aproximar da mesa, com peso `0.45`), resetando o detector automaticamente ao alternar modos.
3. Exigir que o sinal de disparo ultrapasse um **threshold calibrável** (`touchSensitivity` no HUD) para filtrar movimentos involuntários lentos e deslocamentos globais da mão.
4. Aplicar máquina de estados por dedo (`IDLE -> PRESSED -> COOLDOWN` de `160 ms`) e **prioridade de colisão para teclas pretas** sobre brancas.
5. Manter o volume das notas uniforme (sem mapeamento contínuo de *velocity*) na v1.0, movendo *velocity* dinâmico para o backlog pós-v1.0.

## Justificativa

* No modo frontal, subtrair a velocidade vertical do pulso (landmark `0`) distingue dobrar/abaixar um dedo de apenas abaixar o braço inteiro.
* No modo *overhead*, combinar flexão projetada 2D (sinal limpo e estável em imagem RGB) com componente moderado de `vz_rel` contém o ruído monocular do eixo Z mantendo a resposta perceptível quando o dedo abaixa em direção à mesa.
* Um *threshold* claro elimina rajadas de notas acidentais causadas por dedos vizinhos se movendo lentamente.

## Consequências

* **Positivas:** Execução previsível em câmeras frontais e *overhead*, baixa taxa de falsos positivos e algoritmo determinístico fácil de calibrar e testar.
* **Negativas:** Menor expressividade dinâmica inicial até que algoritmos mais avançados de compensação interdigital sejam investigados no futuro.
