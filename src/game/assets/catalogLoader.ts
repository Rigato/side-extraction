import type { AssetCatalog } from '../../shared/assets';
import { validateCatalog } from './catalogValidator';

/**
 * Raiz pública resolvida a partir do BASE_URL do Vite e da URL atual.
 *
 * Funciona em dev (`/`) e no build com `base: './'` (Itch/subpath), porque
 * nunca usamos caminhos absolutos como `/assets/...`.
 */
function getPublicBase(): URL {
  return new URL(import.meta.env.BASE_URL, window.location.href);
}

export function getCatalogUrl(): string {
  return new URL('assets/asset_catalog.json', getPublicBase()).toString();
}

export function assetUrl(path: string): string {
  return new URL(path, getPublicBase()).toString();
}

let catalogPromise: Promise<AssetCatalog> | null = null;

async function fetchCatalog(): Promise<AssetCatalog> {
  const url = getCatalogUrl();
  const response = await fetch(url, { cache: 'no-cache' });

  if (!response.ok) {
    throw new Error(`catalogLoader: falha ao buscar ${url} (HTTP ${response.status}).`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`catalogLoader: resposta de ${url} não é JSON válido.`);
  }

  return validateCatalog(payload);
}

/**
 * Carrega e valida o catálogo uma única vez por sessão.
 * Em erro, o cache é limpo para permitir retry (botão do ErrorPanel).
 */
export function loadCatalogOnce(): Promise<AssetCatalog> {
  if (catalogPromise) {
    return catalogPromise;
  }

  let promise: Promise<AssetCatalog>;
  promise = fetchCatalog().catch((error: unknown) => {
    if (catalogPromise === promise) {
      catalogPromise = null;
    }
    throw error;
  });
  catalogPromise = promise;

  return promise;
}

export function resetCatalogCache(): void {
  catalogPromise = null;
}
