# Smoke do ciclo de run — ONDA 4G (v0.4)

Verificação automatizada do ciclo completo de run contra o **build de produção**
(`npm run build` + `vite preview`). Qualquer erro de console/pageerror, timeout ou
asserção falha encerra o processo com `exit code 1`.

## Como rodar

```bash
npm install                # instala o Playwright como devDependency
npx playwright install chromium   # necessário uma vez por máquina
npm run smoke:run
```

O script:

1. roda `npm run build` (saída visível);
2. sobe o `vite preview` na porta determinística **4179** (override: `SMOKE_PORT`);
3. abre o build com Chromium headless (1600×900);
4. executa o ciclo abaixo com timeout explícito por etapa;
5. imprime resumo pass/fail por etapa + contagem de erros de console;
6. fecha browser e preview mesmo em falha ou sinal (SIGINT/SIGTERM).

Para depuração do próprio smoke, `SMOKE_SKIP_BUILD=1 npm run smoke:run` reusa o
`dist/` atual. O comando canônico de gate **não** usa essa variável.

## Cobertura

| Etapa | Verificação |
| :-- | :-- |
| 0 | `/` (boot padrão WP4.1): dialog `Menu Principal`, título `SIDE EXTRACTION` e os 3 cards `SLOT 1..3` |
| a | `/?raid=1`: canvas Phaser visível, HUD `OPERATOR`, telemetria da raid, relógio avançando, stash travada |
| b | screenshots de QA: raid inicial, após `G` (granada ou toast de sem granada), após `S` (crouch/drop-through), resultado, abrigo com stash, nova raid; extras: menu, abandono e seed 42 |
| c | `SIMULAR MORTE` → resultado → `IR PARA A BASE` → HUD `STASH & LOADOUT` abre o Abrigo → `ENTRAR NA INCURSÃO` → nova raid ativa — sem `page.reload()` (marcador no `window` sobrevive) |
| d | `page.reload()` em raid → toast `INCURSÃO INTERROMPIDA — MOCHILA E CINTO PADRÃO RESTAURADOS` |
| e | `/?raid=1&seed=42` ×2 → telemetria mostra `SEED 0x0000002A` nas duas cargas |
| f | zero `console.error` / `pageerror` em todo o percurso |

> O `/` sem query abre o Menu Principal; as rotas de QA/depuração (`?raid=1`,
> `?test=1`, `?lab=1`, `?base=1`, `?arena=1`, `?seed=42`, `?biome=`) continuam
> indo direto à cena correspondente. O smoke usa `?raid=1` para o ciclo de run.

A telemetria atual não expõe bounds/hash do setor; o smoke compara a seed
exibida e registra contagem de inimigos/catálogo apenas como informação.

## Artefatos

`scripts/smoke/artifacts/*.png` (ignorado pelo git):

- `00-main-menu.png`
- `01-raid-initial.png`
- `02-after-g.png`
- `03-after-s.png`
- `04-result.png`
- `05-base-stash.png`
- `06-new-raid.png`
- `07-abandon-toast.png`
- `08-determinism-seed42.png`

---

## Apêndice — se o smoke falhar por ambiente, use o checklist manual

Caso o download do Chromium ou o `vite preview` estejam bloqueados, o checklist
manual do `docs/handoff v0.4.md` §5 continua sendo o procedimento oficial:

```bash
npm ci && npm run dev        # / (Menu Principal), /?raid=1, /?test=1, /?lab=1
npm run typecheck            # 0 erros
npm run test:run             # 968 testes / 48 arquivos (baseline do handoff)
npm run build                # passa; aviso de chunk conhecido
npm run preview              # serve as 3 rotas
```

**Checklist rápido (raid):** `/` abre o Menu Principal (3 slots); `/?raid=1`
monta setor + HUD (seed/relógio); TAB sem stash,
faixa de equipamento, cinto 1×1; equipar colete → dano de inimigo ~25% menor;
caixa com drag bidirecional e swap; morte → "MOCHILA E CINTO EXTRAVIADOS",
equipamentos preservados; abrigo → stash destravada, EQUIPAMENTO BÁSICO,
ENTRAR NA INCURSÃO; `/?raid=1&seed=42` ×2 idêntico; reload mid-raid → toast + kit;
`/?test=1` stash livre + respawn; `/?lab=1` intacto; console 0 erros; 0 PNGs.
