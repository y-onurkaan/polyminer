export interface LoadedSprite {
  image: HTMLImageElement | null;
  baked: HTMLCanvasElement | null;
  ready: boolean;
  failed: boolean;
}

export interface SurfaceAssetBundle {
  skyHorizon: LoadedSprite;
  stationFuel: LoadedSprite;
  stationWorkshop: LoadedSprite;
  stationMuseum: LoadedSprite;
}

export interface VehicleAssetBundle {
  nomadRigBody: LoadedSprite;
}

export type GlowTone = 'cyan' | 'magenta' | 'gold' | 'amber' | 'crimson';

let cachedSurfaceAssets: SurfaceAssetBundle | null = null;
let cachedVehicleAssets: VehicleAssetBundle | null = null;
const glowSpriteCache: Partial<Record<GlowTone, HTMLCanvasElement>> = {};

function resolveAssetUrl(relativePath: string): string {
  const base =
    typeof import.meta !== 'undefined' && import.meta.env && typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
}

/**
 * Downscales a loaded image ONCE onto an offscreen canvas with high quality so
 * the 60 FPS game loop performs fast 1:1 GPU texture blits without per-frame
 * high-cost Lanczos resampling.
 */
function bakeSpriteCanvas(img: HTMLImageElement, targetW?: number, targetH?: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const w = targetW ? Math.min(img.naturalWidth, targetW) : img.naturalWidth;
  const h = targetH ? Math.min(img.naturalHeight, targetH) : img.naturalHeight;
  if (w <= 0 || h <= 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const cctx = canvas.getContext('2d');
  if (!cctx) return null;
  cctx.imageSmoothingEnabled = true;
  cctx.imageSmoothingQuality = 'high';
  cctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

function loadSprite(relativePath: string, maxBakeW?: number, maxBakeH?: number): LoadedSprite {
  const entry: LoadedSprite = {
    image: null,
    baked: null,
    ready: false,
    failed: false
  };

  if (typeof Image === 'undefined') {
    return entry;
  }

  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      entry.baked = bakeSpriteCanvas(img, maxBakeW, maxBakeH);
      entry.ready = true;
    }
  };
  img.onerror = () => {
    entry.failed = true;
  };
  img.src = resolveAssetUrl(relativePath);
  entry.image = img;
  return entry;
}

/**
 * Returns the fastest drawable source for a ready sprite (pre-baked 2x canvas if available).
 */
export function getDrawableSprite(sprite: LoadedSprite): CanvasImageSource | null {
  if (!sprite.ready) return null;
  return sprite.baked ?? sprite.image;
}

const GLOW_RGB: Record<GlowTone, string> = {
  cyan: '0, 229, 255',
  magenta: '255, 62, 162',
  gold: '255, 214, 138',
  amber: '255, 148, 56',
  crimson: '255, 64, 112'
};

/**
 * Returns a pre-rendered 96×96 soft radial glow canvas for zero-allocation
 * additive lighting blits at 60 FPS (eliminates per-frame createRadialGradient cost).
 */
export function getGlowSprite(tone: GlowTone): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const existing = glowSpriteCache[tone];
  if (existing) return existing;

  const size = 96;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const cctx = canvas.getContext('2d');
  if (!cctx) return null;

  const rgb = GLOW_RGB[tone];
  const grad = cctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, `rgba(${rgb}, 1.0)`);
  grad.addColorStop(0.42, `rgba(${rgb}, 0.36)`);
  grad.addColorStop(1.0, `rgba(${rgb}, 0.0)`);
  cctx.fillStyle = grad;
  cctx.fillRect(0, 0, size, size);

  glowSpriteCache[tone] = canvas;
  return canvas;
}

/**
 * Draws a cached radial glow sprite with zero per-frame gradient allocations.
 */
export function blitGlow(
  ctx: CanvasRenderingContext2D,
  tone: GlowTone,
  cx: number,
  cy: number,
  radius: number,
  alpha: number
): void {
  if (alpha <= 0.01 || radius <= 0.5) return;
  const sprite = getGlowSprite(tone);
  if (!sprite) return;
  const prevAlpha = ctx.globalAlpha;
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.drawImage(sprite, cx - radius, cy - radius, radius * 2, radius * 2);
  ctx.globalAlpha = prevAlpha;
}

/**
 * Lazily loads and caches the Neon Desert Phase 1 surface sprite bundle.
 * Pre-bakes station PNGs at 2x display resolution once on load for silky 60 FPS rendering.
 */
export function getSurfaceAssets(): SurfaceAssetBundle {
  if (!cachedSurfaceAssets) {
    cachedSurfaceAssets = {
      skyHorizon: loadSprite('assets/surface/sky-horizon.jpg'),
      stationFuel: loadSprite('assets/surface/station-fuel.png', 448, 328),
      stationWorkshop: loadSprite('assets/surface/station-workshop.png', 476, 318),
      stationMuseum: loadSprite('assets/surface/station-museum.png', 608, 438)
    };
  }
  return cachedSurfaceAssets;
}

/**
 * Lazily loads and caches the Neon Desert Phase 2 Nomad Mining Rig sprite bundle.
 * Pre-bakes the 256×256 sprite down to crisp 96×96 (2x Retina for 48×48 draw) once on load.
 */
export function getVehicleAssets(): VehicleAssetBundle {
  if (!cachedVehicleAssets) {
    cachedVehicleAssets = {
      nomadRigBody: loadSprite('assets/vehicle/nomad-rig-body.png', 96, 96)
    };
  }
  return cachedVehicleAssets;
}
