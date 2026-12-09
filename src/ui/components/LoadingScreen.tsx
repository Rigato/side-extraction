import type { GameMode } from '../../shared/routes';

interface LoadingScreenProps {
  mode: GameMode;
}

export function LoadingScreen({ mode }: LoadingScreenProps) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-void/85">
      <div className="w-[min(26rem,82vw)] border border-line bg-panel p-6">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <span className="text-[11px] tracking-[0.3em] text-muted">SIDE EXTRACTION</span>
          <span className="border border-cyan/40 px-2 py-0.5 text-[10px] tracking-[0.2em] text-cyan">
            {mode === 'lab' ? 'LAB' : mode === 'raid' ? 'RAID' : 'TEST'}
          </span>
        </div>

        <p className="mt-5 text-sm tracking-[0.16em] text-ink">INICIALIZANDO NÚCLEO</p>
        <p className="mt-2 text-xs leading-relaxed text-muted">
          Abrindo o boot, montando o canvas e preparando o estado compartilhado.
        </p>

        <div className="mt-6 h-px w-full overflow-hidden bg-line">
          <div className="h-full w-1/3 animate-pulse bg-cyan" />
        </div>
      </div>
    </div>
  );
}
