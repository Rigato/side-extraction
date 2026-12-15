/**
 * WP4.3 — feature flags centralizadas.
 *
 * Anomalias ficam DESLIGADAS por padrão nas raids normais: o `AnomalySystem`,
 * a view, o math e os testes unitários permanecem no código, mas nenhuma zona
 * é gerada/renderizada e nenhum dano/áudio/luz é aplicado. O override
 * `?anomalies=1` religa tudo para depuração/futuro conteúdo.
 */
export const ENABLE_ANOMALIES = false;

export const ANOMALIES_OVERRIDE_PARAM = 'anomalies';

function resolveSearch(search?: string): string {
  if (search !== undefined) {
    return search;
  }
  return typeof window === 'undefined' ? '' : window.location.search;
}

/** `true` apenas com a flag ligada ou `?anomalies=1` explícito na URL. */
export function areAnomaliesEnabled(search?: string): boolean {
  if (ENABLE_ANOMALIES) {
    return true;
  }
  return new URLSearchParams(resolveSearch(search)).get(ANOMALIES_OVERRIDE_PARAM) === '1';
}
