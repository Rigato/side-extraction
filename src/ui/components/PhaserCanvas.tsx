import { useEffect, useRef, useState } from 'react';
import { createGame } from '../../game/main';
import type { GameMode } from '../../shared/routes';
import { ErrorPanel } from './ErrorPanel';
import { LoadingScreen } from './LoadingScreen';

type GameInstance = Awaited<ReturnType<typeof createGame>>;

interface PhaserCanvasProps {
  mode: GameMode;
}

export function PhaserCanvas({ mode }: PhaserCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    let cancelled = false;
    const gameRef: { current: GameInstance | null } = { current: null };

    setPhase('loading');
    setError(null);

    createGame(mode, container)
      .then((created) => {
        if (cancelled) {
          created.destroy(true);
          return;
        }

        gameRef.current = created;
        setPhase('ready');
      })
      .catch((reason: unknown) => {
        if (cancelled) {
          return;
        }

        setError(reason instanceof Error ? reason.message : String(reason));
        setPhase('error');
      });

    return () => {
      cancelled = true;
      if (gameRef.current) {
        gameRef.current.destroy(true);
        gameRef.current = null;
      }
    };
  }, [mode, attempt]);

  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="absolute inset-0" aria-label="Canvas do jogo" />
      {phase === 'loading' && <LoadingScreen mode={mode} />}
      {phase === 'error' && (
        <ErrorPanel
          message={error ?? 'Falha desconhecida durante o boot do jogo.'}
          onRetry={() => setAttempt((value) => value + 1)}
        />
      )}
    </div>
  );
}
