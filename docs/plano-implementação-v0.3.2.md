# Plano de Implementação — v0.3.2 (fechamento da v0.3.x)

> **Projeto:** Side Extraction
> **Etapa:** v0.3.2 — Rework de UI de inventário/loot + slots de equipamento (armor/belt/backpack)
> **Versão do plano:** 1.0
> **Data:** 2026-12-09
> **Status:** aprovado pelo usuário em 2026-12-09 (decisões de layout e políticas abaixo); execução autorizada
> **Fontes:** `./AGENTS.md`, `./docs/handoff v0.3.md`, `./docs/plano-implementação-v0.3.md`, `./docs/gdd-preliminar.md`, `./docs/especificacao-tecnica.md` (protegidos).
> **Propósito:** última rodada funcional antes do wrap-up da v0.3.x e do handoff v0.4.

---

## 0. Decisões (usuário, 2026-12-09)

| ID | Decisão |
|---|---|
| E1 | **TAB na raid = foco na raid**: zero menções a stash (o mecanismo `stashAvailable` da v0.3.1 já trava; a UI agora remove a coluna e reorganiza). Abrigo/sala de teste: mesma UI + stash. |
| E2 | **Layout B refinado** (mockup + correção do usuário): faixa de equipamento no topo (ARMA1 · ARMA2 · ARMADURA · CINTO · MOCHILA); grade da mochila ao centro; **armazenamento do cinto ABAIXO da mochila**, levemente separado, com indicador sutil coerente ("CINTO // ARMAZENAMENTO"), exibido só com cinto equipado; bloco da mochila com indicador equivalente ("MOCHILA // ARMAZENAMENTO"), exibido só com mochila equipada; coluna de detalhes FIXA à direita (sem resize ao selecionar; estado vazio com placeholder); **mods de arma só aparecem quando o item selecionado é uma arma**; peso em barra fina discreta. |
| E3 | **Novos slots de equipamento**: `armor` (Body Armor — redução de dano de inimigos, **25% fixo**, constante nomeada, sem durabilidade nesta rodada), `belt` (Cinto — armazenamento vestível extra, **somente slots 1×1**, básico = 3 slots), `backpack` (a **mochila vira item equipável** — mecanismo nesta rodada; tamanhos/tipos variados ficam para a v0.4). |
| E4 | **Política de morte**: itens EQUIPADOS (armas, armadura, cinto, mochila) permanecem com o personagem; conteúdos da mochila → kit padrão (regra atual); **conteúdo do cinto se perde (esvazia)** — coerente com "armazenamento vestível perde o conteúdo". `lost[]` da tela de resultado passa a incluir também o conteúdo do cinto. |
| E5 | **Save novo**: armadura e cinto básicos **na stash** (o jogador equipa — ensina a UI); mochila básica **equipada** (preserva a experiência atual 8×6). Migração v3→v4 idem (aditiva: adiciona armadura+cinto básicos à stash se ausentes, equipa mochila básica). |
| E6 | **UI de loot de caixa repensada**: duas grades lado a lado (CAIXA ⟷ MOCHILA) com drag livre **nos dois sentidos** (guardar na caixa também, com swap atômico); SEM lista de itens, SEM "pegar tudo", SEM botões de fechar duplicados — um único **FECHAR amarelo** embaixo; peso fino no rodapé. |
| E7 | **Subagentes**: `opencode-go/deepseek-v4.1-flash#high` (reasoning `high`, mudança a pedido do usuário para esta rodada em diante); fallback `#max` indisponível? Não — se `#high` não existir, reportar; nunca trocar silenciosamente. |
| E8 | Registração (não implementar): os **blocos de cenário mais claros** que o usuário esperava atravessar são mecânica futura (terreno atravessável/escalável com diferenciação visual) — vai para o handoff v0.4 como direção. |

Peso: o conteúdo do **cinto conta no peso carregado** (armazenamento no personagem, como a mochila); itens EQUIPADOS não contam (mesma regra das armas).

---

## 1. Objetivo

Ao final da v0.3.2, no ambiente publicado:

1. TAB na raid: operador equipado (2 armas, armadura, cinto, mochila) + grades mochila/cinto com indicadores sutis + detalhes fixos com mods contextuais; nada de stash.
2. Equipar/desequipar armadura, cinto e mochila funciona (da mochila ou da stash, quando disponível); armadura reduz 25% do dano recebido; cinto básico dá 3 slots 1×1; mochila básica equipável mantém 8×6.
3. Abrir uma caixa: grades caixa ⟷ mochila com drag bidirecional e swap; um botão fechar; peso discreto; sem listas/pegar-tudo.
4. Save v4 persiste equipamento; migração v3→v4 aditiva; morte mantém equipamentos, perde conteúdos (mochila→kit; cinto→vazio).
5. Baseline: suíte completa verde; QA de navegador dos fluxos novos + regressões (`/?test=1`, `/?lab=1`, ciclo de run).

---

## 2. Escopo

**Dentro:** E1–E6 (acima) + constantes/loot tables dos itens novos (armadura em `corporate_loot`/`rare_crate`; cinto em `common_crate`/`scavenger_loot` — pesos nomeados, ajustáveis).

**Fora:** mochilas de tamanhos diferentes, durabilidade de armadura, FoW/iluminação, granada, arte PNG, code splitting, a11y focus trap, base Terraria-like, terreno atravessável (E8 — direção v0.4).

**Arte/catálogo:** intocados; placeholders procedurais para os novos itens (o sistema de fallback desenha por `width/height` do catálogo... itens de inventário NÃO usam catálogo — já usam cor/estilo por categoria; manter o padrão existente de `ItemCard`).

---

## 3. Contratos (WP0 congela)

### 3.1 `items.ts`

```ts
export type ItemCategory = ... | 'equipment';
export type EquipmentSlotId = 'armor' | 'belt' | 'backpack';
export interface EquipmentDef {
  slot: EquipmentSlotId;
  damageReduction?: number;   // armor: 0.25
  beltSlots?: number;         // belt: 3
  backpackGrid?: GridSize;    // backpack: { w: 8, h: 6 }
}
// ItemDef ganha equipment?: EquipmentDef (padrão do ItemDef atual).
```

Novos `ITEM_DEFS`:

| ID | Nome | Grade | Peso | Equip |
|---|---|---|---|---|
| `equip_body_armor_basic` | Colete Balístico | 2×2 | 4,0 | `{ slot:'armor', damageReduction:0.25 }` |
| `equip_belt_basic` | Cinto Tático | 2×1 | 0,8 | `{ slot:'belt', beltSlots:3 }` |
| `equip_backpack_basic` | Mochila Padrão | 2×2 | 1,0 | `{ slot:'backpack', backpackGrid:{w:8,h:6} }` |

`ContainerId` ganha `'belt'`. `InventoryUiState` ganha `belt: BeltUiState | null` (`{ grid: InventoryGrid; slots: number }`; null sem cinto) e `loadout` passa a carregar `equipment: Record<EquipmentSlotId, ItemInstance | null>` (extensão de `LoadoutState`).

### 3.2 Save v4 (`persistence.ts`)

`SAVE_VERSION = 4`; chave física inalterada. `SaveV4 = SaveV3 com loadout.equipment`. `parseSave` migra v1→v2→v3→v4: `equipment.backpack = instância nova de equip_backpack_basic` (ids sem colisão), `armor/belt = null`, e **aditivo**: `equip_body_armor_basic` + `equip_belt_basic` entram na stash (autoPlace) se ausentes. `createDefaultSave`: idem + armadura/cinto na stash, mochila equipada.

### 3.3 `events.ts`

| Evento | Direção | Payload |
|---|---|---|
| `cmd:equipEquipment` | React → Phaser | `{ instanceId: string; slot: EquipmentSlotId }` |
| `cmd:unequipEquipment` | React → Phaser | `{ slot: EquipmentSlotId }` |
| `cmd:moveContainerItem` | React → Phaser | `{ direction: 'toBackpack' \| 'toContainer'; instanceId: string; x?: number; y?: number }` |

- `cmd:moveItem` passa a aceitar `ContainerId` = `'stash' | 'backpack' | 'belt'` (regras de belt em §3.4).
- **Removidos:** `cmd:takeLoot`, `cmd:takeAllLoot` (o fluxo de lista/pegar-tudo morre com a UI nova); `cmd:closeContainer` permanece (único FECHAR).

### 3.4 Regras puras (WP0 stubs → Onda 1 implementa)

- `inventoryMath`: colocação em **belt aceita somente itens `grid 1×1`** (guard em `canPlace` parametrizado por container ou `canPlaceInBelt`); peso carregado = `sumWeight(backpack) + sumWeight(belt)`; `moveItem` com belt segue atômico/rollback.
- `combat`: `applyArmorReduction(damage, reduction)` puro (multiplicativo, clamp ≥ 0) + constante `BODY_ARMOR_BASIC_REDUCTION = 0.25` (ou no `EquipmentDef`, ver §3.1).
- `containerMath` (novo, puro): `moveOrSwapBetweenGrids(from, to, instanceId, x?, y?)` atômico nos dois sentidos (container↔mochila), respeitando o limite de peso quando o destino é a mochila (ratio ≤ 1,2) e sem alterar nada em falha.

### 3.5 Loot tables (`loot.ts`)

- `corporate_loot` += `equip_body_armor_basic` (7%); `rare_crate` += `equip_body_armor_basic` (8%); `common_crate` += `equip_belt_basic` (8%); `scavenger_loot` += `equip_belt_basic` (6%). Pesos re-normalizados, nomeados.

### 3.6 Fixtures/testes

`tests/fixtures/etapa4.ts` (save v4, loadout com equipment, belt grid, instâncias dos 3 itens); atualizar os testes quebrados pelos contratos (listar cada edição; WP0 é serial).

---

## 4. Ondas

```text
Onda 0 (serial)   WP0  Contratos: items/equipment, LoadoutState, SaveV4, eventos, belt em ContainerId,
                   combat armor stub, containerMath stub, loot tables, fixtures
Onda 1 (4 paralelos, disjuntos)
  WP1  InventorySystem: equip/unequip equipment, belt como 3ª grade (1×1), peso, morte (E4), save v4 real
  WP2  LootSystem/InteractionSystem: transferência container↔mochila (cmd:moveContainerItem, swap atômico),
       remoção do fluxo takeLoot/takeAllLoot, containerMath implementado
  WP3  UI InventoryOverlay rework (Layout B refinado E2) + components de equipamento + view math
  WP4  UI ContainerOverlay rework (E6) + view math
Onda 2 (serial)   WP5  Integração: cenas (armor no caminho de dano do Player/CombatSystem, belt no
       WeightSystem ratio, containers novos na cena, DeathOverlay copy, StatePublisher, remoção de
       handlers antigos de takeLoot)
Onda 3 (paralelos read-only)  WP6 QA navegador   WP7 revisão adversarial
Onda 4 (contingência)         WP8 correções por dono
Onda 5 (serial)   Orquestrador: gate final, relatório v0.3.x, handoff v0.4, commit, push
```

**Modelo dos subagentes: `opencode-go/deepseek-v4.1-flash#high` (E7).** Máx. 4 paralelos na Onda 1; integração serial; gates entre ondas (typecheck + suíte + build); checkpoints locais; push único no final.

---

## 5. Especificação por WP (resumo de aceite)

### WP0 — Contratos (serial)
§3 completo compilando; 474+… suíte existente atualizada onde quebrar (listar tudo); `architectureBoundary` verde; stubs de `applyArmorReduction`/`containerMath`/`canPlaceInBelt` com assinaturas congeladas.

### WP1 — InventorySystem (game, testável com fake bus)
- `cmd:equipEquipment/unequipEquipment`: equipa do backpack/stash (respeitando `stashAvailable`), swap de item equipado (volta para a mochila), publish + save.
- Belt: 3ª grade com restrição 1×1 (usar o guard puro); `cmd:moveItem` com 'belt' em todos os sentidos; peso total mochila+cinto no ratio; `InventoryUiState.belt` publicado.
- Morte (E4): equipamentos mantidos; mochila → kit (atual); **cinto esvazia**; `computeLost` estendido para incluir o cinto (recebe os dois grids).
- Save v4 real: `createSaveData` grava equipment + backpack/belt reais; boot carrega tudo; grant de kit básico: munição/medkit `autoPlace` agora tenta mochila (sem cinto) — fallback stash; **sem cinto equipado o belt é null na UI**.
- Testes novos (~25+): equip/unequip/swap, belt 1×1, peso, morte E4, save v4 round-trip/migração já cobertos no WP0 (aqui os de sistema).

### WP2 — Container↔mochila (game + puro)
- `containerMath.moveOrSwapBetweenGrids` implementado (+testes: move, swap atômico nos dois sentidos, falha por peso sem mutação, célula ocupada sem alvo → falha clara).
- `InteractionSystem`/`LootSystem`: handler de `cmd:moveContainerItem` contra o container ABERTO; container content é `ContainerLoot` (estado do container) — mover para a mochila via `InventoryPort`; guardar na caixa remove da mochila e grava no container; publicar `container:state` + `inventory:state` após cada transferência.
- Remover fluxo antigo: handlers de `cmd:takeLoot`/`cmd:takeAllLoot` (evento já removido no WP0); "pegar tudo" deixa de existir.
- Container continua Interactable com `E`; conteúdo determinístico por seed (inalterado).

### WP3 — InventoryOverlay rework (UI)
- Layout B refinado (E2): faixa de equipamento no topo (5 slots: ARMA1/ARMA2/ARMADURA/CINTO/MOCHILA, cards com nome+peso, slots vazios com placeholder); MOCHILA // ARMAZENAMENTO ao centro (só com mochila equipada — sem mochila: aviso "SEM MOCHILA EQUIPADA" no lugar da grade); CINTO // ARMAZENAMENTO abaixo, levemente separado, indicador sutil coerente (só com cinto); coluna ITEM // DETALHES **largura/altura fixas** sempre presente (placeholder quando nada selecionado — zero resize); **seção de mods dentro dos detalhes só quando o selecionado é arma**; barra de peso fina no rodapé; stash: coluna extra apenas quando `stashAvailable` (abrigo/test) — raid sem nada de stash.
- Reuso: `InventoryGrid`/`ItemCard`/`usePointerDrag`/`inventoryCommands` existentes; novos componentes em `src/ui/equipment/**` (SlotCard etc.) + `inventoryViewMath` estendido (visibilidade belt/backpack, mods contextuais) + testes.
- Comandos: equip/unequip equipment; seleção por clique; drag mochila↔belt (belt aceita 1×1 — ghost/preview já suportam footprint).
- `BaseOverlay`: adaptar ao mesmo contrato (stash destravada + equipamento) sem quebrar o fluxo existente.

### WP4 — ContainerOverlay rework (UI)
- E6: header (título da caixa), grades CAIXA (8×4) ⟷ MOCHILA lado a lado com drag bidirecional (reuso de `usePointerDrag`; drop em célula ocupada → swap atômico via `cmd:moveContainerItem`), SEM lista de itens, SEM pegar tudo, peso fino no rodapé, **um único FECHAR amarelo** embaixo (`cmd:closeContainer`); ESC continua fechando (teclado).
- Belt NÃO aparece no overlay de container (decisão: manter o foco caixa↔mochila; cinto gerencia-se no TAB).
- `containerViewMath` (+testes): validação de drop por peso/footprint, ordem de falha (toast quando não couber/peso exceder).

### WP5 — Integração (serial)
- Cenas: `applyArmorReduction` no caminho de dano do player (Player/CombatSystem — reduz dano de fonte hostil antes dos i-frames); belt no ratio do WeightSystem (via InventorySystem provider existente); `computeLost` com belt na captura de morte; remoção de handlers antigos; DeathOverlay copy ("mochila e cinto perdidos"); StatePublisher: nada novo esperado (inventory:state já carrega tudo) — verificar; RESET GERAL: save default v4 com armadura/cinto na stash e mochila equipada.
- Sub-gates: 5A inventário na raid/abrigo/test; 5B container bidirecional; 5C morte/extração/save v4 + regressões (`/?lab=1`, determinismo, stash lock v0.3.1 intacto).

### WP6/WP7 — QA navegador + revisão adversarial (read-only, paralelos)
Roteiro §7; revisão: contratos, fronteiras, determinismo, save v4/migrações (round-trip + colisões de id), morte E4, stash lock intacto, TestRoomScene só o autorizado, arte/catálogo intocados.

---

## 6. Riscos

| Risco | Mitigação |
|---|---|
| Contrato grande (save v4 + equipment) quebrar consumidores | WP0 serial congela; fixtures atualizadas; gate |
| UI rework regredir fluxo de drag existente | Reuso de `usePointerDrag`; WP3/WP4 disjuntos; QA focado |
| `#high` reduzir qualidade dos subagentes | Aceites mais granulares; QA + revisão adversarial mantidos; orquestrador nos gates |
| Belt 1×1 com pilhas grandes inflar peso | Intencional (peso carregado); playtest ajusta |
| Equipar mochila menor que o conteúdo atual | Regra: trocar mochila exige que o conteúdo caiba na nova grade (WP1 valida e recusa com toast; fallback: manter itens não transferidos? Não — recusa atômica) |
| Migrar save do usuário real perder itens | Migração aditiva testada; backup/corrupt keys inalteradas |

---

## 7. Checklist manual (QA)

1. TAB na raid: layout E2 sem stash; equipar armadura da mochila → dano de inimigo reduz (~25%); cinto equipado → 3 slots 1×1; itens 2×1+ recusados no cinto.
2. Mochila: desequipar (recusa se conteúdo não couber no lugar? — desequipar mochila com itens: recusa com toast até esvaziar; documentar).
3. Caixa: drag caixa→mochila e mochila→caixa (swap em célula ocupada); peso fino; um FECHAR; ESC fecha.
4. Morte: equipamentos mantidos; mochila→kit; cinto esvazia; resultado lista mochila+cinto perdidos.
5. Abrigo: stash destravada + equipamento; `/?test=1` com stash livre; `/?lab=1` intacto; determinismo `/?seed=42` intacto.
6. Reload: save v4 persiste equipamento; save antigo (v3) migra com armadura/cinto na stash.
7. RESET GERAL: defaults v4 corretos.

---

## 8. Notas de execução (apêndice)

> Registra divergências entre o plano aprovado e o código entregue. Data: 2026-12-09.

- **Execução:** 5 ondas; subagentes `opencode-go/deepseek-v4.1-flash#high` (E7, mudança solicitada pelo usuário); gates entre ondas; checkpoints locais; push único no final. Baseline 839 → **968 testes / 48 arquivos** (+129). QA de navegador (34 checks, tudo PASS exceto 1 major corrigido) + revisão adversarial (APTO COM RESSALVAS: 1 major + 2 minors corrigidos; nits de UI corrigidos).
- **WP0b (emenda do orquestrador):** `SaveV4.belt` persiste o CONTEÚDO do cinto (o plano §3.2 não previa; sem isso, reload no abrigo perderia o conteúdo). `save.belt` = conteúdo; `loadout.equipment.belt` = item equipado — distinção documentada em `persistence.ts`.
- **Edições mínimas fora do pacote no WP0:** 5 arquivos de game/ui (maps de categoria/cor e guardas temporárias) para o typecheck fechar — padrão da v0.3, listadas no relatório do WP0.
- **`LoadoutState.equipment`/`InventoryUiState.belt` opcionais no tipo** (drift deliberado e aceito, igual ao v0.3: backend SEMPRE publica; UI trata ausência como vazio defensivamente).
- **`cmd:takeLoot`/`cmd:takeAllLoot`:** ficaram `@deprecated` entre as ondas 1–2 (remoção imediata quebraria UI ainda não reworkada); o WP5 os removeu do `GameEventMap` após o WP4 parar de emitir.
- **`getBackpackGrid`/`swapBackpackGrid`** implementados como métodos públicos do `InventorySystem` (a porta `ports.ts` congelada não foi editada; o `Container` os detecta estruturalmente via `BackpackGridPort` local). Formalização na porta fica para rodada futura se valedor.
- **Armadura:** aplicada no `CombatSystem` (só player, antes dos i-frames, `debugKill` imune), lendo `gameBus.getInventory()` retido — as duas cenas publicam antes do primeiro combate, sem wiring extra.
- **Major F1 (QA + revisão convergiram):** desequipar mochila devolvia o item à própria grade que a UI esconde (invisível; perdia na morte). Corrigido no WP8a: mochila → só stash (abrigo); mid-raid recusa com toast ("troca de mochila é coisa do abrigo"); armor/cinto sem mochila idem. O teste que codificava o bug virou 5 testes do comportamento correto.
- **Minors corrigidos (WP8b/c):** preview/limite de peso da caixa agora contam o cinto (UI e backend com a mesma fórmula `max(0, 48 − pesoCinto)`; toast 'peso-excedido' preciso); publicação dupla de `inventory:state` removida.
- **Copy (WP8d/e):** resultado "MOCHILA E CINTO EXTRAVIADOS" em morte/timeout; toast de reload idem; `WeightBar.tsx` órfão removido; strings de stash latentes limpas.
- **Aceitos sem mudança (registrados):** `swapBackpackGrid` não registra instanceIds movidos em `usedIds` (risco latente com ids custom); `moveItem` cross-container sem swap quando as duas grades estão lotadas; magia `version: 3` no shell de abandono (`SaveV3` tipado); comentário do `INITIAL_BACKPACK_KIT` invertido em `persistence.ts`.
- **Hotfix pós-playtest (mesma data, commit 772048c):** o rework da UI removeu o painel de sockets sempre visível sem reintroduzir o acoplar do lado da arma — o usuário reportou a "perda" da mecânica de mods. Restaurado no WP9: estado "mod em mãos" que sobrevive à troca de seleção, sockets interativos (ACOPLAR vazio compatível / DESACOPLAR ocupado), duplo clique, seleção confirmando na arma após acoplar, contagem de mods no card da arma; validado em navegador com save real (attach/detach em raid e sala de teste). Backend `cmd:attachMod/detachMod` intacto o tempo todo. +6 testes de view math (974/48 na validação final). **GDD §4.2/§6 editados com autorização do usuário:** seção "Equipamento Vestível" e linha de roadmap.
- **Lacunas de teste para follow-up:** sem teste de componente para `InventoryWorkspace` (teria pego o F1 **e** a regressão dos mods — dois casos reais na mesma rodada); integração `Container→InventorySystem` com cinto pesado; `lost[]` com cinto só por inspeção; provider do CombatSystem sem inventário na integração.
