import { useEffect, useState } from 'react';
import { resolveMode, type GameMode } from '../shared/routes';
import { AssetLabOverlay } from './lab/AssetLabOverlay';
import { BaseHud } from './base/BaseHud';
import { BaseOverlay } from './base/BaseOverlay';
import { DebugHud } from './hud/DebugHud';
import { DeathOverlay } from './hud/DeathOverlay';
import { PhaserCanvas } from './components/PhaserCanvas';
import { ResultOverlay } from './raid/ResultOverlay';
import { ToastStack } from './components/ToastStack';
import { ContainerOverlay } from './container/ContainerOverlay';
import { InventoryOverlay } from './inventory/InventoryOverlay';
import { SkillTreeOverlay } from './skills/SkillTreeOverlay';
import { closeSkillTree, useSkillTreeOpen } from './skills/useSkillTree';
import { useBaseScene } from './hooks/useBaseScene';
import { useUiMode } from './hooks/useUiMode';

export function App() {
  const [mode] = useState<GameMode>(() => resolveMode(window.location.search));
  const uiMode = useUiMode();
  const baseScene = useBaseScene();
  const skillTreeOpen = useSkillTreeOpen();

  useEffect(() => {
    document.title = mode === 'lab' ? 'Side Extraction — Asset Lab' : 'Side Extraction';
  }, [mode]);

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-void text-ink">
      <PhaserCanvas mode={mode} />
      <div className="pointer-events-none absolute inset-0 z-10">
        {mode === 'lab' ? (
          <AssetLabOverlay />
        ) : baseScene.active ? (
          <>
            <ToastStack />
            {uiMode !== 'base' && <BaseHud />}
            {uiMode === 'base' && <BaseOverlay />}
            {uiMode !== 'base' && skillTreeOpen && (
              <SkillTreeOverlay onClose={closeSkillTree} />
            )}
          </>
        ) : (
          <>
            <DebugHud />
            <ToastStack />
            {uiMode === 'inventory' && <InventoryOverlay />}
            {uiMode === 'container' && <ContainerOverlay />}
            {uiMode === 'dead' && <DeathOverlay />}
            {uiMode === 'result' && <ResultOverlay />}
            {uiMode === 'base' && <BaseOverlay />}
          </>
        )}
      </div>
    </main>
  );
}
