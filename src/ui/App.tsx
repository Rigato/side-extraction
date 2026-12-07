import { useEffect, useState } from 'react';
import { resolveMode, type GameMode } from '../shared/routes';
import { AssetLabOverlay } from './lab/AssetLabOverlay';
import { DebugHud } from './hud/DebugHud';
import { PhaserCanvas } from './components/PhaserCanvas';

export function App() {
  const [mode] = useState<GameMode>(() => resolveMode(window.location.search));

  useEffect(() => {
    document.title = mode === 'lab' ? 'Side Extraction — Asset Lab' : 'Side Extraction';
  }, [mode]);

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-void text-ink">
      <PhaserCanvas mode={mode} />
      <div className="pointer-events-none absolute inset-0 z-10">
        {mode === 'lab' ? <AssetLabOverlay /> : <DebugHud />}
      </div>
    </main>
  );
}
