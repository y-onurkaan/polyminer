export interface LoadedSprite {
  image: HTMLImageElement | null;
  ready: boolean;
  failed: boolean;
}

export interface SurfaceAssetBundle {
  skyHorizon: LoadedSprite;
  stationFuel: LoadedSprite;
  stationWorkshop: LoadedSprite;
  stationMuseum: LoadedSprite;
}

let cachedSurfaceAssets: SurfaceAssetBundle | null = null;

function resolveAssetUrl(relativePath: string): string {
  const base =
    typeof import.meta !== 'undefined' && import.meta.env && typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
}

function loadSprite(relativePath: string): LoadedSprite {
  const entry: LoadedSprite = {
    image: null,
    ready: false,
    failed: false
  };

  if (typeof Image === 'undefined') {
    return entry;
  }

  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    entry.ready = img.naturalWidth > 0 && img.naturalHeight > 0;
  };
  img.onerror = () => {
    entry.failed = true;
  };
  img.src = resolveAssetUrl(relativePath);
  entry.image = img;
  return entry;
}

/**
 * Lazily loads and caches the Neon Desert Phase 1 surface sprite bundle.
 * Safe to invoke in headless Node/Vitest environments where DOM Image does not exist.
 */
export function getSurfaceAssets(): SurfaceAssetBundle {
  if (!cachedSurfaceAssets) {
    cachedSurfaceAssets = {
      skyHorizon: loadSprite('assets/surface/sky-horizon.jpg'),
      stationFuel: loadSprite('assets/surface/station-fuel.png'),
      stationWorkshop: loadSprite('assets/surface/station-workshop.png'),
      stationMuseum: loadSprite('assets/surface/station-museum.png')
    };
  }
  return cachedSurfaceAssets;
}
