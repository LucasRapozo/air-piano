# Guia de Contribuição — Air Piano

Obrigado pelo interesse em contribuir com o **Air Piano**! Este documento resume o fluxo de desenvolvimento, os limites arquiteturais e os padrões adotados no repositório.

## Configuração do Ambiente

1. Certifique-se de ter **Node.js 20+** e **npm** instalados.
2. Faça um fork e clone o repositório:

```bash
git clone https://github.com/LucasRapozo/air-piano.git
cd air-piano
npm install
```

3. Inicie o servidor de desenvolvimento com `npm run dev`.

## Regras Arquiteturais

Para manter o loop em tempo real estável a 60 FPS e o domínio fácil de testar, todas as contribuições devem respeitar as decisões descritas em [docs/architecture.md](docs/architecture.md) e [docs/adr/](docs/adr/):

- **Isolamento do Core (`src/core/`):** nenhum módulo dentro de `src/core/` pode importar `react`, `react-dom` ou componentes de `src/ui/`. Essa regra é validada automaticamente pelo ESLint (`no-restricted-imports`).
- **Zero re-renders a 60 FPS:** o loop de visão e Canvas (`src/renderer/`) deve ler configurações de forma síncrona via `usePianoStore.getState()`. Só dispare ações na store Zustand em eventos discretos (mudança de acorde, nova ancoragem, início/fim de gravação, alterações no menu).
- **Processamento 100% client-side:** visão computacional, síntese de áudio, saída MIDI e gravação rodam localmente no navegador, sem dependências de backend ou telemetria externa.
- **Testabilidade:** toda matemática de gestos, filtragem temporal, layout do teclado, *hit-test* e teoria musical deve ser coberta por testes determinísticos em `tests/` com Vitest.

## Padrão de Commits e Pull Requests

- Utilize **Conventional Commits** em inglês (`feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `style`, `perf`), com escopo opcional quando útil — por exemplo: `feat(gestures): add relative vertical velocity touch detector`.
- Mantenha os commits pequenos e atômicos por unidade lógica.
- Antes de abrir um Pull Request, garanta que todas as verificações passem sem erros:

```bash
npm run format:check
npm run lint
npm run test:run
npm run build
```
