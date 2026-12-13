# Relatório da Etapa 1 — Side Extraction

> **Data:** 2026-12-07
> **Status:** Etapa 1 concluída, com correções pós-playtest R1–R7 aplicadas e validadas. Estado final: personagem de **114 px**, **67 testes** e grapple com alcance de **1024 px** e raycast direcional.
> **Fontes:** `docs/gdd-preliminar.md`, `docs/especificacao-tecnica.md`, `docs/plano_implementacao_etapa_1.md`.

Este relatório resume o que foi entregue na Etapa 1, o que mudou na rodada de correções pós-playtest, as evidências de validação e os próximos blocos de trabalho segundo a documentação original. Ele não substitui o GDD nem a especificação técnica; ambos permanecem protegidos e inalterados.

---

## 1. O que foi implementado

### Fundação e arquitetura

- Scaffolding Vite 7 + TypeScript strict + Phaser 3.90 + React 19 + Tailwind CSS 4 + Vitest 3.
- Separação `src/game/` (Phaser), `src/ui/` (React) e `src/shared/` (contratos puros).
- Event Bus tipado com retenção de estado (`GameBus`), sem `any` na API pública. React não importa cenas/entidades/sistemas do Phaser; Phaser não importa React.
- Catálogo de assets validado em runtime, loader com URLs relativas ao `BASE_URL` e fallback geométrico obrigatório. `available: false` não gera requisição de PNG.
- Rotas `/` (sala de teste) e `/?lab=1` (Asset Lab) resolvidas sem router.

### Personagem, movimento e combate visual

- Rig modular real com 7 partes + SMG: `head`, `torso`, `backpack`, `arm_upper`, `arm_lower`, `leg_upper`, `leg_lower` e `weapon_smg`, montado exclusivamente por `pivot`/`sockets` do catálogo.
- Locomoção procedural (idle, corrida, pulo, queda, agachamento), coyote time, jump buffer, corte de pulo, colisão Arcade e drop-through fora de escopo.
- Mira 360° com braço/arma acompanhando o cursor e espelhamento automático aos ±90°; o corpo continua enfrentando o movimento e a mochila permanece atrás.
- Faixas de peso simuladas por `weightRatio` (0–1,2), afetando velocidade, pulo, inclinação e disponibilidade do grapple.
- Grappling hook com raycast direcional da mão na direção do cursor (primeiro sólido em até 1024 px), corda com restrição rígida, balanço, corda visual saindo do socket `hand` e controle toggle (pressionar ancora; segundo clique ou `Espaço` solta).
- Sala de teste assimétrica de 3840×2160 com plataformas, vão, poço, túnel baixo, caixote-degrau e recuperação de queda.
- Asset Lab com rig real, preview de asset, marcadores de pivot/sockets, grade de 12 cards, sliders de mira/peso e toggle de marcadores.
- HUD de debug em React alimentado apenas por snapshot de 10 Hz do Event Bus.
- Testes unitários dos módulos puros: Event Bus, validação de catálogo, matemática do rig, rotas, faixas de peso e matemática do grapple.
- Deploy de `dist/` para GitHub Pages pelo workflow em `.github/workflows/deploy-pages.yml`.

### Correções pós-playtest

- **R1 — silhueta e leitura:** mochila visível atrás do torso, pés em `y=0` e lift de contraste no test room/lab, sem sistema de iluminação. As proporções do R1 foram substituídas pela escala uniforme final do R6.
- **R2 — grapple:** alcance inicial de 1280 px (reduzido para 1024 px no R7), corda mínima de 160 px, cooldown de 150 ms, swing por `A/D` (`swingAcceleration 780`), corda controlada pela roda (`wheelReelFactor 0,55`) e remoção do auto-reel. O pulo ancorado original, que mantinha a corda presa, foi substituído pelo controle toggle do R4.
- **R3 — QA e robustez:** `canReach` trocou as 4 amostras fixas por varredura contínua do collider contra os sólidos (`pathClearsSolids`), eliminando o risco de um delta grande de roda atravessar uma viga fina de 16 px. Quatro testes novos cobrem esse caso (61 testes naquele momento; hoje são 67).
- **R4 — grapple toggle:** pressionar RMB/E ancora; soltar o botão/tecla não solta a corda. Um segundo clique solta sem reancorar (cooldown de 150 ms), `Espaço` solta e aplica o pulo, e `A/D`/roda funcionam com o botão solto. O HUD trocou `JUMP ANCHOR` por `JUMP` com `DETACH` quando preso e passou a mostrar `ALCANCE` (1280 px na época; 1024 px no estado final), com os controles `RMB/E grapple / soltar`, `ESPAÇO pular / soltar corda`, `A/D correr / balanço` e `SCROLL corda`.
- **R5 — QA do toggle:** roteiro de toggle, roda, pulo, alcance, lab, console e PNG reexecutado em Chromium headless/CDP via `npm run preview`; todos os checks passaram, sem mudança de código.
- **R6 — escala uniforme do operador:** rig e catálogo reescalados juntos para **114 px** (10,6% de 1080), com cabeça de 26 px, tronco de 38 px e pernas de 50 px (quadril aos pés). `grid.characterHeight = 114`, `HIP_Y = -50`, `LEG_STANCE_X = 6`, proporção de ~4,38 cabeças. O collider passou a **22×112** (77 agachado) e a pose de agachamento usa escala `0.68`. As 12 entradas continuam `available:false`.
- **R7 — raycast direcional e alcance 1024:** `tryAttach` passou a usar `raycastInDirection` a partir do socket `hand`; a direção da mira é normalizada e o raio se estende por **1024 px**, ancorando no **primeiro sólido** mesmo quando o cursor está no vazio. O alcance deixou de depender da distância do cursor. O HUD mostra `ALCANCE 1024 px`; toggle, segundo clique, `Espaço` + pulo, `A/D` e roda foram preservados.

---

## 2. Validação

| Item | Resultado |
|---|---|
| `npm run typecheck` | Passa sem erros. |
| `npm run test:run` | **67 testes / 6 arquivos** passando. |
| `npm run build` | Passa. `dist/assets/index-CFhnxCta.js` com 1.468,60 kB (411,34 kB gzip); aviso de chunk > 500 kB. |
| Rota `/` em Chromium headless/CDP | Canvas 1920×1080, sala, player, HUD, controles toggle e catálogo `12/12 FALLBACK`. |
| Rota `/?lab=1` em Chromium headless/CDP | 12 cards, 12 fallbacks, 2 sliders, toggle de marcadores, reset e preview funcional. |
| Console | 0 erros, 0 exceções e 0 entradas de log de erro nas duas rotas. |
| Requisições PNG | 0. `public/assets/` contém apenas `asset_catalog.json`. |
| Favicon | Sem 404; ícone SVG inline em `data:` no `index.html`. |
| Lab | Todos os 12 cards selecionáveis; sliders 135° e 1,10·CRÍTICO refletidos na UI; reset restaura 0°/0.50/marcadores ON. |
| HUD do grapple | `JUMP` mostra `DETACH` enquanto preso e `—` após soltar; linha `ALCANCE` mostra `1024 px`; controles `RMB/E grapple / soltar`, `ESPAÇO pular / soltar corda`, `A/D correr / balanço` e `SCROLL corda`; sem `JUMP ANCHOR`/`1x ancorado`. |
| Grapple direcional (R7) | Clique no vazio ancora no **primeiro sólido** na direção da mira; alvo a ~900 px ancora; alvo além de 1024 px permanece `IDLE`. O cursor não precisa estar sobre o sólido. |
| Grapple toggle (R7) | Soltar o botão/tecla mantém `ATTACHED` e `JUMP DETACH`; segundo clique faz `ATTACHED → COOLDOWN → IDLE` sem reancorar; `Espaço` solta e aplica o pulo; `A/D` e a roda continuam ativos com o botão solto; reset volta a `(480, 1680)` com a corda solta. |
| QA R7 no preview | **22 checks** em Chromium headless/CDP via `npm run preview`; 0 erros de console e 0 requisições PNG. |

### Evidências

- Capturas e scripts de inspeção usados nas validações ficaram em `/tmp/opencode/` (fora do repositório), incluindo `r4-toggle.cjs`, as capturas `r4-toggle-*.png` e os logs `r5-toggle.log`/`r7-qa.log`.
- O QA final R7 (22 checks) reexecutou o roteiro em Chromium headless/CDP via `npm run preview`: clique no vazio, alvo a ~900 px, alvo >1024 px, toggle, segundo clique, pulo, roda, lab, console e PNG passaram.
- A varredura contínua é coberta por `tests/grappleMath.test.ts` com parede de 16 px, viga horizontal fina e saída de sobreposição. O raycast direcional tem casos próprios para cursor antes/depois do sólido, alvo além de 1024 px e escolha do primeiro contato.
- Nenhum PNG, script de imagem ou alteração em `art-raw/`/`scripts/assets/` foi criado nesta rodada.

---

## 3. Links

- Repositório: https://github.com/Rigato/side-extraction
- Jogo (GitHub Pages): https://rigato.github.io/side-extraction/
- Asset Lab: https://rigato.github.io/side-extraction/?lab=1

> O deploy é feito pelo workflow a cada push em `main`. O orquestrador fará o commit e o deploy desta rodada.

---

## 4. Próximas etapas segundo a documentação original

A documentação original **não define uma “Etapa 2” numerada**. Ela descreve o escopo do v1 *vertical slice* e a visão futura. Portanto, os próximos blocos são uma leitura do GDD e da especificação, não uma numeração oficial.

### GDD

- **§3 — Core loop:** fechar o ciclo *stash → raid → ação → extração/morte*, incluindo a tela de preparação, 1 setor com 2 extrações, coleta de loot, peso da mochila e relógio da raid.
- **§4 — Mecânicas principais:** peso/inventário em grade e faixas de mobilidade; 3 armas + 1 explosivo + 4 mods com recuo e dispersão; geração procedural de salas; facções que patrulham, reagem a ruído e lutam entre si; elementos reativos (óleo/fogo, paredes frágeis).
- **§6 — Roadmap:** 1 bioma, 3 armas + 1 explosivo + 4 mods, 2 facções, stash/loadout e progressão de loot/equipamentos.

### Especificação técnica

- **§3 — Combate e animação:** tiro, recuo visual, dispersão, munição, sockets de mods (`muzzle`, `optic`, `underbarrel`, `magazine`) e ciclo de locomoção com penalidade de peso.
- **§4 — Iluminação, FoW e cenário reativo:** escuridão ambiente, line of sight por raycast, lanterna, emissivos, fogo/óleo e fumaça.
- **§5 — Geração procedural:** grafo de salas irregulares, verticalidade calibrada para grapple, 2 extrações distantes e sala trancada com loot superior.
- **§7 — Event Bus:** ampliar os contratos para HP, estamina, munição, peso, container, proximidade de extração e fim de run, mantendo o desacoplamento Phaser/React.

### Blocos naturais sugeridos

1. Antigravity entregar o primeiro lote de PNGs e atualizar `public/assets/asset_catalog.json` com `available: true`.
2. Iluminação/FoW/lanterna (primeiro bloco visual do vertical slice).
3. Inventário/peso real e stash/loadout.
4. Armas, tiro, recuo, dispersão e mods.
5. Inimigos, facções, loot e containers.
6. Geração procedural e extração.
7. Progressão e morte/perda de loot.

**Primeiro passo imediato:** o Antigravity entregar o primeiro PNG real e atualizar `public/assets/asset_catalog.json` (dimensões, `pivot`, `sockets` e `available: true`). O código já consome o catálogo e cai em fallback sem ele; esse caminho ainda não foi testado com um PNG real.

---

## 5. Limitações e riscos remanescentes

- **Chunk único > 500 kB:** o bundle de produção tem ~1,47 MB (411 kB gzip), dominado pelo Phaser. Não é um erro, mas é o principal candidato a code splitting/manual chunks quando o escopo crescer.
- **npm 12 + esbuild:** `npm ci` avisa que o postinstall do `esbuild@0.28.2` foi bloqueado pelo `allowScripts` do npm 12. O build funcionou neste ambiente porque o binário já está presente; em uma instalação limpa, pode ser necessário aprovar o script (`npm install-scripts approve esbuild`) ou usar uma versão de npm que permita o postinstall.
- **FPS de headless:** a telemetria em Chromium headless ficou em ~33 FPS, valor de ambiente sem GPU e não representativo do alvo de 60 FPS em desktop.
- **Arte 100% fallback:** a silhueta, o rig e a sala são geométricos. As proporções e sockets estão corretos, mas a leitura final de elmo, tecido, mochila e armas depende dos PNGs do Antigravity.
- **Contraste de teste:** o lift de contraste do R1 serve para inspeção; iluminação, FoW e lanterna seguem fora da Etapa 1 e não foram implementados.
- **`ALCANCE 1024` é label estático de HUD:** o texto é apenas informativo e não lê o valor em runtime; o limite real de engate é `GRAPPLE.maxRange = 1024` px em `grappleMath.ts`.
- **Collider 22 px vs silhueta visual:** o corpo Arcade é mais estreito que o personagem desenhado. Isso é intencional para o feel do protótipo, mas pode gerar leitura estranha em bordas e deve ser reavaliado no playtest.
- **Peso fixo na sala de teste:** `weightRatio = 0,5` é constante; as faixas são exercitadas no lab, mas não há inventário real alterando o peso durante a raid.
- **Escopo:** não há tiro, recuo, inimigos, loot, inventário/peso real, stash, extração, geração procedural, áudio ou iluminação nesta etapa.
