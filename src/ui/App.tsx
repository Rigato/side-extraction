import { useEffect, useState } from 'react';
import { resolveMode, type GameMode } from '../shared/routes';
import { AssetLabOverlay } from './lab/AssetLabOverlay';
import { ArenaHud } from './arena/ArenaHud';
import { ArenaOverlay } from './arena/ArenaOverlay';
import { BaseHud } from './base/BaseHud';
import { BaseOverlay } from './base/BaseOverlay';
import { DamageVignette } from './hud/DamageVignette';
import { DebugHud } from './hud/DebugHud';
import { DeathOverlay } from './hud/DeathOverlay';
import { PhaserCanvas } from './components/PhaserCanvas';
import { ResultOverlay } from './raid/ResultOverlay';
import { ToastStack } from './components/ToastStack';
import { ContainerOverlay } from './container/ContainerOverlay';
import { InventoryOverlay } from './inventory/InventoryOverlay';
import { SkillTreeOverlay } from './skills/SkillTreeOverlay';
import { closeSkillTree, useSkillTreeOpen } from './skills/useSkillTree';
import { useArenaState } from './hooks/useArena';
import { useActiveSlot } from './hooks/useActiveSlot';
import { useBaseScene } from './hooks/useBaseScene';
import { useUiMode } from './hooks/useUiMode';
import { MainMenuOverlay } from './menu/MainMenuOverlay';
import { useGamepadMenuNav } from './hooks/useGamepadMenuNav';
import {
  closeSettings,
  toggleSettings,
  useSettingsOpen,
} from './hooks/useSettings';
import { SettingsOverlay } from './settings/SettingsOverlay';

export function App() {
  const [mode] = useState<GameMode>(() => resolveMode(window.location.search));
  const uiMode = useUiMode();
  const activeSlot = useActiveSlot();
  const baseScene = useBaseScene();
  const arena = useArenaState();
  const skillTreeOpen = useSkillTreeOpen();
  const settingsOpen = useSettingsOpen();
  useGamepadMenuNav();

  useEffect(() => {
    document.title = mode === 'lab' ? 'Side Extraction — Asset Lab' : 'Side Extraction';
  }, [mode]);

  // WP3.4: F10 abre/fecha as configurações de qualquer cena/overlay.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== 'F10' ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      ) {
        return;
      }
      event.preventDefault();
      toggleSettings();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-void text-ink">
      <PhaserCanvas mode={mode} />
      <div className="pointer-events-none absolute inset-0 z-10">
        {mode === 'menu' && activeSlot === null ? (
          <MainMenuOverlay />
        ) : mode === 'lab' ? (
          <AssetLabOverlay />
        ) : arena.active ? (
          <>
            <DamageVignette />
            <ToastStack />
            {uiMode === 'inventory' && <InventoryOverlay />}
            {arena.phase !== 'ended' && <ArenaHud />}
            <ArenaOverlay />
          </>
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
            <DamageVignette />
            <DebugHud />
            <ToastStack />
            {uiMode === 'inventory' && <InventoryOverlay />}
            {uiMode === 'container' && <ContainerOverlay />}
            {uiMode === 'dead' && <DeathOverlay />}
            {uiMode === 'result' && <ResultOverlay />}
            {uiMode === 'base' && <BaseOverlay />}
          </>
        )}
        {settingsOpen && (
          <SettingsOverlay onClose={closeSettings} />
        )}
      </div>
    </main>
  );
}
