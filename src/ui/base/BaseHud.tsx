import { formatCredits } from '../../shared/economy';
import {
  BASE_WING_IDS,
  PRE_RAID_BUFF_DEFS,
  createDefaultBaseWings,
  isWingUnlocked,
} from '../../shared/baseExpansion';
import { gameBus } from '../../shared/gameBus';
import { emitUiClick } from '../audio/uiSfx';
import { useInventory } from '../hooks/useInventory';
import { toggleSkillTree } from '../skills/useSkillTree';
import { toggleSettings, usePromptPresentation } from '../hooks/useSettings';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const HUD_ACTION = `border px-2.5 py-1.5 text-[9px] tracking-[0.14em] transition-colors ${FOCUS_RING}`;

/**
 * P5.4 — HUD da BaseScene 2D: barra superior enxuta. O jogador caminha até o
 * totem e usa `E`; não existem mais atalhos que pulam a caminhada, nem tutorial
 * fixo, nem o prompt duplicado (o prompt único é desenhado pela BaseScene).
 *
 * Puramente declarativo: emite comandos no GameBus; nunca acessa a cena Phaser.
 */
export function BaseHud() {
  const state = useInventory();
  const credits = state?.credits ?? 0;
  const wings = state?.baseWings ?? createDefaultBaseWings();
  const buff = state?.preRaidBuff ?? null;
  const unlockedCount = BASE_WING_IDS.filter((wing) =>
    isWingUnlocked(wings, wing),
  ).length;
  const presentation = usePromptPresentation();

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col items-center gap-1 p-2">
      <div className="tac-chassis pointer-events-auto flex max-w-[min(98vw,74rem)] flex-wrap items-center gap-1.5 px-2.5 py-1.5">
        <div className="mr-1 flex flex-col">
          <span className="text-[8px] tracking-[0.22em] text-muted">
            SIDE EXTRACTION
          </span>
          <span className="text-[10px] font-semibold tracking-[0.18em] text-amber">
            ABRIGO // BASE 2D
          </span>
        </div>

        <span
          className="border border-amber/40 bg-amber/10 px-1.5 py-0.5 text-[9px] tracking-[0.12em] text-amber tabular-nums"
          title="Créditos disponíveis"
        >
          SALDO {formatCredits(credits)}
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
    </div>
  );
}
