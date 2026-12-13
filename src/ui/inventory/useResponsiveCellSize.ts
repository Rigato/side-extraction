import { useEffect, useState } from 'react';
import { responsiveCellSize } from './inventoryViewMath';

/**
 * Tamanho de célula responsivo que acompanha `resize` do navegador.
 *
 * Os overlays usam como default; uma prop `cellSize` explícita continua
 * vencendo (testes e previews com fixtures).
 */
export function useResponsiveCellSize(): number {
  const [size, setSize] = useState(() => responsiveCellSize());

  useEffect(() => {
    const onResize = () => setSize(responsiveCellSize());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return size;
}
