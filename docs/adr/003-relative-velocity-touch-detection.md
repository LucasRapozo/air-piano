# ADR-003: Detecção de Toque por Threshold de Velocidade Relativa (Sem Velocity Contínuo na v1.0)

* **Status:** Aceita
* **Data:** 2026-12-17

## Contexto

Webcams RGB comuns não possuem sensor de profundidade real; a coordenada `z` estimada pelo MediaPipe apresenta ruído significativo para detectar "pressão" fina. Além disso, testes práticos demonstraram que, devido ao acoplamento biomecânico dos tendões da mão, abaixar intencionalmente um dedo provoca leve descida involuntária dos dedos adjacentes. Usar variação contínua de volume (*MIDI velocity*) nesse cenário amplifica toques fantasmas e inconsistência sonora.

## Decisão

1. Adotar um algoritmo de disparo baseado em **velocidade vertical descendente (`vy`) relativa ao pulso**, precedido por **suavização temporal** das pontas dos dedos.
2. Exigir que `vy` ultrapasse um **threshold calibrável** (exposto como controle de sensibilidade no HUD) para filtrar movimentos involuntários lentos e deslocamentos globais da mão.
3. Aplicar máquina de estados por dedo (`IDLE -> PRESSED -> COOLDOWN`) com tempo mínimo de *cooldown* e **prioridade de colisão para teclas pretas** sobre brancas.
4. Manter o volume das notas uniforme (sem mapeamento contínuo de *velocity*) na v1.0, movendo *velocity* dinâmico para o backlog pós-v1.0.

## Justificativa

* Subtrair a velocidade vertical do pulso (landmark `0`) da velocidade da ponta do dedo (`4, 8, 12, 16, 20`) distingue o movimento deliberado de dobrar/abaixar um dedo do ato de apenas abaixar o braço.
* Um *threshold* claro elimina rajadas de notas acidentais causadas por dedos vizinhos se movendo lentamente.

## Consequências

* **Positivas:** Execução previsível, baixa taxa de falsos positivos e algoritmo determinístico fácil de calibrar e testar.
* **Negativas:** Menor expressividade dinâmica inicial até que algoritmos mais avançados de compensação interdigital sejam investigados no futuro.
