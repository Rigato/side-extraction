/**
 * Matemática pura de apresentação da raid (resultado, relógio e telemetria).
 *
 * Nada aqui toca Phaser, React ou `localStorage`: funções determinísticas que
 * os overlays e o HUD podem testar em Node. As funções de `src/shared/raid.ts`
 * NÃO são importadas — apenas os tipos congelados no WP0.
 */
import type { RunEndCause, RunOutcome } from '../../shared/raid';

/** Limite de destaque do relógio: 3:00 restantes. */
export const CLOCK_WARN_MS = 180_000;

/** Limite de alerta do relógio: 0:30 restantes. */
export const CLOCK_CRITICAL_MS = 30_000;

/**
 * Escala de apresentação da distância de extração usada pelo HUD.
 *
 * O mundo usa tiles de 48 px e a convenção de leitura adotada é 1 tile = 1 m;
 * é apenas uma unidade de exibição, não uma regra de gameplay.
 */
export const PX_PER_METER = 48;

export type ClockTone = 'normal' | 'warn' | 'critical';

export interface LostRowInput {
  readonly defId: string;
  readonly name: string;
  readonly quantity: number;
}

export interface LostRow {
  readonly defId: string;
  readonly name: string;
  readonly quantity: number;
}

/** Comparação determinística por code unit (não depende do ICU do runtime). */
function compareText(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

/**
 * Formata milissegundos como `mm:ss` (minutos podem passar de 99).
 * Tempo negativo ou não finito vira `00:00`; segundos são truncados.
 */
export function formatElapsedMs(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? Math.floor(ms) : 0;
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes.toString().padStart(2, '0')}:${seconds
    .toString()
    .padStart(2, '0')}`;
}

/**
 * Seed em hexadecimal de 8 dígitos com prefixo `0x` (ex.: `0x00001092`).
 * Seeds são uint32 por contrato; valores negativos/frações são normalizados
 * com `>>> 0` e entradas não finitas viram `0x00000000`.
 */
export function formatSeed(seed: number): string {
  const value = Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0;
  return `0x${value.toString(16).toUpperCase().padStart(8, '0')}`;
}

/**
 * Distância de extração legível: abaixo de 10 m usa uma casa decimal,
 * acima arredonda para inteiro. Entrada inválida vira `—`.
 */
export function formatProximityMeters(distancePx: number): string {
  if (!Number.isFinite(distancePx) || distancePx < 0) {
    return '—';
  }

  const meters = distancePx / PX_PER_METER;
  const text = meters < 10 ? meters.toFixed(1) : Math.round(meters).toString();
  return `${text} m`;
}

/**
 * Agrupa o loot perdido por `defId`, somando quantidades, e ordena por nome
 * (com `defId` como desempate). O array de entrada não é mutado.
 */
export function groupLostRows(
  lost: readonly LostRowInput[] | null | undefined,
): LostRow[] {
  if (!lost || lost.length === 0) {
    return [];
  }

  const grouped = new Map<string, LostRow>();

  for (const entry of lost) {
    const quantity = Number.isFinite(entry.quantity) ? entry.quantity : 0;
    const existing = grouped.get(entry.defId);

    if (existing) {
      grouped.set(entry.defId, {
        defId: existing.defId,
        name: existing.name,
        quantity: existing.quantity + quantity,
      });
    } else {
      grouped.set(entry.defId, {
        defId: entry.defId,
        name: entry.name,
        quantity,
      });
    }
  }

  return [...grouped.values()].sort(
    (a, b) => compareText(a.name, b.name) || compareText(a.defId, b.defId),
  );
}

/**
 * Faixa do relógio: `critical` em ≤ 0:30, `warn` em ≤ 3:00, `normal` acima.
 * Entradas não finitas são tratadas como `normal` (sem relógio publicado).
 */
export function clockTone(remainingMs: number): ClockTone {
  if (!Number.isFinite(remainingMs)) {
    return 'normal';
  }
  if (remainingMs <= CLOCK_CRITICAL_MS) {
    return 'critical';
  }
  if (remainingMs <= CLOCK_WARN_MS) {
    return 'warn';
  }
  return 'normal';
}

/** Cabeçalho do resultado por desfecho. */
export function resultHeadline(outcome: RunOutcome): string {
  return outcome === 'extracted' ? 'EXTRAÍDO' : 'OPERADOR MORTO';
}

/**
 * Rótulo do contador de mortes. O número conta TODAS as mortes de inimigos no
 * setor (inclusive facções que se mataram sozinhas), não só as do jogador.
 */
export const RESULT_KILLS_LABEL = 'BAIXAS NO SETOR';

/** Sub-cabeçalho do resultado por causa do fim da run. */
export function resultSubheadline(cause: RunEndCause): string {
  switch (cause) {
    case 'extraction':
      return 'SINAL CONFIRMADO — MOCHILA PRESERVADA';
    case 'killed':
      return 'SINAL PERDIDO — MOCHILA E CINTO PERDIDOS · EQUIPAMENTO DANIFICADO';
    case 'timeout':
      return 'TEMPO ESGOTADO — MOCHILA E CINTO PERDIDOS · EQUIPAMENTO DANIFICADO';
  }
}

/** Linha de "sinal" do topo do resultado (inglês técnico, como o HUD). */
export function resultEyebrow(outcome: RunOutcome): string {
  return outcome === 'extracted' ? 'SIGNAL CONFIRMED' : 'SIGNAL LOST';
}

/** Rótulo curto da causa, usado no chip do cabeçalho do resultado. */
export function resultCauseLabel(cause: RunEndCause): string {
  switch (cause) {
    case 'extraction':
      return 'EXTRAÇÃO';
    case 'killed':
      return 'ABATIDO';
    case 'timeout':
      return 'TEMPO ESGOTADO';
  }
}

/**
 * Política de morte/abandono (P5.10): mochila e cinto equipados (+ conteúdos)
 * sempre perdidos; armadura/capacete têm 45% de chance de perda; armas
 * equipadas nunca são perdidas; equipamentos preservados (armas, armadura e
 * capacete sobreviventes) sofrem 20%–60% de dano na durabilidade; stash e
 * cofre do Pet permanecem preservados.
 */
export const RESULT_DEATH_POLICY_NOTE =
  'MORTE/ABANDONO: MOCHILA E CINTO EQUIPADOS (+ CONTEÚDOS) SÃO SEMPRE PERDIDOS; ARMADURA E CAPACETE TÊM 45% DE CHANCE DE PERDA; ARMAS EQUIPADAS NUNCA SÃO PERDIDAS; EQUIPAMENTO PRESERVADO (ARMAS, ARMADURA E CAPACETE SOBREVIVENTES) SOFRE 20%–60% DE DANO NA DURABILIDADE; STASH E COFRE PET PRESERVADOS.';

/** Nota de política de morte por causa; `null` na extração (nada é perdido). */
export function resultDeathPolicyNote(cause: RunEndCause): string | null {
  return cause === 'extraction' ? null : RESULT_DEATH_POLICY_NOTE;
}

/**
 * Nota de copy da morte/abandono (P5.1/P5.10): mochila e cinto são perdidos;
 * sem nenhuma mochila, o EQUIPAMENTO BÁSICO concede 1× Pochete de mochila
 * anti-softlock. Na extração nada é perdido, logo a nota não aparece.
 */
export function resultKitNotice(cause: RunEndCause): string | null {
  return cause === 'extraction'
    ? null
    : 'MOCHILA E CINTO PERDIDOS — SEM REPOSIÇÃO AUTOMÁTICA; SEM MOCHILA, O EQUIPAMENTO BÁSICO CONCEDE 1× POCHETE DE MOCHILA (ANTI-SOFTLOCK)';
}

/**
 * Soma legível de uma lista de loot perdido. Atalho para o rodapé do bloco,
 * mantendo o total fora do componente visual.
 */
export function lostTotalQuantity(
  lost: readonly LostRowInput[] | null | undefined,
): number {
  if (!lost) {
    return 0;
  }
  return lost.reduce(
    (total, entry) =>
      total + (Number.isFinite(entry.quantity) ? entry.quantity : 0),
    0,
  );
}
