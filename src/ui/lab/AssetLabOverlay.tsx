import { useState } from 'react';
import type { AssetEntry, CatalogStatus, Point } from '../../shared/assets';
import type { EquipSlot } from '../../shared/items';
import { gameBus } from '../../shared/gameBus';
import { useCatalog } from '../hooks/useCatalog';
import { CatalogGrid } from './CatalogGrid';

const DEFAULT_AIM = 0;
const DEFAULT_WEIGHT = 0.5;
const MIN_AIM = -180;
const MAX_AIM = 180;
const MAX_WEIGHT = 1.2;

type ModPreset = 'off' | 'kit' | 'comp';

const MOD_PRESETS: Readonly<
  Record<
    ModPreset,
    Partial<Record<EquipSlot, string>>
  >
> = {
  off: {},
  kit: {
    muzzle: 'mod_silencer',
    optic: 'mod_optic_basic',
    underbarrel: 'mod_grip_tactical',
    magazine: 'mod_mag_extended',
  },
  comp: {
    muzzle: 'mod_compensator',
    optic: 'mod_optic_basic',
    underbarrel: 'mod_grip_tactical',
    magazine: 'mod_mag_extended',
  },
};

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatPoint(point: Point): string {
  return `${formatNumber(point.x)} / ${formatNumber(point.y)}`;
}

function statusLabel(status: CatalogStatus | null): string {
  if (!status) {
    return 'AGUARDANDO BOOT';
  }

  switch (status.state) {
    case 'idle':
      return 'IDLE';
    case 'loading':
      return 'CARREGANDO CATÁLOGO…';
    case 'ready':
      return 'CATÁLOGO PRONTO';
    case 'error':
      return 'ERRO NO CATÁLOGO';
  }
}

function weightBand(ratio: number): string {
  if (ratio < 0.5) {
    return 'LEVE';
  }
  if (ratio < 0.85) {
    return 'NOMINAL';
  }
  if (ratio <= 1) {
    return 'PESADO';
  }
  return 'CRÍTICO';
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="break-all text-right text-ink">{value}</dd>
    </div>
  );
}

function AssetMetadata({ entry, failed }: { entry: AssetEntry; failed: boolean }) {
  const sockets = Object.entries(entry.sockets);

  return (
    <div className="mt-2 border border-line bg-panel-2 p-3">
      <dl className="space-y-1 text-[10px]">
        <MetaRow label="KEY" value={entry.key} />
        <MetaRow label="CAT" value={entry.category} />
        <MetaRow label="SIZE" value={`${entry.width}×${entry.height}`} />
        <MetaRow label="PIVOT" value={formatPoint(entry.pivot)} />
        <MetaRow label="SHAPE" value={entry.fallback.shape} />
        <MetaRow label="COR" value={entry.fallback.color} />
        <MetaRow label="LABEL" value={entry.fallback.label ?? '—'} />
        <MetaRow label="FONTE" value={entry.available ? (failed ? 'PNG (FALHOU)' : 'PNG') : 'FALLBACK'} />
      </dl>

      <div className="mt-2 border-t border-line pt-2">
        <p className="text-[9px] tracking-[0.16em] text-muted">SOCKETS // {sockets.length}</p>
        {sockets.length === 0 ? (
          <p className="mt-1 text-[10px] text-muted">NENHUM</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {sockets.map(([name, point]) => (
              <li key={name} className="flex justify-between gap-3 text-[10px]">
                <span className="truncate text-cyan">{name}</span>
                <span className="shrink-0 text-ink">{formatPoint(point)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * Overlay React do Asset Lab.
 * Lê catálogo/status retidos no GameBus e envia comandos somente pelo Event Bus.
 */
export function AssetLabOverlay() {
  const { catalog, report, status } = useCatalog();

  const [aimAngle, setAimAngle] = useState(DEFAULT_AIM);
  const [weightRatio, setWeightRatio] = useState(DEFAULT_WEIGHT);
  const [markersEnabled, setMarkersEnabled] = useState(true);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [faction, setFaction] = useState<'operator' | 'scavenger' | 'corporate'>('operator');
  const [modPreset, setModPreset] = useState<ModPreset>('off');

  const assets = catalog ? Object.values(catalog.assets) : [];
  const selected = catalog && selectedKey ? (catalog.assets[selectedKey] ?? null) : null;
  const failedKeys = report?.failedKeys ?? [];
  const total = status?.total ?? assets.length;
  const fallback = status?.fallback ?? report?.fallbackKeys.length ?? 0;
  const loaded = status?.loaded ?? 0;
  const failed = status?.failed ?? failedKeys.length;

  const handleSelect = (key: string) => {
    setSelectedKey(key);
    gameBus.emit('debug:selectAsset', { key });
  };

  const handleAim = (value: number) => {
    setAimAngle(value);
    gameBus.emit('debug:setAimAngle', { angle: value });
  };

  const handleWeight = (value: number) => {
    setWeightRatio(value);
    gameBus.emit('debug:setWeightRatio', { ratio: value });
  };

  const handleMarkers = () => {
    const enabled = !markersEnabled;
    setMarkersEnabled(enabled);
    gameBus.emit('debug:setMarkers', { enabled });
  };

  const handleFaction = (next: 'operator' | 'scavenger' | 'corporate') => {
    setFaction(next);
    gameBus.emit('debug:setFaction', { faction: next });
  };

  const handleMods = (next: ModPreset) => {
    setModPreset(next);
    gameBus.emit('debug:setWeaponMods', { mods: { ...MOD_PRESETS[next] } });
  };

  const handleReset = () => {
    setAimAngle(DEFAULT_AIM);
    setWeightRatio(DEFAULT_WEIGHT);
    setMarkersEnabled(true);
    setSelectedKey(null);
    setFaction('operator');
    setModPreset('off');
    gameBus.emit('debug:resetRoom', undefined);
  };

  return (
    <div className="absolute inset-0">
      <aside className="pointer-events-auto absolute bottom-6 left-6 top-6 flex w-[clamp(300px,19.8vw,380px)] flex-col border border-line bg-panel/95">
        <header className="border-b border-line p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] tracking-[0.28em] text-muted">SIDE EXTRACTION</p>
              <h1 className="mt-1 text-lg tracking-[0.14em] text-ink">ASSET LAB</h1>
            </div>
            <span className="shrink-0 border border-amber/50 px-2 py-0.5 text-[10px] tracking-[0.16em] text-amber">
              {fallback} FALLBACK
            </span>
          </div>

          <div className="mt-3 flex items-center justify-between text-[10px] tracking-[0.08em] text-muted">
            <span>{total} ASSETS</span>
            <span className="flex gap-3">
              <span className="text-cyan">{loaded} LOADED</span>
              <span className="text-rust">{failed} FAILED</span>
            </span>
          </div>

          <p className="mt-2 text-[10px] tracking-[0.16em] text-muted">{statusLabel(status)}</p>

          {status?.state === 'error' && (
            <p className="mt-2 border border-rust/60 bg-rust/10 p-2 text-[10px] leading-relaxed text-rust">
              {status.error ?? 'Falha desconhecida.'}
            </p>
          )}
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <p className="mb-2 text-[10px] tracking-[0.22em] text-muted">CATÁLOGO // GRADE</p>
          <CatalogGrid
            assets={assets}
            failedKeys={failedKeys}
            selectedKey={selectedKey}
            onSelect={handleSelect}
          />
        </div>

        <footer className="border-t border-line p-3 text-[9px] leading-relaxed text-muted">
          Clique em um card para inspecionar pivot e sockets. Assets indisponíveis usam fallback
          geométrico sem requisição de PNG.
        </footer>
      </aside>

      <aside className="pointer-events-auto absolute bottom-6 right-6 top-6 flex w-[clamp(220px,16.7vw,320px)] flex-col border border-line bg-panel/95">
        <header className="border-b border-line p-4">
          <p className="text-[10px] tracking-[0.28em] text-muted">INSPEÇÃO</p>
          <h2 className="mt-1 text-sm tracking-[0.14em] text-ink">CONTROLES</h2>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
          <section>
            <div className="flex items-center justify-between text-[10px] tracking-[0.2em]">
              <label htmlFor="lab-aim" className="text-muted">
                MIRA
              </label>
              <span className="text-cyan">{Math.round(aimAngle)}°</span>
            </div>
            <input
              id="lab-aim"
              type="range"
              min={MIN_AIM}
              max={MAX_AIM}
              step={1}
              value={aimAngle}
              onChange={(event) => handleAim(Number(event.target.value))}
              className="mt-2 w-full cursor-pointer accent-cyan"
            />
            <div className="flex justify-between text-[9px] text-muted">
              <span>-180°</span>
              <span>0°</span>
              <span>180°</span>
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between text-[10px] tracking-[0.2em]">
              <label htmlFor="lab-weight" className="text-muted">
                PESO
              </label>
              <span className="text-amber">
                {weightRatio.toFixed(2)} · {weightBand(weightRatio)}
              </span>
            </div>
            <input
              id="lab-weight"
              type="range"
              min={0}
              max={MAX_WEIGHT}
              step={0.05}
              value={weightRatio}
              onChange={(event) => handleWeight(Number(event.target.value))}
              className="mt-2 w-full cursor-pointer accent-amber"
            />
            <div className="flex justify-between text-[9px] text-muted">
              <span>0,00</span>
              <span>0,50</span>
              <span>1,20</span>
            </div>
          </section>

          <section className="border-t border-line pt-4">
            <div className="flex items-center justify-between">
              <span className="text-[10px] tracking-[0.2em] text-muted">FACÇÃO</span>
              <span className="text-[10px] uppercase tracking-[0.14em] text-cyan">{faction}</span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1">
              {(['operator', 'scavenger', 'corporate'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={faction === option}
                  onClick={() => handleFaction(option)}
                  className={[
                    'border px-1 py-1 text-[9px] uppercase tracking-[0.08em] transition-colors',
                    faction === option
                      ? 'border-cyan/60 bg-cyan/10 text-cyan'
                      : 'border-line text-muted hover:text-ink',
                  ].join(' ')}
                >
                  {option === 'operator' ? 'OPER' : option === 'scavenger' ? 'SCAV' : 'CORP'}
                </button>
              ))}
            </div>
          </section>

          <section className="border-t border-line pt-4">
            <div className="flex items-center justify-between">
              <span className="text-[10px] tracking-[0.2em] text-muted">MODS</span>
              <span className="text-[10px] uppercase tracking-[0.14em] text-amber">
                {modPreset}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1">
              {(['off', 'kit', 'comp'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={modPreset === option}
                  onClick={() => handleMods(option)}
                  className={[
                    'border px-1 py-1 text-[9px] uppercase tracking-[0.08em] transition-colors',
                    modPreset === option
                      ? 'border-amber/60 bg-amber/10 text-amber'
                      : 'border-line text-muted hover:text-ink',
                  ].join(' ')}
                >
                  {option === 'off' ? 'OFF' : option === 'kit' ? 'KIT' : 'COMP'}
                </button>
              ))}
            </div>
          </section>

          <section className="border-t border-line pt-4">
            <div className="flex items-center justify-between">
              <span className="text-[10px] tracking-[0.2em] text-muted">MARCADORES</span>
              <button
                type="button"
                aria-pressed={markersEnabled}
                onClick={handleMarkers}
                className={[
                  'border px-3 py-1 text-[10px] tracking-[0.2em] transition-colors',
                  markersEnabled
                    ? 'border-cyan/60 bg-cyan/10 text-cyan'
                    : 'border-line text-muted hover:text-ink',
                ].join(' ')}
              >
                {markersEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
            <p className="mt-1 text-[9px] text-muted">
              Pivot amarelo (P) · sockets ciano com o nome do encaixe.
            </p>
          </section>

          <section className="border-t border-line pt-4">
            <p className="text-[10px] tracking-[0.22em] text-muted">ASSET SELECIONADO</p>
            {selected ? (
              <AssetMetadata entry={selected} failed={failedKeys.includes(selected.key)} />
            ) : (
              <p className="mt-2 border border-line bg-panel-2 p-3 text-[10px] leading-relaxed text-muted">
                Nenhum asset selecionado. Clique em um card da grade para mostrar o preview,
                o pivot e os sockets no canvas.
              </p>
            )}
          </section>
        </div>

        <footer className="border-t border-line p-4">
          <button
            type="button"
            onClick={handleReset}
            className="w-full border border-line px-3 py-2 text-[10px] tracking-[0.2em] text-ink transition-colors hover:border-cyan/60 hover:text-cyan"
          >
            RESET VIEW
          </button>
        </footer>
      </aside>
    </div>
  );
}
