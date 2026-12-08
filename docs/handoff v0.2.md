# Handoff v0.2 — Side Extraction

> **Status:** v0.2 — documento vivo após a rodada de polish de 2026-12-08. O v0.1 foi preservado em `docs/old/handoff v0.1.md`.
> **Data:** 2026-12-08.
> **Repositório:** https://github.com/Rigato/side-extraction — branch `main`.
> **Jogo (GitHub Pages):** https://rigato.github.io/side-extraction/
> **Asset Lab:** https://rigato.github.io/side-extraction/?lab=1
> **Stack:** TypeScript strict + Phaser 3.90 + React 19 + Tailwind CSS 4 + Vite 7 + Vitest 3 (Node 22).
> **Público:** uma nova sessão de agente que vai continuar o projeto. Este documento é operacional; o GDD e a especificação técnica continuam sendo as fontes da verdade.

Este handoff descreve **o que existe**, **o que não existe** e **o que não pode ser quebrado**. Não trate propostas de próximos blocos como sistemas já implementados.

---

## 0. Atualização 2026-12-08 — Etapa 2 concluída (Blocos 3–5)

> Esta é a seção mais recente. As seções 1–11 abaixo descrevem a Etapa 1 e continuam válidas como contexto histórico, exceto onde esta atualização as sobrescreve.

**Status:** Etapa 2 implementada, validada e publicada. Este documento é o **v0.2**; o v0.1 foi arquivado em `docs/old/` a pedido do usuário.

**Validação:** **363 testes / 23 arquivos**, `typecheck` e `build` verdes; QA de navegador 12/12 (116 subchecks, 1 limitação de cobertura) e QA focado pós-correções F1/F4/F5 PASS; revisão adversarial APTO COM RESSALVAS, 0 blockers e 3 majors corrigidos. Bundle ~1,58 MB bruto / ~443 kB gzip (aviso conhecido de chunk > 500 kB).

**O que existe agora (além da Etapa 1):**

- **Inventário e peso reais:** mochila 8×6, stash 12×8, itens em grade sem rotação, pilhas, 40 kg nominais / 48 kg máximos (ratio 1,2), peso alimentando as 4 faixas do `WeightSystem`.
- **Stash/loadout persistentes:** save versionado em `localStorage`, validação, backup e recuperação de corrupção; arma equipada + 4 mods (`muzzle`, `optic`, `underbarrel`, `magazine`).
- **Morte:** perde a mochila; mantém stash, arma e mods; respawn restaura o jogador.
- **Armas:** pistola, SMG e shotgun com cadência, munição, reserva, recarga, dispersão, recuo, pellets, muzzle flash, mods funcionais, projéteis com varredura contínua e ruído de tiro.
- **Inimigos:** 2 arquétipos (Sucateiro e Corporativo), patrulha, alerta por ruído, combate por cone + LOS, facções que brigam entre si, HP, dano, i-frames, morte e loot.
- **Loot/containers:** 4 containers (comuns/raros) com loot determinístico, pickups de inimigos, painel React e transferência por Event Bus.
- **UI/HUD:** overlays de inventário, container e morte; HUD de arma, peso, HP, inimigos vivos, prompt de interação e toasts.

**Invariantes novos que não devem ser quebrados:**

- Peso da mochila: 40 kg = ratio 1,0; 48 kg = 1,2; > 1,0 bloqueia grapple.
- Save persiste **apenas** stash + loadout; a mochila é de sessão.
- Morte limpa a mochila; nunca apaga stash/arma/mods.
- Mods só encaixam no slot declarado em `MOD_DEFS`.
- `EquipSlot`/`ContainerId` vivem em `src/shared/items.ts` e são reexportados por `events.ts`.
- Nenhum PNG novo, nenhuma chave nova no catálogo, nenhum script em `scripts/assets/`.

**Arquivos-chave novos:** `src/shared/{items,inventoryMath,weapons,weaponMath,combat,loot,persistence,ports,rng}.ts`; `src/game/systems/{InventorySystem,SaveSystem,WeaponSystem,ProjectileSystem,NoiseSystem,EnemyAiSystem,FactionSystem,CombatSystem,LootSystem,InteractionSystem}.ts`; `src/game/entities/{Enemy,Container,LootPickup,Projectile}.ts`; `src/ui/inventory/**`, `src/ui/container/**`, `src/ui/hud/WeaponPanel.tsx`, `src/ui/hud/DeathOverlay.tsx`.

**Limitações conhecidas:** faixas PESADO/CRÍTICO não validadas no navegador (cobertas por teste unitário); acessibilidade dos overlays (sem focus trap); sistemas de cena sem testes Vitest dedicados; recuo afeta a mira real (decisão); tiros de inimigos não geram ruído; arma recém-equipada nasce com carregador cheio; mods apenas lógicos; granada como dado, sem lançamento; peso só da mochila.

**Próximo passo:** playtest de balanceamento e então iluminação/FoW/lanterna (Bloco 2) ou geração procedural + extração (Bloco 6). A documentação completa está em `docs/plano_implementacao_etapa_2.md` e `docs/relatorio_etapa_2.md`.

### 0.1 Rodada de polish pós-playtest (2026-12-08)

**Validação:** **431 testes / 23 arquivos**, typecheck e build verdes; QA focado em navegador **60/60 subchecks**, 0 falhas.

- **Grapple:** segurar RMB/E recolhe a corda continuamente (900 px/s, mínimo 160 px); soltar para de recolher e mantém a corda presa; novo toque solta. Gravidade/pêndulo ativos: com folga o jogador cai; taut remove só a componente radial. `A/D` bombeiam na tangente. Alcance reduzido para **768 px** (−25%). A roda continua ajustando o comprimento e é bloqueada por sólidos ao encurtar.
- **Duas armas:** loadout com 2 slots e troca do ativo (teclas `1`/`2` ou cards da UI). Munição/runtime são preservados por arma; mods ficam no slot correto. Save **v2** com migração automática do v1 (`loadout.weapon` → slot 0). HUD mostra os dois slots.
- **Recuo estilo Soldat:** coice vertical + jitter lateral por calibre, acumulando em rajada e recuperando; afeta o ponto de mira. Pistola seca, SMG sobe rápido, shotgun pesada.
- **UI:** drag-and-drop nativo com ghost, preview de footprint e swap atômico; fallback clique-seleciona + clique-destino; navegação por teclado/aria, cores por categoria, quantidade e peso.
- **Proporção do personagem:** investigação concluída. R1/R6 mudaram escala e silhueta, mas mantiveram ~4,38 cabeças; a referência de arte é concept de cena, sem alvo mensurável. Uma proporção diferente exige nova passada calibrada (catálogo, rig, collider, testes, docs) — adiada por regra de escopo.

### 0.2 Rodada de correção pós-playtest 2 (2026-12-08)

**Validação:** **467 testes / 23 arquivos**, typecheck e build verdes; QA focado em navegador **83/83 checks**, 0 blockers, 0 majors (2 nits e 1 caso de borda minor).

- **Grapple (pêndulo explícito):** quando taut, a gravidade do corpo é desligada e `theta/omega` são integrados (`alpha = −(g/L)·sin θ + input·swing/L − 0,35·omega`, `maxOmega 8`, subpassos de 1/120 s). Em folga, a gravidade Arcade normal age. Ao soltar, a velocidade tangencial é preservada. **RMB/E apenas ancora e recolhe**; pressionar de novo **não solta**; **Espaço desancora** e aplica o pulo. Agachar fica bloqueado enquanto preso. Isso substitui o comportamento descrito em 0.1 (“novo toque solta”, damping 0,999) e a seção correspondente do v0.1.
- **Recuo/retícula/shake:** coice por calibre reforçado (pistola 4,2°, SMG 1,1°, shotgun 10,5°); retícula dinâmica no ponto de mira real com abertura pela dispersão; cursor do sistema escondido em gameplay e restaurado na UI; screen shake proporcional ao recuo (shotgun > pistola > SMG).
- **Proporção 3 cabeças:** rig compacto de **80 px** (3,08 cabeças; cabeça 26, tronco 28, pernas 26), collider **20×78** (52 agachado), `HIP_Y=-26`, stance 4. As entradas placeholder do catálogo foram redimensionadas (sem PNGs; todas `available:false`). Isto diverge da diretriz de 4–4,5 cabeças do GDD, que permanece protegido e inalterado; a divergência fica registrada aqui e no relatório.
- **Poses de arma:** IK de 2 ossos com cotovelo para baixo; armas longas com coronha apoiada no socket `stock` do torso e sobrepostas ao corpo; pistola com braço dobrado.
- **UI:** mods mostram o slot aceito, o compatível fica destacado, duplo clique acopla, incompatíveis desabilitados com motivo; contraste dos tokens elevado e foco visível.
- **Ressalva minor:** com a corda taut e o jogador ainda apoiado numa plataforma, o engate não o arranca do chão; o pêndulo atua quando ele fica sem apoio. Nits: nomes de cards 1×1 e motivos de socket truncados (texto completo em detalhes/tooltip) e marcadores do lab densos.

**Diretriz de personagens humanoides (2026-12-08):** todo personagem humanoide — jogador, inimigos e NPCs futuros — usa o mesmo esquema, proporção e tamanho: **80 px de altura**, ~**3,08 cabeças**, cabeça 26, tronco 28, pernas 26, pés em `y=0` e collider **20×78** (52 agachado). A variação permitida é paleta, equipamento e acessórios; **nunca** proporção, altura ou esquema de montagem. Vale para visuais procedurais e para os PNGs futuros. A diretriz está registrada também no **GDD §5**, atualizado com autorização explícita do usuário.

### 0.3 Ajustes de HUD e humanoides (2026-12-08)

**Validação:** **474 testes / 24 arquivos**, typecheck e build verdes; QA focado PASS (uma falha minor em 1280×720 corrigida e revalidada **9/9**).

- **HUD:** painel de arma no canto superior esquerdo, header compacto logo abaixo; telemetria colapsável e iniciando recolhida; OPERATOR STATUS compacto e colapsável (em viewport com altura < 800 px inicia recolhido; expandido limita a 144 px com scroll). RESET GERAL (confirmação em 2 cliques; reseta sala + stash/loadout/mochila) e SIMULAR MORTE ficam num rodapé fixo, sempre clicável inclusive sobre os overlays; Backspace mantém o reset rápido só da sala.
- **Cursor:** o cursor do sistema voltou a aparecer em gameplay; a retícula continua.
- **Humanoides:** inimigos redimensionados para o mesmo esquema do operador (80 px / 3,08 cabeças; cabeça 26, tronco 28, pernas 26; collider 20×78). Sucateiro e Corporativo diferem só em paleta/acessórios.
- **Nits conhecidos:** nomes de cards 1×1 e motivos de socket truncados na grade (completos em detalhes/tooltip); marcadores do lab densos; os bounds do inimigo morto descem ~39 px abaixo do piso por causa da rotação em torno dos pés (cosmético).

---

## 1. Leia primeiro

Nesta ordem, antes de alterar qualquer arquivo:

1. `./agents.md` — regras operacionais, fronteira de arte, commits e deploy.
2. `./docs/gdd-preliminar.md` — fonte da verdade de design. **Protegido, somente leitura.**
3. `./docs/especificacao-tecnica.md` — fonte da verdade técnica. **Protegido, somente leitura.**
4. `./docs/plano_implementacao_etapa_1.md` — plano da Etapa 1, decisões e revisões R1–R7.
5. `./docs/relatorio_etapa_1.md` — o que foi entregue, validação e limitações.
6. `./docs/handoff v0.2.md` — este documento (nome exato, com espaço).

Contexto histórico opcional: `./docs/old/brainstorm_finalizado_side_extraction.md`.

---

## 2. O que está pronto

### Fundação

- Scaffolding Vite 7 + TypeScript strict + Phaser 3.90 + React 19 + Tailwind CSS 4 + Vitest 3.
- Separação `src/game/` (Phaser), `src/ui/` (React) e `src/shared/` (contratos puros, sem Phaser/React).
- Event Bus tipado com retenção de estado (`GameBus`): snapshot de jogo, catálogo e status do catálogo. Sem `any` na API pública.
- Rotas `/` (sala de teste) e `/?lab=1` (Asset Lab), sem router.
- Deploy de `dist/` no GitHub Pages pelo workflow `.github/workflows/deploy-pages.yml`, disparado a cada push em `main`.

### Catálogo e fallback

- `public/assets/asset_catalog.json` com **12 chaves placeholder**, todas `available:false`.
- Validação de schema em runtime, loader com URLs relativas ao `BASE_URL` e fallback geométrico obrigatório.
- `available:false` **não** faz requisição de PNG; `available:true` tenta carregar e cai em fallback com registro em `failedKeys` se falhar.
- O caminho `available:true` com um PNG real ainda **não foi testado**; é a primeira pendência de integração com a arte.

### Personagem e movimento

- Rig modular real com 7 partes + SMG: `head`, `torso`, `backpack`, `arm_upper`, `arm_lower`, `leg_upper`, `leg_lower` e `weapon_smg`.
- Escala final do R6: **114 px** de altura (10,6% de 1080), cabeça 26 px, tronco 38 px, pernas 50 px (quadril aos pés), ≈4,38 cabeças.
- `HIP_Y = -50`, `LEG_STANCE_X = 6`, pés visuais em `y=0`.
- Collider Arcade **22×112** (77 px agachado); pose de agachamento com escala `0.68`.
- Locomoção procedural: idle, corrida, pulo, queda e agachamento; coyote time, jump buffer e corte de pulo.
- Mira 360°: braço + arma acompanham o cursor, flip automático aos ±90°, mochila permanece atrás e a arma troca de camada quando aponta para trás.
- Peso simulado por `weightRatio` (0–1,2), afetando velocidade, pulo, inclinação e disponibilidade do grapple. Na sala de teste o peso é fixo em `0,5`.

### Grappling hook

- Input **toggle**: botão direito ou `E` prende; soltar o botão/tecla **não** solta a corda.
- Segundo clique/pressão solta sem reancorar (fase `cooldown` de 150 ms); `Espaço` solta e aplica o pulo.
- Alcance final: **1024 px** (`GRAPPLE.maxRange`).
- Raycast **direcional** a partir do socket `hand`: a direção da mão até o cursor é normalizada e o raio se estende por 1024 px, prendendo no **primeiro sólido** dessa direção mesmo que o cursor esteja no vazio. O alcance não é mais a distância do cursor.
- Corda com comprimento em `[160, 1024]`, restrição rígida, balanço por `A/D` (`780 px/s²`) e ajuste pela roda (`0,55 px` por unidade de `deltaY`), sem auto-reel.
- Corda visual sai do socket `hand`; âncora e corda são desenhadas com `Graphics`.
- Correção de posição com varredura contínua do collider contra sólidos (`pathClearsSolids`), evitando atravessar vigas finas.

### Sala de teste

- Mundo 3840×2160, tile 48, layout assimétrico com spawn, plataformas, vão de 480 px, poço vertical, túnel baixo de 96 px e caixote-degrau.
- Câmera com bounds, follow, lerp 0.12 e deadzone 320×180.
- Reset por `Backspace` ou botão `RESET` do HUD; reposiciona o player em `(480, 1680)`, solta a corda e centraliza a câmera.
- `S` agacha, mas **não** atravessa plataformas (drop-through fora do escopo).
- Fundo, grade e plataformas usam fallback geométrico; o contraste foi elevado apenas para inspeção.

### Asset Lab

- `/?lab=1` mostra o rig real, preview do asset selecionado, marcadores de pivot/sockets, grade com os 12 cards, sliders de mira/peso e toggle de marcadores.
- Cards mostram `key`, categoria, dimensões, status `FALLBACK`/`LOADED`/`FAILED` e swatch de fallback.
- Reset restaura ângulo `0°`, peso `0.50` e marcadores ligados.

### HUD

- React puro, alimentado pelo snapshot de 10 Hz do `GameBus`; não importa cenas, entidades ou sistemas do Phaser.
- Mostra FPS, posição, velocidade, grounded, crouch, mira, fase do grapple, `JUMP DETACH`, `ALCANCE 1024 px`, status do catálogo, HP/stamina/peso/munição mock e controles.
- `ALCANCE` é um label **estático**; o valor real está em `GRAPPLE.maxRange`.

### Qualidade

- **67 testes / 6 arquivos** passando.
- `npm run typecheck` e `npm run build` passando.
- QA do R7 com **22 checks** no preview: clique no vazio ancora no primeiro sólido, alvo a ~900 px ancora, alvo >1024 px não ancora, toggle preservado, 0 erros de console e 0 requisições PNG.

---

## 3. Contratos e invariantes que não devem ser quebrados

### Catálogo é a fonte de dimensões, pivot e sockets

- Nenhuma cena, rig ou entidade deve hardcodar dimensões, `pivot` ou `sockets` de uma parte. Leia sempre de `AssetCatalog`.
- `key` da entrada deve ser idêntica à chave do objeto em `assets`.
- `pivot` e `sockets` usam o canto superior esquerdo da imagem, em px, Y para baixo.
- Chave ausente do catálogo é erro fatal de desenvolvimento; **não** crie fallback silencioso para chave inexistente.
- `available:false` significa **não fazer requisição de imagem**; o fallback é criado a partir de `width`, `height`, `pivot`, `sockets` e `fallback`.
- O catálogo é visual. Dano, cadência, recuo, capacidade, peso e ruído ficam em TypeScript de gameplay, não no JSON.

### Desacoplamento React ↔ Phaser

- `src/ui/**` **não** importa `src/game/scenes/**`, `src/game/entities/**` nem `src/game/systems/**`.
- A ponte é `createGame` em `src/game/main.ts` e `gameBus` em `src/shared/gameBus.ts`.
- React não chama métodos de cena; emite comandos no Event Bus.
- Phaser não importa React.
- `src/shared/**` não importa Phaser nem React.
- Mantenha o Event Bus tipado e sem `any` na API pública.

### Escala e física

- Resolução base **1920×1080**, tile **48 px**, personagem **114 px** (10,6%).
- Cabeça **26 px**, tronco **38 px**, pernas **50 px**; ≈4,38 cabeças.
- `HIP_Y = -50`, `LEG_STANCE_X = 6`, pés em `y=0`.
- Collider **22×112**; agachado **77 px**; escala de agachamento `0.68`.
- `grid.tileSize = 48` e `grid.characterHeight = 114` no catálogo.
- Se a escala mudar, atualize catálogo, rig, collider, `HIP_Y`, docs e testes de proporção em conjunto. Não mude só um lado.

### Grapple

- Input **toggle**: soltar o botão/tecla mantém a corda presa.
- Segundo clique/pressão solta sem reancorar; `Espaço` solta e aplica o pulo.
- Alcance **1024 px**, corda em `[160, 1024]`, cooldown de 150 ms.
- Raycast direcional: primeiro sólido na direção do mouse, mesmo com cursor no vazio; não volte a exigir cursor sobre o alvo nem a medir alcance pela distância do cursor.
- `A/D` e a roda funcionam com o botão solto.
- HUD: `JUMP DETACH` quando preso e `ALCANCE 1024 px`. O label é estático; se o alcance mudar, atualize o label e `GRAPPLE.maxRange`.
- Peso acima de `1,0` bloqueia o engate.

### Rotas, cenas e HUD

- `/` → `TestRoomScene` + `DebugHud`.
- `/?lab=1` → `LabScene` + `AssetLabOverlay`.
- `resolveMode(search)` em `src/shared/routes.ts`; não adicione router sem autorização.
- O canvas é 1920×1080 com `Scale.FIT`; overlays são absolutos e `pointer-events-none`, com painéis interativos `pointer-events-auto`.

### Documentos protegidos e fronteira de arte

- **Nunca editar** `docs/gdd-preliminar.md` ou `docs/especificacao-tecnica.md` sem autorização explícita do usuário.
- **Handoff versionado:** `docs/handoff v0.2.md` é o documento atual; `docs/old/handoff v0.1.md` fica preservado. A versão anterior não foi apagada. Não renomear `agents.md`, GDD, especificação, brainstorm, plano ou relatório.
- **Antigravity** é dono de `art-raw/**`, `scripts/assets/**` e dos PNGs em `public/assets/**`.
- O OpenCode pode editar `src/**`, configs da raiz e documentação; não cria PNGs, não cria scripts de imagem e não mexe em `art-raw/`/`scripts/assets/`.
- `public/assets/` deve conter apenas `asset_catalog.json` e os PNGs aprovados pelo fluxo do Antigravity. Nada de atlas, WebP, subpastas de arte não aprovadas ou scripts.
- O catálogo foi criado como exceção de bootstrap; depois disso, o fluxo de arte é do Antigravity. O OpenCode pode ler o catálogo, mas deve combinar antes de alterar entradas visuais.

### Comandos e deploy

- Antes de concluir qualquer bloco: `npm run typecheck`, `npm run test:run`, `npm run build`.
- Revisar `git status`; não commitar `dist/` nem `node_modules/`.
- Commits descritivos em `main`; o push dispara o deploy do Pages.
- Nunca commitar segredos, tokens, `.env` ou credenciais.

---

## 4. Arte e assets

### Estado atual

O catálogo tem 12 chaves, todas `available:false`. Nenhum PNG é necessário para rodar o jogo; o loader cria texturas de fallback em memória.

| Chave | Categoria | Dimensões |
|---|---|---:|
| `char_operator_head` | characters | 24×26 |
| `char_operator_torso` | characters | 37×38 |
| `char_operator_backpack` | characters | 26×35 |
| `char_operator_arm_upper` | characters | 24×10 |
| `char_operator_arm_lower` | characters | 21×10 |
| `char_operator_leg_upper` | characters | 14×27 |
| `char_operator_leg_lower` | characters | 14×27 |
| `weapon_smg` | weapons | 58×26 |
| `tile_industrial_floor` | world/tiles | 48×48 |
| `tile_industrial_wall` | world/tiles | 48×48 |
| `tile_metal_platform` | world/tiles | 48×48 |
| `prop_crate` | world/props | 48×48 |

As referências visuais ficam em `./art-raw/references/` (imagens de referência, fora do build). Elas não são assets finais.

### Regras de arte do v0.1

- Apenas **PNGs individuais** com alpha real.
- **Sem texture atlas e sem WebP** no v0.1.
- Sprites ortográficos laterais, apontando para a direita, iluminação neutra, sem sombra no chão; entrada bruta com fundo `#FF00FF` em `art-raw/`.
- Alvo do operador: **114 px** de altura; cabeça 26 px, tronco 38 px, pernas 50 px.
- O PNG final deve ter exatamente as dimensões registradas no catálogo. Se a arte exigir dimensões diferentes, atualize o catálogo **e** revalide o rig (pivot/sockets, pés em `y=0`, encaixes, collider e docs).
- O caminho do PNG é relativo à raiz pública, sem `/` inicial, e termina em `.png`.

### Como atualizar uma entrada para `available:true`

> O fluxo de PNG e catálogo é do **Antigravity**. O OpenCode pode inspecionar, validar e reportar, mas não cria PNGs nem scripts de arte.

1. Antigravity entrega o PNG no caminho declarado em `path` (por exemplo, `public/assets/characters/operator/head.png`).
2. Confirme `width` e `height` reais do PNG.
3. Ajuste `pivot` e `sockets` no espaço da imagem (origem topo-esquerda).
4. Troque `available` para `true` **somente** depois de o PNG estar no lugar e as dimensões conferidas.
5. Rode `npm run typecheck`, `npm run test:run` e `npm run build`.
6. Abra `/?lab=1`: o card deve mostrar `LOADED`; o rig deve montar sem desalinhamento; nenhum `failedKeys` deve aparecer.
7. Verifique a sala `/`: a parte deve usar o PNG, não o fallback.
8. Se o PNG for maior/diferente do placeholder, revise também o collider e a leitura visual; não presuma que o rig continua correto.

**Aviso:** o caminho `available:true` ainda não foi exercitado com um PNG real neste checkout. O primeiro asset é um teste de integração, não só uma troca de arquivo. Verifique requisições de rede, status do catálogo, dimensões e alinhamento.

---

## 5. Como rodar e validar

### Instalação e desenvolvimento

```bash
npm ci
npm run dev
```

URLs locais:

- `http://localhost:5173/` — sala de teste.
- `http://localhost:5173/?lab=1` — Asset Lab.

### Validação obrigatória

```bash
npm run typecheck
npm run test:run
npm run build
npm run preview
```

Resultados esperados no estado atual:

- `typecheck`: sem erros.
- `test:run`: **67 testes / 6 arquivos** passando.
- `build`: passa; bundle único de ~1.468,60 kB (411,34 kB gzip), com aviso de chunk > 500 kB. O aviso é conhecido, não é falha.
- `preview`: serve `/` e `/?lab=1` (por padrão em `http://localhost:4173/`).

### Checklist manual rápido

1. Abrir `/`; confirmar canvas 1920×1080, sala, player, HUD e `12/12 FALLBACK`.
2. Correr, pular, agachar; confirmar coyote/buffer e colisão.
3. Mirar 360°; confirmar flip do braço/arma aos ±90° e mochila atrás.
4. Clicar no vazio com um sólido na direção; confirmar ancoragem no primeiro sólido.
5. Mirar um alvo a ~900 px; confirmar ancoragem. Mirar além de 1024 px; confirmar que não ancora.
6. Soltar o botão/tecla; confirmar que a corda continua presa e `JUMP DETACH`.
7. Bombear com `A/D`, ajustar com a roda; segundo clique solta; `Espaço` solta e pula.
8. Resetar com `Backspace`; confirmar `(480, 1680)`.
9. Abrir `/?lab=1`; confirmar rig, 12 cards, sliders, marcadores e preview.
10. Confirmar 0 erros de console e 0 requisições PNG quando tudo está `available:false`.
11. Confirmar que `public/assets/` só tem `asset_catalog.json` e que `art-raw/`/`scripts/assets/` não foram tocados.

---

## 6. Limitações conhecidas

Seja honesto com o usuário sobre estas limitações; não as apresente como features prontas.

- **Iluminação, FoW e lanterna estão fora da Etapa 1.** O escuro da sala é esperado; o lift de contraste do R1 é apenas para inspeção. Não existe cone de luz, linha de visão bloqueada, emissivos, fogo/óleo ou fumaça.
- **Sem tiro, projéteis, recuo, dispersão, munição real ou mods equipáveis.** A SMG é visual; o HUD mostra munição mock.
- **Sem inimigos, IA, facções, loot, containers, stash ou inventário real.** O peso é um número de debug (`weightRatio`), não uma mochila em grade.
- **Sem geração procedural, extração, relógio de raid ou progressão.** A sala é manual e assimétrica.
- **Sem áudio, música ou SFX.**
- **Sem mobile/gamepad.**
- **Chunk único > 500 kB:** ~1,47 MB bruto / ~411 kB gzip, dominado pelo Phaser. Candidato a code splitting/manual chunks quando o escopo crescer.
- **npm 12 + esbuild:** `npm ci` pode avisar que o postinstall do `esbuild@0.28.2` foi bloqueado pelo `allowScripts`. O build funciona neste ambiente porque o binário já está presente; em instalação limpa, pode ser necessário aprovar o script (`npm install-scripts approve esbuild`) ou usar uma versão de npm que permita o postinstall.
- **FPS de headless:** a telemetria em Chromium headless ficou em ~33 FPS, valor de ambiente sem GPU e não representativo do alvo de 60 FPS em desktop.
- **Arte 100% fallback:** a silhueta é geométrica. As proporções e sockets estão corretos, mas a leitura final depende dos PNGs do Antigravity. O caminho `available:true` não foi testado com PNG real.
- **Collider 22 px vs silhueta visual:** o corpo físico é mais estreito que o desenho; isso é intencional para o feel do protótipo, mas pode gerar leitura estranha em bordas.
- **`ALCANCE` é label estático:** o texto do HUD não lê `GRAPPLE.maxRange` em runtime; se o alcance mudar, atualize os dois.
- **Peso fixo no test room:** `weightRatio = 0,5`; as faixas só são exercitadas no lab.
- **Drop-through não existe:** `S` agacha, mas não atravessa plataformas.

---

## 7. Próximas etapas segundo a documentação original

A documentação original **não define uma “Etapa 2” numerada**. Ela descreve o escopo do v1 *vertical slice* (GDD §3, §4 e §6; especificação §3, §4, §5 e §7) e a visão futura. A sequência abaixo é uma proposta de leitura, não uma numeração oficial.

### 7.1 Ordem sugerida

1. **Antigravity PNGs + catálogo `available:true`.**
2. **Iluminação/FoW/lanterna.**
3. **Inventário/peso real + stash/loadout.**
4. **Armas/tiro/recuo/mods.**
5. **Inimigos/facções/loot/containers.**
6. **Geração procedural + extração.**
7. **Progressão/base.**

### 7.2 Bloco 1 — Primeiro asset PNG real e caminho `available:true`

**Dependências:** fluxo do Antigravity; contrato do catálogo; nenhum sistema novo de código.

**Áreas prováveis:**

- `public/assets/characters/operator/*.png`, `public/assets/weapons/smg.png`, `public/assets/world/**`.
- `public/assets/asset_catalog.json`.
- `src/game/assets/catalogLoader.ts`, `src/game/assets/bootstrap.ts`, `src/game/scenes/BootScene.ts`.
- `src/ui/lab/CatalogCard.tsx` (badge/status) e `src/ui/hooks/useCatalog.ts`.
- `docs/plano_implementacao_etapa_1.md` e `docs/relatorio_etapa_1.md` para registrar a troca.

**Critérios de aceite resumidos:**

- PNG no `path` correto, com alpha e dimensões iguais ao catálogo.
- `pivot`/`sockets` conferidos no lab; rig monta sem offset mágico.
- Card mostra `LOADED`; `failedKeys` vazio; nenhuma requisição 404.
- `available:false` das demais chaves continua sem requisição.
- `typecheck`, 67 testes (ou mais) e build passando.

### 7.3 Bloco 2 — Iluminação, FoW e lanterna

**Dependências:** geometria sólida da sala (já existe em `solids`); direção da mira (já existe em `AimSystem`/`PlayerState.aimAngle`); idealmente o primeiro PNG para avaliar leitura.

**Áreas prováveis:**

- Novo `src/game/systems/LightingSystem.ts` ou `FogOfWarSystem.ts`.
- `src/game/scenes/TestRoomScene.ts` (composição, máscaras, ordem de render).
- `src/game/systems/AimSystem.ts` e `src/game/entities/PlayerRig.ts` (origem do cone/lanterna).
- `src/ui/hud/DebugHud.tsx` (controles de debug, opcional).
- `src/shared/state.ts`/`events.ts` se novos estados forem publicados.

**Critérios de aceite resumidos:**

- Escuridão ambiente com luz fria fraca; lanterna/cone acompanha a mira.
- Linha de visão bloqueada por sólidos; objetos fora do cone ficam ocultos.
- Contraste de teste continua disponível para inspeção, mas não substitui a iluminação final.
- Sem queda de performance grosseira no preview; documentar o custo.
- Nenhum acesso do React à cena; estado novo via Event Bus.

### 7.4 Bloco 3 — Inventário, peso real e stash/loadout

**Dependências:** contratos de estado/eventos; `WeightSystem` atual; decisão sobre grade e itens.

**Áreas prováveis:**

- `src/shared/state.ts`, `src/shared/events.ts` (itens, containers, comandos).
- Novo `src/game/systems/InventorySystem.ts` e modelo de itens (provavelmente `src/shared/items.ts`).
- `src/game/systems/WeightSystem.ts` (peso derivado do inventário, não fixo).
- `src/ui/hud/DebugHud.tsx` e novos painéis React de inventário/stash.
- `src/game/scenes/TestRoomScene.ts`/futura cena de raid para equipar loadout.

**Critérios de aceite resumidos:**

- Itens em grade com peso em kg; mover entre `stash` e `backpack` via Event Bus.
- Faixas de peso alteram velocidade, pulo, inclinação e grapple de forma observável.
- Loadout equipa arma/mods nos sockets; UI não importa Phaser.
- Persistência de stash definida (provável `localStorage` no v0.1) e testada.
- Testes puros para soma de peso, limites e movimentação de itens.

### 7.5 Bloco 4 — Armas, tiro, recuo e mods

**Dependências:** inventário/equipamento; mira; sockets da arma; possivelmente iluminação para muzzle flash.

**Áreas prováveis:**

- Novo `src/game/systems/WeaponSystem.ts`/`ProjectileSystem.ts`.
- `src/game/systems/AimSystem.ts` (recuo/dispersão), `src/game/entities/PlayerRig.ts` (socket `muzzle`, kick visual).
- `src/shared/state.ts` (munição, recarga, arma equipada) e `events.ts` (`cmd:equip`, `cmd:reload`).
- `src/game/scenes/TestRoomScene.ts` (input de tiro, colisão de projétil).
- Catálogo: `weapon_pistol`, `weapon_shotgun`, `mod_*` (chaves reservadas; não criar sem arte).
- HUD: munição real, recarga e mods.

**Critérios de aceite resumidos:**

- Pelo menos a SMG atira com cadência, munição, recarga e recuo visual/dispersão.
- Projéteis colidem com sólidos e não atravessam o mundo.
- 4 slots de mods (`muzzle`, `optic`, `underbarrel`, `magazine`) encaixam por socket e alteram atributos.
- Arma visual continua encaixando no `hand`; muzzle flash no socket `muzzle`.
- Testes de cadência/munição/recuo e build passando.

### 7.6 Bloco 5 — Inimigos, facções, loot e containers

**Dependências:** combate, linha de visão/ruído, inventário e navegação.

**Áreas prováveis:**

- `src/game/entities/enemies/**` e sistemas de IA/patrulha.
- `src/game/systems/CombatSystem.ts`, `NoiseSystem.ts`, `FactionSystem.ts`.
- `src/game/systems/LootSystem.ts`, containers e pickups.
- `src/shared/state.ts`/`events.ts` para HP, alerta, loot e container aberto.
- Catálogo: `enemy_*_head`, `enemy_*_torso`, `prop_barrel`, `prop_pipe`.
- HUD e UI de container.

**Critérios de aceite resumidos:**

- 2 arquétipos (ex.: sucateiro e corporativo) patrulham, reagem a ruído/luz e lutam entre si.
- Dano, morte e loot funcionam; itens coletados entram no backpack e somam peso.
- Containers abrem, mostram conteúdo e movem itens via Event Bus.
- Sem `any`; IA não importa React; build/testes passando.

### 7.7 Bloco 6 — Geração procedural e extração

**Dependências:** sala/plataformas, iluminação, inimigos, inventário, UI de raid.

**Áreas prováveis:**

- Novo `src/game/procgen/**` (grafo de salas, seeds, validação de verticalidade).
- Nova cena de raid (substituindo/estendendo `TestRoomScene`), `src/shared/routes.ts`.
- `src/game/systems/ExtractionSystem.ts`, relógio de raid e condições de fim.
- `src/shared/state.ts`/`events.ts` (proximidade de extração, status da run).
- UI de mapa/extração e tela de resultado.

**Critérios de aceite resumidos:**

- 1 setor procedural com salas irregulares/altas, 2 extrações em ramos distantes e 1 sala trancada com loot superior.
- Seed reproduzível; layout não quebra o grapple nem prende o player.
- Extração ativa retorna loot ao stash; morte perde o loot da mochila conforme a regra inicial.
- Relógio de raid e status (`idle`/`active`/`extracted`/`dead`) publicados no Event Bus.
- Testes de geração/validação e build passando.

### 7.8 Bloco 7 — Progressão e base

**Dependências:** stash/loadout, loot, extração/morte, persistência.

**Áreas prováveis:**

- UI de base/stash/loadout em React.
- Persistência local (ou backend futuro) e migração de save.
- Progressão de equipamentos/loot e regras de morte.
- `src/shared/state.ts`/`events.ts` para metaestado.

**Critérios de aceite resumidos:**

- Stash e loadout persistem entre sessões; itens extraídos aparecem na base.
- Morte aplica a perda configurada sem corromper o save.
- Progressão mínima de equipamentos/loot demonstrável.
- Nenhuma lógica de gameplay no React; tudo via Event Bus.

---

## 8. Como iniciar a próxima sessão

1. Ler os documentos da seção 1, nesta ordem.
2. Rodar `git status` e `git log --oneline -5`; verificar se há mudanças não commitadas ou trabalho do usuário que não deve ser sobrescrito.
3. Rodar `npm ci` (se necessário), `npm run typecheck`, `npm run test:run` e `npm run build` para confirmar a linha de base.
4. **Não renomear** documentos nem caminhos canônicos. O handoff atual é `docs/handoff v0.2.md`; o v0.1 está arquivado em `docs/old/`.
5. **Não tocar** em `art-raw/`, `scripts/assets/` ou PNGs; esse fluxo é do Antigravity.
6. Usar subagentes com o modelo definido em `agents.md`/plano: `opencode-go/deepseek-v4.1-flash`, reasoning `max`; fallback para `high` se a variante não existir. Não trocar silenciosamente.
7. Criar um plano curto antes de implementar, com arquivos, dependências e critérios de aceite. Para mudanças grandes, dividir em pacotes e definir propriedade de arquivos.
8. Implementar com TypeScript strict, sem `any` na API pública; manter React/Phaser desacoplados.
9. Atualizar `docs/plano_implementacao_etapa_1.md` (ou criar o plano do próximo bloco), `docs/relatorio_etapa_1.md` e este handoff ao concluir.
10. Rodar a validação; revisar `git status`; commitar com mensagem descritiva e fazer `git push origin main`. O Pages publica automaticamente.
11. Informar ao usuário a etapa publicada e a URL.

**Antes do push:** confirmar que `public/assets/` contém apenas o catálogo e os PNGs aprovados, que `art-raw/`/`scripts/assets/` não receberam mudanças não intencionais e que os documentos protegidos estão intactos (`git diff`).

---

## 9. Pendências imediatas

- **Primeiro PNG real:** entregar um asset (provavelmente `char_operator_head` ou o rig completo), atualizar o catálogo para `available:true` e validar o caminho de carregamento, dimensões, pivot/sockets, badge `LOADED` e ausência de 404. Esse caminho ainda não foi testado com arte real.
- **Decisão de próximo bloco:** iluminação/FoW/lanterna (primeiro bloco visual) **ou** inventário/peso real + stash. A documentação não numera uma Etapa 2; a escolha é do usuário. A sugestão deste handoff é iluminação depois do primeiro PNG, porque ela muda a leitura de todo o resto.
- **Feel do grapple:** ajustar em playtest com mouse real (velocidade do balanço, damping, sensibilidade da roda, legibilidade da corda). Os valores atuais são de protótipo.
- **Code splitting:** avaliar `manualChunks`/dynamic import para o bundle > 500 kB quando o escopo crescer.
- **Label `ALCANCE`:** decidir se vira valor dinâmico ou continua estático; se mudar o alcance, atualizar `GRAPPLE.maxRange`, HUD, README, plano e handoff.
- **Collider vs silhueta:** reavaliar a largura de 22 px em playtest; se mudar, atualizar `PLAYER_PHYSICS`, pose, testes e docs.
- **Teste do caminho de falha:** simular um PNG ausente com `available:true` e confirmar fallback + `failedKeys` + status `FAILED` no lab.

---

## 10. Arquivos-chave

| Área | Arquivos |
|---|---|
| Regras | `agents.md` |
| Fontes da verdade | `docs/gdd-preliminar.md`, `docs/especificacao-tecnica.md` |
| Plano e relatório | `docs/plano_implementacao_etapa_1.md`, `docs/relatorio_etapa_1.md` |
| Catálogo | `public/assets/asset_catalog.json` |
| Boot/loader | `src/game/assets/bootstrap.ts`, `catalogLoader.ts`, `catalogValidator.ts`, `fallbackFactory.ts`, `src/game/scenes/BootScene.ts` |
| Rig/player | `src/game/entities/Player.ts`, `PlayerRig.ts`, `src/game/entities/rig/rigMath.ts` |
| Movimento/mira | `src/game/systems/LocomotionSystem.ts`, `AimSystem.ts`, `WeightSystem.ts` |
| Grapple | `src/game/systems/GrappleSystem.ts`, `grappleMath.ts` |
| Sala/lab | `src/game/scenes/TestRoomScene.ts`, `LabScene.ts` |
| HUD/UI | `src/ui/hud/DebugHud.tsx`, `src/ui/lab/**`, `src/ui/hooks/**` |
| Contratos | `src/shared/state.ts`, `events.ts`, `gameBus.ts`, `routes.ts`, `assets.ts` |
| Testes | `tests/*.test.ts` (6 arquivos, 67 testes) |

---

## 11. Resumo em uma frase

A Etapa 1 entrega uma base jogável e inspecionável, 100% fallback, com operador de 114 px, movimento/mira/grapple toggle de 1024 px com raycast direcional, sala de teste, Asset Lab, HUD e 67 testes; o próximo passo é integrar o primeiro PNG real e então escolher entre iluminação/FoW e inventário/peso real, sem quebrar os contratos acima.
