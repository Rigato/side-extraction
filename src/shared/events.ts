import type { CatalogReport, CatalogStatus } from './assets';
import type { AnomalyKind, AnomalyPhase } from './anomalyMath';
import type {
  ArenaEndedPayload,
  ArenaHudState,
  ArenaPerkId,
} from './arenaMath';
import type { AudioBusId, AudioChannelSettings, SfxKey } from './audio';
import type { GamepadNavAction, InputUiState } from './gamepadMath';
import type {
  BaseWings,
  PreRaidBuff,
  PreRaidBuffKind,
} from './baseExpansion';
import type { BasePanelId } from './baseSceneMath';
import type { BiomeId } from './biomes';
import type { FactionId } from './combat';
import type { CraftRecipeId } from './crafting';
import type { RepairPayment } from './durability';
import type {
  ExtractionPhase,
  ExtractionVariant,
} from './extractionAlarm';
import type {
  SilentExtractionLockState,
  SilentExtractionStatePayload,
  SilentTriggerKind,
} from './silentExtractionMath';
import type {
  ContainerId,
  EquipmentSlotId,
  EquipSlot,
  ItemInstance,
} from './items';
import type { LootRoll } from './loot';
import type { RunEndCause, RunOutcome, RunStats } from './raid';
import type { SaveSlotId } from './persistence';
import type { XpGainedSummary } from './skills';
import type {
  ContainerUiState,
  GameState,
  InventoryUiState,
  TacticalHudState,
  UiMode,
  WeaponSlotIndex,
} from './state';

// Reexportado para manter compatibilidade com imports antigos.
export type { ContainerId, EquipSlot } from './items';

export interface ToastPayload {
  tone: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export interface GameEventMap {
  'state:snapshot': GameState;
  'catalog:status': CatalogStatus;
  'catalog:loaded': CatalogReport;

  'debug:setAimAngle': { angle: number };
  'debug:setWeightRatio': { ratio: number };
  'debug:setMarkers': { enabled: boolean };
  // Comandos da UI para o Phaser (Etapa 2).
  'debug:selectAsset': { key: string | null };
  'debug:setFaction': {
    faction:
      | 'operator'
      | 'scavenger'
      | 'corporate'
      | 'heavy'
      | 'researcher'
      | 'mutant_stalker'
      | 'mutant_brute'
      | 'boss_warden';
  };
  'debug:setWeaponMods': {
    mods: Partial<Record<EquipSlot, string>>;
  };
  'debug:resetRoom': undefined;

  // Comandos da UI para o Phaser (Etapa 2).
  'cmd:toggleInventory': undefined;
  'cmd:closeUi': undefined;
  'cmd:moveItem': {
    from: ContainerId;
    to: ContainerId;
    instanceId: string;
    x?: number;
    y?: number;
  };
  'cmd:equipWeapon': { instanceId: string; slot?: WeaponSlotIndex };
  /**
   * P5.12: descarrega a munição do carregador para a mochila/cinto/stash
   * (arma equipada por slot ou arma em container por instanceId). O backend
   * faz descarga parcial segura e atualiza `ammoInMagazine` na instância.
   */
  'cmd:unloadWeapon':
    | { readonly source: 'weaponSlot'; readonly slot: WeaponSlotIndex }
    | { readonly source: ContainerId; readonly instanceId: string };
  /**
   * P5.7: `to`/`x`/`y` opcionais levam a arma para a célula exata do destino
   * (ou `autoPlace` quando `x`/`y` forem omitidos); sem eles mantém o fluxo
   * legado mochila → stash.
   */
  'cmd:unequipWeapon': {
    slot?: WeaponSlotIndex;
    to?: ContainerId;
    x?: number;
    y?: number;
  };
  /**
   * WP1 P5.6: larga (raid) ou descarta (base) a arma equipada no slot.
   * Na raid a instância completa (durability/mods) vai para `inventory:itemDropped`.
   */
  'cmd:dropEquippedWeapon': { slot: WeaponSlotIndex };
  'cmd:switchWeapon': { index: WeaponSlotIndex };
  /**
   * Equipa armadura/cinto/mochila de um item da mochila/cinto/stash
   * (v0.3.2, E3 + paridade P6.4). O backend valida o `EquipmentDef` e a
   * `stashAvailable` (itens do cinto equipam mesmo com mochila cheia).
   */
  'cmd:equipEquipment': { instanceId: string; slot: EquipmentSlotId };
  /**
   * P5.7: `to`/`x`/`y` opcionais escolhem o container e a célula exata de
   * destino; omitidos preservam o comportamento legado (mochila → stash).
   */
  'cmd:unequipEquipment': {
    slot: EquipmentSlotId;
    to?: ContainerId;
    x?: number;
    y?: number;
  };
  /**
   * WP1 P5.6: larga (raid) ou descarta (base) o equipamento vestível do slot.
   * Mochila/cinto com conteúdo derrubam também seus itens na raid.
   */
  'cmd:dropEquippedEquipment': { slot: EquipmentSlotId };
  /**
   * P5.7: `weaponSlot` opcional escolhe a arma alvo (default: arma ativa)
   * sem trocar a seleção/ativa no backend.
   */
  'cmd:attachMod': {
    instanceId: string;
    slot: EquipSlot;
    weaponSlot?: WeaponSlotIndex;
  };
  /**
   * P5.7: desacopla o mod da arma alvo (default ativa) para `to` (ou mochila)
   * na célula exata `x`/`y` quando informados.
   */
  'cmd:detachMod': {
    slot: EquipSlot;
    weaponSlot?: WeaponSlotIndex;
    to?: ContainerId;
    x?: number;
    y?: number;
  };
  /**
   * P5.7: na raid (`!stashAvailable`) desacopla o mod da arma alvo e emite
   * `inventory:itemDropped`; na Base descarta permanentemente sem evento.
   */
  'cmd:dropMod': {
    slot: EquipSlot;
    weaponSlot?: WeaponSlotIndex;
  };
  /**
   * P5.7: equipa arma/vestível vindo da caixa aberta diretamente no slot
   * indicado; se o slot estiver ocupado, o item anterior volta à caixa (ou
   * mochila como fallback) atomicamente. Falha = caixa e inventário intactos.
   */
  'cmd:equipFromContainer': {
    instanceId: string;
    weaponSlot?: WeaponSlotIndex;
    equipmentSlot?: EquipmentSlotId;
  };
  /**
   * P5.7: desequipa arma/vestível do operador direto para a caixa aberta na
   * célula `x`/`y` (ou `autoPlace` quando omitidos), atomicamente.
   */
  'cmd:unequipToContainer':
    | {
        kind: 'weapon';
        slot: WeaponSlotIndex;
        x?: number;
        y?: number;
      }
    | {
        kind: 'equipment';
        slot: EquipmentSlotId;
        x?: number;
        y?: number;
      };
  'cmd:useItem': { instanceId: string };
  /**
   * Transferência container ↔ mochila nas duas direções, com swap atômico na
   * célula ocupada (E6). `x`/`y` opcionais: sem eles, o backend usa autoPlace.
   */
  'cmd:moveContainerItem': {
    direction: 'toBackpack' | 'toContainer';
    instanceId: string;
    x?: number;
    y?: number;
  };
  'cmd:closeContainer': undefined;
  /**
   * WP1.4: move uma instância entre Mochila ↔ cofre do Pet (`safeGrid` 2×2).
   * O backend valida elegibilidade (cabe em 2×2, nunca arma), espaço no
   * destino e o teto de 48 kg na volta para a mochila. Falha = nada muda.
   * O cofre é persistente e eterno: sobrevive à morte e ao abandono da run.
   */
  'cmd:moveSafeItem': {
    direction: 'toSafe' | 'fromSafe';
    instanceId: string;
  };
  /**
   * WP0.2: reorganiza uma grade com o algoritmo puro `sortGrid`
   * (consolida pilhas, ordena por categoria e reempacota). O backend mantém o
   * layout anterior se algo não couber — nunca descarta itens.
   */
  'cmd:sortGrid': { target: 'stash' | 'backpack' };
  /**
   * WP0.4 + P6.4: vender a pilha inteira de `instanceId` na
   * stash/mochila/cinto. O backend bloqueia `item_keycard` e recusa quando a
   * stash está travada na incursão (itens do cinto/mochila seguem vendáveis
   * se permitidos pelo fluxo).
   */
  'cmd:sellItem': { instanceId: string; from: 'stash' | 'backpack' | 'belt' };
  /**
   * WP0.4 + P6.4: vender em massa só itens `loot`; `from` default = `'both'`
   * (legado: Stash + Mochila) e `'all'` cobre Stash + Mochila + Cinto; `'belt'`
   * vende só o cinto. O cartão-chave é sempre preservado (mesmo sendo loot).
   */
  'cmd:sellAllLoot': {
    from?: 'stash' | 'backpack' | 'belt' | 'both' | 'all';
  };
  /** WP0.4: comprar uma oferta fixa do catálogo do comerciante. */
  'cmd:buyItem': { offerId: string };
  /**
   * WP1.3: fabricar na Bancada do Abrigo. `recipeId` é um ID literal da tabela
   * canônica `CRAFT_RECIPES`; o backend valida recursos/espaço antes de
   * consumir (materiais da Stash, Mochila e Cinto com paridade P6.4).
   */
  'cmd:craftItem': { recipeId: CraftRecipeId };
  /**
   * Desmontar um item (WP1.3 + WP4.7 + P6.4). `instanceId` é obrigatório e
   * basta para os chamadores antigos; `source` é opcional e informa a grade de
   * origem (`backpack`/`stash`/`belt`) quando a UI sabe qual item foi
   * selecionado. O backend detecta o modo (campo com Multitool vs. Abrigo
   * gratuito +20%) por conta própria, nunca confiando apenas na UI.
   */
  'cmd:disassembleItem': {
    instanceId: string;
    source?: 'backpack' | 'stash' | 'belt';
  };
  /**
   * WP2.1 + P6.4: reparar arma/armadura/capacete no Abrigo (fora de raid,
   * stash destravada) pagando com créditos ou sucata (Stash + Mochila +
   * Cinto). O backend valida pagamento e atomicidade antes de restaurar a
   * durabilidade.
   */
  'cmd:repairItem': { instanceId: string; payment: RepairPayment };
  'cmd:resetSave': undefined;
  'cmd:simulateDeath': undefined;
  /**
   * Abrigo → nova incursão. `biome` opcional (WP2.3/C1b): quando presente,
   * vence a URL; ausente mantém `?biome=` e depois o default `industrial`.
   */
  'cmd:startRun': { seed?: number; biome?: BiomeId };
  /**
   * WP2.3: libera um destino pagando o custo em CR do `unlockForBiome`.
   * O backend valida bioma, estado atual e saldo; só debita em sucesso.
   */
  'cmd:unlockBiome': { biome: BiomeId };
  /**
   * WP3.2: aloca 1 ponto em um nó da árvore de talentos. O backend valida nó,
   * pré-requisitos e pontos disponíveis; falha = nada muda.
   */
  'cmd:allocateSkill': { nodeId: string };
  /**
   * WP3.2: RESPEC pago em CR (25 CR por ponto alocado). O backend valida
   * saldo e devolve todos os pontos atomicamente.
   */
  'cmd:respecSkills': undefined;
  /**
   * WP3.2: concede XP avulso (Arena/outros modos). `amount` deve ser inteiro
   * ≥ 0; o backend aplica level-up/pontos e persiste.
   */
  'cmd:grantXp': { amount: number };
  /**
   * WP3.3 + P6.4: entrar na Arena de Sobrevivência pelo Portão da Base/HUD. O
   * backend (`InventorySystem`) consome 1 `item_arena_pass` da Stash, Mochila
   * ou Cinto atomicamente (nessa ordem), persiste e só então emite
   * `arena:entered`. Sem passe ⇒ toast e nada muda.
   */
  'cmd:enterArena': { seed?: number };
  /** WP3.3: passe consumido com sucesso; a `BaseScene` inicia `ArenaScene`. */
  'arena:entered': { seed?: number };
  /** WP3.3: estado da sessão da Arena (retido no GameBus para o HUD/overlay). */
  'arena:state': ArenaHudState;
  /** WP3.3: escolha de perk roguelike (1 entre 3) no modal entre ondas. */
  'cmd:chooseArenaPerk': { perkId: ArenaPerkId };
  /** WP3.3: aceitar o risco e iniciar a próxima onda (modal pós-perk). */
  'cmd:nextArenaWave': undefined;
  /**
   * WP3.3: extrair agora com as recompensas acumuladas. O `InventorySystem`
   * valida, credita CR + itens (Stash → Mochila fallback), concede XP via
   * `xpForRun(arenaWaves)` sem tocar `biomeProgress` e emite `arena:ended`.
   */
  'cmd:extractArena': {
    seed: number;
    wavesCleared: number;
    kills: number;
    elapsedMs?: number;
  };
  /** WP3.3: sessão da Arena encerrada (extração ou morte) — retido no bus. */
  'arena:ended': ArenaEndedPayload;
  /**
   * WP3.1 + P6.4: desbloqueia a Ala 2 (Oficina & Arsenal) ou Ala 3 (Ala
   * Médica, Doca do Drone & Portão da Arena). Custo em CR + materiais da
   * Stash + Mochila + Cinto, atômico; falha = nada muda.
   */
  'cmd:unlockBaseWing': { wing: 2 | 3 };
  /**
   * WP3.1 + P6.4: Especialista em Drones expande o `safeGrid` 2×2 → 3×2.
   * Exige Ala 3 + custo (materiais da Stash + Mochila + Cinto); atômico,
   * itens existentes preservados.
   */
  'cmd:upgradeDroneSafe': undefined;
  /**
   * WP3.1: Quick-Stack — move da Mochila para a Stash itens cujo `defId` já
   * exista na Stash. Só funciona com a stash disponível; nunca perde itens.
   */
  'cmd:quickStack': undefined;
  /** WP3.1: atendimento do Médico (cura total; exige Ala 3). */
  'cmd:medicHeal': undefined;
  /** WP3.1: compra um buff pré-raid pago em CR no Médico (exige Ala 3). */
  'cmd:buyPreRaidBuff': { kind: PreRaidBuffKind };
  /** WP3.1: atalho/HUD da Base pede para abrir um painel do BaseOverlay. */
  'cmd:openBasePanel': { panel: BasePanelId };
  'cmd:discardItem': { from: ContainerId; instanceId: string };
  'cmd:requestBasicKit': undefined;
  /** Resultado/fim de raid → inicia a cena BaseScene. */
  'cmd:goToBase': undefined;
  /**
   * v0.4/D3: arremesso de granada. Decisão de contrato: o evento EXISTE no
   * barramento (e não fica só na cena) para que teclado (`G`), UI e testes de
   * smoke usem o mesmo caminho; a cena assina e delega ao sistema de granada.
   * `x`/`y` são o ponto de mira em coordenadas de mundo (px).
   */
  'cmd:throwGrenade': { x: number; y: number };
  /**
   * v0.4/D5: interação com a porta do cofre perto dela (`E`). O backend
   * procura `item_keycard` no inventário, consome-o e abre; sem chave, toast.
   */
  'cmd:openVaultDoor': { doorId: string };

  /**
   * WP0.4: pedido genérico de SFX procedural. A união `SfxKey` é fechada, então
   * um emissor novo não pode inventar chave fora do catálogo. `pitch` é razão
   * de frequência (1 = sem variação); o `AudioSystem` aplica a variação por
   * chave por cima do valor pedido.
   */
  'audio:sfx': {
    key: SfxKey;
    volume?: number;
    pitch?: number;
    pan?: number;
    /** Posição de mundo opcional: o mixer aplica distância/pan automáticos. */
    x?: number;
    y?: number;
  };
  /**
   * WP0.4: intensidade de fogo ativo (0..1) para o crepitar estocástico.
   * A cena emite a cada frame durante um incêndio; o `AudioSystem` faz o
   * gate/throttle e sorteia o timbre.
   */
  'audio:fire': { intensity: number };
  /**
   * WP2.2: intensidade/fase/posição de uma anomalia para o áudio procedural.
   * A cena emite no `update` (telegrafia/descarga) e no evento de descarga;
   * o `AudioSystem` faz o gate por cadência e a atenuação espacial.
   */
  'audio:anomaly': {
    kind: AnomalyKind;
    phase: AnomalyPhase;
    /** 0..1 (telegrafia/pulso agregado). */
    intensity: number;
    /** Posição de mundo opcional para pan/atenuação. */
    x?: number;
    y?: number;
  };
  /**
   * WP4.11: pista sonora sutil de proximidade de um gatilho secreto da saída
   * silenciosa. A cena emite enquanto o jogador está perto; o AudioSystem faz
   * o throttle por distância e a atenuação espacial.
   */
  'audio:silent-trigger': {
    kind: SilentTriggerKind;
    x: number;
    y: number;
    /** Distância atual do jogador ao gatilho (px); ausente = deriva do snapshot. */
    distancePx?: number;
  };
  /** WP0.4: configurações de áudio publicadas pelo mixer (retenção no bus). */
  'audio:state': AudioChannelSettings;
  /** WP0.4: comandos da UI de áudio para o mixer. */
  'cmd:audio:setMute': { muted: boolean };
  'cmd:audio:setBusVolume': { bus: AudioBusId; volume: number };
  /**
   * WP3.4: estado discreto do input (último tipo usado, gamepad conectado e
   * botões ativos) retido no GameBus para prompts dinâmicos e para o painel
   * de configurações. Publicado pelo `GamepadSystem` quando muda (e a 10 Hz
   * enquanto há controle conectado para o indicador de eixos/botões).
   */
  'input:state': InputUiState;
  /** WP3.4: abertura/fechamento do `SettingsOverlay` (retido no GameBus). */
  'ui:settings': { open: boolean };
  /**
   * WP4.1: Menu Principal → Phaser. Seleciona um slot (3 independentes) e
   * entra SEMPRE na Base. `fresh` força um save novo no slot escolhido.
   */
  'cmd:selectSlot': { slot: SaveSlotId; fresh?: boolean };
  /** WP4.1: Abrigo → Menu Principal (trocar de slot/devolver ao menu). */
  'cmd:goToMenu': undefined;
  /** WP4.1: slot ativo da sessão, retido no GameBus para a UI. */
  'ui:activeSlot': { slot: SaveSlotId | null };
  /**
   * WP3.4: navegação de menus emitida pelo `GamepadSystem` somente quando há
   * overlay/modal aberto (D-pad/LB-RB/A-B). A UI interpreta foco/abas/fechar.
   */
  'ui:nav': { action: GamepadNavAction };

  // Estado publicado pelo Phaser para a UI.
  'inventory:state': InventoryUiState;
  /**
   * WP1 P5.6: instância completa (defId, quantity, durability, mods) largada no
   * chão durante a raid para a cena/LootSystem spawnar o pickup recolhível.
   */
  'inventory:itemDropped': { instance: ItemInstance };
  'container:state': ContainerUiState | null;
  'ui:mode': { mode: UiMode };
  'ui:toast': ToastPayload;
  /**
   * WP3.1: painel pedido ao BaseOverlay (retido no GameBus). A BaseScene
   * publica antes de abrir o `uiMode 'base'`; o HUD também pode emitir
   * `cmd:openBasePanel`.
   */
  'ui:basePanel': { panel: BasePanelId; requestId: number };
  /** WP3.1: estado da BaseScene para o HUD React (ativo + prompt de `E`). */
  'ui:baseScene': { active: boolean; prompt: string | null };
  /**
   * WP3.1: gancho do Portão da Arena (WP3.3 liga a ArenaScene). `unlocked`
   * deriva da Ala 3; emitido ao interagir com o portão e ao desbloquear a ala.
   */
  'base:arenaAccess': { unlocked: boolean };
  /** WP3.1: alas da Base publicadas/retidas junto do inventário. */
  'base:wings': BaseWings;
  /** WP3.1: buff pré-raid do Médico publicado junto do inventário. */
  'base:preRaidBuff': PreRaidBuff | null;
  /**
   * WP3.2: resumo de XP concedido (run/Arena/grant avulso). Retido no GameBus
   * para o ResultOverlay montar depois e exibir XP/level-up/pontos.
   */
  'progression:xpGained': XpGainedSummary;
  /**
   * WP3.2: controle de abertura do SkillTreeOverlay (evento de UI retido no
   * GameBus). O BaseOverlay publica `true/false` pelo botão TALENTOS; o
   * atalho `[T]` da BaseScene (WP3.1) pode chamar `publishSkillTreeOpen`.
   */
  'ui:skillTree': { open: boolean };
  'run:started': { seed: number; biome?: BiomeId };
  'run:ended': { outcome: RunOutcome; cause: RunEndCause; stats: RunStats };
  'extraction:state': {
    extractionId: string;
    variant: ExtractionVariant;
    phase: ExtractionPhase;
    /** Progresso da fase corrente em ms (no modo silencioso = `heldMs`). */
    heldMs: number;
    totalMs: number;
    remainingMs: number;
    progress: number;
    hostileWarning: boolean;
    reinforcementWave: number;
    /** WP4.11: trava da extração silenciosa (opcional, compatível). */
    lockState?: SilentExtractionLockState | null;
    /** WP4.11: dica da condição sorteada (opcional, compatível). */
    hint?: string | null;
    /** WP4.11: tipo do gatilho secreto (opcional, compatível). */
    triggerKind?: SilentTriggerKind | null;
  } | null;
  /**
   * WP4.11: estado retido da saída silenciosa (trancada/liberada + dica) para
   * o HUD exibir mesmo quando nenhum canal/alarme está em andamento.
   */
  'silentExtraction:state': SilentExtractionStatePayload | null;
  /** HUD tático v0.4: granadas, keycard e estado da porta do cofre. */
  'hud:tactical': TacticalHudState;

  // Eventos internos de gameplay.
  'noise:emitted': { x: number; y: number; radius: number; faction: FactionId };
  /** Clarão âmbar/efeitos da explosão (D3); `noise:emitted` é separado. */
  'combat:explosion': { x: number; y: number; radiusPx: number };
  'combat:shot': { x: number; y: number; faction: FactionId };
  'combat:hit': { targetId: string; damage: number; x: number; y: number };
  'enemy:died': {
    archetypeId: string;
    x: number;
    y: number;
    seed: number;
    /** WP2.2: loot carregado pelo looting autônomo, além da tabela do arquétipo. */
    extraLoot?: readonly LootRoll[];
  };
  /**
   * WP2.1: desgaste de armadura/capacete equipado após dano absorvido.
   * O CombatSystem publica e o InventorySystem aplica à instância equipada
   * (persistindo e republicando o inventário).
   */
  'equipment:wear': {
    slot: 'armor' | 'helmet';
    instanceId: string;
    amount: number;
  };
}

export type GameEventName = keyof GameEventMap & string;
