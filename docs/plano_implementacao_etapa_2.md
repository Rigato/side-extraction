# Plano de Implementação — Etapa 2

> **Projeto:** Side Extraction
> **Etapa:** 2 — Inventário/peso real, armas/tiro e inimigos/loot
> **Versão do plano:** 1.0
> **Data:** 2026-12-07
> **Status:** proposto — aguardando aprovação do usuário (seção 16)
> **Fontes:** `./agents.md`, `./docs/gdd-preliminar.md`, `./docs/especificacao-tecnica.md`, `./docs/handoff v0.2.md`, `./docs/plano_implementacao_etapa_1.md`, `./docs/relatorio_etapa_1.md`.
> **Documentos protegidos:** `./docs/gdd-preliminar.md` e `./docs/especificacao-tecnica.md`. **Não editar** sem autorização explícita.

Este plano cobre os Blocos 3, 4 e 5 sugeridos na seção 7 do handoff da Etapa 1 (`docs/old/handoff v0.1.md`):

- **Bloco 3** (§7.4): inventário, peso real e stash/loadout.
- **Bloco 4** (§7.5): armas, tiro, recuo e mods.
- **Bloco 5** (§7.6): inimigos, facções, loot e containers.

A numeração “Etapa 2” é do usuário; a documentação original não numera etapas. O escopo aqui é exatamente o desses três blocos, sem iluminação/FoW, sem geração procedural/extração e sem progressão/base.

---

> **Nota de estado (2026-12-08):** este plano registra a Etapa 2 e as rodadas de polish. A seção 3 e as decisões da seção 0 refletem o início do trabalho (67 testes, operador de 114 px, grapple de 1024 px). O estado atual está no `docs/handoff v0.2.md` (474 testes, 80 px, 768 px); em caso de divergência, o handoff v0.2 prevalece.

## 0. Decisões executivas

| ID | Decisão | Resolução proposta |
|---|---|---|
| D1 | Escopo | Blocos 3, 4 e 5 do handoff, formando um protótipo integrado na sala de teste. Nada de FoW/luz, procgen, extração, progressão ou áudio. |
| D2 | Organização do trabalho | Ondas por **camada** (contratos → núcleos puros → sistemas → integração → QA), com gate obrigatório entre ondas. |
| D3 | Arte | Nenhum PNG novo, nenhum script de imagem, nenhuma alteração em `art-raw/` ou `scripts/assets/`. Visuais novos são placeholders procedurais em código, explicitamente documentados. |
| D4 | Catálogo | `public/assets/asset_catalog.json` fica **intocado** nesta etapa. Nenhuma chave nova, nenhuma entrada alterada. Chaves reservadas do handoff continuam reservadas. |
| D5 | Subagentes | Modelo `opencode-go/deepseek-v4.1-flash` com reasoning `max` (`#max`); fallback `#high` se a variante não existir; parar e reportar se o modelo não existir. Nunca trocar silenciosamente. |
| D6 | Paralelismo | Máximo de **4 subagentes concorrentes** por onda de implementação. Integração e validação oficial são sempre seriais. |
| D7 | Contratos | `src/shared/**` é congelado no WP0. Mudança de contrato depois disso só pelo orquestrador, fora de onda paralela. |
| D8 | Persistência | `localStorage` versionado para **stash + loadout**. Mochila é de sessão (não persiste), coerente com a regra de morte. |
| D9 | Grade | Sem rotação de itens no v0.2. Mochila 8×6, stash 12×8, capacidade 40 kg (ratio 1,0 = 40 kg; 1,2 = 48 kg). |
| D10 | Peso | Mantém as quatro faixas já implementadas em `WeightSystem`; o inventário passa a alimentar o ratio em vez do valor fixo `0,5`. |
| D11 | Morte | Perde a mochila, mantém a arma equipada (com mods) e a stash. Regra do GDD §3, testável por botão de debug. |
| D12 | Dependências | Nenhum pacote novo. `localStorage`, `crypto`-free ids determinísticos e RNG com seed próprio. |
| D13 | Documentos | Este plano é novo; o handoff foi versionado ao final: `docs/handoff v0.2.md` é o atual e o v0.1 foi preservado em `docs/old/` (decisão posterior do usuário, sobrepõe o “não renomear”). `docs/relatorio_etapa_2.md` foi criado na conclusão. |

### 0.1 Caminhos canônicos (não renomear)

| Uso | Caminho real |
|---|---|
| Regras dos agentes | `./agents.md` |
| GDD protegido | `./docs/gdd-preliminar.md` |
| Especificação protegida | `./docs/especificacao-tecnica.md` |
| Handoff | `./docs/handoff v0.2.md` |
| Plano da Etapa 1 | `./docs/plano_implementacao_etapa_1.md` |
| Relatório da Etapa 1 | `./docs/relatorio_etapa_1.md` |
| Este plano | `./docs/plano_implementacao_etapa_2.md` |
| Catálogo | `./public/assets/asset_catalog.json` |

---

## 1. Objetivo da Etapa 2

Transformar a sala de teste da Etapa 1 em um **protótipo jogável do loop de loot e combate**, provando:

1. Itens existem de verdade: entram na mochila em grade, pesam em kg e alteram a mobilidade.
2. Stash e loadout são persistentes e editáveis pela UI React via Event Bus.
3. A arma equipada atira: cadência, munição, recarga, recuo, dispersão, projéteis e ruído.
4. Os 4 slots de mods alteram atributos de forma observável.
5. Dois arquétipos de inimigos patrulham, reagem a ruído, brigam entre facções, causam dano e morrem.
6. Containers e loot de inimigos alimentam a mochila; o peso dela muda o gameplay na hora.
7. Nada disso quebra os invariantes da Etapa 1 (escala, catálogo, desacoplamento React/Phaser).

**Definição de sucesso:** `npm run typecheck`, `npm run test:run` e `npm run build` passam; as rotas `/` e `/?lab=1` continuam funcionando; na sala `/` é possível equipar uma arma com mods, atirar, matar os dois arquétipos, ver facções brigarem, abrir containers, mover loot para a mochila, sentir o peso mudar a mobilidade, morrer perdendo a mochila e recarregar a página mantendo stash/loadout.

---

## 2. Escopo

### 2.1 Dentro da Etapa 2

#### Bloco 3 — Inventário, peso real e stash/loadout

- Modelo de item, instância, pilha, grade e colocação.
- Mochila em grade com limite de peso em kg; peso derivado do conteúdo.
- Faixas de peso existentes alimentadas pelo inventário (não mais pelo fixo `0,5`).
- Stash e loadout persistentes em `localStorage`, com schema versionado, validação e recuperação de save corrompido.
- UI React: overlay de inventário (Tab), abas stash/mochila, painel de detalhes, barra de peso, slot de arma e 4 slots de mods.
- Comandos do React para o Phaser via Event Bus (`cmd:moveItem`, `cmd:equipWeapon`, `cmd:attachMod`, etc.).
- Regra de morte: perde a mochila, mantém arma equipada e stash.
- Botão/atalho de debug para simular morte e para resetar o save.

#### Bloco 4 — Armas, tiro, recuo e mods

- Definições de 3 armas (pistola, SMG, shotgun) + 1 explosiva opcional (granada).
- Disparo semi/automático, cadência, munição no carregador, reserva, recarga (`R`).
- Recuo visual/de mira, dispersão dinâmica com recuperação e pellets da shotgun.
- Projéteis pooled com varredura contínua (sem tunelar em viga de 16 px), colisão com sólidos e alvos.
- Muzzle flash procedural no socket `muzzle`, ruído por tiro e por explosão.
- 4 mods (`muzzle`, `optic`, `underbarrel`, `magazine`) acoplados por socket, alterando estabilidade, ruído, capacidade e cadência de recarga.
- HUD de arma: nome, munição, reserva, recarga, dispersão, mods.

#### Bloco 5 — Inimigos, facções, loot e containers

- 2 arquétipos: **Sucateiro** (`scavenger`) e **Soldado Corporativo** (`corporate`).
- FSM de IA: patrulha, alerta por ruído, combate por linha de visão, morte.
- Linha de visão 2D bloqueada por sólidos (raycast de segmento; sem iluminação).
- Relação de facções: jogador hostil a ambas; sucateiros e corporativos hostis entre si.
- Dano de projétil, HP, i-frames do jogador, morte e respawn.
- Loot tables ponderadas com RNG determinístico, drops ao morrer, pickups no chão.
- Containers no mundo (comum e raro) abrindo por `E`, com painel React e transferência via Event Bus.
- Contagem de inimigos vivos e prompts de interação no HUD.

### 2.2 Fora da Etapa 2

- Iluminação, Fog of War, lanterna, cone de luz, emissivos, fogo/óleo/fumaça (Bloco 2 do handoff).
- Geração procedural, sala de raid, extração, relógio de raid, tela de resultado (Bloco 6).
- Progressão, base construível, economia, pet, talentos (Bloco 7).
- Novos PNGs, atlas, WebP, pipeline de arte, chroma key.
- Alterações no catálogo de assets.
- Áudio/música/SFX.
- Mobile/gamepad.
- Reescrita do rig, do grapple ou da escala validada na Etapa 1.
- Novas rotas ou router.

### 2.3 Regra de arte e catálogo

- O catálogo é território do Antigravity depois do bootstrap; ele **não** é editado nesta etapa.
- Visuais novos (inimigos, pickups, projéteis, muzzle flash, armas sem chave) usam **placeholders procedurais** desenhados em `Graphics`/`Rectangle`, com dimensões e pontos de encaixe definidos em TypeScript de gameplay.
- `weapon_smg` continua vindo do catálogo; pistola e shotgun usam placeholder até existir arte.
- Containers reutilizam `prop_crate` do catálogo.
- Nenhum arquivo é criado em `art-raw/`, `scripts/assets/` ou `public/assets/`.
- Quando o Antigravity entregar os PNGs e o catálogo ganhar as chaves, os placeholders são substituídos sem mudar os contratos de gameplay.

---

## 3. Linha de base (estado de partida)

| Item | Estado |
|---|---|
| Testes | 67 testes / 6 arquivos passando |
| Typecheck/build | Passando; bundle ~1.468 kB (~411 kB gzip) |
| Personagem | 114 px, rig de 7 partes + SMG, collider 22×112 |
| Grapple | Toggle, 1024 px, raycast direcional |
| Peso | `weightRatio` fixo em 0,5 na sala; faixas em `WeightSystem` |
| HUD | Mock de HP/munição; sem tiro, inimigos, loot ou inventário real |
| Catálogo | 12 chaves, todas `available:false` |
| React ↔ Phaser | `GameBus` tipado; UI não importa cenas/entidades/sistemas |

Invariantes herdados que a Etapa 2 **não** pode quebrar:

- Escala 1920×1080, tile 48, operador 114 px, `HIP_Y=-50`, `LEG_STANCE_X=6`, collider 22×112.
- `src/shared/**` não importa Phaser nem React.
- `src/ui/**` não importa `src/game/scenes/**`, `src/game/entities/**` nem `src/game/systems/**`.
- Nenhuma dimensão/pivot/socket de parte do rig hardcoded.
- Grapple toggle, 1024 px, cooldown 150 ms, bloqueio acima de 100% de peso.
- `/?lab=1` continua funcional.

---

## 4. Arquitetura alvo

### 4.1 Princípios

1. **Contratos puros primeiro.** Regras de inventário, arma, combate e loot vivem em `src/shared/` sem Phaser/React, testáveis em Vitest (ambiente node).
2. **Portas entre sistemas.** Sistemas paralelos conversam por interfaces pequenas (`InventoryPort`, `ProjectileSpawner`, `Damageable`, `UiModePort`), congeladas no WP0.
3. **Phaser orquestra, React observa.** A cena monta os sistemas; o React só lê estado do `GameBus` e emite comandos.
4. **Um dono por arquivo.** Em cada onda, cada arquivo tem exatamente um WP responsável.
5. **Integração serial.** Só o WP9 toca arquivos centrais existentes (`TestRoomScene`, `StatePublisher`, `DebugHud`, `App`, `Player`).
6. **Nada de `any` na API pública.** Validação de save e payloads usa `unknown` + guards.

### 4.2 Camadas

```text
src/shared/                  contratos e matemática pura (sem Phaser/React)
  items.ts                   tipos de item, instância, grade, carga
  inventoryMath.ts          colocação, pilha, movimentação, peso
  weapons.ts                definições de arma/mod e atributos
  weaponMath.ts             dispersão, recuo, recarga, pellets
  combat.ts                 facções, arquétipos, dano
  loot.ts                   tabelas ponderadas + RNG com seed
  persistence.ts            schema, validação e migração do save
  ports.ts                  interfaces entre sistemas
  state.ts / events.ts      contratos de snapshot e comandos
  gameBus.ts                retenção de estado + bus tipado

src/game/                    Phaser
  entities/
    Player.ts                (WP9) HP, dano, i-frames
    PlayerRig.ts             (WP6) muzzle world point + troca de arma
    enemies/                 (WP7) Enemy, arquétipos, visual procedural
    weapons/                 (WP6) WeaponMount e visual
    Projectile.ts            (WP6) pool
    Container.ts             (WP8)
    LootPickup.ts            (WP8)
  systems/
    InventorySystem.ts       (WP5)
    SaveSystem.ts            (WP5)
    WeaponSystem.ts          (WP6)
    ProjectileSystem.ts      (WP6)
    NoiseSystem.ts           (WP6)
    CombatSystem.ts          (WP7)
    EnemyAiSystem.ts         (WP7)
    FactionSystem.ts         (WP7)
    LootSystem.ts            (WP8)
    InteractionSystem.ts     (WP8)
    StatePublisher.ts        (WP9)
  scenes/
    TestRoomScene.ts         (WP9) composição e fiação

src/ui/                      React
  inventory/                 (WP4) overlay, grade, item, loadout, peso
  container/                 (WP4) overlay de container
  hud/WeaponPanel.tsx        (WP4)
  hooks/useInventory.ts      (WP4)
  hooks/useContainer.ts      (WP4)
  components/ToastStack.tsx  (WP4)
  hud/DebugHud.tsx           (WP9) integra os painéis
  App.tsx                    (WP9) renderiza overlays por modo
```

### 4.3 Fluxo de dados

```text
Teclado/mouse
  └── TestRoomScene
        ├── LocomotionSystem ── peso ──┐
        ├── AimSystem ────────────────┤
        ├── GrappleSystem ────────────┤
        ├── WeaponSystem ── ruído ── EnemyAiSystem
        ├── ProjectileSystem ─────── CombatSystem
        ├── InteractionSystem ────── Container/Loot
        └── InventorySystem ──────── peso, loadout, save
                                        │
                                   StatePublisher (10 Hz + on-demand)
                                        │
                                     GameBus
                                        │
                                       React (HUD, overlays, comandos)
```

### 4.4 Ordem de atualização na cena

1. `uiMode` (se não for `game`, pular 2–8 e não processar input de gameplay).
2. `LocomotionSystem.update(delta)`.
3. `AimSystem.update()` (ângulo base).
4. `WeaponSystem.update(delta)` (recuo somado ao ângulo base, tiro, recarga).
5. `GrappleSystem.update(time, delta)`.
6. `EnemyAiSystem.update(delta)`.
7. `ProjectileSystem.update(delta)` + `CombatSystem.resolve()`.
8. `InteractionSystem.update()` e `LootSystem.update()`.
9. `player.syncRig(time, delta)`.
10. `grapple.render()`.
11. `StatePublisher.update(delta)`.

O WP9 é dono dessa ordem. Sistemas não se chamam diretamente fora das portas.

---

## 5. Modelo de domínio

### 5.1 Itens

```ts
export type ItemId = string;           // ex.: 'weapon_smg', 'mod_optic', 'loot_scrap'
export type ItemCategory =
  | 'weapon' | 'mod' | 'ammo' | 'consumable' | 'explosive' | 'loot';
export type AmmoType = '9mm' | '12g';

export interface GridSize { w: number; h: number; }

export interface ItemDef {
  id: ItemId;
  name: string;
  category: ItemCategory;
  grid: GridSize;
  /** kg por unidade; pilhas multiplicam pela quantidade. */
  weightKg: number;
  stackMax: number;
  value: number;
  assetKey?: string;                   // catálogo, quando existir
  weapon?: WeaponDef;
  mod?: ModDef;
  consumable?: ConsumableDef;
  ammoType?: AmmoType;
}

export interface ItemInstance {
  instanceId: string;
  defId: ItemId;
  quantity: number;
  /** Apenas armas: mods acoplados por slot. */
  mods?: Partial<Record<EquipSlot, ItemInstance>>;
}
```

Regras:

- `instanceId` é gerado por contador injetado (`inv-0001`), não por `crypto` (testável em node).
- Itens não empilháveis usam `quantity = 1`.
- Mods equipados não ocupam célula da mochila; quando soltos, voltam para a grade.
- `ItemDef` é imutável e vive em tabela única `ITEM_DEFS`.

### 5.2 Inventário em grade

```ts
export interface GridItem {
  instance: ItemInstance;
  x: number; y: number;
}

export interface InventoryGrid {
  width: number;   // mochila 8, stash 12
  height: number;  // mochila 6, stash 8
  items: GridItem[];
}
```

Regras:

- Sem rotação: o item ocupa `def.grid.w × def.grid.h`.
- `canPlace(grid, item, x, y, ignoreInstanceId?)` valida limites e sobreposição.
- `placeItem` falha (retorna `false`) sem efeitos colaterais se não couber.
- `autoPlace` varre linha a linha e usa a primeira posição válida.
- Pilhas só fundem mesmo `defId`, mesma quantidade máxima e se o item for empilhável.
- Movimentação: `moveItem(from, to, instanceId, x?, y?)` é atômica (remove + tenta colocar + rollback em falha).
- Peso: `sumWeight(grid) = Σ def.weightKg × quantity + Σ mods`.
- `weightRatio = clamp(totalKg / 40, 0, 1.2)`.
- Mochila não pode receber item que a deixe acima de 48 kg (ratio 1,2); acima de 40 kg ela aceita, mas fica sobrecarregada.

### 5.3 Armas e mods

```ts
export type FireMode = 'semi' | 'auto';

export interface WeaponDef {
  ammoType: AmmoType;
  fireMode: FireMode;
  damage: number;
  pellets: number;
  rpm: number;
  magazineSize: number;
  reloadMs: number;
  projectileSpeed: number;
  spreadBaseDeg: number;
  spreadPerShotDeg: number;
  spreadMaxDeg: number;
  spreadRecoveryDegPerSec: number;
  recoilKickDeg: number;
  recoilRecoveryDegPerSec: number;
  noiseRadius: number;
}

export interface ModDef {
  slot: EquipSlot;
  spreadMultiplier?: number;
  recoilMultiplier?: number;
  noiseMultiplier?: number;
  damageMultiplier?: number;
  magazineMultiplier?: number;
  reloadMultiplier?: number;
}

export interface WeaponRuntimeState {
  instanceId: string;
  ammoInMagazine: number;
  reloadingUntil: number;   // ms do relógio da cena
  nextShotAt: number;
  spreadDeg: number;
  recoilOffsetDeg: number;
}
```

Regras:

- Atributos efetivos = base da arma × multiplicadores dos mods acoplados (produto).
- `magazineSize` efetivo arredonda para baixo, mínimo 1.
- Disparo só com `now >= nextShotAt`, não recarregando, munição > 0 e modo de jogo ativo.
- Cada tiro: `nextShotAt = now + 60000/rpm`; consome 1 munição; soma dispersão; aplica recuo; emite ruído; spawna `pellets` projéteis com ângulo base + dispersão aleatória (RNG com seed da sessão).
- Recarga: `R`, exige reserva, dura `reloadMs × multiplicador`; ao final move munição da reserva para o carregador.
- Recuo decai por `recoilRecoveryDegPerSec` e é somado visualmente à mira, sem alterar `player.aimAngle` base.
- Dispersão decai por `spreadRecoveryDegPerSec` até `spreadBaseDeg`.
- Shotgun usa `pellets: 6` com dispersão maior.

### 5.4 Combate, facções e IA

```ts
export type FactionId = 'player' | 'scavenger' | 'corporate';
export type Relation = 'friendly' | 'hostile' | 'neutral';

export interface EnemyArchetype {
  id: string;
  name: string;
  faction: FactionId;
  hp: number;
  speed: number;
  sightRange: number;
  sightConeDeg: number;
  fireRange: number;
  damage: number;
  rpm: number;
  burst: number;
  spreadDeg: number;
  projectileSpeed: number;
  lootTableId: string;
}
```

Regras:

- Matriz de relações: jogador ↔ sucateiro hostil; jogador ↔ corporativo hostil; sucateiro ↔ corporativo hostil; mesma facção amigável.
- Percepção: alvo dentro de `sightRange`, dentro do cone de visão (frente do inimigo) e com LOS livre por sólidos.
- Ruído: evento com posição e raio; inimigos dentro do raio entram em `alert` e investigam a posição, mesmo sem LOS.
- FSM pura: `patrol → alert → combat → dead`, com tempo de alerta e retorno à patrulha.
- Patrulha com detecção de borda (não cai da plataforma) e inversão nas paredes.
- No combate: para, mira no alvo, atira em rajadas conforme arquétipo, recarrega com pausa.
- Dano entre facções hostis vale para jogador, inimigos e projéteis.
- Morte emite `enemy:died` com `{ archetypeId, x, y, seed }`; o loot é derivado deterministicamente.

### 5.5 Loot e containers

```ts
export interface LootEntry {
  defId: ItemId;
  min: number;
  max: number;
  weight: number;      // peso relativo da rolagem
}

export interface LootTable {
  id: string;
  rolls: number;
  entries: LootEntry[];
  guaranteed?: LootEntry[];
}
```

Regras:

- RNG `mulberry32(seed)` em `src/shared/rng.ts`; mesma seed ⇒ mesmo loot (testes).
- Container comum: 2 rolagens; raro: 3 rolagens + 1 garantida.
- Drop de inimigo: 1–2 rolagens da tabela do arquétipo.
- Container é sólido estático, abre por `E` a até 72 px, publica conteúdo e aceita saque por item ou “pegar tudo”.
- Se a mochila não couber, o item permanece no container e um toast informa.
- Pickup de loot é entidade sem corpo físico; coleta por `E` a até 72 px, com prompt no HUD.

### 5.6 Persistência

```ts
export interface SaveV1 {
  version: 1;
  savedAt: string;                       // ISO
  stash: { width: number; height: number; items: SerializedGridItem[] };
  loadout: { weapon: ItemInstance | null };
}
```

Regras:

- Chave: `side-extraction:save:v1`.
- Backup da última versão válida: `side-extraction:save:v1:backup`.
- Save dispara em mudança de stash/loadout (debounce de 250 ms) e no unload da página.
- Carregamento valida schema, defIds, quantidades, limites da grade e sobreposição.
- Save inválido: move o valor bruto para `side-extraction:save:v1:corrupt`, carrega defaults e publica toast; nunca lança na inicialização.
- Migração futura: `migrate(raw: unknown): SaveV1` por versão; a v2 futura adiciona backpack se o design pedir.
- Mochila não é salva; ao iniciar, recebe o kit inicial.
- `RESET SAVE` limpa as três chaves e recarrega defaults (com confirmação).

---

## 6. Contratos compartilhados

### 6.1 `state.ts` (adições)

```ts
export type WeightBand = 'light' | 'nominal' | 'heavy' | 'overloaded';

export interface InventorySummary {
  weightKg: number;
  maxWeightKg: number;
  usedSlots: number;
  totalSlots: number;
  itemCount: number;
}

export interface WeaponHudState {
  name: string;
  ammoInMagazine: number;
  magazineSize: number;
  reserveAmmo: number;
  reloading: boolean;
  spreadDeg: number;
  attachedMods: Record<EquipSlot, string | null>;
}

// RunState ganha:
//   inventory: InventorySummary;
//   weapon: WeaponHudState | null;
//   interactPrompt: string | null;
//   enemiesAlive: number;
```

### 6.2 Eventos novos/alterados

| Evento | Direção | Payload | Dono |
|---|---|---|---|
| `cmd:toggleInventory` | Phaser ↔ React | `undefined` | WP9 |
| `cmd:closeUi` | React → Phaser | `undefined` | WP9 |
| `cmd:moveItem` | React → Phaser | `{ from: ContainerId; to: ContainerId; instanceId: string; x?: number; y?: number }` | WP5 |
| `cmd:equipWeapon` | React → Phaser | `{ instanceId: string }` | WP5 |
| `cmd:unequipWeapon` | React → Phaser | `undefined` | WP5 |
| `cmd:attachMod` | React → Phaser | `{ instanceId: string; slot: EquipSlot }` | WP5 |
| `cmd:detachMod` | React → Phaser | `{ slot: EquipSlot }` | WP5 |
| `cmd:useItem` | React → Phaser | `{ instanceId: string }` | WP5 |
| `cmd:takeLoot` | React → Phaser | `{ containerId: string; instanceId: string }` | WP8 |
| `cmd:takeAllLoot` | React → Phaser | `{ containerId: string }` | WP8 |
| `cmd:closeContainer` | React → Phaser | `undefined` | WP8 |
| `cmd:resetSave` | React → Phaser | `undefined` | WP5 |
| `cmd:simulateDeath` | React → Phaser | `undefined` | WP9 |
| `inventory:state` | Phaser → React | `InventoryUiState` | WP5 |
| `container:state` | Phaser → React | `ContainerUiState \| null` | WP8 |
| `ui:mode` | Phaser → React | `{ mode: 'game' \| 'inventory' \| 'container' \| 'dead' }` | WP9 |
| `ui:toast` | Phaser → React | `{ tone: 'info' \| 'success' \| 'warning' \| 'error'; message: string }` | qualquer |
| `noise:emitted` | Phaser interno | `{ x: number; y: number; radius: number; faction: FactionId }` | WP6 |
| `combat:shot` | Phaser interno | `{ x: number; y: number; faction: FactionId }` | WP6 |
| `combat:hit` | Phaser interno | `{ targetId: string; damage: number; x: number; y: number }` | WP7 |
| `enemy:died` | Phaser interno | `{ archetypeId: string; x: number; y: number; seed: number }` | WP7 |

`cmd:moveItem` existente é substituído (não havia handler). `cmd:equip`, `cmd:useConsumable` antigos são substituídos pelos novos nomes; documentar a mudança no relatório.

### 6.3 Retenção no `GameBus`

Além de snapshot/catálogo/status, reter:

```ts
lastInventory: InventoryUiState | null;
lastContainer: ContainerUiState | null;
lastUiMode: UiMode;
```

Com getters `getInventory()`, `getContainer()`, `getUiMode()` e publishes correspondentes. React que monta depois do Phaser lê o valor retido.

### 6.4 Portas

```ts
export interface InventoryPort {
  countAmmo(type: AmmoType): number;
  consumeAmmo(type: AmmoType, amount: number): boolean;
  addLoot(defId: ItemId, quantity: number): boolean;
  getEquippedWeapon(): ItemInstance | null;
  getAttachedMods(): Readonly<Record<EquipSlot, ItemInstance | null>>;
}

export interface ProjectileSpawner {
  spawn(options: {
    x: number; y: number; angleDeg: number; speed: number;
    damage: number; faction: FactionId; ownerId: string; ttlMs: number;
  }): void;
}

export interface Damageable {
  readonly id: string;
  readonly faction: FactionId;
  readonly center: Vec2;
  takeDamage(amount: number, sourceFaction: FactionId): void;
  isAlive(): boolean;
}

export interface UiModePort {
  isGameplayActive(): boolean;
}
```

### 6.5 Invariantes de contrato

- Sem `any` na API pública; `unknown` + type guards.
- `src/shared/**` sem imports de `phaser`, `react`, `react-dom`.
- `src/ui/**` sem imports de `src/game/scenes|entities|systems`.
- Eventos são nomes string literais do `GameEventMap`; sem strings soltas.
- Nenhum sistema importa a cena; a cena injeta dependências no construtor.
- Um teste de arquitetura (WP0) varre imports e falha se a fronteira for violada.

---

## 7. Conteúdo inicial (data-driven)

### 7.1 Itens

| ID | Nome | Categoria | Grade | Peso (kg) | Observações |
|---|---|---|---:|---:|---|
| `weapon_pistol` | Pistola 9mm | weapon | 2×1 | 1,2 | semi, dano 16, 240 rpm, mag 12, recarga 1100 ms |
| `weapon_smg` | SMG 9mm | weapon | 3×2 | 2,6 | auto, dano 10, 720 rpm, mag 30, recarga 1600 ms |
| `weapon_shotgun` | Shotgun 12g | weapon | 4×2 | 4,4 | semi, 6 pellets, 75 rpm, mag 6, recarga 2300 ms |
| `mod_suppressor` | Silenciador | mod | 1×1 | 0,40 | ruído ×0,55; dano ×0,95 |
| `mod_compensator` | Compensador | mod | 1×1 | 0,30 | dispersão ×0,80; recuo ×0,90 |
| `mod_optic` | Mira óptica | mod | 1×1 | 0,25 | dispersão ×0,85 |
| `mod_foregrip` | Empunhadura | mod | 1×1 | 0,30 | recuo ×0,75 |
| `mod_extended_mag` | Carregador estendido | mod | 1×1 | 0,35 | mag ×1,5; recarga ×1,15 |
| `item_medkit` | Medkit | consumable | 1×2 | 0,90 | cura 35 HP |
| `item_grenade` | Granada | explosive | 1×1 | 0,50 | *stretch*: 60 dano, raio 160 px, fusível 1,6 s |
| `ammo_9mm` | Munição 9mm | ammo | 1×1 | 0,010/un | pilha 120 |
| `ammo_12g` | Munição 12g | ammo | 1×1 | 0,040/un | pilha 40 |
| `loot_scrap` | Sucata | loot | 1×1 | 0,50 | valor 10 |
| `loot_electronics` | Eletrônicos | loot | 1×2 | 0,80 | valor 35 |
| `loot_medsupplies` | Suprimentos médicos | loot | 1×1 | 0,40 | valor 20 |

Além dos itens, o `mod_extended_mag` ocupa o slot `magazine`; `mod_suppressor`/`mod_compensator` o slot `muzzle`; `mod_optic` o slot `optic`; `mod_foregrip` o slot `underbarrel`.

### 7.2 Loadout e stash iniciais

- **Equipado no início:** `weapon_smg` sem mods.
- **Mochila inicial:** 1× `item_medkit`, 60× `ammo_9mm`, 1× `loot_scrap`.
- **Stash inicial:** `weapon_pistol`, `weapon_shotgun`, 5 mods (um de cada), 2× `item_medkit`, 1× `item_grenade`, 120× `ammo_9mm`, 24× `ammo_12g`, 4× `loot_scrap`, 2× `loot_electronics`.

### 7.3 Inimigos

| Arquétipo | Facção | HP | Vel. | Visão | Cone | Alcance tiro | Dano | Cadência | Rajada | Dispersão | Projétil |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Sucateiro | `scavenger` | 45 | 70 | 420 | 140° | 340 | 7 | 120 rpm | 1 | 5,0° | 900 px/s |
| Corporativo | `corporate` | 85 | 95 | 560 | 120° | 480 | 10 | 500 rpm | 3 | 2,5° | 1100 px/s |

Spawns na sala de teste (pés no topo do sólido; ajustar 1–2 px na integração):

| ID | Arquétipo | Posição | Intenção |
|---|---|---:|---|
| `scav_1` | Sucateiro | (1900, 1440) | patrulha no meio |
| `scav_2` | Sucateiro | (2450, 1200) | encontro com corporativo |
| `scav_3` | Sucateiro | (2800, 2016) | patrulha no chão |
| `corp_1` | Corporativo | (3000, 800) | guarda da plataforma alta |
| `corp_2` | Corporativo | (3500, 2016) | patrulha no chão |
| `corp_3` | Corporativo | (2300, 1200) | encontro com sucateiro |

O par `scav_2` × `corp_3` existe para provar a briga entre facções sem o jogador intervir.

### 7.4 Containers e loot

| Container | Posição | Tipo | Loot |
|---|---|---:|---|
| `crate_common_1` | (800, 1632) | comum | 2 rolagens: munição, sucata, medsupplies |
| `crate_common_2` | (2200, 1152) | comum | 2 rolagens |
| `crate_rare_1` | (3300, 752) | raro | 3 rolagens + 1 mod garantido |
| `crate_rare_2` | (3400, 1968) | raro | 3 rolagens + 1 medkit garantido |

Tabelas:

- `common_crate`: `ammo_9mm` (35%), `loot_scrap` (30%), `loot_medsupplies` (20%), `item_medkit` (10%), `mod_compensator` (5%).
- `rare_crate`: `loot_electronics` (30%), `ammo_12g` (20%), `item_medkit` (20%), `mod_optic` (15%), `mod_extended_mag` (10%), `weapon_pistol` (5%).
- `scavenger_loot`: `loot_scrap` (50%), `ammo_9mm` (30%), `loot_medsupplies` (15%), `mod_foregrip` (5%).
- `corporate_loot`: `loot_electronics` (40%), `ammo_9mm` (25%), `item_medkit` (15%), `mod_optic` (10%), `mod_extended_mag` (7%), `weapon_shotgun` (3%).

### 7.5 Balanceamento

Todos os números acima são **constantes nomeadas** em `src/shared/items.ts`, `weapons.ts`, `combat.ts` e `loot.ts`, não literais espalhados. Ajuste é esperado em playtest; nenhum sistema deve depender de valores mágicos.

---

## 8. Estrutura de pastas alvo (novos arquivos)

```text
src/shared/
  items.ts
  inventoryMath.ts
  weapons.ts
  weaponMath.ts
  combat.ts
  loot.ts
  rng.ts
  persistence.ts
  ports.ts
  state.ts            (editado)
  events.ts           (editado)
  gameBus.ts          (editado)

src/game/
  entities/
    Enemy.ts
    enemies/
      enemyArchetypes.ts
      enemyVisual.ts
    weapons/
      WeaponMount.ts
      weaponVisual.ts
    Projectile.ts
    Container.ts
    LootPickup.ts
  systems/
    InventorySystem.ts
    SaveSystem.ts
    WeaponSystem.ts
    ProjectileSystem.ts
    NoiseSystem.ts
    CombatSystem.ts
    EnemyAiSystem.ts
    FactionSystem.ts
    LootSystem.ts
    InteractionSystem.ts
    enemyAiMath.ts
    interactionMath.ts

src/ui/
  inventory/
    InventoryOverlay.tsx
    InventoryGrid.tsx
    ItemCard.tsx
    ItemDetails.tsx
    LoadoutPanel.tsx
    WeightBar.tsx
    inventoryViewMath.ts
  container/
    ContainerOverlay.tsx
  hud/
    WeaponPanel.tsx
  hooks/
    useInventory.ts
    useContainer.ts
  components/
    ToastStack.tsx

tests/
  fixtures/
    etapa2.ts
  architectureBoundary.test.ts
  items.test.ts
  inventoryMath.test.ts
  inventoryWeight.test.ts
  weaponMath.test.ts
  weapons.test.ts
  combat.test.ts
  loot.test.ts
  inventoryViewMath.test.ts
  inventorySystem.test.ts
  saveSystem.test.ts
  projectileMath.test.ts
  enemyAiMath.test.ts
  factionRelations.test.ts
  interactionMath.test.ts
  containerLoot.test.ts
```

Nenhum arquivo novo em `public/assets/`, `art-raw/` ou `scripts/assets/`.

---

## 9. Testes e validação

### 9.1 Unitários (Vitest, node)

Todo módulo puro de `src/shared/**` e toda matemática extraída de sistemas devem ter testes:

- Itens/peso: soma de peso, pilha, limites, mods.
- Grade: colocação válida/inválida, sobreposição, autoPlace, movimentação atômica com rollback, grade cheia.
- Arma: multiplicadores de mods, dispersão com teto e recuperação, recuo com decaimento, cadência, recarga, pellets determinísticos.
- Combate: relações de facção, dano só entre hostis, HP e morte, cone + LOS.
- Loot: mesma seed ⇒ mesmo resultado; pesos relativos; rolls; garantidos; tabela inválida falha.
- Persistência: round-trip, save corrompido, versão desconhecida, defId inválido, sobreposição na grade, backup.
- UI: matemática de layout (célula → pixel, hit test, agrupamento de itens).
- Arquitetura: varredura de imports proibidos.

### 9.2 Integração manual (navegador)

Roteiro na seção 15. O `/?lab=1` deve continuar passando o checklist da Etapa 1.

### 9.3 QA de navegador

- `npm run preview` + script CDP sem dependência nova no repositório (scripts em `/tmp/opencode/`).
- Se o ambiente não tiver Chromium/CDP, registrar a limitação e fazer o roteiro manual; não adicionar Playwright sem autorização.
- Capturas e logs fora do repositório.

### 9.4 Metas

| Métrica | Meta |
|---|---|
| Testes | mínimo +60 (≥127 no total); alvo 150+ |
| Arquivos de teste | ≥ 16 novos (≥ 22 no total) |
| Typecheck | 0 erros |
| Build | passa; aviso de chunk grande é conhecido |
| Console no preview | 0 erros; 0 PNGs novos |
| Rotas | `/` jogável; `/?lab=1` sem regressão |

### 9.5 Comandos

Oficiais (só o orquestrador, entre ondas):

```bash
npm run typecheck
npm run test:run
npm run build
npm run preview
```

Dentro de um subagente (read-only, seguro em paralelo):

```bash
npx tsc -p tsconfig.app.json --noEmit --pretty false
npx vitest run tests/<testes-do-WP>.test.ts
git status --short
git diff --stat
```

Proibido em subagente: `npm install/ci`, `npm run build`, `npm run test:run` completo, `git add/commit/push`, edição de lockfile/`dist/`.

---

## 10. Fatiamento para subagentes

### 10.1 Ondas

```text
Onda 0 (serial)   WP0  Contratos, portas, eventos, fronteiras
Onda 1 (4 paralelos)
  WP1 Núcleo de inventário/peso     ─┐
  WP2 Núcleo de armas/balística      ├─ arquivos disjuntos
  WP3 Núcleo de combate/loot        │
  WP4 UI React (fixtures)           ─┘
Onda 2 (4 paralelos, após gate)
  WP5 InventorySystem + save       ─┐
  WP6 WeaponSystem + projéteis      ├─ arquivos disjuntos, portas do WP0
  WP7 Enemy + IA + facções         │
  WP8 Loot + containers + interação─┘
Onda 3 (serial)   WP9 Integração na cena + HUD + boot (sub-gates 9A/9B/9C)
Onda 4 (2 paralelos, read-only)
  WP10a QA automatizada/navegador
  WP10b Revisão adversarial
Onda 5 (contingência, por dono de arquivo)  WP11a..n correções
Onda 6 (serial)   Orquestrador: validação final, docs, commit, push
```

**Caminho crítico:** WP0 → Onda 1 → Onda 2 → WP9 → QA. São 5 estágios sequenciais em vez de 11, com ganho teórico próximo de 2,2×. A integração é intencionalmente serial: é onde o risco de conflito é maior.

### 10.2 Modelo e configuração dos subagentes

- Modelo: `opencode-go/deepseek-v4.1-flash#max` (reasoning `max`).
- Fallback: `opencode-go/deepseek-v4.1-flash#high` se `#max` não existir no ambiente.
- Se o modelo não existir: parar e reportar ao usuário; não usar outro modelo silenciosamente.
- Agente: `general` para implementação e QA; `explore` para a revisão adversarial (somente leitura).
- Cada WP recebe um prompt autocontido (seção 10.12) com o plano, sua seção, arquivos e aceite.
- O orquestrador configura o modelo por chamada; o subagente não escolhe modelo.

### 10.3 Regras de paralelismo seguro

1. **Congelamento de contratos:** nenhum WP da Onda 1 ou 2 edita `src/shared/{state,events,gameBus,ports}.ts`. Precisa de mudança? Para e reporta; o orquestrador aplica em WP0.
2. **Propriedade exclusiva:** cada WP só cria/edita os arquivos da sua coluna na matriz (10.4). Arquivo fora da lista = pare e reporte.
3. **Sem comandos mutantes em paralelo:** nada de `npm install`, `npm run build`, `git add/commit/push`, escrita em `dist/`, lockfile ou `node_modules/`. Verificação só com `tsc --noEmit` e `vitest` dos próprios testes.
4. **Sem editar testes existentes:** cada WP cria arquivos de teste novos e únicos.
5. **Sem tocar em arte/catálogo:** proibido criar PNGs ou editar `public/assets/`, `art-raw/`, `scripts/assets/`.
6. **Portas em vez de acoplamento:** WP5/WP6/WP7/WP8 conversam por interfaces do WP0; não importam arquivos uns dos outros.
7. **Um dono da cena:** só o WP9 toca `TestRoomScene`, `StatePublisher`, `DebugHud`, `App`, `Player` e `GameBus` (se precisar).
8. **Gate entre ondas:** o orquestrador inspeciona `git status`/diff e roda `typecheck`, `test:run` e `build` antes de liberar a próxima onda.
9. **Checkpoint por onda:** commit local descritivo ao fim de cada onda aprovada; push só no final. Permite reverter uma onda sem afetar as anteriores.
10. **Conflito:** se dois WPs tocaram o mesmo arquivo, o orquestrador para, identifica o diff conflitante e pede ao dono correto para refazer; nunca deixa dois subagentes corrigirem o mesmo arquivo em paralelo.
11. **Falha repetida:** se um WP falhar o gate duas vezes, o orquestrador reduz o escopo, divide o WP ou assume a tarefa; não insiste em paralelo.
12. **Isolamento opcional:** se uma onda precisar de comandos pesados (build/dev/preview), o orquestrador pode criar um git worktree por subagente e mover a sessão antes de enviar a tarefa (`tools.opencode.session.move`). Não é o default; adiciona custo de merge.

### 10.4 Matriz de propriedade de arquivos

| Arquivo/área | WP0 | WP1 | WP2 | WP3 | WP4 | WP5 | WP6 | WP7 | WP8 | WP9 |
|---|---|---|---|---|---|---|---|---|---|---|
| `agents.md`, docs protegidos | lê | lê | lê | lê | lê | lê | lê | lê | lê | lê |
| `docs/plano_implementacao_etapa_2.md` | ref | ref | ref | ref | ref | ref | ref | ref | ref | ref |
| `src/shared/state.ts` | **edita** | — | — | — | lê | lê | lê | lê | lê | lê |
| `src/shared/events.ts` | **edita** | — | — | — | lê | lê | lê | lê | lê | lê |
| `src/shared/gameBus.ts` | **edita** | — | — | — | lê | lê | lê | lê | lê | ajusta |
| `src/shared/ports.ts` | **cria** | lê | lê | lê | lê | implementa | lê | lê | lê | usa |
| `src/shared/rng.ts` | **cria** | usa | usa | usa | — | usa | usa | usa | usa | usa |
| `src/shared/items.ts` | **tipos** | **implementa** | lê | lê | lê | lê | lê | lê | lê | lê |
| `src/shared/inventoryMath.ts` | **stub** | **implementa** | — | — | lê | lê | — | — | lê | lê |
| `src/shared/weapons.ts` | **tipos** | — | **implementa** | lê | lê | lê | lê | lê | — | lê |
| `src/shared/weaponMath.ts` | **stub** | — | **implementa** | — | — | — | lê | — | — | lê |
| `src/shared/combat.ts` | **tipos** | — | — | **implementa** | lê | — | lê | lê | lê | lê |
| `src/shared/loot.ts` | **tipos** | — | — | **implementa** | lê | lê | — | lê | lê | lê |
| `src/shared/persistence.ts` | **tipos** | — | — | — | — | **implementa** | — | — | — | lê |
| `src/game/systems/WeightSystem.ts` | — | **edita** | — | — | — | lê | lê | lê | — | lê |
| `src/game/systems/InventorySystem.ts` | — | — | — | — | — | **cria** | — | — | lê | usa |
| `src/game/systems/SaveSystem.ts` | — | — | — | — | — | **cria** | — | — | — | usa |
| `src/game/systems/WeaponSystem.ts` | — | — | — | — | — | lê | **cria** | lê | — | usa |
| `src/game/systems/ProjectileSystem.ts` | — | — | — | — | — | — | **cria** | lê | — | usa |
| `src/game/systems/NoiseSystem.ts` | — | — | — | — | — | — | **cria** | lê | — | usa |
| `src/game/systems/EnemyAiSystem.ts` | — | — | — | — | — | — | lê | **cria** | — | usa |
| `src/game/systems/FactionSystem.ts` | — | — | — | — | — | — | — | **cria** | — | usa |
| `src/game/systems/CombatSystem.ts` | — | — | — | — | — | — | lê | **cria** | lê | usa |
| `src/game/systems/LootSystem.ts` | — | — | — | — | — | lê | — | lê | **cria** | usa |
| `src/game/systems/InteractionSystem.ts` | — | — | — | — | — | lê | — | — | **cria** | usa |
| `src/game/systems/enemyAiMath.ts` | — | — | — | — | — | — | — | **cria** | — | lê |
| `src/game/systems/interactionMath.ts` | — | — | — | — | — | — | — | — | **cria** | lê |
| `src/game/entities/PlayerRig.ts` | — | — | — | — | — | — | **edita** | — | — | lê |
| `src/game/systems/AimSystem.ts` | — | — | — | — | — | — | **edita** | — | — | lê |
| `src/game/entities/Enemy.ts`, `enemies/**` | — | — | — | — | — | — | — | **cria** | — | usa |
| `src/game/entities/weapons/**`, `Projectile.ts` | — | — | — | — | — | — | **cria** | lê | — | usa |
| `src/game/entities/Container.ts`, `LootPickup.ts` | — | — | — | — | — | lê | — | lê | **cria** | usa |
| `src/ui/inventory/**`, `container/**`, `hud/WeaponPanel.tsx`, `hooks/use{Inventory,Container}.ts`, `components/ToastStack.tsx` | — | — | — | — | **cria** | lê | lê | lê | lê | integra |
| `src/ui/hud/DebugHud.tsx`, `src/ui/App.tsx` | — | — | — | — | — | — | — | — | — | **edita** |
| `src/game/entities/Player.ts` | — | — | — | — | — | lê | lê | lê | lê | **edita** |
| `src/game/scenes/TestRoomScene.ts` | — | — | — | — | — | lê | lê | lê | lê | **edita** |
| `src/game/systems/StatePublisher.ts` | — | — | — | — | — | lê | lê | lê | lê | **edita** |
| `tests/architectureBoundary.test.ts` | **cria** | — | — | — | — | — | — | — | — | mantém |
| `tests/items.test.ts`, `inventoryMath.test.ts`, `inventoryWeight.test.ts` | — | **cria** | — | — | — | — | — | — | — | mantém |
| `tests/weapons.test.ts`, `weaponMath.test.ts` | — | — | **cria** | — | — | — | — | — | — | mantém |
| `tests/combat.test.ts`, `loot.test.ts` | — | — | — | **cria** | — | — | — | — | — | mantém |
| `tests/inventoryViewMath.test.ts` | — | — | — | — | **cria** | — | — | — | — | mantém |
| `tests/inventorySystem.test.ts`, `saveSystem.test.ts` | — | — | — | — | — | **cria** | — | — | — | mantém |
| `tests/projectileMath.test.ts` | — | — | — | — | — | — | **cria** | — | — | mantém |
| `tests/enemyAiMath.test.ts`, `factionRelations.test.ts` | — | — | — | — | — | — | — | **cria** | — | mantém |
| `tests/interactionMath.test.ts`, `containerLoot.test.ts` | — | — | — | — | — | — | — | — | **cria** | mantém |

**Regra:** “lê” = pode importar tipos, não pode editar. “Usa” = consome a implementação via porta na integração. “Implementa” = fornece a implementação concreta em arquivo próprio; nunca edita o contrato congelado.

### 10.5 WP0 — Contratos, portas, eventos e fronteiras (serial)

**Objetivo:** congelar a interface da Etapa 2 para que as ondas paralelas não editem os mesmos contratos.

**Entregas:**

- `state.ts` com `WeightBand`, `InventorySummary`, `WeaponHudState` e campos novos de `RunState`.
- `events.ts` com todos os eventos da seção 6.2; mover `EquipSlot`/`ContainerId` para `items.ts` e reexportar.
- `gameBus.ts` com retenção de inventário/container/uiMode.
- `ports.ts`, `rng.ts`, tipos de `items.ts`, `weapons.ts`, `combat.ts`, `loot.ts`, `persistence.ts`.
- Stubs compiláveis de `inventoryMath.ts` e `weaponMath.ts` (assinaturas + `throw new Error('not implemented')`).
- `tests/architectureBoundary.test.ts` varrendo `src/shared` e `src/ui`.
- Fixtures determinísticas em `tests/fixtures/etapa2.ts`.

**Aceite:**

- [ ] `npx tsc -p tsconfig.app.json --noEmit` passa.
- [ ] Os 67 testes existentes continuam passando.
- [ ] Nenhum arquivo de `src/game/**` foi alterado além dos stubs previstos.
- [ ] Fronteiras de import verificadas pelo teste de arquitetura.
- [ ] Contratos revisados pelo orquestrador e declarados congelados.

### 10.6 WP1 — Núcleo de itens, inventário e peso (puro)

**Objetivo:** implementar toda a matemática de itens/grade/peso e a tabela de itens.

**Arquivos:** `src/shared/items.ts`, `src/shared/inventoryMath.ts`, `src/game/systems/WeightSystem.ts` (só adicionar `kgToWeightRatio`), `tests/items.test.ts`, `tests/inventoryMath.test.ts`, `tests/inventoryWeight.test.ts`.

**Aceite:**

- [ ] `ITEM_DEFS` completo da seção 7.1, sem duplicata de id.
- [ ] `canPlace`, `placeItem`, `autoPlace`, `removeItem`, `moveItem` com rollback.
- [ ] Pilha funde e divide corretamente; itens não empilháveis nunca fundem.
- [ ] `sumWeight` inclui mods; `kgToWeightRatio` mapeia 0–48 kg em 0–1,2.
- [ ] Testes cobrem grade cheia, sobreposição, borda, rollback e pilha.
- [ ] `npx tsc -p tsconfig.app.json --noEmit` e os testes do WP passam.

### 10.7 WP2 — Núcleo de armas, mods e balística (puro)

**Arquivos:** `src/shared/weapons.ts`, `src/shared/weaponMath.ts`, `tests/weapons.test.ts`, `tests/weaponMath.test.ts`.

**Aceite:**

- [ ] Definições das 3 armas + 5 mods + granada com os stats da seção 7.1.
- [ ] `effectiveStats(weapon, mods)` aplica todos os multiplicadores.
- [ ] Dispersão com teto e recuperação; recuo com decaimento; cadência e recarga em função do tempo.
- [ ] Distribuição de pellets determinística com seed.
- [ ] `sweepProjectile(from, to, solids, targets)` retorna o primeiro contato com distância e normal.
- [ ] Casos de tunelamento contra viga de 16 px cobertos.
- [ ] Testes e typecheck do WP passam.

### 10.8 WP3 — Núcleo de combate, facções e loot (puro)

**Arquivos:** `src/shared/combat.ts`, `src/shared/loot.ts`, `tests/combat.test.ts`, `tests/loot.test.ts`.

**Aceite:**

- [ ] Matriz de relações completa e `canDamage(a, b)`.
- [ ] Arquétipos dos 2 inimigos com stats da seção 7.3.
- [ ] `coneContains`, `hasLineOfSight` (segmento × AABB) testados.
- [ ] Loot tables da seção 7.4; mesma seed ⇒ mesmo resultado; `rolls` e garantidos.
- [ ] Tabela inválida (defId inexistente, peso ≤ 0) lança erro claro.
- [ ] Testes e typecheck do WP passam.

### 10.9 WP4 — UI React de inventário, container e arma (fixtures)

**Arquivos:** `src/ui/inventory/**`, `src/ui/container/**`, `src/ui/hud/WeaponPanel.tsx`, `src/ui/hooks/useInventory.ts`, `src/ui/hooks/useContainer.ts`, `src/ui/components/ToastStack.tsx`, `tests/inventoryViewMath.test.ts`.

**Regras:** não editar `DebugHud.tsx` nem `App.tsx`; não importar Phaser; usar apenas contratos compartilhados e `gameBus`.

**Aceite:**

- [ ] `InventoryOverlay` renderiza stash/mochila em grade, peso, loadout e detalhes com dados de fixture.
- [ ] Clique seleciona; clique no destino emite `cmd:moveItem`; botões emitem equipar/desequipar/acoplar/desacoplar/usar.
- [ ] `ContainerOverlay` lista itens e emite `cmd:takeLoot`/`cmd:takeAllLoot`/`cmd:closeContainer`.
- [ ] `WeaponPanel` mostra munição, reserva, recarga, dispersão e mods.
- [ ] `ToastStack` lê `ui:toast`.
- [ ] Hooks usam `useSyncExternalStore` e valores retidos do `GameBus`.
- [ ] Nenhum import de `src/game/**` na UI.
- [ ] Testes de matemática de layout e typecheck passam.

### 10.10 WP5 — InventorySystem, loadout e persistência (Phaser/game)

**Arquivos:** `src/game/systems/InventorySystem.ts`, `src/game/systems/SaveSystem.ts`, `src/shared/persistence.ts`, `tests/inventorySystem.test.ts`, `tests/saveSystem.test.ts`.

**Depende de:** WP1 (matemática), WP0 (portas/eventos).

**Aceite:**

- [ ] Implementa `InventoryPort` e executa todos os `cmd:*` de inventário.
- [ ] Mantém stash, mochila, arma equipada e mods; aplica peso ao jogador via callback injetado.
- [ ] Publica `inventory:state` a cada mudança e resumo no snapshot.
- [ ] Save/load round-trip; debounce; backup; corrupção recupera defaults sem exceção.
- [ ] Morte limpa mochila e mantém stash/loadout.
- [ ] Testes de `persistence` e da lógica sem Phaser passam; typecheck do WP passa.

### 10.11 WP6 — WeaponSystem, projéteis, recuo e ruído (Phaser/game)

**Arquivos:** `src/game/systems/WeaponSystem.ts`, `src/game/systems/ProjectileSystem.ts`, `src/game/systems/NoiseSystem.ts`, `src/game/entities/weapons/**`, `src/game/entities/Projectile.ts`, `src/game/entities/PlayerRig.ts` (só adições), `src/game/systems/AimSystem.ts` (offset opcional), `tests/projectileMath.test.ts`.

**Depende de:** WP2, WP0; consome `InventoryPort` e `ProjectileSpawner`.

**Aceite:**

- [ ] Tiro semiautomático e automático respeitam cadência.
- [ ] Munição, recarga e reserva reais; HUD via snapshot.
- [ ] Recuo visível e com recuperação; dispersão dinâmica.
- [ ] Pellets da shotgun; muzzle flash no socket `muzzle`.
- [ ] Projéteis com varredura contínua, TTL e pool sem vazamento.
- [ ] Ruído emitido por tiro e explosão.
- [ ] Troca de arma no rig sem quebrar mira/espelhamento.
- [ ] Testes puros e typecheck do WP passam.

### 10.12 WP7 — Enemy, IA e facções (Phaser/game)

**Arquivos:** `src/game/entities/Enemy.ts`, `src/game/entities/enemies/**`, `src/game/systems/EnemyAiSystem.ts`, `src/game/systems/FactionSystem.ts`, `src/game/systems/CombatSystem.ts`, `src/game/systems/enemyAiMath.ts`, `tests/enemyAiMath.test.ts`, `tests/factionRelations.test.ts`.

**Depende de:** WP3, WP0; usa `ProjectileSpawner`, `Damageable`, `NoiseSystem` via eventos.

**Aceite:**

- [ ] Dois arquétipos com HP, velocidade, visão, cone, tiro e loot configurados.
- [ ] FSM patrulha/alerta/combate/morte com testes puros.
- [ ] Patrulha não cai da plataforma; alerta investiga ruído; combate exige LOS.
- [ ] Inimigos de facções diferentes se atacam; mesma facção não.
- [ ] Jogador recebe dano com i-frames; morte publica estado.
- [ ] `enemy:died` emite posição/seed para o loot.
- [ ] Typecheck e testes do WP passam.

### 10.13 WP8 — Loot, containers e interação (Phaser/game)

**Arquivos:** `src/game/entities/Container.ts`, `src/game/entities/LootPickup.ts`, `src/game/systems/LootSystem.ts`, `src/game/systems/InteractionSystem.ts`, `src/game/systems/interactionMath.ts`, `tests/interactionMath.test.ts`, `tests/containerLoot.test.ts`.

**Depende de:** WP3, WP0; consome `InventoryPort` (interface).

**Aceite:**

- [ ] 4 containers com corpo estático e conteúdo determinístico por seed.
- [ ] Abrir por `E`, publicar `container:state`, fechar por `cmd:closeContainer`.
- [ ] Transferência de item e “pegar tudo”; falha por falta de espaço mantém o item.
- [ ] Drops de inimigos spawnam pickups coletáveis.
- [ ] Prompt do interactable mais próximo a até 72 px.
- [ ] Typecheck e testes do WP passam.

### 10.14 WP9 — Integração na cena, HUD e boot (serial)

**Arquivos:** `src/game/scenes/TestRoomScene.ts`, `src/game/entities/Player.ts`, `src/game/systems/StatePublisher.ts`, `src/ui/hud/DebugHud.tsx`, `src/ui/App.tsx`, `src/shared/gameBus.ts` (ajuste), `src/game/main.ts` (se o boot precisar), além de correções mínimas de integração nos arquivos dos WPs anteriores **somente com autorização do orquestrador**.

**Depende de:** WP4, WP5, WP6, WP7, WP8.

**Sub-gates:**

- **9A — Inventário:** jogador usa peso real; Tab abre overlay; mover/equipar/modificar; save persiste; morte limpa mochila; HUD mostra kg.
- **9B — Armas:** tiro, recarga, mods, projéteis, ruído, muzzle flash, HUD de arma.
- **9C — Inimigos/loot:** IA, facções, dano, containers, pickups, morte/respawn.

**Aceite:**

- [ ] Todos os sistemas instanciados e atualizados na ordem da seção 4.4.
- [ ] Colisores corretos: jogador↔sólidos/container; projéteis↔sólidos/alvos; pickups por distância.
- [ ] UI mode pausa o gameplay (física pausada) e retoma ao fechar.
- [ ] Reset rápido restaura HP/inimigos/containers sem apagar stash/loadout.
- [ ] Morte mostra overlay e botão de respawn.
- [ ] `/?lab=1` sem regressão.
- [ ] `npm run typecheck`, `npm run test:run` e `npm run build` passam.

### 10.15 WP10a/WP10b — QA e revisão (paralelos, read-only)

**WP10a (QA):** rodar os comandos oficiais, `npm run preview`, roteiro de navegador/CDP, verificar console, PNGs, rotas e regressões; reportar evidências e falhas. Não edita código.

**WP10b (revisão adversarial):** ler o diff completo e verificar invariantes: sem imports cruzados, sem `any`, sem hardcode de dimensões do rig, catálogo intocado, sem PNGs, sem segredos, sem mudanças fora do escopo, cobertura de testes dos módulos puros. Não edita código.

**Aceite:**

- [ ] Relatório de QA com comandos, resultados e capturas/logs em `/tmp/opencode/`.
- [ ] Revisão adversarial com lista de achados classificados (`blocker`, `major`, `minor`, `nit`).
- [ ] Zero `blocker` para prosseguir.

### 10.16 WP11 — Correções pós-QA (contingência)

- Cada correção volta ao **dono original do arquivo**.
- Correções em arquivos disjuntos podem rodar em paralelo (máx. 2), com as mesmas regras.
- Depois, repetir o gate oficial e a QA afetada.
- Se o problema for de contrato, o orquestrador corrige sozinho e revalida todos os WPs dependentes.

### 10.17 Prompt padrão dos subagentes

```text
Você é o Subagente {WP} da Onda {N} do projeto Side Extraction.

Modelo configurado pelo orquestrador: opencode-go/deepseek-v4.1-flash#max
(não escolha modelo; se algo faltar, reporte).

Leia integralmente, nesta ordem:
1. ./agents.md
2. ./docs/especificacao-tecnica.md
3. ./docs/plano_implementacao_etapa_2.md (seu WP e as seções 5, 6 e 10.3)
4. ./docs/handoff v0.2.md (contexto atual; v0.1 histórico em docs/old/)
Contexto permitido: ./docs/gdd-preliminar.md (protegido, somente leitura).

Regras invioláveis:
- Não renomeie arquivos. Use os caminhos reais do checkout.
- Não edite ./docs/gdd-preliminar.md nem ./docs/especificacao-tecnica.md.
- Não toque em ./art-raw/, ./scripts/assets/ ou ./public/assets/; não crie PNGs.
- Atue somente nos arquivos do seu pacote (lista abaixo). Se precisar de outro,
  pare e reporte ao orquestrador.
- Não edite src/shared/{state,events,gameBus,ports}.ts: contratos congelados.
- TypeScript strict, sem `any` na API pública.
- React não acessa cenas do Phaser; use o Event Bus.
- Não rode npm install, npm run build, npm run test:run completo,
  git add/commit/push, nem escreva em dist/, lockfile ou node_modules/.
- Verifique com:
  npx tsc -p tsconfig.app.json --noEmit --pretty false
  npx vitest run tests/<seus-testes>.test.ts
- Leia o estado inicial com git status --short antes de editar.

Arquivos do seu pacote:
{lista}

Critérios de aceite:
{checklist do WP}

Ao final, reporte:
- arquivos criados/alterados (com git diff --stat);
- comandos executados e resultados;
- pendências, riscos e qualquer conflito com outro WP;
- o que precisa de integração.
```

### 10.18 Gate de conclusão de um WP

Um WP só é aceito quando:

- [ ] Todos os arquivos estão dentro da propriedade.
- [ ] `npx tsc -p tsconfig.app.json --noEmit` passa.
- [ ] Os testes do WP passam.
- [ ] O relatório lista comandos e resultados.
- [ ] Nenhum arquivo proibido aparece em `git status`.

---

## 11. Ordem de execução e integração

1. **Baseline:** `git status` limpo; `npm run typecheck`, `npm run test:run`, `npm run build` verdes.
2. **WP0** sozinho; gate; congelar contratos.
3. **Onda 1** (WP1–WP4) em 4 subagentes; gate (typecheck, testes, build, revisão de diff).
4. **Onda 2** (WP5–WP8) em 4 subagentes; gate; verificar compatibilidade das portas.
5. **WP9** sozinho com sub-gates 9A → 9B → 9C; o orquestrador valida cada um.
6. **Onda 4** (WP10a + WP10b) em paralelo; consolidar achados.
7. **WP11** somente para blockers/majors atribuídos ao dono do arquivo; repetir gate.
8. **Finalização:** atualizar este plano (status/notas), atualizar `docs/handoff v0.2.md` (v0.1 arquivado em docs/old/), criar `docs/relatorio_etapa_2.md`; rodar `typecheck`, `test:run`, `build`; revisar `git status`; commit descritivo; `git push origin main`; informar URL.

---

## 12. Critérios de aceite globais

### 12.1 Build e testes

- [ ] `npm run typecheck` sem erros.
- [ ] `npm run test:run` sem falhas (≥127 testes, alvo 150+).
- [ ] `npm run build` sem erros.
- [ ] `npm run preview` serve `/` e `/?lab=1`.

### 12.2 Rota `/`

- [ ] Personagem, movimento, mira e grapple da Etapa 1 continuam funcionando.
- [ ] Peso real vem da mochila e altera velocidade/pulo/inclinação/grapple nas 4 faixas.
- [ ] Tab abre/fecha inventário; mover, equipar, acoplar e usar itens funciona.
- [ ] Arma equipada atira, recarrega, aplica recuo/dispersão e acopla os 4 mods.
- [ ] Projéteis não atravessam sólidos nem alvos.
- [ ] 2 arquétipos patrulham, reagem a ruído, brigam entre facções e podem morrer.
- [ ] Containers abrem e transferem loot; drops de inimigos são coletáveis.
- [ ] Morte perde a mochila; respawn restaura o jogador; stash/loadout permanecem.
- [ ] Reload da página mantém stash/loadout e reseta a mochila.

### 12.3 Rota `/?lab=1`

- [ ] Rig, grade de 12 cards, marcadores, sliders e reset sem regressão.
- [ ] Nenhuma requisição PNG nova.

### 12.4 Arquitetura

- [ ] `src/ui/**` não importa `src/game/scenes|entities|systems`.
- [ ] `src/shared/**` não importa Phaser/React.
- [ ] Catálogo é a única fonte das partes do rig.
- [ ] `public/assets/` continua só com `asset_catalog.json`.
- [ ] `art-raw/` e `scripts/assets/` intactos.
- [ ] Sem `any` na API pública.
- [ ] Sem segredos no repositório.

---

## 13. Riscos e mitigação

| Risco | Probabilidade | Mitigação |
|---|---|---|
| Escopo grande demais para uma etapa | Alta | Ondas com gates; blocos entregues incrementalmente; 9A/9B/9C; parar se o gate 9B falhar |
| Subagentes paralelos conflitarem em arquivos | Média | Matriz de propriedade; contratos congelados; sem arquivos centrais nas ondas 1–2 |
| Comandos concorrentes corromperem `dist/`/lockfile | Média | Proibir build/install/git em subagente; só verificação read-only |
| Contratos mudarem durante a onda | Média | WP0 congela; pedido de mudança volta ao orquestrador |
| Drift de tipos entre WPs | Média | `tsc --noEmit` por WP + gate oficial entre ondas |
| Acoplamento escondido (WP importando WP) | Média | Portas do WP0 + teste de arquitetura + revisão adversarial |
| Save corromper ou perder itens | Média | Schema versionado, validação, backup, save corrompido recupera defaults, testes |
| Projétil tunelar em viga fina | Média | Varredura contínua segmento×AABB com testes de 16 px |
| Recuo brigar com AimSystem | Média | Offset opcional no AimSystem; ângulo base preservado |
| IA cair de plataforma / travar | Média | FSM pura testada; detecção de borda; waypoints simples; sem navmesh |
| Granada inflar o escopo | Baixa | Marcada como stretch, fora do gate |
| Performance com inimigos/loot | Baixa | 6 inimigos, pool de 64 projéteis, snapshot 10 Hz |
| Chunk > 500 kB | Baixa (conhecida) | Fora do escopo; registrar no relatório |
| Modelo `#max` indisponível | Baixa | Fallback `#high`; reportar; nunca trocar silenciosamente |
| UI sem integração visual até o WP9 | Média | WP4 usa fixtures e testes puros; WP9 faz o smoke visual |
| Regressão no lab | Média | Checklist do lab no gate final |

---

## 14. Não objetivos

- Não implementar iluminação/FoW/lanterna nem linha de visão visual (apenas LOS lógico para IA).
- Não implementar geração procedural, raid procedural, extração, relógio de raid ou tela de resultado.
- Não implementar progressão, base, economia, pets ou árvore de talentos.
- Não criar PNGs, atlas, WebP ou scripts de arte; não editar o catálogo.
- Não adicionar dependências (router, estado, drag-and-drop, física externa, áudio).
- Não reescrever o rig, o grapple ou a escala de 114 px.
- Não adicionar mobile/gamepad.
- Não otimizar bundle/code splitting nesta etapa.

---

## 15. Checklist de validação manual

1. `npm ci` e `npm run dev`.
2. Abrir `/`: HUD com HP real, peso real (20 kg + kit), arma equipada.
3. Movimento/pulo/agachar/grapple continuam funcionando; com mochila cheia a velocidade cai e o grapple bloqueia acima de 100%.
4. Tab: mover item stash→mochila e mochila→stash; equipar arma; acoplar os 4 mods; usar medkit.
5. Fechar o overlay; atirar (clique esquerdo), recarregar (`R`), observar recuo/dispersão e HUD.
6. Mirar em uma parede e confirmar que o projétil para; mirar em um inimigo e confirmar dano.
7. Ver dois inimigos de facções diferentes brigando; ver um sucateiro investigar um tiro.
8. Matar um inimigo; coletar o drop com `E`; confirmar peso aumentando.
9. Abrir um container com `E`; pegar um item; tentar pegar com a mochila cheia e confirmar a recusa.
10. Deixar o jogador morrer: overlay de morte; respawn; mochila vazia; arma e stash mantidas.
11. Recarregar a página: stash/loadout mantidos; mochila com kit inicial.
12. `Backspace`: reset da sala sem apagar stash/loadout.
13. Abrir `/?lab=1`: sem regressão de rig, cards, marcadores e sliders.
14. Console: 0 erros; `public/assets/` só com o catálogo; `art-raw/`/`scripts/assets/` intactos.
15. `npm run build` e `npm run preview`; repetir 2–14 nas duas rotas.

---

## 16. Aprovação

**Status:** proposto em 2026-12-07, aguardando aprovação do usuário.

Decisões que o usuário precisa confirmar antes da execução:

- [ ] Escopo exatamente dos Blocos 3, 4 e 5 (sem FoW, procgen, extração ou progressão).
- [ ] Grade 8×6 (mochila), 12×8 (stash), limite 40 kg, sem rotação.
- [ ] Persistência apenas de stash + loadout; mochila de sessão; morte perde a mochila.
- [ ] Placeholders procedurais para inimigos/armas/pickups sem editar o catálogo.
- [ ] Granada como *stretch* opcional, fora do gate da etapa.
- [ ] Paralelismo máximo de 4 subagentes por onda, com integração serial.
- [ ] Modelo `opencode-go/deepseek-v4.1-flash#max` com fallback `#high`.

Depois da aprovação, a execução segue a seção 11 e registra as divergências na seção de notas deste plano (apêndice de execução, como na Etapa 1).

---

## Anexo A — Exemplo de save v1

```json
{
  "version": 1,
  "savedAt": "2026-12-07T18:00:00.000Z",
  "stash": {
    "width": 12,
    "height": 8,
    "items": [
      {
        "instance": { "instanceId": "inv-0007", "defId": "weapon_pistol", "quantity": 1 },
        "x": 0,
        "y": 0
      },
      {
        "instance": { "instanceId": "inv-0012", "defId": "ammo_9mm", "quantity": 60 },
        "x": 2,
        "y": 0
      }
    ]
  },
  "loadout": {
    "weapon": {
      "instanceId": "inv-0001",
      "defId": "weapon_smg",
      "quantity": 1,
      "mods": {
        "muzzle": { "instanceId": "inv-0008", "defId": "mod_suppressor", "quantity": 1 },
        "optic": { "instanceId": "inv-0009", "defId": "mod_optic", "quantity": 1 }
      }
    }
  }
}
```

## Anexo B — Dependências entre WPs

```text
WP0 ─┬─ WP1 ── WP5 ─┐
     ├─ WP2 ── WP6 ─┤
     ├─ WP3 ── WP7 ─┼─ WP9 ── WP10a
     ├─ WP3 ── WP8 ─┤         └─ WP10b
     └─ WP4 ────────┘
                           WP11 (contingência)
```

- WP5 depende de WP1 e WP0.
- WP6 depende de WP2 e WP0.
- WP7 depende de WP3 e WP0.
- WP8 depende de WP3 e WP0 (interface `InventoryPort`).
- WP4 depende só de WP0.
- WP9 depende de WP4–WP8.
- WP10a/WP10b dependem de WP9.

## Anexo C — Rastreabilidade handoff → plano

| Handoff | Tema | Seções deste plano | WPs |
|---|---|---|---|
| §7.4 Bloco 3 | Inventário/peso/stash/loadout | 2.1, 5.1–5.2, 5.6, 6, 7.1–7.2, 10.6, 10.10, 10.9 | WP1, WP4, WP5, WP9 |
| §7.5 Bloco 4 | Armas/tiro/recuo/mods | 2.1, 5.3, 7.1, 10.7, 10.11, 10.14 | WP2, WP6, WP9 |
| §7.6 Bloco 5 | Inimigos/facções/loot/containers | 2.1, 5.4–5.5, 7.3–7.4, 10.8, 10.12–10.13 | WP3, WP7, WP8, WP9 |
| Invariantes da Etapa 1 | Escala/catálogo/desacoplamento | 3, 6.5, 12.4, 13 | WP0, WP9, WP10b |

---

## 17. Notas de implementação (Etapa 2) — apêndice de execução

> Registra divergências entre o plano aprovado e o código entregue. Não altera escopo, contratos nem decisões executivas. Data: 2026-12-08.

- **Contratos de item separados dos de arma:** `ItemDef` não embute `WeaponDef`/`ModDef`. `items.ts` guarda metadados de inventário (`grid`, `weightKg`, `stackMax`, `value`, `ammoType`); `weapons.ts` guarda `WEAPON_DEFS`, `MOD_DEFS` e `CONSUMABLE_DEFS` por `defId`. Isso evitou dependência de runtime entre os WPs 1 e 2, que rodaram em paralelo.
- **Helpers extras no inventário:** `addItem` (funde pilhas e devolve sobra) e `splitStack` (com gerador de ID injetado) foram adicionados além das assinaturas congeladas no WP0. Nenhum contrato existente foi removido.
- **Dispersão é cone total:** `pelletAngles` distribui em `base ± spread/2`. O WP6 usa o mesmo valor; não multiplicar de novo.
- **Normal do projétil:** o contrato inicial de `ProjectileSweepResult` não tinha `normal`; foi adicionado na rodada de correções (F3) com testes de hit horizontal, vertical, diagonal, origem dentro do AABB e sem contato.
- **`WeightBand`:** o tipo agora vive em `src/shared/state.ts` e o `WeightSystem` o reexporta; as faixas e profiles não mudaram.
- **Baseline do WP0:** `StatePublisher` ganhou valores default para os novos campos de `RunState` e a fixture de `tests/eventBus.test.ts` foi atualizada para o contrato. Nenhum comportamento de jogo mudou.
- **Pausa de timers (F1):** em Phaser 3.90, `this.time.paused = true` pausa TimerEvents, mas `Clock.update()` grava `now` antes de checar `paused`; `scene.time.now` não congela. A solução foi medir a duração da pausa na cena e deslocar `reloadingUntil`/`nextShotAt` no `WeaponSystem` ao retomar. `weapon.update(0)` foi removido.
- **Backup do save (F5):** a seção 5.6 dizia que save corrompido carrega defaults. A implementação final tenta o backup válido antes dos defaults, preserva o bruto em `SAVE_CORRUPT_KEY` e informa por toast. É uma melhoria de recuperação, não uma mudança de schema.
- **Recuo afeta a mira real:** o offset do `AimSystem` entra no ângulo usado pelos pellets. O plano dizia “somado visualmente”; o comportamento final é recuo de mira de shooter. Fica registrado como decisão para playtest.
- **Granada:** existe como definição, item e loot, mas lançamento/explosão não foram implementados (stretch fora do gate).
- **Arte/catálogo:** nenhuma chave nova, nenhum PNG, nenhum script de imagem. Inimigos, pickups, projéteis, muzzle flash e armas sem chave usam placeholders procedurais documentados.
- **Ressalvas aceitas:** acessibilidade do overlay (focus trap/navegação), ausência de testes de cena em Vitest, `combat:hit` em i-frames, tiros de inimigos sem ruído, arma nova com carregador cheio sem consumir reserva, mods apenas lógicos, FPS headless e chunk > 500 kB.
- **Validação:** 363 testes / 23 arquivos, typecheck e build verdes; QA de navegador 12/12 (116 subchecks) e QA focado pós-correções F1/F4/F5 PASS; revisão adversarial APTO COM RESSALVAS, com 0 blockers e 3 majors corrigidos. Detalhes em `docs/relatorio_etapa_2.md`.
- **Processo:** ondas com até 4 subagentes concorrentes em `opencode-go/deepseek-v4.1-flash#max`, contratos congelados no WP0, gate oficial entre ondas e integração serial no WP9. Apenas a granada ficou fora do gate.

### 17.1 Rodada de polish pós-playtest (2026-12-08)

Nova rodada sobre o entregue, com 6 pedidos do usuário após playtest. Contratos de loadout de 2 armas congelados antes das frentes paralelas.

- **Grapple (hold-to-reel):** segurar RMB/E após ancorar recolhe a `reelSpeed = 900 px/s` até `minRopeLength = 160`; soltar para de recolher e mantém a corda; novo toque solta. Gravidade Arcade permanece; em folga não há restrição, em taut só a componente radial é removida. `A/D` aplicam aceleração tangente (`swingAcceleration = 1200`), damping `0.999`. O recolhimento valida `pathClearsSolids` antes de encurtar.
- **Alcance 768:** `GRAPPLE.maxRange` passou de 1024 para **768 px** (−25%), com HUD e docs atualizados.
- **Duas armas:** `LoadoutState` com `weapons: [0|1]` + `activeIndex`, `WeaponHudState.slots`, comandos `cmd:switchWeapon` e `cmd:equipWeapon`/`cmd:unequipWeapon` com slot opcional. Runtime/munição por `instanceId` preservados na troca; mods na arma ativa.
- **Save v2:** `SaveV2` grava os dois slots e o ativo; `parseSave` aceita v1 e migra (`loadout.weapon` → slot 0). A chave física de storage permanece a mesma.
- **Recuo estilo Soldat:** `WeaponDef` ganhou kick vertical, jitter lateral e recuperação lateral; o runtime acumula `{ verticalDeg, lateralDeg }`. O offset é convertido em ângulo de mira e afeta os pellets. Pistola 3°, SMG 0,8°, shotgun 8° de kick vertical.
- **UI pass 2:** drag-and-drop com Pointer Events, ghost, preview, swap atômico (com fallback de 3 movimentos), navegação por teclado/aria, cores por categoria, quantidade e peso. LoadoutPanel mostra 2 slots; WeaponPanel mostra os dois.
- **Swap atômico:** `InventorySystem.moveItem` tenta troca atômica quando o destino (mesma grade) está ocupado por exatamente um item; valida os dois footprints em simulação e faz rollback sem estado parcial.
- **Proporção do personagem (investigação):** R1 mudou silhueta para ~142 px e R6 reescalou para 114 px / ~4,38 cabeças; nenhuma das duas mudou o padrão de proporção. A referência em `art-raw/references/` é concept de cena, sem alvo mensurável; uma nova proporção exigiria passada calibrada em catálogo/rig/collider/testes/docs. Adiado.
- **Validação:** 431 testes / 23 arquivos, typecheck e build verdes; QA focado em navegador 60/60 subchecks.

### 17.2 Rodada de correção pós-playtest 2 (2026-12-08)

Substitui parte da §17.1 (grapple) e conclui a investigação de proporção da §17.1.

- **Grapple:** o modo preso virou pêndulo explícito. Taut: gravidade do corpo desligada, `theta/omega` integrados com `alpha = −(g/L)·sin θ + input·swing/L − angularDamping·omega`, `angularDamping = 0,35`, `maxOmega = 8`, subpassos ≤1/120 s. Folga: gravidade Arcade normal. Ao soltar, velocidade tangencial preservada. **RMB/E nunca desancora**: ancora no idle e recolhe enquanto mantido; **Espaço desancora**. Agachar bloqueado enquanto ancorado. A §17.1 (“novo toque solta”, damping 0,999, remoção só da radial) fica superada.
- **Recuo/retícula/shake:** kicks reforçados (pistola 4,2°, SMG 1,1°, shotgun 10,5°), `ReticleSystem` no ponto de mira com gap por dispersão, cursor oculto em gameplay e screen shake modulado pelo recuo.
- **Proporção:** rig de **80 px / 3,08 cabeças** (cabeça 26, tronco 28, pernas 26), collider 20×78 (52 agachado), `HIP_Y=-26`. Catálogo placeholder redimensionado, sem PNGs. O **GDD §5** foi atualizado para este esquema com autorização explícita do usuário.
- **Poses:** IK `solveElbowDown`; armas longas com coronha no socket `stock` do torso; pistola com braço dobrado.
- **UI:** acoplar mods explícito (slot aceito, destaque do compatível, duplo clique), contraste elevado e foco visível.
- **Validação:** 467 testes / 23 arquivos; typecheck e build; QA de navegador 83/83 checks, 0 blockers/majors.

### 17.3 Ajustes de HUD e humanoides (2026-12-08)

- **HUD:** painel de arma no topo esquerdo; header compacto abaixo; telemetria colapsável iniciando recolhida; OPERATOR STATUS compacto e colapsável (viewport < 800 px de altura inicia recolhido e o expandido tem `max-h-36` com scroll); RESET GERAL (2 cliques: sala + stash/loadout/mochila) e SIMULAR MORTE num rodapé fixo sempre clicável; Backspace segue como reset rápido da sala.
- **Cursor:** removido o `setDefaultCursor('none')`; o cursor do sistema fica visível e a retícula permanece.
- **Humanoides:** inimigos no mesmo esquema do operador (80 px / 3,08 cabeças, collider 20×78); diferenças só de paleta/acessórios. Diretriz no GDD §5 e no handoff v0.2.
- **Validação:** 474 testes / 24 arquivos; typecheck/build; QA focado PASS com falha minor de sobreposição em 1280×720 corrigida e revalidada 9/9.
