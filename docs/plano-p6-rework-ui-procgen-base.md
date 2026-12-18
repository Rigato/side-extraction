# Plano Conjunto — Onda P6: Rework da UI (Tarkov × Zero Sievert), Refinamento Profundo de Procgen e Revitalização Visual da Base 2D

**Data:** 2026-12-18  
**Base de código:** `4493114` (`origin/main`)  
**Estrutura:** dividido em **3 ondas sequenciais independentes (P6.1, P6.2 e P6.3)** para manter contexto limpo, baixo risco de regressão e máxima economia de cota no OpenCode.

**Responsáveis:**
* **Planejador Master / Diretor de Arte (Antigravity):** auditoria completa, especificação das 3 ondas e upgrade IA HD 3× do conjunto arquitetural da Base (`bg_base_bunker` + `tile_base_floor/wall/platform` — 2 chamadas Nano Banana, 100% plug-and-play para a P6.3).
* **Engenharia e Orquestração (OpenCode):** implementação em `./src/**` e `./tests/**` exclusivamente via subagentes nos modelos padrão (`opencode-go/hy4-flash#high` ou `opencode-go/deepseek-v4.1-flash#high`, **sem modo Fast**), validação dos gates (`typecheck`, `test:run`, `build`) e `git push origin main` ao final de cada onda.

---

# ONDA P6.1 — Rework Completo e Limpeza Tática da UI (Tarkov × Zero Sievert)

**Regra de ouro:** **PRESERVAR 100%** todas as funcionalidades das P5.1–P5.12 (Base 1 totem = 1 UI, Drag-and-Drop total para equipar/desequipar/mods/largar no chão, Container unificado com Caixa âmbar em cima + Mochila ciano embaixo, `Ctrl+Clique` auto-equip, `DESCARREGAR` arma, Vitais em raid, Pet oculto quando `!petUnlocked`, slots `N/A` omitidos e ícones retangulares grandes). O foco aqui é **cortar excesso, redundância, textos verborrágicos e vazamentos de debug/engenharia**.

## 1. Remoção de Vazamento Técnico / Debug da UI Normal
* `src/ui/inventory/InventoryOverlay.tsx:145`: remover badge `REV 00X`.
* `src/ui/inventory/ItemDetails.tsx:774–776`: remover exibição do `instanceId` bruto abaixo do nome do item.
* `src/ui/raid/ResultOverlay.tsx:197, 235–240, 398–405`: remover `defId` técnico na lista de itens perdidos e remover `SEED` do card principal `StatCell` (trocar por métrica útil ao jogador, ex.: Valor Extraído / Bioma).
* `src/ui/hud/RaidStatus.tsx:310–315`: remover `SEED` do topo central do HUD normal (mover/manter só no `DebugDrawer` / `?test=1`).
* `src/ui/hud/DebugHud.tsx:545–558`: esconder o botão permanente `[F3] DBG` em raid normal (a tecla `F3` continua abrindo o drawer normalmente; mostrar botão apenas em `?test=1`/`?debug=1`).
* `src/ui/hud/WeaponPanel.tsx:204–209, 296–301`: remover `DISP {spreadDeg}°` e o texto morto `0–12°` do HUD de combate.
* `src/ui/base/BaseHud.tsx:40–45`: trocar `ABRIGO // BASE 2D` por `ABRIGO`.
* `src/ui/menu/MainMenuOverlay.tsx:123–125, 234–237`: remover `// NOIR INDUSTRIAL` do eyebrow e o rodapé técnico sobre `principal, backup e cópia de corrupção isolados`.
* `src/ui/settings/SettingsOverlay.tsx:305–309, 420–425, 511–516`: remover menções a chaves `localStorage` e `cmd:resetSave`.

## 2. Eliminação de Duplicações Estruturais
* **Barras de peso duplicadas:** remover `<ThinWeightBar />` do rodapé de `InventoryOverlay.tsx:199` e `<SegmentedBar>` de peso do rodapé de `ContainerOverlay.tsx:158–171` (a `ThinWeightBar` dentro do `InventoryWorkspace` é a única fonte visual!).
* **Botões destrutivos no inventário:** remover `<HardResetAction />` e `RESET SAVE` do rodapé de `InventoryOverlay.tsx:202–234` (reset de save já existe em `SettingsOverlay` e no Menu Principal).
* **Áudio / Config duplicados no HUD de raid:** remover os sliders permanentes `AudioControls` de `DebugHud.tsx:543` e o botão `CFG` duplicado, deixando **1 ponto único limpo** no HUD (`CONFIG [F10]` + mute discreto).
* **`QUICK-STACK` na raid:** em `InventoryWorkspace.tsx:2037–2046`, só renderizar o botão `QUICK-STACK` quando `stashAvailable === true`.
* **`WeaponBench` em `ItemDetails.tsx`:** remover o preview duplicado + segunda fileira de mini-sockets (`L393–428`) que repete os sockets interativos logo abaixo; integrar o botão `DESCARREGAR` sem repetir o rótulo `MUNIÇÃO NO CARREGADOR` (`L364–391`) e ocultar/suavizar quando `0`.
* **`DeathOverlay.tsx`:** remover o parágrafo de 6 linhas (`L51–58`) que repete os 4 cards da política de morte e remover os 3 mini-cards de preenchimento (`HP: 0`, `KIA`, `RESPAWN: PRONTO`, `L87–100`).
* **`ResultOverlay.tsx`:** remover a legenda duplicada `BAIXAS · TEMPO · SEED` (`L243–253`) e compactar o cabeçalho (de 5 linhas para 2 linhas limpas).
* **`SettingsOverlay.tsx`:** manter apenas **1 botão de fechar** (`FECHAR [ESC]`, já que tudo aplica em tempo real) e só expandir o diagnóstico de eixos do Gamepad (`L443–482`) quando `input.connected === true`.

## 3. Enxugamento Estético (Tarkov × Zero Sievert)
* **HUD de Raid (`DebugHud`, `RaidStatus`, `WeaponPanel`, `BossHealthBar`):**
  * `RaidStatus`: remover `RAID // RELÓGIO`, compactar badges (`RISCO` compacto, sem quebrar linha sobre a `BossHealthBar`), unificar avisos repetidos de Extração Ruidosa (`L344–360`) e Silenciosa (`L419–442`).
  * `VitalsCluster`: remover sufixo `{beltSlots}×1` do cinto; mostrar badge de peso só quando `PESADO`/`CRÍTICO` ou sprint bloqueado.
  * `WeaponPanel`: remover `ARMA // DOCK` e `R = RECARGA` fixo (mostrar badge só ao recarregar/sem munição); durabilidade como barra fina discreta (destaque só `< 50%`/travada); 5 pips minimalistas pros mods acoplados.
  * `BossHealthBar`: compactar nome + fase + `hp/maxHp` na mesma linha.
* **Inventário, Equipamento & Container:**
  * `InventoryOverlay` e `ContainerOverlay`: cortar `eyebrow` genérico, `subtitle` tutorial e badges redundantes no header (ex.: `W×H` repetido 3 vezes no Container, `X NA MOCHILA`, `X NO CINTO`, `COFRE PET X/Y` no header). Trocar `ESC TAMBÉM FECHA` por `FECHAR [ESC]`.
  * `InventoryOverlay` rodapé: remover os 2 parágrafos longos (incluindo o texto desatualizado "clique na célula para mover"!) e manter apenas 1 linha limpa de atalhos reais (`ARRASTAR · CTRL+CLIQUE · DUPLO CLIQUE · SOLTAR FORA = CHÃO`).
  * `OperatorPreview` & `EquipmentSlotCard`: remover duplicação dos dados do equipamento no retrato (manter retrato limpo + proteção total); remover badges `EQP`/`VAZIO`/`S1`/`S2` redundantes (manter só `ATIVO` na arma selecionada).
  * `StoragePanel`: cabeçalho compacto (`{used}/{total} · {weight}`, botões `ORDENAR` / `QUICK-STACK` sem colchetes ornamentais).
  * `OperatorVitals` & `PetSafePanel`: remover título/badge `VITAIS DO OPERADOR` / `EM CAMPO` e `%` redundante; compactar `PetSafePanel` para `COFRE PET` + `SEGURO` + `{used}/{total}` (regras no tooltip).
  * `ItemDetails`: unificar `BANCADA // INSPEÇÃO` + `BANCADA // ARMA`; remover textos tutoriais fixos (`modHint`, parágrafos do Cofre Pet, subtítulos redundantes de Reparo/Desmontar/Largar); reduzir ícone do `DisassembleAction` para `16×16`.
* **Base & Talentos (`BaseOverlay`, `TraderPanel`, `CraftingPanel`, `ExpansionPanel`, `InfirmaryPanel`, `SkillTreeOverlay`):**
  * Remover badge `COFRE PET` duplicado no header do `BaseOverlay`, compactar cabeçalho do seletor de destino e cards de bioma; enxugar headers internos de `TraderPanel`, bloco tutorial de 3 linhas e texto `FALTAM` duplicado de `CraftingPanel`, rodapé repetitivo de ala desbloqueada em `ExpansionPanel`, layout da cura gratuita e botões de buff em `InfirmaryPanel`, e duplicação de nível/pontos + texto hardcoded do footer em `SkillTreeOverlay`.

---

# ONDA P6.2 — Refinamento Profundo da Geração Procedural de Levels (100% Determinístico)

**Arquivos principais:** `src/shared/procgen/roomTemplates.ts`, `src/shared/procgen/graphBuilder.ts`, `src/shared/procgen/sectorBuilder.ts`, `src/shared/procgen/validation.ts`, `src/game/systems/tacticalAiMath.ts`, `src/game/scenes/roomProps.ts`, `src/shared/biomeHazardMath.ts`, `src/game/scenes/RaidScene.ts`.

1. **Cobertura Tática Real + Fix de `feature.kind === 'cover'`:**
   * Separar `feature.kind` entre `'ledge'`/`'platform'` (plataformas `metal` one-way) e `'cover'` real (blocos/muretas sólidas de piso/mezanino que realmente bloqueiam linha de tiro!).
   * Corrigir `findCoverPoint` (`tacticalAiMath.ts:1365–1381`) para filtrar alinhamento vertical (`Math.abs(feature.y - self.y) <= 48`), impedindo que inimigos no piso tentem "se abrigar" embaixo de plataformas no teto.
   * Adicionar pares espaçados de **cobertura tática de piso** (incluindo meia-cobertura agachável ~`32–36 px` onde agachar protege e em pé atira por cima!) em salas de combate (`hall`, `ambush`, `extraction`).
   * Segmentar superfícies caminháveis em `collectSurfaces` quando há obstáculos sólidos `wall` no piso, para patrulhas respeitarem barreiras físicas.
2. **Conectar `hazard_basin` e `features` a Hazards Reais:**
   * Fazer `planHazardProps` (`roomProps.ts`) e `generateBiomeHazardZones` (`biomeHazardMath.ts`) consumirem `room.features`: salas com `hazard_basin` (ex.: `bridge_hazard`) recebem **obrigatoriamente** óleo+barril (no industrial) ou zona de hazard do bioma (`broken_glass`/`water_electrified`/`toxic_gas`) sob a ponte!
   * Posicionar barris explosivos de forma inteligente próximos a coberturas/gargalos de combate (respeitando folga de spawn e portas), e permitir 0–1 barril em salas táticas também fora do bioma industrial quando fizer sentido.
3. **Diferenciação Real de Templates + Rotas de Grappling Hook (`grapple_lane`):**
   * Dar assinaturas geométricas distintas aos templates que hoje compartilham o mesmo código em `generateTemplateContent`:
     * `ambush_u`: fosso central com duas varandas laterais elevadas de fogo cruzado;
     * `extraction_well`: cobertura superior/aba contra fogo vindo do poço vertical;
     * `extraction_open`: barricadas táticas laterais nos dois acessos;
     * `extraction_sublevel`: plataformas de controle elevadas vigiando a entrada inferior.
   * Adicionar feature opcional **`grapple_lane`** (viga/passarela alta de flanco a `4–6 tiles` do piso, sem escada obrigatória, fora da rota crítica validada) em salas amplas (`hall_tall`, `atrium_grand`, `bridge_hazard`, `gallery_split`) — recompensando o uso do Grappling Hook para flanquear inimigos ou alcançar loot elevado!
4. **Corredores `stitch-*` Vivos + `roomTheme` Funcional + Ritmo de Iluminação:**
   * Criar perfis determinísticos para `stitch-*` (ex.: *bulkhead/airlock* com luminária + placa direcional; *passagem tática* com cobertura baixa; *poço técnico* com `fx_smoke` e cabos) e liberar `planCeilingProp`/`planWallProp` em `corridor` com cadência controlada.
   * Introduzir `roomTheme` determinístico por sala (`control`, `storage`, `utility`, `medical`, `security`) que coordena: (a) props temáticos de piso/parede, (b) viés coerente do `LootCrateProfile` dos containers da sala, (c) cadência de luminárias de teto proporcional à largura da sala (**1 luminária a cada 8–10 tiles**, eliminando salas grandes sem luz!), e (d) `wispPoints` ancorados em `hazard_basin`/`shaft`/tubulações.
5. **Posicionamento Inteligente de Inimigos:**
   * Arquétipos ranged/táticos (`corporate`, `researcher`) priorizam mezaninos/overwatch quando presentes; arquétipos de pressão/CQB (`scavenger`, `mutant_stalker`, `mutant_brute`) priorizam piso/cobertura próxima às entradas.
   * Orientar `facing` inicial em direção à porta de entrada mais próxima do spawn no grafo (em vez de `rng() < 0.5` olhando para a parede!).
6. **Macro-Topologia Menos Previsível + Recompensa Atrás de Barricadas Frágeis:**
   * Permitir espelhamento determinístico esquerda/direita das folhas elevadas por seed (`vault` à esquerda ou à direita, mantendo 100% da validação da malha 2×5).
   * Garantir que **toda** sala selada por parede frágil (`kind: 'fragile'`) contenha recompensa tangível garantida (container temático `military`/`tech`/`medical` ou atalho real de ≥2 arestas economizadas ou o `silentTrigger`).

---

# ONDA P6.3 — Revitalização Visual Completa da Base 2D (Arte IA Antigravity + Cena OpenCode)

## 1. Arte IA (Território do Antigravity — 2 chamadas Nano Banana, 100% plug-and-play)
* **Upgrade IA HD 3× de 4 assets da Base** (removendo `"ai-upgrade-pending"`, mesmas chaves/dimensões/paths no `asset_catalog.json`):
  1. `bg_base_bunker` (`216×96 → 648×288` HD 3×) — painel de fundo industrial subterrâneo detalhado com vigas, armários de fundo, tubulações e luz âmbar aconchegante.
  2. `tile_base_floor`, `tile_base_wall`, `tile_base_platform` (`48×48 → 144×144` HD 3×, 1 prancha `3×1`) — concreto reforçado, placas metálicas rebitadas e passarela gradeada da Base.

## 2. Refinamento da `BaseScene.ts` e `baseSceneMath.ts` (Território do OpenCode)
Usando **exclusivamente** assets já presentes no `asset_catalog.json` (`available: true`):
1. **Camadas de Parallax e Fim do Vazio Vertical (`y = 120..840`):**
   * Substituir as listras chapadas de `Graphics` por camadas reais com `setScrollFactor`: `bg_industrial_arches` (`0.25`, tint quente escuro), `bg_industrial_pipes` (`0.45`), `bg_industrial_machinery` (`0.65`) e `bg_base_bunker` (`1.0`, posicionado com riqueza visual acima do piso) + teto estrutural sólido usando `tile_base_wall`/`prop_pipes`/`prop_vent_duct`/`prop_cables` e `prop_light_fixture`.
2. **Iluminação Atmosférica por Ala + Vinheta:**
   * Substituir círculos/elipses chapados por `prop_light_fixture` + `light_fixture_cone` + `light_glow_soft` + `fx_atmosphere_vignette` (sutil na câmera):
     * **Ala 1 (Abrigo):** âmbar quente e acolhedor;
     * **Ala 2 (Oficina):** âmbar-ferrugem/solda industrial;
     * **Ala 3 (Médica/Drone/Arena):** ciano clínico no Médico/Drone e pulso vermelho-âmbar no Portão da Arena.
   * Escurecer visualmente Alas 2 e 3 enquanto estiverem bloqueadas (overlay escuro suave até construir).
3. **Portas Blindadas Reais Entre Alas (`x = 1200` e `x = 2160`):**
   * Substituir as barras marrons de `20 px` por `prop_vault_door` + `prop_keycard_reader` com LED de status (vermelho quando Ala bloqueada; verde/ciano quando desbloqueada).
4. **Grounding, Vida Ambiente e Clareza de Estações:**
   * **Sombras de contato** suaves (`ellipse` escura baixa no piso) sob cada NPC, cada estação e o jogador.
   * **NPCs vivos:** micro-animação *breathing* (`scaleY` / `y` suave em senoide) e flip horizontal (`flipX`) para olhar na direção do jogador quando ele se aproxima!
   * **Partículas sutis de ambiente:** poeira flutuante (`fx_dust_mote`) e névoa leve (`fx_fog_wisp`) nos feixes de luz.
   * **Acabamento das 6 plataformas:** adicionar `tile_platform_endcap_l` / `tile_platform_endcap_r` + set dressing leve (`prop_crate`, `prop_base_ammo_crate`, `prop_sign_industrial`).
   * **Distinguir `base_terminal` da `stash`:** trocar a textura do `base_terminal` (`baseSceneMath.ts:201`) de `prop_locker` para **`prop_terminal`** (já existe em HD 3× no catálogo!).
   * **Placas de Ala e Foco `[E]`:** baixar os títulos de Ala de `y = 168` (fora da visão no piso!) para altura legível em câmera (`y ≈ 560–620`, em moldura metálica discreta), mostrar rótulos das estações de forma mais limpa e dar destaque visual (pulso no glow/seta) à estação atualmente focada pelo `[E]`.

---

## Critérios de Aceite Gerais (Ao Fim de Cada Onda P6.1 / P6.2 / P6.3)
1. Zero regressão nas features P5.1–P5.12.
2. Fronteiras arquiteturais mantidas (`src/shared/**` puro; `src/ui/**` sem Phaser; determinismo sem `Math.random`).
3. `npm run typecheck`, `npm run test:run` e `npm run build` passando com 0 falhas e 0 `skip`.
4. `git status` limpo apenas em `./src/**` e `./tests/**` (sem commitar `docs/`), commit descritivo e `git push origin main`.
