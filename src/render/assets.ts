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

export interface UndergroundAssetBundle {
  biomes: Record<string, LoadedSprite>;
  rock: LoadedSprite;
  bedrock: LoadedSprite;
  shaft: LoadedSprite;
  gas: LoadedSprite;
  magma: LoadedSprite;
  chest: LoadedSprite;
  ores: Record<string, LoadedSprite>;
  relics: Record<string, LoadedSprite>;
}

export type GlowTone = 'cyan' | 'magenta' | 'gold' | 'amber' | 'crimson' | 'green';

let cachedSurfaceAssets: SurfaceAssetBundle | null = null;
let cachedVehicleAssets: VehicleAssetBundle | null = null;
let cachedUndergroundAssets: UndergroundAssetBundle | null = null;
const glowSpriteCache: Partial<Record<GlowTone, HTMLCanvasElement>> = {};

const ASSET_CACHE_VERSION = 'v6';

export function resolveAssetUrl(relativePath: string): string {
  const base =
    typeof import.meta !== 'undefined' && import.meta.env && typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const cleanPath = relativePath.replace(/^\/+/, '');
  const sep = cleanPath.includes('?') ? '&' : '?';
  return `${normalizedBase}${cleanPath}${sep}v=${ASSET_CACHE_VERSION}`;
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
export function getDrawableSprite(sprite: LoadedSprite | undefined): CanvasImageSource | null {
  if (!sprite || !sprite.ready) return null;
  return sprite.baked ?? sprite.image;
}

const GLOW_RGB: Record<GlowTone, string> = {
  cyan: '0, 229, 255',
  magenta: '255, 62, 162',
  gold: '255, 214, 138',
  amber: '255, 148, 56',
  crimson: '255, 64, 112',
  green: '112, 255, 96'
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
 */
export function getSurfaceAssets(): SurfaceAssetBundle {
  if (!cachedSurfaceAssets) {
    cachedSurfaceAssets = {
      skyHorizon: loadSprite('assets/surface/sky-horizon.jpg'),
      stationFuel: loadSprite('assets/surface/station-fuel.png', 448, 328),
      stationWorkshop: loadSprite('assets/surface/station-workshop.png', 476, 318),
      stationMuseum: loadSprite('assets/surface/station-museum.png', 608, 600)
    };
  }
  return cachedSurfaceAssets;
}

/**
 * Lazily loads and caches the Neon Desert Phase 2 Nomad Mining Rig sprite bundle.
 */
export function getVehicleAssets(): VehicleAssetBundle {
  if (!cachedVehicleAssets) {
    cachedVehicleAssets = {
      nomadRigBody: loadSprite('assets/vehicle/nomad-rig-body.png', 96, 96)
    };
  }
  return cachedVehicleAssets;
}

/**
 * Lazily loads and caches the Neon Desert Phase 3 underground biome atlases,
 * relic-tech elevator shaft, sculpted multi-faceted ores, prestigious fossils,
 * rocks, bedrock, hazards, and chest sprites.
 */
export function getUndergroundAssets(): UndergroundAssetBundle {
  if (!cachedUndergroundAssets) {
    cachedUndergroundAssets = {
      biomes: {
        crust: loadSprite('assets/underground/biome-crust.png', 384, 384),
        quartz: loadSprite('assets/underground/biome-quartz.png', 384, 384),
        basalt: loadSprite('assets/underground/biome-basalt.png', 384, 384),
        magma: loadSprite('assets/underground/biome-magma.png', 384, 384)
      },
      rock: loadSprite('assets/underground/tile-rock.png', 96, 96),
      bedrock: loadSprite('assets/underground/tile-bedrock.png', 96, 96),
      shaft: loadSprite('assets/underground/tile-shaft.png', 96, 96),
      gas: loadSprite('assets/underground/hazard-gas.png', 96, 96),
      magma: loadSprite('assets/underground/hazard-magma.png', 96, 96),
      chest: loadSprite('assets/underground/tile-chest.png', 96, 96),
      ores: {
        copper: loadSprite('assets/underground/ore-copper.png', 96, 96),
        iron: loadSprite('assets/underground/ore-iron.png', 96, 96),
        silver: loadSprite('assets/underground/ore-silver.png', 96, 96),
        gold: loadSprite('assets/underground/ore-gold.png', 96, 96),
        emerald: loadSprite('assets/underground/ore-emerald.png', 96, 96),
        diamond: loadSprite('assets/underground/ore-diamond.png', 96, 96),
        ancient_core: loadSprite('assets/underground/ore-ancient-core.png', 96, 96)
      },
      relics: {
        trilobite: loadSprite('assets/underground/relic-trilobite.png', 96, 96),
        amber: loadSprite('assets/underground/relic-amber.png', 96, 96),
        dino_skull: loadSprite('assets/underground/relic-dino-skull.png', 96, 96),
        alien_gear: loadSprite('assets/underground/relic-alien-gear.png', 96, 96),
        obsidian_tablet: loadSprite('assets/underground/relic-obsidian-tablet.png', 96, 96),
        core_shard: loadSprite('assets/underground/relic-core-shard.png', 96, 96)
      }
    };
  }
  return cachedUndergroundAssets;
}
