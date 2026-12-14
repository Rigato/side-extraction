import type { KeyboardEvent } from 'react';
import { formatCredits } from '../../shared/economy';
import { gameBus } from '../../shared/gameBus';
import {
  SKILL_BRANCHES,
  SKILL_NODES,
  canAllocate,
  createDefaultProgression,
  respecCostCr,
  skillModifiers,
  skillNodeState,
  xpProgress,
  type Progression,
  type SkillBranchId,
} from '../../shared/skills';
import type { InventoryUiState } from '../../shared/state';
import { emitUiClick } from '../audio/uiSfx';
import { CatalogIcon } from '../components/CraftIcons';
import { TerminalBadge, TerminalFrame } from '../components/TerminalFrame';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { inventoryCommands, useInventory } from '../hooks/useInventory';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const STATE_LABEL = {
  allocated: 'ALOCADO',
  available: 'DISPONÍVEL',
  locked: 'BLOQUEADO',
  'no-points': 'SEM PONTOS',
} as const;

const STATE_TONE = {
  allocated: 'border-amber/70 bg-amber/10 text-amber',
  available: 'border-cyan/60 bg-cyan/5 text-cyan',
  locked: 'border-line/60 bg-void/30 text-muted/70',
  'no-points': 'border-line/70 bg-void/25 text-muted',
} as const;

const BRANCH_TONE: Record<SkillBranchId, string> = {
  combat: 'text-rust',
  logistics: 'text-amber',
  survival: 'text-cyan',
};

function SkillBranchGlyph({ branch }: { branch: SkillBranchId }) {
  return (
    <svg
      role="img"
      aria-label={
        branch === 'combat'
          ? 'Ícone do ramo Combate'
          : branch === 'logistics'
            ? 'Ícone do ramo Logística'
            : 'Ícone do ramo Sobrevivência & Mobilidade'
      }
      viewBox="0 0 48 48"
      width="100%"
      height="100%"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="square"
      className="pointer-events-none h-full w-full"
    >
      {branch === 'combat' ? (
        <>
          <circle cx="24" cy="24" r="13" />
          <circle cx="24" cy="24" r="4" />
          <path d="M24 5v10M24 33v10M5 24h10M33 24h10" />
          <path d="M13 13l4 4M35 13l-4 4M13 35l4-4M35 35l-4-4" />
        </>
      ) : branch === 'logistics' ? (
        <>
          <path d="M6 16l18-8 18 8v17l-18 8-18-8z" />
          <path d="M6 16l18 8 18-8M24 24v17" />
          <path d="M15 12l18 8v7" />
        </>
      ) : (
        <>
          <path d="M24 5l14 6v11c0 9-5.5 15-14 19-8.5-4-14-10-14-19V11z" />
          <path d="M24 14v20M15 23h18" />
        </>
      )}
    </svg>
  );
}

export interface SkillTreeOverlayProps {
  /** Override para preview/testes; sem ele lê `useInventory()`. */
  state?: InventoryUiState | null;
  /** Fecha o overlay (botão FECHAR / Esc). */
  onClose?: () => void;
  className?: string;
  /** Permite preview de um progresso isolado sem montar InventoryUiState. */
  progression?: Progression | null;
}

/**
 * WP3.2 — Árvore de Talentos (modal do Abrigo).
 *
 * Puramente declarativo: lê o `InventoryUiState.progression` publicado pelo
 * backend, desenha 3 ramos × 4 nós com ícones do catálogo (`icon_skill_*` +
 * fallback SVG) e emite `cmd:allocateSkill` / `cmd:respecSkills`. Nenhum
 * acesso direto ao `InventorySystem`.
 */
export function SkillTreeOverlay({
  state: stateOverride,
  onClose,
  className,
  progression: progressionOverride,
}: SkillTreeOverlayProps) {
  const hookState = useInventory();
  const state = stateOverride === undefined ? hookState : stateOverride;
  const progression =
    progressionOverride ?? state?.progression ?? createDefaultProgression();
  const credits = state?.credits ?? 0;
  const dialogRef = useFocusTrap<HTMLElement>();
  const xp = xpProgress(progression);
  const mods = skillModifiers(progression.allocated);
  const cost = respecCostCr(progression);
  const hasAllocated = cost > 0;
  const canRespec = hasAllocated && credits >= cost;

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || !onClose) {
      return;
    }
    event.stopPropagation();
    onClose();
  };

  return (
    <div
      className={`pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-void/90 p-2 md:p-3 ${
        className ?? ''
      }`}
    >
      <TerminalFrame
        frameRef={dialogRef}
        role="dialog"
        ariaModal
        ariaLabel="Árvore de Talentos"
        accent="amber"
        eyebrow="SIDE EXTRACTION // TALENTOS"
        title="ÁRVORE DE TALENTOS // PROGRESSÃO"
        subtitle="3 RAMOS · 12 NÓS · 1 PONTO DE TALENTO POR NÍVEL"
        badges={
          <>
            <TerminalBadge tone="amber">
              NÍVEL {xp.level.toString().padStart(2, '0')}/{xp.maxLevel ? 'MAX' : '15'}
            </TerminalBadge>
            <TerminalBadge tone={progression.unspentPoints > 0 ? 'cyan' : 'ink'}>
              PONTOS {progression.unspentPoints}
            </TerminalBadge>
            <TerminalBadge tone="olive" className="tabular-nums">
              SALDO {formatCredits(credits)}
            </TerminalBadge>
          </>
        }
        actions={
          onClose ? (
            <button
              type="button"
              onClick={() => {
                emitUiClick(0.6);
                onClose();
              }}
              className={`border border-line/70 px-2 py-1 text-[9px] tracking-[0.16em] text-muted transition-colors hover:border-cyan/60 hover:text-cyan ${FOCUS_RING}`}
            >
              FECHAR
            </button>
          ) : undefined
        }
        className="h-auto max-h-[92dvh] w-full max-w-[min(96vw,68rem)]"
        bodyClassName="p-3"
        onKeyDown={handleKeyDown}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[9px] leading-relaxed tracking-[0.12em] text-muted">
              CADA NÓ CUSTA 1 PONTO · PRÉ-REQUISITOS EM CADEIA POR RAMO ·
              COMBATE: +10% DANO · LOGÍSTICA: +6 KG · SOBREVIVÊNCIA: −25% HAZARDS
            </p>
            <button
              type="button"
              onClick={() => {
                if (!canRespec) {
                  return;
                }
                emitUiClick(0.6);
                inventoryCommands.respecSkills();
              }}
              disabled={!canRespec}
              title={
                !hasAllocated
                  ? 'Nenhum talento alocado para reembolsar.'
                  : !canRespec
                    ? `Saldo insuficiente: RESPEC custa ${formatCredits(cost)}.`
                    : `Reembolsa todos os pontos alocados pagando ${formatCredits(cost)}.`
              }
              className={`border px-3 py-2 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
                canRespec
                  ? 'border-rust/60 text-rust hover:border-rust hover:bg-rust/10'
                  : 'cursor-not-allowed border-line bg-void/30 text-muted/70'
              }`}
            >
              RESPEC {hasAllocated ? `(${formatCredits(cost)})` : ''}
            </button>
          </div>
        }
      >
        <section
          aria-label="Progresso de nível"
          className="mb-3 border border-amber/35 bg-amber/[0.04] px-3 py-2"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-[10px] tracking-[0.2em] text-amber">
              NÍVEL {xp.level.toString().padStart(2, '0')} / {xp.maxLevel ? 'MAX' : '15'}
            </p>
            <p className="tac-digits text-[9px] tracking-[0.12em] text-muted">
              {xp.maxLevel
                ? `XP TOTAL ${xp.totalXp} · NÍVEL MÁXIMO`
                : `XP ${xp.xpInLevel} / ${xp.xpForNext} · TOTAL ${xp.totalXp}`}
            </p>
          </div>
          <div
            role="progressbar"
            aria-label="Experiência do nível"
            aria-valuemin={0}
            aria-valuemax={xp.maxLevel ? 1 : xp.xpForNext}
            aria-valuenow={xp.maxLevel ? 1 : xp.xpInLevel}
            aria-valuetext={
              xp.maxLevel
                ? 'Nível máximo'
                : `${xp.xpInLevel} de ${xp.xpForNext} XP`
            }
            className="mt-1.5 h-2 overflow-hidden border border-amber/40 bg-void/60"
          >
            <div
              className="h-full bg-amber/75 transition-[width] duration-150 ease-out"
              style={{ width: `${Math.round(xp.ratio * 100)}%` }}
            />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[9px] tracking-[0.12em]">
            <span className={progression.unspentPoints > 0 ? 'text-cyan' : 'text-muted'}>
              PONTOS DISPONÍVEIS: {progression.unspentPoints}
            </span>
            <span className="text-muted/85">
              {mods.maxCarryWeightBonusKg > 0
                ? `CAPACIDADE +${mods.maxCarryWeightBonusKg} KG · `
                : ''}
              {mods.hazardDamageMultiplier < 1
                ? `HAZARDS ×${mods.hazardDamageMultiplier}`
                : 'SEM BÔNUS ATIVO DE HAZARD'}
            </span>
          </div>
        </section>

        <div className="grid min-w-0 gap-2 lg:grid-cols-3">
          {SKILL_BRANCHES.map((branch) => {
            const nodes = SKILL_NODES.filter((node) => node.branch === branch.id);
            return (
              <section
                key={branch.id}
                aria-label={`Ramo ${branch.name}`}
                className="flex min-w-0 flex-col border border-line/70 bg-void/30"
              >
                <header className="flex items-center gap-2 border-b border-line/70 px-2.5 py-2">
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center border border-line/80 bg-void/50 ${BRANCH_TONE[branch.id]}`}
                  >
                    <CatalogIcon
                      iconKey={branch.icon}
                      alt={`Ícone do ramo ${branch.name}`}
                      width={32}
                      height={32}
                      fallback={<SkillBranchGlyph branch={branch.id} />}
                    />
                  </span>
                  <div className="min-w-0">
                    <h3 className="truncate text-[11px] font-semibold tracking-[0.14em] text-ink">
                      {branch.name}
                    </h3>
                    <p className="mt-0.5 text-[8px] leading-snug text-muted">
                      {branch.description}
                    </p>
                  </div>
                </header>

                <ul className="flex flex-1 flex-col gap-1.5 p-2">
                  {nodes.map((node) => {
                    const nodeState = skillNodeState(progression, node.id);
                    const allocatable = canAllocate(progression, node.id);
                    const requiredNames = node.requires
                      .map((required) => SKILL_NODES.find((entry) => entry.id === required)?.name ?? required)
                      .join(', ');
                    return (
                      <li
                        key={node.id}
                        data-skill-node={node.id}
                        data-state={nodeState}
                        className={`border px-2 py-1.5 ${STATE_TONE[nodeState]}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[10px] font-semibold tracking-[0.08em] text-ink">
                              {node.name}
                            </p>
                            <p className="mt-0.5 text-[9px] leading-snug text-muted">
                              {node.description}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 border px-1.5 py-0.5 text-[8px] tracking-[0.12em] ${STATE_TONE[nodeState]}`}
                          >
                            {STATE_LABEL[nodeState]}
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
                          <span className="text-[8px] tracking-[0.1em] text-muted/85">
                            CUSTO {node.cost} PT
                            {requiredNames ? ` · REQUER: ${requiredNames}` : ''}
                          </span>
                          <button
                            type="button"
                            disabled={!allocatable}
                            aria-label={`ALOCAR ${node.name}`}
                            title={
                              nodeState === 'allocated'
                                ? 'Talento já alocado.'
                                : nodeState === 'locked'
                                  ? `Requer: ${requiredNames}.`
                                  : nodeState === 'no-points'
                                    ? 'Sem pontos disponíveis: suba de nível.'
                                    : 'Gasta 1 ponto e ativa o talento.'
                            }
                            onClick={() => {
                              if (!allocatable) {
                                return;
                              }
                              emitUiClick(0.7);
                              inventoryCommands.allocateSkill(node.id);
                            }}
                            className={`border px-2 py-1 text-[9px] tracking-[0.14em] transition-colors ${FOCUS_RING} ${
                              allocatable
                                ? 'border-amber/70 bg-amber/15 text-amber hover:border-amber hover:bg-amber/25'
                                : 'cursor-not-allowed border-line bg-void/30 text-muted/60'
                            }`}
                          >
                            ALOCAR
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </TerminalFrame>
    </div>
  );
}

/** Helper exportado para integração futura (BaseScene `[T]`/atalhos). */
export function isSkillTreeOpen(): boolean {
  return gameBus.getSkillTreeOpen();
}
