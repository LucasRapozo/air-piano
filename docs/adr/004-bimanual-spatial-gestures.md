# ADR-004: Vocabulário de Gestos Espaciais (Palma Aberta e Pinça Dupla)

* **Status:** Aceita (Revisada após testes em webcam)
* **Data:** 2026-12-17

## Contexto

No protótipo inicial, o reposicionamento do piano usava o gesto de punho fechado com uma única mão, substituído posteriormente por um gesto bimanual ("Praying") para evitar disparos durante a execução musical. Em testes reais em webcam, o gesto de unir as palmas ainda sofria perda de rastreamento quando uma mão ocluía a outra em ângulos comuns de câmera. Além disso, o mapeamento linear 1:1 da Pinça Dupla impedia esticar o teclado até próximo das bordas porque o `HandLandmarker` perde estabilidade quando as palmas ultrapassam os últimos ~15% das extremidades laterais do quadro.

## Decisão

Adotar dois gestos complementares com limiares geométricos rigorosos e compensação de borda:

1. **Ancorar / Centralizar Piano — Palma Aberta (✋):**
   * Funciona com **1 mão** (ou seleciona a mão com palma aberta quando duas mãos estão visíveis), eliminando a oclusão entre palmas.
   * Exige os quatro dedos esticados verticalmente (`tip.y < pip.y < mcp.y < wrist.y` e distância `dist(tip, wrist) > 1.15 * dist(pip, wrist)`), polegar afastado e **estabilidade posicional** do centro da palma (`landmark 9`) sem deslocamentos rápidos ou deriva contínua.
   * Requer permanência (*hold*) de **`750 ms`** (exibindo anel de progresso no Canvas) e aplica *cooldown* pós-confirmação de **`700 ms`**, centralizando a `PianoBox` no centro da palma dentro dos limites da tela e bloqueando o disparo de notas durante o gesto.

2. **Redimensionar e Mover Piano — Pinça Dupla com Ganho de Escala:**
   * Quando ambas as mãos executam pinça simultânea (`dist(4, 8) < 0.38 * handScale`) após *debounce* de `100 ms`, aplica **exclusão mútua** ignorando a Palma Aberta enquanto ativa.
   * Mapeia a distância horizontal útil das pinças (`~0.18` a `0.68`) com ganho de escala para a largura da `PianoBox` (`0.35` a `0.96`), respeitando margem lateral mínima de `0.02` (`cx` limitado para manter teclas visíveis e clicáveis), altura proporcional (`0.18` a `0.42`) e suavização EMA leve no arraste.
   * Isso permite expandir o teclado de ponta a ponta mantendo ambas as palmas dentro da zona segura de rastreamento da câmera.

3. **Configuração Padrão e Orientação:**
   * Iniciar com **2 oitavas (25 teclas, C3–C5: 15 brancas e 10 pretas)** em opacidade semitransparente (40–60% em repouso, ~95% ao tocar), com controles de `Oitava -/+`, espelhamento horizontal (`mirrorCamera`), inversão vertical da câmera (`flipCameraVertical`) para posicionamento *overhead*/mesa (mantendo piano, rótulos e HUD sempre em pé) e inversão graves/agudos (`invertKeys`).

4. **Sustain:** Adiado para o backlog pós-v1.0 por não haver gesto ergonômico livre de conflitos no ar neste momento.

## Justificativa

* Exigir extensão simultânea dos quatro dedos + polegar aberto + permanência parada por `750 ms` torna praticamente nulo o disparo acidental ao tocar notas (postura com dedos curvados e móveis), sem depender da visibilidade simultânea de duas mãos sem oclusão.
* Aplicar ganho de escala na Pinça Dupla resolve a limitação física do enquadramento da câmera perto das extremidades horizontais.

## Consequências

* **Positivas:** Ancoragem confiável com uma única mão sem perda por oclusão; redimensionamento confortável até as bordas da tela sem perder o tracking das pinças.
* **Negativas:** O redimensionamento por Pinça Dupla continua exigindo que ambas as mãos estejam visíveis dentro da área útil do quadro.
