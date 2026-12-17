# ADR-004: Vocabulário de Gestos Espaciais (Pinça Dupla em Sinal OK)

* **Status:** Aceita (Simplificada após testes em webcam)
* **Data:** 2026-12-17

## Contexto

No protótipo inicial, o reposicionamento do piano usava um gesto dedicado para ancoragem (primeiro punho fechado, depois *Praying* bimanual — descartado por oclusão mútua entre as palmas — e em seguida Palma Aberta — descartada após testes reais mostrarem disparos involuntários durante repouso ou pausas na mesa), além da Pinça Dupla para redimensionar e mover. A própria Pinça Dupla já desloca o centro e ajusta a largura simultaneamente, tornando redundante um segundo gesto exclusivo. Também foi observado que pinças simples sem verificar os demais dedos disparavam acidentalmente ao ajeitar a postura das mãos ou repousá-las fechadas, e que o mapeamento linear 1:1 impedia esticar o teclado até perto das bordas laterais por perda de estabilidade nos últimos ~15% do quadro.

## Decisão

Simplificar o controle espacial para um único gesto bimanual inequívoco, mantendo o botão `Resetar Posição` no HUD como atalho de restauração:

1. **Mover e Redimensionar Piano — Pinça Dupla em Sinal "OK" (👌👌) com Ganho de Escala:**
   * Remoção do gesto dedicado de centralização isolada (Palma Aberta).
   * Exige **ambas as mãos** simultaneamente em formato **OK (👌)** após *debounce* de `100 ms`:
     * Polegar (`4`) e indicador (`8`) em pinça (`dist(4, 8) < 0.38 * handScale`).
     * Dedos médio (`12`), anelar (`16`) e mínimo (`20`) **claramente estendidos** com critério **independente de rotação** (compatível com câmera frontal e *overhead*): `dist(tip, wrist) > 1.15 * dist(pip, wrist)`, `dist(tip, mcp) > 1.35 * dist(pip, mcp)` e afastamento mínimo do ponto médio da pinça (`> 0.45 * handScale`).
   * Mapeia a distância horizontal útil das pinças (`~0.18` a `0.68`) com ganho de escala para a largura da `PianoBox` (`0.35` a `0.96`), centralizando `cx` e `cy` no ponto médio entre as pinças, aplicando margem lateral mínima de `0.02`, altura proporcional (`0.18` a `0.42`) e suavização EMA leve no arraste, bloqueando o disparo de notas (`suppressTouch: true`) enquanto ativa.

2. **Trava de Layout (`layoutLocked`):**
   * Disponibilizar botão flutuante externo (`Travar Layout` / `Layout Travado`, fora do menu recolhível) e atalho de teclado `L` que desabilitam o `SpatialGestureDetector` quando ativados, impedindo deslocamentos ou redimensionamentos acidentais durante performances e gravações sem bloquear o disparo das notas.

3. **Configuração Padrão e Orientação:**
   * Iniciar com **2 oitavas (25 teclas, C3–C5: 15 brancas e 10 pretas)** em opacidade semitransparente (40–60% em repouso, ~95% ao tocar), com controles de `Oitava -/+`, espelhamento horizontal (`mirrorCamera`), inversão vertical da câmera (`flipCameraVertical`) para posicionamento *overhead*/mesa (mantendo piano, rótulos e HUD sempre em pé), modo de visualização opcional do esqueleto anatômico (`showHandSkeleton`) e inversão graves/agudos (`invertKeys`).

4. **Sustain:** Adiado para o backlog pós-v1.0 por não haver gesto ergonômico livre de conflitos no ar neste momento.

## Justificativa

* Unificar movimentação e redimensionamento na Pinça Dupla elimina conflitos e ativações acidentais de gestos com uma única mão durante a execução musical.
* Exigir extensão dos 3 dedos livres com critérios invariantes à rotação da mão previne disparos falsos com a mão fechada ou em repouso e funciona tanto de frente quanto de cima.
* Aplicar ganho de escala na Pinça Dupla permite expandir o teclado ponta a ponta mantendo ambas as palmas dentro da zona segura de rastreamento da câmera.

## Consequências

* **Positivas:** Vocabulário de gestos espaciais mais enxuto, menor taxa de falsos positivos e uso consistente em câmera frontal e *overhead*.
* **Negativas:** O reposicionamento por gesto exige ambas as mãos visíveis no quadro; usuários que queiram apenas restaurar o centro padrão recorrem ao botão discreto no HUD.
