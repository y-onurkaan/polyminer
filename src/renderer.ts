import { Tile, TileType, RemotePlayerState } from './types';
import {
  TILE_SIZE,
  GRID_WIDTH,
  GRID_HEIGHT,
  SURFACE_ROW,
  STATION_PAD_WIDTH,
  FUEL_PAD_START_COL,
  MUSEUM_PAD_START_COL,
  SHOP_PAD_START_COL,
  SAFE_LANDING_SPEED,
  MAGMA_NO_RAIL_START_ROW,
  getBiomeForDepth
} from './constants';
import { PlayerExtendedState, PLAYER_WIDTH, PLAYER_HEIGHT, MAX_FALL_SPEED } from './player';
import { getWorldRenderVersion, findAncientCoreCoords } from './world';
import { getDamageFlashAlpha, getBiomeBanner } from './effects';
import {
  renderNeonDesertAtmosphere,
  renderNeonDesertStations,
  renderNeonDesertSurfacePads
} from './render/surface';
import { renderNomadMiningRig } from './render/vehicle';
import { renderUndergroundGrid } from './render/underground';

let radarCacheCanvas: HTMLCanvasElement | null = null;
let radarCacheVersion = -1;
let radarCacheWidth = 0;
let radarCacheHeight = 0;

// Deterministic subterranean ambient motes (zero per-frame allocations)
const AMBIENT_MOTES = Array.from({ length: 18 }, (_, i) => ({
  nx: ((i * 73 + 19) % 97) / 97,
  ny: ((i * 137 + 41) % 101) / 101,
  driftX: ((i % 5) - 2) * 3.5,
  driftY: 6 + (i % 4) * 4,
  radius: 1.0 + (i % 3) * 0.55,
  phase: i * 0.9
}));

function getBiomeMoteRgb(biomeId: string): [number, number, number] {
  switch (biomeId) {
    case 'quartz':
      return [255, 120, 198];
    case 'basalt':
      return [0, 229, 255];
    case 'magma':
      return [255, 42, 133];
    default:
      return [255, 184, 125];
  }
}

function renderBiomeAmbientMotes(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  cameraY: number,
  viewportWidth: number,
  viewportHeight: number,
  surfaceScreenY: number,
  nowMs: number
): void {
  const undergroundTop = Math.max(0, surfaceScreenY);
  if (undergroundTop >= viewportHeight) return;

  const viewCenterRow = Math.floor((cameraY + viewportHeight * 0.5) / TILE_SIZE);
  const biome = getBiomeForDepth(viewCenterRow);
  const [r, g, b] = getBiomeMoteRgb(biome.id);
  const t = nowMs * 0.001;
  const riseDir = biome.id === 'magma' ? -1 : 1;

  ctx.save();
  for (const m of AMBIENT_MOTES) {
    const px = (((m.nx * viewportWidth - cameraX * 0.35 + t * m.driftX) % viewportWidth) + viewportWidth) % viewportWidth;
    const py = (((m.ny * viewportHeight - cameraY * 0.65 + t * m.driftY * riseDir) % viewportHeight) + viewportHeight) % viewportHeight;
    if (py < undergroundTop + 6) continue;

    const alpha = Math.max(0.08, 0.24 + 0.30 * Math.sin(t * 2.2 + m.phase));
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
    const size = m.radius * 2;
    ctx.fillRect(px, py, size, size);
  }
  ctx.restore();
}

// 240-second (4-minute) continuous, relaxed Day / Night cycle
const CYCLE_DURATION = 240;

interface SkyKeyframe {
  t: number;
  top: [number, number, number];
  bottom: [number, number, number];
  night: number;   // 0.0 (day) -> 1.0 (night)
  sunset: number;  // 0.0 -> 1.0
}

const SKY_KEYFRAMES: SkyKeyframe[] = [
  // Vapor-Moebius Perpetual Sunset-to-Twilight Cycle (starts at iconic Neon Desert Golden-Twilight!)
  { t: 0.00, top: [45, 22, 74], bottom: [255, 168, 130], night: 0.15, sunset: 0.9 },  // #2d164a -> #ffa882
  { t: 0.18, top: [79, 40, 107], bottom: [255, 180, 138], night: 0.10, sunset: 0.85 }, // #4f286b -> #ffb48a
  { t: 0.30, top: [34, 17, 59], bottom: [217, 85, 122], night: 0.35, sunset: 1.0 },   // #22113b -> #d9557a
  { t: 0.45, top: [20, 11, 38], bottom: [107, 42, 102], night: 0.78, sunset: 0.45 },  // #140b26 -> #6b2a66
  { t: 0.62, top: [15, 8, 30], bottom: [68, 28, 86], night: 0.95, sunset: 0.20 },     // #0f081e -> #441c56
  { t: 0.78, top: [42, 20, 72], bottom: [242, 95, 124], night: 0.30, sunset: 0.95 },  // #2a1448 -> #f25f7c
  { t: 0.90, top: [65, 32, 96], bottom: [255, 184, 138], night: 0.12, sunset: 0.85 }, // #412060 -> #ffb88a
  { t: 1.00, top: [45, 22, 74], bottom: [255, 168, 130], night: 0.15, sunset: 0.9 }
];

function getSkyParameters(nowMs: number) {
  const cycleTime = ((nowMs / 1000) % CYCLE_DURATION) / CYCLE_DURATION;

  let k1 = SKY_KEYFRAMES[0];
  let k2 = SKY_KEYFRAMES[1];
  for (let i = 0; i < SKY_KEYFRAMES.length - 1; i++) {
    if (cycleTime >= SKY_KEYFRAMES[i].t && cycleTime <= SKY_KEYFRAMES[i + 1].t) {
      k1 = SKY_KEYFRAMES[i];
      k2 = SKY_KEYFRAMES[i + 1];
      break;
    }
  }

  const span = k2.t - k1.t;
  const factor = span > 0 ? (cycleTime - k1.t) / span : 0;

  const topR = Math.round(k1.top[0] + (k2.top[0] - k1.top[0]) * factor);
  const topG = Math.round(k1.top[1] + (k2.top[1] - k1.top[1]) * factor);
  const topB = Math.round(k1.top[2] + (k2.top[2] - k1.top[2]) * factor);

  const botR = Math.round(k1.bottom[0] + (k2.bottom[0] - k1.bottom[0]) * factor);
  const botG = Math.round(k1.bottom[1] + (k2.bottom[1] - k1.bottom[1]) * factor);
  const botB = Math.round(k1.bottom[2] + (k2.bottom[2] - k1.bottom[2]) * factor);

  const night = k1.night + (k2.night - k1.night) * factor;
  const sunset = k1.sunset + (k2.sunset - k1.sunset) * factor;

  return {
    cycleTime,
    topColor: `rgb(${topR}, ${topG}, ${topB})`,
    bottomColor: `rgb(${botR}, ${botG}, ${botB})`,
    night,
    sunset
  };
}

/**
 * Draws a mathematically precise regular polygon.
 */
export function drawPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  fillColor: string,
  strokeColor?: string,
  rotation: number = 0
): void {
  if (sides < 3) return;

  ctx.save();
  ctx.beginPath();

  const angleStep = (Math.PI * 2) / sides;
  const initialOffset = -Math.PI / 2 + rotation;

  for (let i = 0; i < sides; i++) {
    const angle = initialOffset + i * angleStep;
    const x = cx + radius * Math.cos(angle);
    const y = cy + radius * Math.sin(angle);

    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }

  ctx.closePath();
  ctx.fillStyle = fillColor;
  ctx.fill();

  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Minimalist facet highlight
  if (radius > 8) {
    ctx.beginPath();
    const innerRadius = radius * 0.45;
    for (let i = 0; i < sides; i++) {
      const angle = initialOffset + i * angleStep;
      const x = cx + innerRadius * Math.cos(angle);
      const y = cy + innerRadius * Math.sin(angle);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fill();
  }

  ctx.restore();
}

export interface OreVisualStyle {
  material: 'metal' | 'precious_metal' | 'gem' | 'relic';
  spec: string;
  light: string;
  base: string;
  shadow: string;
  deep: string;
  veinColor: string;
  auraRgb?: string;
  sparkle: boolean;
  tableRatio: number;
}

const ORE_VISUAL_STYLES: Record<string, OreVisualStyle> = {
  copper: {
    material: 'metal',
    spec: '#fde68a',
    light: '#f59e0b',
    base: '#d97706',
    shadow: '#9a3412',
    deep: '#451a03',
    veinColor: 'rgba(217, 119, 6, 0.42)',
    sparkle: false,
    tableRatio: 0.44
  },
  iron: {
    material: 'metal',
    spec: '#f1f5f9',
    light: '#cbd5e1',
    base: '#94a3b8',
    shadow: '#475569',
    deep: '#1e293b',
    veinColor: 'rgba(148, 163, 184, 0.36)',
    sparkle: false,
    tableRatio: 0.44
  },
  silver: {
    material: 'precious_metal',
    spec: '#ffffff',
    light: '#f1f5f9',
    base: '#cbd5e1',
    shadow: '#64748b',
    deep: '#334155',
    veinColor: 'rgba(226, 232, 240, 0.42)',
    sparkle: true,
    tableRatio: 0.46
  },
  gold: {
    material: 'precious_metal',
    spec: '#fef9c3',
    light: '#fde047',
    base: '#eab308',
    shadow: '#a16207',
    deep: '#422006',
    veinColor: 'rgba(250, 204, 21, 0.46)',
    auraRgb: '250, 204, 21',
    sparkle: true,
    tableRatio: 0.46
  },
  emerald: {
    material: 'gem',
    spec: '#d1fae5',
    light: '#34d399',
    base: '#10b981',
    shadow: '#047857',
    deep: '#022c22',
    veinColor: 'rgba(16, 185, 129, 0.46)',
    auraRgb: '16, 185, 129',
    sparkle: true,
    tableRatio: 0.50
  },
  diamond: {
    material: 'gem',
    spec: '#ffffff',
    light: '#bae6fd',
    base: '#38bdf8',
    shadow: '#0284c7',
    deep: '#082f49',
    veinColor: 'rgba(56, 189, 248, 0.52)',
    auraRgb: '56, 189, 248',
    sparkle: true,
    tableRatio: 0.52
  },
  ancient_core: {
    material: 'relic',
    spec: '#fdf2f8',
    light: '#f472b6',
    base: '#ec4899',
    shadow: '#9d174d',
    deep: '#500724',
    veinColor: 'rgba(236, 72, 153, 0.55)',
    auraRgb: '236, 72, 153',
    sparkle: true,
    tableRatio: 0.48
  }
};

/**
 * Returns the 5-tone material & facet styling palette for a mineral ore ID.
 */
export function getOreVisualStyle(oreId: string, fallbackColor: string = '#cbd5e1'): OreVisualStyle {
  const found = ORE_VISUAL_STYLES[oreId];
  if (found) return found;
  return {
    material: 'metal',
    spec: '#f8fafc',
    light: fallbackColor,
    base: fallbackColor,
    shadow: '#475569',
    deep: '#0f172a',
    veinColor: 'rgba(203, 213, 225, 0.35)',
    sparkle: false,
    tableRatio: 0.46
  };
}

/**
 * Renders the world grid with Fog of War (revealed tiles) and depth indicators.
 */
export function renderWorld(
  ctx: CanvasRenderingContext2D,
  world: Tile[][],
  cameraX: number,
  cameraY: number,
  viewportWidth: number,
  viewportHeight: number,
  player?: PlayerExtendedState,
  remotePlayers?: Map<string, RemotePlayerState>,
  includeMiniRadar: boolean = true
): void {
  const surfaceScreenY = SURFACE_ROW * TILE_SIZE - cameraY;
  const now = performance.now();
  const skyParams = getSkyParameters(now);

  // 1. Neon Desert Phase 1: 1:1 Panorama Sky, Mesas, Shipwreck & Live Atmospheric Lights
  renderNeonDesertAtmosphere(ctx, cameraX, cameraY, viewportWidth, viewportHeight, surfaceScreenY, now, skyParams.night);

  // 2. Neon Desert Phase 1: 3 High-Detail Surface Stations (Fuel, Workshop Hangar, Monumental Museum)
  renderNeonDesertStations(ctx, cameraX, surfaceScreenY, viewportHeight, now, skyParams.night, player?.discoveredRelics?.length ?? 0);

  // 3. Neon Desert Phase 3: Seamless 4-Biome Canyon Strata, Relic-Tech Shaft, Sculpted Ores & Relics
  renderUndergroundGrid(ctx, world, cameraX, cameraY, viewportWidth, viewportHeight, now, player);

  // Surface Landing Platforms (İKMAL / ATÖLYE / MÜZE) & Desert Surface Cap
  renderNeonDesertSurfacePads(ctx, world, cameraX, surfaceScreenY, viewportWidth, viewportHeight, now);

  // 4. Subterranean Ambient Biome Motes
  if (surfaceScreenY < viewportHeight) {
    renderBiomeAmbientMotes(ctx, cameraX, cameraY, viewportWidth, viewportHeight, surfaceScreenY, now);
  }

  // 5. Vertical Mini-Radar Map (decoupled when called outside camera shake transform)
  if (includeMiniRadar && player) {
    renderMiniRadar(ctx, world, player, cameraX, cameraY, viewportWidth, viewportHeight, viewportWidth, viewportHeight, remotePlayers);
  }
}

/**
 * Draws the vertical mini-radar map on the left edge of the screen.
 */
export function renderMiniRadar(
  ctx: CanvasRenderingContext2D,
  world: Tile[][],
  player: PlayerExtendedState,
  cameraX: number,
  cameraY: number,
  visibleWorldWidth: number,
  visibleWorldHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  remotePlayers?: Map<string, RemotePlayerState>
): void {
  const scaleX = 2; // GRID_WIDTH * 2 = 56px
  const cacheW = GRID_WIDTH * scaleX;
  const radarW = cacheW + 6;
  const radarX = 12;

  const mobileControlsEl = typeof document !== 'undefined' ? document.getElementById('mobile-controls') : null;
  const hasTouchOverlay =
    viewportWidth <= 900
      ? !mobileControlsEl?.classList.contains('force-hide')
      : !!mobileControlsEl?.classList.contains('force-show');
  const bottomClearance = hasTouchOverlay ? 148 : 12;
  const radarH = Math.min(252, Math.max(120, viewportHeight - bottomClearance - 16));
  const radarY = Math.max(10, viewportHeight - radarH - bottomClearance);
  const now = performance.now();

  ctx.save();

  // Glassmorphic dark card
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(radarX, radarY, radarW, radarH, 5);
  ctx.fill();
  ctx.stroke();

  // Header Title
  ctx.font = 'bold 8px monospace';
  ctx.fillStyle = '#38bdf8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('RADAR 550m', radarX + radarW / 2, radarY + 5);

  // Map canvas inside card
  const mapX = radarX + 3;
  const mapY = radarY + 18;
  const cacheH = radarH - 23;
  const scaleY = cacheH / GRID_HEIGHT; // dynamically fits 280 rows
  const currentWorldVersion = getWorldRenderVersion();

  if (
    typeof document !== 'undefined' &&
    (!radarCacheCanvas || radarCacheVersion !== currentWorldVersion || radarCacheWidth !== cacheW || radarCacheHeight !== cacheH)
  ) {
    if (!radarCacheCanvas) {
      radarCacheCanvas = document.createElement('canvas');
    }
    if (radarCacheCanvas.width !== cacheW) radarCacheCanvas.width = cacheW;
    if (radarCacheCanvas.height !== cacheH) radarCacheCanvas.height = cacheH;

    const cCtx = radarCacheCanvas.getContext('2d');
    if (cCtx) {
      cCtx.clearRect(0, 0, cacheW, cacheH);

      // Surface sky line
      cCtx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
      cCtx.lineWidth = 0.8;
      cCtx.beginPath();
      cCtx.moveTo(0, SURFACE_ROW * scaleY);
      cCtx.lineTo(cacheW, SURFACE_ROW * scaleY);
      cCtx.stroke();

      // Subtle Geological Biome Zones & Depth Dividers (Quartz 116m, Basalt 256m, Magma 406m)
      const biomeBands = [
        { startRow: 61, endRow: 131, label: '116', line: 'rgba(192, 132, 252, 0.32)', tint: 'rgba(45, 38, 64, 0.28)' },
        { startRow: 131, endRow: 206, label: '256', line: 'rgba(163, 230, 53, 0.30)', tint: 'rgba(44, 53, 49, 0.28)' },
        { startRow: 206, endRow: GRID_HEIGHT, label: '406', line: 'rgba(249, 115, 22, 0.34)', tint: 'rgba(61, 24, 24, 0.30)' }
      ];
      for (const band of biomeBands) {
        const by = band.startRow * scaleY;
        const bh = Math.max(1, (band.endRow - band.startRow) * scaleY);
        cCtx.fillStyle = band.tint;
        cCtx.fillRect(0, by, cacheW, bh);

        cCtx.strokeStyle = band.line;
        cCtx.lineWidth = 0.7;
        cCtx.beginPath();
        cCtx.moveTo(0, by);
        cCtx.lineTo(cacheW, by);
        cCtx.stroke();

        cCtx.fillStyle = band.line;
        cCtx.font = '6px monospace';
        cCtx.textAlign = 'right';
        cCtx.textBaseline = 'top';
        cCtx.fillText(band.label, cacheW - 1, by + 1);
      }

      // Static discovered tiles & tunnels
      const tileH = Math.max(1, scaleY);
      for (let y = SURFACE_ROW; y < GRID_HEIGHT; y += 1) {
        const row = world[y];
        if (!row) continue;
        const ty = y * scaleY;

        for (let x = 0; x < GRID_WIDTH; x += 1) {
          const tile = row[x];
          if (!tile || !tile.revealed) continue;
          const tx = x * scaleX;

          if (tile.hasElevator) {
            cCtx.fillStyle = '#06b6d4';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.type === TileType.EMPTY) {
            cCtx.fillStyle = '#1e293b';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.relicId) {
            cCtx.fillStyle = '#f59e0b';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.type === TileType.ORE && tile.ore) {
            cCtx.fillStyle = tile.ore.color;
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.type === TileType.CHEST) {
            cCtx.fillStyle = '#f59e0b';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.type === TileType.MAGMA_ROCK) {
            cCtx.fillStyle = '#ef4444';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.type === TileType.GAS_POCKET) {
            cCtx.fillStyle = '#a3e635';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.type === TileType.BEDROCK) {
            cCtx.fillStyle = '#64748b';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          }
        }
      }

      // Surface pads indicators
      cCtx.fillStyle = '#0284c7';
      cCtx.fillRect(FUEL_PAD_START_COL * scaleX, SURFACE_ROW * scaleY - 1, STATION_PAD_WIDTH * scaleX, 2); // Fuel
      cCtx.fillStyle = '#f59e0b';
      cCtx.fillRect(MUSEUM_PAD_START_COL * scaleX, SURFACE_ROW * scaleY - 1, STATION_PAD_WIDTH * scaleX, 2); // Museum
      cCtx.fillStyle = '#22c55e';
      cCtx.fillRect(SHOP_PAD_START_COL * scaleX, SURFACE_ROW * scaleY - 1, STATION_PAD_WIDTH * scaleX, 2); // Shop
    }
    radarCacheVersion = currentWorldVersion;
    radarCacheWidth = cacheW;
    radarCacheHeight = cacheH;
  }

  if (radarCacheCanvas) {
    ctx.drawImage(radarCacheCanvas, mapX, mapY);
  }

  // Ancient Core Indicator: exact dot ONLY once revealed; Radar Lv.4-5 seismic hemisphere hint at depth
  const coreCoords = findAncientCoreCoords(world);
  if (coreCoords) {
    const coreTile = world[coreCoords.gy]?.[coreCoords.gx];
    const pRow = Math.floor((player.y + PLAYER_HEIGHT / 2) / TILE_SIZE);
    const radarLv = player.upgrades.radar || 1;
    const canSenseSeismic = (radarLv >= 5 && pRow >= MAGMA_NO_RAIL_START_ROW) || (radarLv >= 4 && pRow >= 235);

    if (coreTile?.revealed) {
      const corePulse = Math.sin(now * 0.009) > 0;
      ctx.fillStyle = corePulse ? '#f43f5e' : '#ec4899';
      ctx.fillRect(mapX + coreCoords.gx * scaleX, mapY + coreCoords.gy * scaleY, scaleX * 2, Math.max(2, scaleY * 2));
    } else if (canSenseSeismic) {
      const wave = 0.5 + 0.5 * Math.sin(now * 0.007);
      const isLeftWing = coreCoords.gx < GRID_WIDTH / 2;
      const zoneX = isLeftWing ? mapX : mapX + cacheW / 2;
      const zoneY = mapY + 258 * scaleY;
      const zoneH = Math.max(8, (GRID_HEIGHT - 258) * scaleY);
      ctx.fillStyle = `rgba(236, 72, 153, ${0.14 + wave * 0.22})`;
      ctx.fillRect(zoneX, zoneY, cacheW / 2, zoneH);
    }
  }

  // Viewport Camera Frame Box (horizontal + vertical window)
  const camStartCol = Math.max(0, cameraX / TILE_SIZE);
  const camEndCol = Math.min(GRID_WIDTH, (cameraX + visibleWorldWidth) / TILE_SIZE);
  const camStartRow = Math.max(0, cameraY / TILE_SIZE);
  const camEndRow = Math.min(GRID_HEIGHT, (cameraY + visibleWorldHeight) / TILE_SIZE);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.lineWidth = 1;
  ctx.strokeRect(
    mapX + camStartCol * scaleX - 0.5,
    mapY + camStartRow * scaleY,
    (camEndCol - camStartCol) * scaleX + 1,
    (camEndRow - camStartRow) * scaleY
  );

  // Blinking Remote Players Dots
  if (remotePlayers && remotePlayers.size > 0) {
    const curTime = Date.now();
    for (const rp of remotePlayers.values()) {
      if (curTime - rp.lastSeen > 8000) continue;
      const rGx = ((rp.renderX ?? rp.x) + PLAYER_WIDTH / 2) / TILE_SIZE;
      const rGy = ((rp.renderY ?? rp.y) + PLAYER_HEIGHT / 2) / TILE_SIZE;
      const rDotX = mapX + rGx * scaleX;
      const rDotY = mapY + rGy * scaleY;
      const seed = rp.id.charCodeAt(rp.id.length - 1) || 0;
      const rBlink = Math.sin(now * 0.012 + seed) > 0;
      ctx.fillStyle = rBlink ? (rp.color || '#ff7b00') : '#ffffff';
      ctx.fillRect(rDotX - 1.5, rDotY - 1.5, 3, 3);
    }
  }

  // Blinking Local Player Dot
  const playerGx = (player.x + PLAYER_WIDTH / 2) / TILE_SIZE;
  const playerGy = (player.y + PLAYER_HEIGHT / 2) / TILE_SIZE;
  const pDotX = mapX + playerGx * scaleX;
  const pDotY = mapY + playerGy * scaleY;
  const pBlink = Math.sin(now * 0.012) > 0;
  ctx.fillStyle = pBlink ? (player.color || '#38bdf8') : '#ffffff';
  ctx.fillRect(pDotX - 1.5, pDotY - 1.5, 3, 3);

  ctx.restore();
}

export interface DrillPalette {
  name: string;
  base: string;
  stroke: string;
  groove: string;
  tipGlint: string;
  aura?: string;
}

export function getDrillPalette(level: number = 1): DrillPalette {
  switch (level) {
    case 1:
      return {
        name: 'Plazma Turkuaz Mk-I',
        base: '#00e5ff',
        stroke: '#191026',
        groove: '#191026',
        tipGlint: '#e0ffff',
        aura: 'rgba(0, 229, 255, 0.45)'
      };
    case 2:
      return {
        name: 'Güneş Altını Mk-II',
        base: '#ffb830',
        stroke: '#191026',
        groove: '#191026',
        tipGlint: '#fff2a6',
        aura: 'rgba(255, 184, 48, 0.50)'
      };
    case 3:
      return {
        name: 'Mercan Lazer Mk-III',
        base: '#ff5e7e',
        stroke: '#191026',
        groove: '#191026',
        tipGlint: '#fff1e0',
        aura: 'rgba(255, 94, 126, 0.55)'
      };
    case 4:
      return {
        name: 'Süpernova Magenta Mk-IV',
        base: '#ff2a85',
        stroke: '#191026',
        groove: '#191026',
        tipGlint: '#ffffff',
        aura: 'rgba(255, 42, 133, 0.65)'
      };
    case 5:
      return {
        name: 'Prizma Mirage Mk-V',
        base: '#72f7d2',
        stroke: '#191026',
        groove: '#ff2a85',
        tipGlint: '#ffffff',
        aura: 'rgba(0, 229, 255, 0.78)'
      };
    default:
      return {
        name: 'Plazma Turkuaz Mk-I',
        base: '#00e5ff',
        stroke: '#191026',
        groove: '#191026',
        tipGlint: '#e0ffff',
        aura: 'rgba(0, 229, 255, 0.45)'
      };
  }
}

/**
 * Renders the Local Industrial Mecha Mining Rig Vehicle & local status overlays.
 */
export function renderPlayer(
  ctx: CanvasRenderingContext2D,
  player: PlayerExtendedState,
  cameraX: number,
  cameraY: number
): void {
  const screenX = player.x - cameraX;
  const screenY = player.y - cameraY;
  const gameTime = performance.now();
  const isOverdrive = (player.heat ?? 0) >= 75 && (player.heatLockoutTimer ?? 0) <= 0;

  renderNomadMiningRig(
    ctx,
    {
      x: player.x,
      y: player.y,
      vx: player.vx,
      vy: player.vy,
      facing: player.facing,
      isDrilling: player.isDrilling,
      drillProgress: player.drillProgress,
      isThrusting: player.isThrusting,
      drillTier: player.upgrades.drill || 1,
      color: player.color || '#00f2fe',
      hullRatio: player.hull / player.maxHull,
      hullLevel: player.upgrades.hull || 1,
      engineLevel: player.upgrades.engine || 1,
      radarLevel: player.upgrades.radar || 1,
      cargoRatio: player.maxCargo > 0 ? player.cargo.length / player.maxCargo : 0,
      isStruggling: player.isStruggling,
      isOverdrive
    },
    cameraX,
    cameraY,
    gameTime
  );

  // Airborne Fall Speed Wind Streaks & Retro-Brake Visual Cue
  if (!player.isGrounded && !player.isInElevator && !player.elevatorAuto) {
    const pcx = screenX + PLAYER_WIDTH / 2;
    if (player.vy > SAFE_LANDING_SPEED) {
      const span = Math.max(1, MAX_FALL_SPEED - SAFE_LANDING_SPEED);
      const fallRatio = Math.min(1, (player.vy - SAFE_LANDING_SPEED) / span);
      const streakLen = 10 + fallRatio * 18;
      const alpha = 0.35 + fallRatio * 0.5;
      const dangerColor = fallRatio >= 0.45 ? `rgba(239, 68, 68, ${alpha})` : `rgba(250, 204, 21, ${alpha})`;

      ctx.save();
      ctx.strokeStyle = dangerColor;
      ctx.lineWidth = 1.6;
      const leftOffsets = [-7, -2, PLAYER_WIDTH + 2, PLAYER_WIDTH + 7];
      for (let i = 0; i < leftOffsets.length; i++) {
        const phase = ((gameTime * 0.015 + i * 0.37) % 1) * 14;
        const sx = screenX + leftOffsets[i];
        const sy = screenY + PLAYER_HEIGHT - phase;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx, sy - streakLen);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (player.isThrusting && player.vy > 120) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(pcx, screenY + PLAYER_HEIGHT + 2, 18, Math.PI * 0.12, Math.PI * 0.88);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Local drilling warning text (struggle / overdrive)
  if (player.isDrilling) {
    const barY = screenY - 9;
    if (player.isStruggling) {
      ctx.font = 'bold 8px monospace';
      ctx.fillStyle = '#f97316';
      ctx.textAlign = 'center';
      ctx.fillText('⚠️ ZORLANIYOR (%50 HIZ)', screenX + PLAYER_WIDTH / 2, barY - 3);
    } else if (isOverdrive) {
      ctx.font = 'bold 8px monospace';
      ctx.fillStyle = '#fb923c';
      ctx.textAlign = 'center';
      ctx.fillText('⚡ OVERDRIVE +%25', screenX + PLAYER_WIDTH / 2, barY - 3);
    }
  }

  // Overheat Lockout Steam Vents & Warning Alert
  if ((player.heatLockoutTimer ?? 0) > 0) {
    const pcx = screenX + PLAYER_WIDTH / 2;

    ctx.save();
    for (let i = 0; i < 5; i++) {
      const seed = (gameTime * 0.003 + i * 1.6) % 1.0;
      const sx = pcx + (Math.sin(i * 3 + gameTime * 0.003) * 12);
      const sy = screenY - seed * 26;
      const sr = 3 + seed * 7;
      const sAlpha = (1 - seed) * 0.42;
      ctx.fillStyle = `rgba(226, 232, 240, ${sAlpha})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    const lockoutBlink = Math.floor(gameTime / 150) % 2 === 0;
    ctx.strokeStyle = lockoutBlink ? '#ef4444' : '#f97316';
    ctx.lineWidth = 2;
    ctx.strokeRect(screenX - 2, screenY - 2, PLAYER_WIDTH + 4, PLAYER_HEIGHT + 4);

    ctx.font = 'bold 9px monospace';
    ctx.fillStyle = lockoutBlink ? '#f87171' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur = 6;
    ctx.fillText(`🔥 HARARET KİLİDİ (${player.heatLockoutTimer.toFixed(1)}s)`, pcx, screenY - 14);
    ctx.restore();
  }

  // Electromagnetic Elevator Auto-Glide Visual FX
  if (player.elevatorAuto) {
    const pcx = screenX + PLAYER_WIDTH / 2;
    const pcy = screenY + PLAYER_HEIGHT / 2;
    const pulse = Math.sin(gameTime * 0.012) * 3;

    ctx.save();
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = '#06b6d4';
    ctx.shadowBlur = 12;

    ctx.beginPath();
    ctx.arc(pcx, pcy, 24 + pulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(6, 182, 212, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(pcx, pcy, 20 - pulse * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.shadowBlur = 4;
    ctx.fillStyle = '#22d3ee';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    const textY = player.elevatorAuto === 'up' ? screenY - 12 - pulse : screenY + PLAYER_HEIGHT + 16 + pulse;
    const textStr = player.elevatorAuto === 'up' ? '▲ ASANSÖR (YUKARI)' : '▼ ASANSÖR (AŞAĞI)';
    ctx.fillText(textStr, pcx, textY);
    ctx.restore();
  }
}

/**
 * Renders all remote co-op players with smooth interpolation and offscreen edge indicators.
 */
export function renderRemotePlayers(
  ctx: CanvasRenderingContext2D,
  remotePlayers: Map<string, RemotePlayerState>,
  cameraX: number,
  cameraY: number,
  viewportWidth: number = GRID_WIDTH * TILE_SIZE,
  viewportHeight: number = 740,
  dt: number = 0.016
): void {
  if (!remotePlayers || remotePlayers.size === 0) return;
  const gameTime = performance.now();
  const now = Date.now();
  const interpAlpha = 1 - Math.exp(-16 * Math.min(0.05, Math.max(0.001, dt)));

  for (const rp of remotePlayers.values()) {
    if (now - rp.lastSeen > 8000) continue;

    // Frame-rate independent position interpolation (snap on >200px teleports)
    if (rp.renderX === undefined || rp.renderY === undefined) {
      rp.renderX = rp.x;
      rp.renderY = rp.y;
    } else {
      const dx = rp.x - rp.renderX;
      const dy = rp.y - rp.renderY;
      if (dx * dx + dy * dy > 200 * 200) {
        rp.renderX = rp.x;
        rp.renderY = rp.y;
      } else {
        rp.renderX += dx * interpAlpha;
        rp.renderY += dy * interpAlpha;
      }
    }

    const drawX = rp.renderX;
    const drawY = rp.renderY;
    const screenX = drawX - cameraX;
    const screenY = drawY - cameraY;
    const centerX = screenX + PLAYER_WIDTH / 2;
    const customColor = rp.color || '#00f2fe';
    const depthMeters = Math.max(0, Math.floor(((drawY + PLAYER_HEIGHT / 2) / TILE_SIZE - SURFACE_ROW) * 2));

    // Offscreen Teammate Edge Indicator Pill (vertical + horizontal)
    const isAbove = screenY < -PLAYER_HEIGHT - 20;
    const isBelow = screenY > viewportHeight + 20;
    const isLeft = screenX < -PLAYER_WIDTH - 20;
    const isRight = screenX > viewportWidth + 20;
    if (isAbove || isBelow || isLeft || isRight) {
      const arrow = isAbove ? '▲' : isBelow ? '▼' : isLeft ? '◀' : '▶';
      const labelText = `${arrow} ${rp.name || 'Madenci'} · ${depthMeters}m`;

      ctx.save();
      ctx.font = 'bold 9px monospace';
      const textWidth = ctx.measureText(labelText).width;
      const pillW = textWidth + 12;
      const pillH = 15;
      const pillX = isLeft
        ? 12
        : isRight
          ? Math.max(12, viewportWidth - pillW - 12)
          : Math.max(12, Math.min(viewportWidth - pillW - 12, centerX - pillW / 2));
      const pillY = isAbove
        ? 8
        : isBelow
          ? viewportHeight - pillH - 8
          : Math.max(8, Math.min(viewportHeight - pillH - 8, screenY + PLAYER_HEIGHT / 2 - pillH / 2));

      ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
      ctx.strokeStyle = customColor;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, pillX + pillW / 2, pillY + pillH / 2);
      ctx.restore();
      continue;
    }

    renderNomadMiningRig(
      ctx,
      {
        x: drawX,
        y: drawY,
        vx: rp.vx,
        vy: rp.vy,
        facing: rp.facing,
        isDrilling: rp.isDrilling,
        drillProgress: rp.drillProgress,
        isThrusting: rp.isThrusting,
        drillTier: rp.drillTier || 1,
        color: customColor,
        drillBarColorOverride: customColor
      },
      cameraX,
      cameraY,
      gameTime
    );

    // Floating Nametag Pill [Name - Depth]
    const labelText = `${rp.name || 'Madenci'} - ${depthMeters}m`;
    ctx.save();
    ctx.font = 'bold 9px monospace';
    const textWidth = ctx.measureText(labelText).width;
    const pillPaddingX = 6;
    const pillW = textWidth + pillPaddingX * 2;
    const pillH = 14;
    const pillX = centerX - pillW / 2;
    const pillY = screenY - (rp.isDrilling ? 24 : 16);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.strokeStyle = customColor;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, centerX, pillY + pillH / 2);
    ctx.restore();
  }
}

/**
 * Renders HUD-level screen overlays outside the camera shake transform:
 * critical edge pulse, damage vignette flash, and biome transition banner.
 */
export function renderScreenOverlays(
  ctx: CanvasRenderingContext2D,
  viewportWidth: number,
  viewportHeight: number,
  player: PlayerExtendedState,
  world?: Tile[][]
): void {
  const cx = viewportWidth / 2;
  const cy = viewportHeight / 2;
  const innerR = Math.min(viewportWidth, viewportHeight) * 0.32;
  const outerR = Math.hypot(viewportWidth, viewportHeight) * 0.55;

  // 1. Critical Warning Breathing Edge Glow (hull < 25%, heat >= 80 / lockout, or low underground fuel)
  const hullCrit = player.maxHull > 0 && player.hull / player.maxHull < 0.25;
  const heatCrit = (player.heat ?? 0) >= 80 || (player.heatLockoutTimer ?? 0) > 0;
  const isUnderground = player.y > (SURFACE_ROW + 0.5) * TILE_SIZE;
  const fuelCrit = isUnderground && player.maxFuel > 0 && player.fuel / player.maxFuel < 0.18;

  if (hullCrit || heatCrit || fuelCrit) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const pulse = 0.06 + 0.08 * (0.5 + 0.5 * Math.sin(now * 0.007));
    const rgb = hullCrit
      ? '239, 68, 68'
      : heatCrit
        ? '249, 115, 22'
        : '245, 158, 11';

    ctx.save();
    const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
    grad.addColorStop(0, `rgba(${rgb}, 0)`);
    grad.addColorStop(1, `rgba(${rgb}, ${pulse})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);
    ctx.restore();
  }

  // 2. Impact / Thermal Damage Vignette Flash
  const flashAlpha = getDamageFlashAlpha();
  if (flashAlpha > 0.01) {
    ctx.save();
    const grad = ctx.createRadialGradient(cx, cy, innerR * 0.9, cx, cy, outerR);
    grad.addColorStop(0, 'rgba(239, 68, 68, 0)');
    grad.addColorStop(1, `rgba(220, 38, 38, ${flashAlpha})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);
    ctx.restore();
  }

  // 3. Top Biome Transition Banner
  const banner = getBiomeBanner();
  if (banner) {
    const elapsed = banner.maxTimer - banner.timer;
    const fadeIn = Math.min(1, elapsed / 0.35);
    const fadeOut = Math.min(1, banner.timer / 0.65);
    const alpha = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));
    if (alpha > 0.01) {
      const label = `◆ ${banner.name.toUpperCase()} · KATMAN ${banner.tier}`;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 12px monospace';
      const textW = ctx.measureText(label).width;
      const pillW = Math.max(210, textW + 34);
      const pillH = 28;
      const pillX = (viewportWidth - pillW) / 2;
      const pillY = 14;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
      ctx.strokeStyle = banner.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = banner.color;
      ctx.fillRect(pillX + 10, pillY + pillH - 3, pillW - 20, 2);

      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, viewportWidth / 2, pillY + pillH / 2 - 1);
      ctx.restore();
    }
  }

  // 4. Radar Lv.4-5 Seismic Ancient Core Signal Pill
  if (world) {
    const coreCoords = findAncientCoreCoords(world);
    const radarLv = player.upgrades.radar || 1;
    const playerGx = (player.x + PLAYER_WIDTH / 2) / TILE_SIZE;
    const playerGy = (player.y + PLAYER_HEIGHT / 2) / TILE_SIZE;
    const playerRow = Math.floor(playerGy);
    const isSignalRange =
      (radarLv >= 5 && playerRow >= MAGMA_NO_RAIL_START_ROW) ||
      (radarLv >= 4 && playerRow >= 235);

    if (coreCoords && isSignalRange && !world[coreCoords.gy]?.[coreCoords.gx]?.revealed) {
      const dx = coreCoords.gx + 0.5 - playerGx;
      const dist = Math.hypot(dx, coreCoords.gy + 0.5 - playerGy);
      const dirText = Math.abs(dx) <= 2 ? '▼ ALTINDA' : dx < 0 ? '◀ BATI' : 'DOĞU ▶';
      const strengthText =
        dist <= 10 ? 'KRİTİK' : dist <= 22 ? 'GÜÇLÜ' : dist <= 38 ? 'ORTA' : 'ZAYIF';
      const sigLabel = `📡 ÇEKİRDEK SİNYALİ · ${dirText} · ${strengthText}`;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const pulse = 0.65 + 0.35 * Math.sin(now * 0.008);

      ctx.save();
      ctx.font = 'bold 11px monospace';
      const textW = ctx.measureText(sigLabel).width;
      const pillW = Math.max(230, textW + 28);
      const pillH = 24;
      const pillX = (viewportWidth - pillW) / 2;
      const pillY = banner && banner.timer > 0 ? 48 : 14;

      ctx.fillStyle = 'rgba(24, 7, 24, 0.88)';
      ctx.strokeStyle = `rgba(236, 72, 153, ${pulse})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f9a8d4';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sigLabel, viewportWidth / 2, pillY + pillH / 2);
      ctx.restore();
    }
  }
}
