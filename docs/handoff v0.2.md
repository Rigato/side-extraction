# Handoff v0.2 — Side Extraction

> **Status:** v0.2 — estado atual após a Etapa 2 (Blocos 3–5) e as rodadas de polish de 2026-12-08. O v0.1 histórico está preservado em `docs/old/handoff v0.1.md`.
> **Data:** 2026-12-08.
> **Repositório:** https://github.com/Rigato/side-extraction — branch `main`.
> **Jogo (GitHub Pages):** https://rigato.github.io/side-extraction/
> **Asset Lab:** https://rigato.github.io/side-extraction/?lab=1
> **Stack:** TypeScript strict + Phaser 3.90 + React 19 + Tailwind CSS 4 + Vite 7 + Vitest 3 (Node 22).
> **Público:** uma nova sessão de agente que vai continuar o projeto. Este documento é operacional; o GDD e a especificação técnica continuam sendo as fontes da verdade.

Este handoff descreve **o que existe**, **o que não existe** e **o que não pode ser quebrado**. Não trate propostas de próximos blocos como sistemas já implementados.

---

## 1. Leia primeiro

Nesta ordem, antes de alterar qualquer arquivo:

1. `./agents.md` — regras operacionais, fronteira de arte, commits e deploy.
2. `./docs/gdd-preliminar.md` — fonte da verdade de design. **Protegido, somente leitura sem autorização explícita.** A §5 foi atualizada (com autorização) para o esquema de 3 cabeças.
3. `./docs/especificacao-tecnica.md` — fonte da verdade técnica. **Protegido, somente leitura.**
4. `./docs/handoff v0.2.md` — este documento (nome exato, com espaço).
5. `./docs/plano_implementacao_etapa_2.md` e `./docs/relatorio_etapa_2.md` — plano e resultado da Etapa 2, com as notas das rodadas de polish.
6. `./docs/old/handoff v0.1.md` e `./docs/old/brainstorm_finalizado_side_extraction.md` — histórico opcional.

> `agents.md` manda não renomear documentos canônicos. O handoff foi versionado a pedido explícito do usuário: v0.2 é o atual e v0.1 foi movido para `docs/old/`, sem apagar nada.

---

## 2. Stack, configuração e comandos

### 2.1 Stack

- Node 22 LTS + npm.
- Vite 7, TypeScript 5.9 strict, React 19, Tailwind CSS 4 (`@tailwindcss/vite`), Phaser 3.90, Vitest 3.
- Sem router, sem biblioteca de estado, sem framework de UI além de Tailwind, sem dependência de áudio ou física além do Phaser.

### 2.2 Configuração base

- `vite.config.ts`: `base: './'` (obrigatório para GitHub Pages/subpath), plugins React e Tailwind, `build.target: 'es2022'`.
- `tsconfig.app.json`: `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `moduleResolution: "bundler"`, `jsx: "react-jsx"`, `include: ["src", "tests"]`.
- Phaser: 1920×1080, `Scale.FIT`, `CENTER_BOTH`, gravidade Arcade 2200, 60 FPS alvo, `backgroundColor '#080a09'`.
- Rotas sem router: `/` → sala de teste; `/?lab=1` → Asset Lab (`resolveMode` em `src/shared/routes.ts`).

### 2.3 Comandos

```bash
npm ci
npm run dev        # http://localhost:5173/ e /?lab=1
npm run typecheck
npm run test:run
npm run build
npm run preview    # http://localhost:4173/
```

**Baseline atual:** 474 testes / 24 arquivos; `typecheck` e `build` verdes. Bundle ~1,62 MB bruto / ~456 kB gzip, com o aviso conhecido de chunk > 500 kB.

---

## 3. O que existe

### 3.1 Fundação e arquitetura

- Separação `src/game/` (Phaser), `src/ui/` (React) e `src/shared/` (contratos puros, sem Phaser/React).
- Event Bus tipado com retenção de estado (`GameBus`): snapshot de jogo, catálogo, status do catálogo, estado de inventário, container e modo de UI.
- Deploy de `dist/` no GitHub Pages pelo workflow `.github/workflows/deploy-pages.yml` a cada push em `main`.
- Sem `any` na API pública.

### 3.2 Catálogo e assets

- `public/assets/asset_catalog.json` com **12 chaves placeholder**, todas `available:false`.
- `grid.tileSize = 48`, `grid.characterHeight = 80`.
- Dimensões atuais dos placeholders: cabeça 26×26, tronco 30×28, mochila 20×24, braço superior 12×8, braço inferior 10×8, pernas 10×14 cada, SMG 58×26, tiles 48×48.
- Validação de schema em runtime, loader com URLs relativas ao `BASE_URL` e fallback geométrico obrigatório.
- `available:false` **não** faz requisição de PNG; `available:true` tenta carregar e cai em fallback com registro em `failedKeys` se falhar.
- Nenhum PNG real existe ainda; o caminho `available:true` com PNG real continua não testado.

### 3.3 Personagem, rig e locomoção

- **Proporção atual (diretriz única para todo humanoide):** **80 px** de altura, **3,08 cabeças** (cabeça 26, tronco 28, pernas 26), pés em `y=0`.
- `HIP_Y = -26`, `LEG_STANCE_X = 4`, collider Arcade **20×78** (52 agachado), escala de agachamento 0,7, inclinação de tronco 26° no agachamento.
- Rig modular de 7 partes + SMG: `head`, `torso`, `backpack`, `arm_upper`, `arm_lower`, `leg_upper`, `leg_lower` e `weapon_smg`. Todas as dimensões, pivots e sockets vêm do catálogo.
- Mira 360° com flip do braço/arma aos ±90°, mochila atrás e troca de camada quando a arma aponta para trás.
- **IK de 2 ossos com cotovelo para baixo** (`solveElbowDown`): armas longas com a coronha apoiada no socket `stock` do torso e sobrepostas ao corpo; pistola com braço dobrado.
- Locomoção procedural (idle, corrida, pulo, queda, agachamento), coyote time 100 ms, jump buffer 120 ms, corte de pulo 0,55.
- Peso por faixas do `WeightSystem` (leve/nominal/pesado/sobrecarregado), agora alimentado pelo inventário real: 40 kg = ratio 1,0; 48 kg = 1,2; acima de 1,0 bloqueia o grapple.
- Drop-through de plataformas **não existe**: `S` agacha, mas não atravessa.

### 3.4 Grappling hook

- **Input:** RMB ou `E` ancora. Enquanto preso e mantido, recolhe a corda a **900 px/s**, com mínimo de **160 px**. Soltar para de recolher e mantém a corda presa. Pressionar de novo **continua recolhendo, nunca solta**. **Espaço desancora** e aplica o pulo. A roda ajusta o comprimento (0,55 px por unidade de `deltaY`).
- **Alcance:** **768 px** (`GRAPPLE.maxRange`).
- Raycast **direcional** a partir do socket `hand`: a direção mão→cursor é normalizada e o raio percorre o alcance, prendendo no **primeiro sólido**, mesmo com o cursor no vazio.
- **Pêndulo explícito quando a corda está taut:** a gravidade do corpo é desligada e `theta/omega` são integrados (`alpha = -(g/L)·sin θ + input·swing/L - 0,35·omega`, `maxOmega 8`, subpassos de até 1/120 s). Em folga, a gravidade Arcade normal age e o jogador cai até a corda ficar taut. Ao soltar, a velocidade tangencial é preservada.
- `A/D` bombeiam o balanço na tangente; agachar é bloqueado enquanto ancorado.
- Recolhimento valida `pathClearsSolids` antes de encurtar (não atravessa vigas).
- Corda visual desenhada com `Graphics` a partir do socket `hand`.

### 3.5 Armas, mods e combate

- **3 armas:** pistola 9 mm (semi), SMG 9 mm (auto) e shotgun 12 g (semi, 6 pellets).
- **5 mods** nos 4 slots (`muzzle`, `optic`, `underbarrel`, `magazine`), alterando dispersão, recuo, ruído, dano, carregador e recarga.
- Disparo com cadência, munição no carregador, reserva, recarga (`R`), dispersão dinâmica com recuperação e recuo por calibre.
- **Recuo estilo Soldat:** coice vertical + jitter lateral determinístico por arma (pistola 4,2°, SMG 1,1°, shotgun 10,5°), acumulando em rajada e recuperando; afeta o ponto de mira usado pelos pellets.
- **Retícula dinâmica** no ponto de mira real, com abertura proporcional à dispersão. O cursor do sistema permanece visível.
- **Screen shake** na câmera modulado pelo recuo da arma (shotgun > pistola > SMG).
- Projéteis com pool fixo de 64, TTL e varredura contínua segmento×AABB (ponto e normal do primeiro contato), sem tunelamento em viga de 16 px.
- Muzzle flash procedural no socket `muzzle`; ruído de tiro publicado no Event Bus.
- Granada existe como dado/definição e item de loot, mas lançamento/explosão **não** foram implementados.

### 3.6 Inimigos, facções e loot

- **2 arquétipos:** Sucateiro (45 HP) e Corporativo (85 HP), ambos humanoides de **80 px** no mesmo esquema do operador, com collider 20×78 e diferenças apenas de paleta/acessórios.
- FSM: patrulha com sonda de borda/parede, alerta por ruído, combate com cone de visão + linha de visão bloqueada por sólidos, morte.
- Facções: jogador hostil a ambas; Sucateiro e Corporativo hostis entre si e brigam sozinhos.
- HP, dano, i-frames de 400 ms no jogador, morte/respawn.
- **4 containers** (2 comuns, 2 raros) com loot determinístico por seed, abertura por `E` e painel React.
- Drops de loot de inimigos como pickups coletáveis; todo item entra na mochila e soma peso.

### 3.7 Inventário, peso, stash e save

- Mochila em grade **8×6**, stash **12×8**, itens sem rotação, pilhas, 15 definições de item.
- Limite de 40 kg nominal / 48 kg máximo; acima de 40 kg sobrecarrega.
- **Loadout com 2 slots de arma** + índice ativo; troca por `1`/`2` ou pela UI. Munição e runtime são preservados por arma; mods ficam na arma ativa.
- Save **v2** em `localStorage` (`side-extraction:save:v1`) com stash, os dois slots e o ativo; migração automática do v1; backup e recuperação de corrupção. A mochila é de sessão e não persiste.
- Morte: perde a mochila; mantém stash, armas e mods.
- `RESET GERAL` no HUD (2 cliques de confirmação) reseta sala + stash/loadout/mochila; `Backspace` reseta apenas a sala.

### 3.8 HUD e UI React

- React puro alimentado pelo snapshot de 10 Hz do `GameBus`; não importa cenas, entidades ou sistemas do Phaser.
- HUD: painel de arma no canto superior esquerdo, header abaixo; telemetria no canto superior direito **colapsável e iniciando recolhida**; OPERATOR STATUS compacto e colapsável na parte inferior esquerda (em viewport < 800 px inicia recolhido e o corpo expandido tem 144 px com scroll); ações de debug em rodapé fixo.
- Overlay de inventário: grades de stash/mochila com drag-and-drop e swap, fallback clique-seleciona + clique-destino, navegação por teclado/aria, barra de peso, loadout de 2 armas, acoplar mods (slot compatível destacado, duplo clique), detalhes de item.
- Overlay de container, overlay de morte e toasts.
- Modos de UI: `game`, `inventory`, `container`, `dead`; abrir UI pausa física e relógio de gameplay.

### 3.9 Sala de teste

- Mundo 3840×2160, tile 48, layout assimétrico com spawn em (480, 1680), plataformas, vão de 480 px, poço vertical, túnel de 96 px e caixote-degrau.
- 6 inimigos e 4 containers distribuídos pela sala.
- Câmera com bounds, follow, lerp 0.12 e deadzone 320×180.
- Controles: `A/D` correr/balanço, `W/Espaço` pular (Espaço solta a corda), `S` agachar, `RMB/E` grapple/recolher, `LMB` atirar, `R` recarregar, `E` interagir, `TAB` inventário, `ESC` fechar UI, `1/2` trocar arma, roda ajustar corda, `Backspace` reset rápido da sala.

### 3.10 Asset Lab (`/?lab=1`)

- Rig real, preview do asset selecionado, marcadores de pivot/sockets, grade com os 12 cards, sliders de mira/peso e toggle de marcadores.
- Cards com `key`, categoria, dimensões, status `FALLBACK`/`LOADED`/`FAILED` e swatch.
- Reset restaura 0°, peso 0,50 e marcadores ligados.

---

## 4. Contratos e invariantes

### 4.1 Humanoides

Todo personagem humanoide (jogador, inimigos, NPCs futuros) usa o mesmo esquema, proporção e tamanho: **80 px**, ~**3,08 cabeças**, cabeça 26, tronco 28, pernas 26, pés em `y=0`, collider **20×78** (52 agachado). Variação permitida: paleta, equipamento e acessórios. Registrado no **GDD §5** e neste handoff.

### 4.2 Catálogo

- O catálogo é a fonte de dimensões, `pivot` e `sockets`; nenhuma parte do rig hardcoda esses valores.
- `key` da entrada é idêntica à chave do objeto em `assets`; chave ausente é erro fatal de desenvolvimento, sem fallback silencioso.
- `pivot`/`sockets` usam o canto superior esquerdo da imagem, em px, Y para baixo.
- O catálogo é visual; dano, cadência, recuo, capacidade, peso e ruído ficam em TypeScript de gameplay.
- `available:false` significa não fazer requisição de imagem.

### 4.3 Desacoplamento React ↔ Phaser

- `src/ui/**` não importa `src/game/scenes/**`, `src/game/entities/**` nem `src/game/systems/**`; a única ponte é `createGame` em `src/game/main.ts` e `gameBus`.
- React não chama métodos de cena; emite comandos no Event Bus.
- Phaser não importa React.
- `src/shared/**` não importa Phaser nem React.

### 4.4 Grapple

- RMB/E ancora e recolhe; **nunca desancora**. Espaço desancora e pula.
- Alcance 768 px, corda em `[160, 768]`, cooldown de 150 ms.
- Raycast direcional: primeiro sólido na direção do cursor.
- Pêndulo explícito quando taut; gravidade normal em folga.
- Agachar bloqueado enquanto ancorado.
- Peso acima de 1,0 bloqueia o engate.

### 4.5 Inventário, peso e save

- 40 kg = ratio 1,0; 48 kg = 1,2; a mochila rejeita acima de 1,2.
- Save persiste apenas stash + loadout (2 armas + ativo); a mochila é de sessão.
- Morte limpa a mochila e nunca apaga stash/armas/mods.
- Mods só encaixam no slot declarado em `MOD_DEFS`.
- `RESET GERAL` (2 cliques) reseta sala + save; `Backspace` só a sala.

### 4.6 Rotas e cenas

- `/` → `TestRoomScene` + `DebugHud`.
- `/?lab=1` → `LabScene` + `AssetLabOverlay`.
- `resolveMode(search)` em `src/shared/routes.ts`; não adicione router sem autorização.
- Canvas 1920×1080 com `Scale.FIT`; overlays absolutos `pointer-events-none`, painéis interativos `pointer-events-auto`.

### 4.7 Arte e documentos protegidos

- **Antigravity** é dono de `art-raw/**`, `scripts/assets/**` e dos PNGs em `public/assets/**`.
- O OpenCode pode editar `src/**`, configs da raiz e documentação; não cria PNGs nem scripts de imagem.
- `public/assets/` deve conter apenas `asset_catalog.json` e PNGs aprovados. Nada de atlas, WebP, subpastas de arte não aprovadas ou scripts.
- **Nunca editar** GDD ou especificação técnica sem autorização explícita do usuário. A §5 do GDD foi editada apenas para a diretriz de proporção, com autorização.
- Os caminhos canônicos não devem ser renomeados, exceto o handoff versionado por pedido do usuário.

---

## 5. Como rodar e validar

### 5.1 Instalação e desenvolvimento

```bash
npm ci
npm run dev
```

- `http://localhost:5173/` — sala de teste.
- `http://localhost:5173/?lab=1` — Asset Lab.

### 5.2 Validação obrigatória

```bash
npm run typecheck
npm run test:run
npm run build
npm run preview
```

Resultados esperados no estado atual:

- `typecheck`: sem erros.
- `test:run`: **474 testes / 24 arquivos** passando.
- `build`: passa; bundle ~1,62 MB bruto / ~456 kB gzip, com aviso conhecido de chunk > 500 kB.
- `preview`: serve `/` e `/?lab=1` (por padrão em `http://localhost:4173/`).

### 5.3 Checklist manual rápido

1. Abrir `/`; confirmar canvas, sala, player, HUD, retícula e `12/12 FALLBACK`.
2. Correr, pular, agachar; confirmar coyote/buffer e colisão.
3. Mirar 360°; confirmar flip do braço/arma aos ±90° e mochila atrás.
4. Grapple: ancorar, manter RMB/E e ver a corda encurtar; soltar e ver parar sem soltar; pressionar de novo e continuar preso; `Espaço` soltar e pular; `A/D` balançar; agachar bloqueado; alcance 768.
5. Atirar (SMG e pistola), recarregar; confirmar recuo, retícula, shake, projéteis e ruído.
6. `TAB`: mover item, arrastar, trocar, equipar 2 armas, alternar `1/2`, acoplar mods, usar medkit.
7. Abrir container com `E`, pegar loot, coletar drop de inimigo.
8. Morrer e respawnar; confirmar que a mochila some e stash/armas ficam.
9. Recarregar a página; confirmar stash/loadout persistidos.
10. `Backspace` (só sala) e `RESET GERAL` (2 cliques; sala + save).
11. Abrir `/?lab=1`; confirmar 12 cards, marcadores, sliders e reset.
12. Confirmar 0 erros de console e 0 requisições PNG.

---

## 6. Limitações conhecidas

Seja honesto com o usuário sobre estas limitações; não as apresente como features prontas.

- **Iluminação, FoW e lanterna não existem.** Não há cone de luz, linha de visão visual, emissivos, fogo/óleo ou fumaça. A linha de visão dos inimigos é lógica, bloqueada por sólidos.
- **Sem geração procedural, extração, relógio de raid ou progressão.** A sala é manual e assimétrica.
- **Sem áudio, música ou SFX.**
- **Sem mobile/gamepad.**
- **Arte 100% fallback:** a silhueta é geométrica. O caminho `available:true` com PNG real nunca foi testado.
- **Granada:** dado/definição e loot, sem lançamento nem explosão.
- **Chunk único > 500 kB:** ~1,62 MB bruto / ~456 kB gzip, dominado pelo Phaser. Candidato a code splitting quando o escopo crescer.
- **npm 12 + esbuild:** `npm ci` pode avisar que o postinstall do `esbuild` foi bloqueado; o build funciona neste ambiente porque o binário já existe.
- **FPS de headless:** ~20–33 FPS em WebGL software; não representa o alvo de 60 FPS em desktop.
- **Recuo é angular:** em ±90° exatos o componente vertical não altera o ângulo (geometricamente correto). O recuo de arma guardada não decai enquanto inativa.
- **HUD do slot inativo** mostra carregador 0 e capacidade base; a reserva é compartilhada por tipo de munição.
- **Acessibilidade:** overlays têm roles/labels e a grade tem navegação por teclado, mas ainda falta focus trap e uma passada completa.
- **Sistemas de cena sem testes Vitest dedicados:** WeaponSystem, EnemyAiSystem, InteractionSystem e StatePublisher dependem de QA de navegador; as partes puras são testadas.
- **Câmera vs. personagem de 80 px:** o GDD ainda diz que o personagem ocupa ~10–14% da altura da tela; com 80 px ele ocupa 7,4%. **Decisão pendente** do usuário (manter e atualizar o texto, aproximar a câmera, ou decidir no playtest).
- **Nits visuais:** nomes de cards 1×1 e motivos de socket truncados na grade (completos em detalhes/tooltip); marcadores do lab densos; bounds do inimigo morto descem abaixo do piso por rotação em torno dos pés.
- **`ALCANCE` no HUD é label estático:** se o alcance mudar, atualize o texto e `GRAPPLE.maxRange`.

---

## 7. Próximos passos

A documentação original não numera etapas depois da Etapa 2; a sequência abaixo é leitura do GDD e da especificação.

1. **Decidir a linha da câmera no GDD** (10–14% vs. 7,4%).
2. Playtest de balanceamento (peso, recuo, dispersão, HP/dano dos inimigos, loot, corda).
3. **Iluminação, FoW e lanterna** (Bloco 2 do handoff v0.1): agora com inventário e combate para integrar.
4. **Geração procedural da raid e extração** (Bloco 6): fecha o core loop com a morte já implementada.
5. **Progressão e base** (Bloco 7).
6. Acessibilidade (focus trap), testes de integração dos sistemas de cena e code splitting.

---

## 8. Como iniciar a próxima sessão

1. Ler os documentos da seção 1, nesta ordem.
2. Rodar `git status` e `git log --oneline -5`; verificar se há mudanças não commitadas ou trabalho do usuário que não deve ser sobrescrito.
3. Rodar `npm ci` (se necessário), `npm run typecheck`, `npm run test:run` e `npm run build` para confirmar a linha de base (474 testes / 24 arquivos).
4. Não renomear documentos nem caminhos canônicos. O handoff atual é `docs/handoff v0.2.md`.
5. Não tocar em `art-raw/`, `scripts/assets/` ou PNGs; esse fluxo é do Antigravity.
6. Usar subagentes com o modelo `opencode-go/deepseek-v4.1-flash` e reasoning `max`; fallback para `high` se a variante não existir. Não trocar silenciosamente.
7. Criar um plano curto antes de implementar, com arquivos, dependências e critérios de aceite. Para mudanças grandes, dividir em pacotes e definir propriedade de arquivos.
8. Implementar com TypeScript strict, sem `any` na API pública; manter React/Phaser desacoplados.
9. Atualizar este handoff e o relatório ao concluir.
10. Rodar a validação; revisar `git status`; commitar com mensagem descritiva e fazer `git push origin main`. O Pages publica automaticamente.
11. Informar ao usuário a etapa publicada e a URL.

**Antes do push:** confirmar que `public/assets/` contém apenas o catálogo e os PNGs aprovados, que `art-raw/`/`scripts/assets/` não receberam mudanças não intencionais e que os documentos protegidos estão intactos (`git diff`), exceto edições autorizadas.

---

## 9. Pendências imediatas

- **Decisão da câmera no GDD** (10–14% vs. 7,4%): única contradição documental conhecida.
- **Playtest de balanceamento** do pêndulo, recuo, dispersão, peso e combate.
- **Primeiro PNG real** e validação do caminho `available:true` (fluxo do Antigravity).
- **Granada:** implementar lançamento/explosão ou remover o item do loot.
- **Acessibilidade:** focus trap nos overlays e revisão de contraste.
- **Code splitting** para o bundle > 500 kB.
- **Drop-through** de plataformas (S atravessar).
- **Testes de integração** dos sistemas de cena.
- **FPS em desktop real** para validar o alvo de 60.

---

## 10. Arquivos-chave

| Área | Arquivos |
|---|---|
| Regras | `agents.md` |
| Fontes da verdade | `docs/gdd-preliminar.md`, `docs/especificacao-tecnica.md` |
| Handoff atual | `docs/handoff v0.2.md` |
| Histórico | `docs/old/handoff v0.1.md`, `docs/old/brainstorm_finalizado_side_extraction.md` |
| Plano/relatório Etapa 2 | `docs/plano_implementacao_etapa_2.md`, `docs/relatorio_etapa_2.md` |
| Catálogo | `public/assets/asset_catalog.json` |
| Contratos | `src/shared/state.ts`, `events.ts`, `gameBus.ts`, `ports.ts`, `items.ts`, `persistence.ts` |
| Núcleos puros | `src/shared/inventoryMath.ts`, `weapons.ts`, `weaponMath.ts`, `combat.ts`, `loot.ts`, `rng.ts` |
| Rig/player | `src/game/entities/Player.ts`, `PlayerRig.ts`, `rig/rigMath.ts`, `weapons/WeaponMount.ts` |
| Movimento/mira | `src/game/systems/LocomotionSystem.ts`, `AimSystem.ts`, `WeightSystem.ts`, `ReticleSystem.ts` |
| Grapple | `src/game/systems/GrappleSystem.ts`, `grappleMath.ts` |
| Combate/IA | `src/game/systems/WeaponSystem.ts`, `ProjectileSystem.ts`, `NoiseSystem.ts`, `CombatSystem.ts`, `EnemyAiSystem.ts`, `FactionSystem.ts` |
| Inventário/loot | `src/game/systems/InventorySystem.ts`, `SaveSystem.ts`, `LootSystem.ts`, `InteractionSystem.ts` |
| Sala/lab | `src/game/scenes/TestRoomScene.ts`, `LabScene.ts` |
| HUD/UI | `src/ui/hud/**`, `src/ui/inventory/**`, `src/ui/container/**`, `src/ui/hooks/**`, `src/ui/lab/**` |
| Testes | `tests/*.test.ts` (24 arquivos, 474 testes) |

---

## 11. Resumo em uma frase

O protótipo tem fundação Vite/Phaser/React desacoplada, operador e inimigos humanoides de 80 px com rig modular e IK, locomoção, mira 360°, grapple com pêndulo real e alcance 768, três armas com recuo/retícula/shake, dois slots de loadout, inventário em grade com peso e save, IA de duas facções, loot/containers, HUD/UI React e 474 testes verdes; a próxima decisão é a câmera do GDD e então iluminação/FoW ou geração procedural + extração.
