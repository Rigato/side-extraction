import type { GameMode } from '../../shared/routes';
import { useCatalog } from '../hooks/useCatalog';
import { SegmentedBar } from './SegmentedBar';

interface LoadingScreenProps {
  mode: GameMode;
}

const MODE_LABEL: Record<GameMode, string> = {
  menu: 'MENU',
  raid: 'RAID',
  test: 'TEST',
  lab: 'LAB',
  base: 'BASE',
  arena: 'ARENA',
};

const BOOT_LINES = [
  'CATÁLOGO DE ASSETS',
  'MALHA DE COLISÃO',
  'ILUMINAÇÃO / FOG OF WAR',
  'ESTADO COMPARTILHADO',
];

/**
 * Terminal de inicialização industrial.
 *
 * Mostra o progresso real do catálogo (barra segmentada de 79 assets) quando o
 * boot já publicou `catalog:status`; antes disso, uma varredura indeterminada
 * mantém a sensação de terminal vivo.
 */
export function LoadingScreen({ mode }: LoadingScreenProps) {
  const status = useCatalog().status;
  const total = status?.total ?? 79;
  const loaded = status?.loaded ?? 0;
  const failed = status?.failed ?? 0;
  const fallback = status?.fallback ?? 0;
  const ready = status?.state === 'ready';
  const percent = total > 0 ? Math.min(100, (loaded / total) * 100) : 0;

  return (
    <div className="tac-scanlines absolute inset-0 z-20 flex items-center justify-center bg-void/92 p-4">
      <div className="tac-chassis tac-topline w-[min(28rem,88vw)] p-5">
        <div className="flex items-center justify-between border-b border-line/80 pb-2.5">
          <div>
            <p className="text-[9px] tracking-[0.3em] text-muted">
              SUBTERRANEAN SECTOR
            </p>
            <p className="mt-1 text-base font-semibold tracking-[0.2em] text-ink">
              SIDE EXTRACTION
            </p>
          </div>
          <span className="border border-cyan/40 px-2 py-0.5 text-[9px] tracking-[0.2em] text-cyan">
            {MODE_LABEL[mode]}
          </span>
        </div>

        <p className="mt-3 text-[11px] tracking-[0.18em] text-ink">
          INICIALIZANDO NÚCLEO
        </p>
        <ul className="mt-2 space-y-0.5 text-[9px] leading-relaxed tracking-[0.1em] text-muted">
          {BOOT_LINES.map((line, index) => {
            const threshold = ((index + 1) / BOOT_LINES.length) * 100;
            const done = ready || percent >= threshold;
            return (
              <li key={line} className="flex items-baseline gap-2">
                <span
                  aria-hidden
                  className={`w-2 shrink-0 ${done ? 'text-olive' : 'text-line-hi'}`}
                >
                  {done ? '✓' : '·'}
                </span>
                <span className={done ? 'text-muted' : 'text-muted/60'}>
                  {line}
                </span>
                <span className="ml-auto shrink-0 tabular-nums text-muted/70">
                  {done ? 'OK' : '…'}
                </span>
              </li>
            );
          })}
        </ul>

        <div className="mt-4 flex items-baseline justify-between gap-2 text-[9px] tracking-[0.14em]">
          <span className="text-muted">CATÁLOGO DE ASSETS</span>
          <span className="tabular-nums text-cyan">
            {loaded} / {total}
            {fallback > 0 && (
              <span className="ml-1 text-amber">· {fallback} FB</span>
            )}
            {failed > 0 && <span className="ml-1 text-rust">· {failed} FAIL</span>}
          </span>
        </div>

        {ready ? (
          <SegmentedBar
            className="mt-1.5"
            bare
            size="lg"
            segments={24}
            tone={failed > 0 ? 'rust' : 'cyan'}
            value={loaded}
            max={total}
            ariaLabel="Progresso do catálogo de assets"
          />
        ) : (
          <div
            className="relative mt-1.5 h-2.5 w-full overflow-hidden border border-line/70 bg-surface-0"
            role="progressbar"
            aria-label="Carregando o núcleo do jogo"
          >
            <div className="animate-boot-sweep h-full w-1/3 bg-gradient-to-r from-transparent via-cyan/60 to-transparent" />
          </div>
        )}

        <p className="mt-3 text-[8px] leading-relaxed tracking-[0.12em] text-muted/70">
          MONTANDO CANVAS · VALIDANDO ASSETS HD 3× · RESTAURANDO OPERADOR
        </p>
      </div>
    </div>
  );
}
