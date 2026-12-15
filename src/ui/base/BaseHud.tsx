import { formatCredits } from '../../shared/economy';
import { countArenaPasses } from '../../shared/arenaMath';
import {
  BASE_WING_IDS,
  PRE_RAID_BUFF_DEFS,
  createDefaultBaseWings,
  isArenaGateUnlocked,
  isWingUnlocked,
} from '../../shared/baseExpansion';
import { gameBus } from '../../shared/gameBus';
import { emitUiClick } from '../audio/uiSfx';
import { useBaseScene } from '../hooks/useBaseScene';
import { useInventory } from '../hooks/useInventory';
import { toggleSkillTree } from '../skills/useSkillTree';
import { toggleSettings, usePromptPresentation } from '../hooks/useSettings';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const HUD_ACTION = `border px-2.5 py-1.5 text-[9px] tracking-[0.14em] transition-colors ${FOCUS_RING}`;

/**
 * WP3.1 — HUD da BaseScene 2D: barra superior com atalhos rápidos sempre
 * acessíveis (`[I]` Stash/Loadout, `[T]` Talentos, `[B]` Comerciante/Bancada,
 * `[R]` Iniciar Raid/seletor de bioma), estado das alas, saldo, buff pré-raid
 * e o prompt de interação `E` da estação mais próxima.
 *
 * Puramente declarativo: emite `cmd:openBasePanel` / `ui:skillTree` no
 * GameBus; nunca acessa a cena Phaser.
 */
export function BaseHud() {
  const baseScene = useBaseScene();
  const state = useInventory();
  const credits = state?.credits ?? 0;
  const wings = state?.baseWings ?? createDefaultBaseWings();
  const buff = state?.preRaidBuff ?? null;
  const unlockedCount = BASE_WING_IDS.filter((wing) =>
    isWingUnlocked(wings, wing),
  ).length;
  const arenaUnlocked = isArenaGateUnlocked(wings);
  const arenaPasses = countArenaPasses(state?.stash, state?.backpack);
  const presentation = usePromptPresentation();

  const openPanel = (panel: 'stash' | 'trader' | 'raid') => {
    emitUiClick(0.6);
    gameBus.emit('cmd:openBasePanel', { panel });
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col items-center gap-1 p-2">
      <div className="tac-chassis pointer-events-auto flex max-w-[min(98vw,74rem)] flex-wrap items-center gap-1.5 px-2.5 py-1.5">
        <div className="mr-1 flex flex-col">
          <span className="text-[8px] tracking-[0.22em] text-muted">
            SIDE EXTRACTION // BASE 2D
          </span>
          <span className="text-[10px] font-semibold tracking-[0.18em] text-amber">
            ABRIGO SUBTERRÂNEO //{' '}
            {presentation.kind === 'gamepad'
              ? `STICK ESQ. MOVE · ${presentation.label('jump')} PULAR`
              : 'ANDE COM A/D · PULE COM ESPAÇO'}
          </span>
        </div>

        <span
          className="border border-amber/40 bg-amber/10 px-1.5 py-0.5 text-[9px] tracking-[0.12em] text-amber tabular-nums"
          title="Créditos disponíveis"
        >
          {formatCredits(credits)}
        </span>

        <span
          className="border border-line/80 px-1.5 py-0.5 text-[9px] tracking-[0.12em] text-cyan"
          title={`Alas desbloqueadas: ${wings.unlocked.join(', ')}`}
        >
          ALAS {unlockedCount}/3
        </span>

        {buff && (
          <span
            className="border border-cyan/50 bg-cyan/10 px-1.5 py-0.5 text-[9px] tracking-[0.12em] text-cyan"
            title="Buff pré-raid ativo para a próxima raid"
          >
            BUFF {PRE_RAID_BUFF_DEFS[buff.kind].shortLabel}
          </span>
        )}

        <span className="mx-1 hidden h-6 w-px bg-line/70 sm:block" aria-hidden />

        <button
          type="button"
          onClick={() => openPanel('stash')}
          title="Abrir Stash & Loadout (BaseOverlay) [I]"
          className={`${HUD_ACTION} border-amber/60 bg-amber/10 text-amber hover:border-amber hover:bg-amber/20`}
        >
          {presentation.label('baseStash')} STASH &amp; LOADOUT
        </button>
        <button
          type="button"
          onClick={() => {
            emitUiClick(0.6);
            toggleSkillTree();
          }}
          title="Abrir a Árvore de Talentos [T]"
          className={`${HUD_ACTION} border-cyan/50 text-cyan hover:border-cyan hover:bg-cyan/10`}
        >
          {presentation.label('baseTalents')} TALENTOS
        </button>
        <button
          type="button"
          onClick={() => openPanel('trader')}
          title="Abrir Comerciante/Bancada (BaseOverlay) [B]"
          className={`${HUD_ACTION} border-line/80 text-muted hover:border-amber/60 hover:text-amber`}
        >
          {presentation.label('baseTrader')} COMERCIANTE / BANCADA
        </button>
        <button
          type="button"
          onClick={() => openPanel('raid')}
          title="Abrir o seletor de bioma e iniciar a raid [R]"
          className={`${HUD_ACTION} border-amber/70 bg-amber/15 text-amber hover:border-amber hover:bg-amber/25`}
        >
          {presentation.label('baseRaid')} INICIAR RAID
        </button>
        <button
          type="button"
          disabled={!arenaUnlocked}
          onClick={() => {
            emitUiClick(0.6);
            gameBus.emit('cmd:enterArena', {});
          }}
          title={
            !arenaUnlocked
              ? 'Portão da Arena bloqueado — desbloqueie a Ala 3.'
              : arenaPasses > 0
                ? `Entrar na Arena consumindo 1 Passe da Arena (${arenaPasses} na Stash/Mochila).`
                : 'Sem Passe da Arena na Stash/Mochila — compre no Comerciante (350 CR) ou encontre em cofres/chefes.'
          }
          className={`${HUD_ACTION} ${
            arenaUnlocked
              ? 'border-rust/60 bg-rust/10 text-rust hover:border-rust hover:bg-rust/20'
              : 'cursor-not-allowed border-line bg-void/30 text-muted/60'
          }`}
        >
          {presentation.label('baseArena')} ARENA {arenaUnlocked ? `(${arenaPasses}× PASSE)` : 'BLOQUEADA'}
        </button>
        <button
          type="button"
          onClick={() => {
            emitUiClick(0.5);
            toggleSettings();
          }}
          title={`Abrir configurações (${presentation.label('settings')})`}
          className={`${HUD_ACTION} border-line/80 text-muted hover:border-cyan/60 hover:text-cyan`}
        >
          {presentation.label('settings')} CONFIG
        </button>
        <button
          type="button"
          onClick={() => {
            emitUiClick(0.5);
            gameBus.emit('cmd:goToMenu', undefined);
          }}
          title="Voltar ao Menu Principal para trocar de slot de save."
          className={`${HUD_ACTION} border-line/70 text-muted/70 hover:border-amber/60 hover:text-amber`}
        >
          MENU PRINCIPAL
        </button>
      </div>

      {baseScene.prompt && (
        <div
          role="status"
          aria-label="Interação disponível"
          className="tac-hud pointer-events-none border border-amber/60 bg-void/85 px-2.5 py-1 text-[10px] tracking-[0.14em] text-amber"
        >
          {presentation.format(baseScene.prompt)}
        </div>
      )}
    </div>
  );
}
