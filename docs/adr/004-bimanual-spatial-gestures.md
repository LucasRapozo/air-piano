# ADR-004: Vocabulário de Gestos Espaciais Bimanuais (Praying e Pinça Dupla)

* **Status:** Aceita
* **Data:** 2026-12-17

## Contexto

No protótipo inicial, o reposicionamento do piano usava o gesto de punho fechado com uma única mão. Em testes reais, a postura natural dos dedos semicurvados ao tocar piano acionou o punho fechado acidentalmente, puxando o teclado de lugar durante a execução. Além disso, o usuário precisa de uma forma intuitiva de redimensionar o teclado no ar e adaptar o instrumento para câmeras frontais ou traseiras.

## Decisão

Substituir gestos unimanuais ambíguos por **gestos bimanuais intencionais** com temporizador visual de confirmação:

1. **Ancorar / Centralizar Piano — Gesto "Praying" (🙏):** Detectar quando as duas mãos estão próximas e verticais (distância reduzida entre os dois pulsos e entre as pontas dos dedos médios, com margem de tolerância para evitar perda de rastreamento por oclusão total das palmas). Ao manter por ~0,6s, exibir um anel de progresso e centralizar o piano no ponto médio entre as mãos.
2. **Redimensionar Piano — Pinça Dupla:** Quando ambas as mãos executam pinça simultânea (polegar `4` próximo ao indicador `8`), mapear a distância horizontal entre as pinças à largura da *bounding box* do piano (com limites mínimo e máximo) e o ponto médio ao centro.
3. **Configuração Padrão e Orientação:** Iniciar com **2 oitavas (25 teclas, C3–C5: 15 brancas e 10 pretas)** em opacidade semitransparente (40–60% em repouso, ~95% ao tocar), com controles de `Oitava -/+`, espelhamento de câmera e inversão graves/agudos.
4. **Sustain:** Adiado para o backlog pós-v1.0 por não haver gesto ergonômico livre de conflitos no ar neste momento.

## Justificativa

* Exigir simetria entre as duas mãos torna praticamente impossível disparar o reposicionamento por engano enquanto se toca.
* A margem de tolerância no gesto *Praying* previne o problema clássico de visão computacional em que uma mão colada na outra oculta os landmarks da mão traseira.
* Duas oitavas equilibram área clicável confortável em câmeras 720p/1080p com alcance musical útil.

## Consequências

* **Positivas:** Controle espacial preciso, sem deslocamentos acidentais e com alto apelo visual.
* **Negativas:** Gestos de reposicionamento e redimensionamento exigem que ambas as mãos estejam visíveis no quadro simultaneamente.
