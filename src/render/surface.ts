import { Tile, TileType } from '../types';
import {
  TILE_SIZE,
  GRID_WIDTH,
  SURFACE_ROW,
  STATION_PAD_WIDTH,
  FUEL_PAD_START_COL,
  SHOP_PAD_START_COL,
  MUSEUM_PAD_START_COL
} from '../constants';
import { getSurfaceAssets, getDrawableSprite, blitGlow } from './assets';

// Phase 1/4 locked visual constants (1:1 unstretched panorama proportions, reveals moon & ringed planet in full-bleed sky)
export const SURFACE_SKY_MAX_HEIGHT = 445;
const SKY_PANORAMA_WIDTH = 1344; // Matches GRID_WIDTH * TILE_SIZE = 28 * 48
const SKY_SRC_CROP_Y = 30;
const SKY_GROUND_OVERLAP = 22;
const SKY_SRC_CROP_H = SURFACE_SKY_MAX_HEIGHT + SKY_GROUND_OVERLAP; // 467px

/**
 * Computes responsive visual sky height above SURFACE_ROW without altering
 * grid coordinates, physics, or save schemas.
 */
export function getSurfaceSkyHeight(visibleWorldHeight: number): number {
  const responsive = Math.round(visibleWorldHeight * 0.58);
  return Math.max(290, Math.min(SURFACE_SKY_MAX_HEIGHT, responsive));
}

/**
 * Returns the minimum cameraY allowed at the surface so the full Neon Desert
 * skyline and monumental Archaeology Museum breathe cleanly.
 */
export function getSurfaceMinCameraY(visibleWorldHeight: number): number {
  return SURFACE_ROW * TILE_SIZE - getSurfaceSkyHeight(visibleWorldHeight);
}

interface TwinkleStar {
  x: number;
  y: number; // offset above surface (px)
  r: number;
  phase: number;
  speed: number;
}

const LIVE_STARS: TwinkleStar[] = Array.from({ length: 32 }, (_, i) => ({
  x: ((i * 197 + 43) % SKY_PANORAMA_WIDTH),
  y: 235 + ((i * 89 + 17) % 185),
  r: 1.0 + (i % 3) * 0.5,
  phase: i * 1.17,
  speed: 1.6 + (i % 5) * 0.45
}));

interface DustMote {
  x: number;
  y: number; // height above surface (px)
  speed: number;
  size: number;
  phase: number;
}

const DESERT_DUST: DustMote[] = Array.from({ length: 16 }, (_, i) => ({
  x: ((i * 163 + 29) % SKY_PANORAMA_WIDTH),
  y: 12 + ((i * 47 + 11) % 115),
  speed: 9 + (i % 6) * 4.5,
  size: 1.4 + (i % 3) * 0.5,
  phase: i * 0.83
}));

/**
 * Renders the 1:1 unstretched Neon Desert sky/horizon panorama plus lightweight
 * 60 FPS twinkling stars, cached solar halo blit, drifting desert dust,
 * and subterranean deep-plum backdrop.
 */
export function renderNeonDesertAtmosphere(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  _cameraY: number,
  viewportWidth: number,
  viewportHeight: number,
  surfaceScreenY: number,
  nowMs: number,
  nightIntensity: number = 0.15
): void {
  const skyBottom = Math.max(0, surfaceScreenY);
  const assets = getSurfaceAssets();
  const t = nowMs * 0.001;

  if (skyBottom > 0) {
    const skyImg = getDrawableSprite(assets.skyHorizon);
    const drawY = surfaceScreenY - SURFACE_SKY_MAX_HEIGHT;

    // 1. Only fill upper-indigo extension when sky image isn't ready OR viewport rises above panorama top
    if (!skyImg) {
      ctx.fillStyle = '#2d1a4a';
      ctx.fillRect(0, 0, viewportWidth, skyBottom + 2);
    } else {
      if (drawY > 0) {
        ctx.fillStyle = '#191438';
        ctx.fillRect(0, 0, viewportWidth, drawY + 2);
      }

      // 2. High-res painted sky & desert horizon panorama drawn at exact 1:1 ratio (zero stretch, fast blit)
      const worldWidth = GRID_WIDTH * TILE_SIZE; // 1344px
      const drawX = -cameraX;
      const visibleH = Math.min(SKY_SRC_CROP_H, skyBottom + 2 - drawY);
      if (visibleH > 0) {
        ctx.drawImage(
          skyImg,
          0,
          SKY_SRC_CROP_Y,
          SKY_PANORAMA_WIDTH,
          visibleH,
          drawX,
          drawY,
          worldWidth,
          visibleH
        );
      }
    }

    // 3. Gentle atmospheric dusk modulation
    const duskTintAlpha = Math.max(0, Math.min(0.22, (nightIntensity - 0.18) * 0.26));
    if (duskTintAlpha > 0.01) {
      ctx.fillStyle = `rgba(18, 10, 38, ${duskTintAlpha})`;
      ctx.fillRect(0, 0, viewportWidth, skyBottom);
    }

    // 4. Cached pulsing warm solar halo (single fast drawImage blit, zero gradient allocations)
    const sunScreenX = 476 - cameraX;
    const sunScreenY = surfaceScreenY - 122;
    if (sunScreenX > -140 && sunScreenX < viewportWidth + 140 && sunScreenY < skyBottom + 40) {
      const sunPulse = 0.5 + 0.5 * Math.sin(t * 1.15);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      blitGlow(ctx, 'gold', sunScreenX, sunScreenY, 114 + sunPulse * 12, 0.12 + sunPulse * 0.05);
      ctx.restore();
    }

    // 5. Live twinkling star glints in upper indigo sky
    ctx.fillStyle = '#fff4e4';
    const prevAlpha = ctx.globalAlpha;
    for (const star of LIVE_STARS) {
      const sx = star.x - cameraX;
      const sy = surfaceScreenY - star.y;
      if (sx < -4 || sx > viewportWidth + 4 || sy < 2 || sy > skyBottom - 120) continue;
      const wave = Math.sin(t * star.speed + star.phase);
      if (wave <= 0.2) continue;
      ctx.globalAlpha = wave * wave * wave * (0.45 + nightIntensity * 0.32);
      ctx.fillRect(sx - star.r * 0.5, sy - star.r * 0.5, star.r, star.r);
    }

    // 6. Drifting warm sunlit desert dust motes (fast fillRect instead of per-mote arc)
    const wrapW = GRID_WIDTH * TILE_SIZE;
    ctx.fillStyle = '#ffd4a2';
    for (const dust of DESERT_DUST) {
      const worldX = (((dust.x + t * dust.speed) % wrapW) + wrapW) % wrapW;
      const sx = worldX - cameraX;
      const sy = surfaceScreenY - dust.y + Math.sin(t * 1.3 + dust.phase) * 4;
      if (sx < -4 || sx > viewportWidth + 4 || sy < 0 || sy > skyBottom - 4) continue;
      ctx.globalAlpha = 0.14 + 0.12 * (0.5 + 0.5 * Math.sin(t * 2.1 + dust.phase));
      ctx.fillRect(sx, sy, dust.size, dust.size);
    }
    ctx.globalAlpha = prevAlpha;
  }

  // 7. Subterranean Deep Plum-Indigo Backdrop
  if (surfaceScreenY < viewportHeight) {
    const undergroundTop = Math.max(0, surfaceScreenY);
    ctx.fillStyle = '#140b24';
    ctx.fillRect(0, undergroundTop, viewportWidth, viewportHeight - undergroundTop);
  }
}

/**
 * Renders the 3 Neon Desert surface stations using pre-baked 2x transparent
 * sprites paired with a single batched additive glow pass for 60 FPS speed.
 */
export function renderNeonDesertStations(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  surfaceScreenY: number,
  viewportHeight: number,
  nowMs: number,
  nightIntensity: number = 0.15,
  discoveredRelicCount: number = 0
): void {
  if (surfaceScreenY < -260 || surfaceScreenY > viewportHeight + 120) return;

  const assets = getSurfaceAssets();
  const worldWidth = GRID_WIDTH * TILE_SIZE; // 1344px
  const t = nowMs * 0.001;
  const nightBoost = 0.85 + nightIntensity * 0.4;

  // Station geometry
  const fuelW = 224;
  const fuelH = Math.round(fuelW * (690 / 943)); // 164px
  const fuelX = FUEL_PAD_START_COL * TILE_SIZE + 8 - cameraX;
  const fuelY = surfaceScreenY - fuelH + 4;

  const shopPadCenterX = (SHOP_PAD_START_COL + STATION_PAD_WIDTH * 0.5) * TILE_SIZE;
  const wsW = 238;
  const wsH = Math.round(wsW * (228 / 341)); // 159px
  const wsX = Math.round(shopPadCenterX - wsW * 0.5 + 14) - cameraX;
  const wsY = surfaceScreenY - wsH + 5;

  const musW = 304;
  const musH = Math.round(musW * (209 / 290)); // 219px
  const musX = worldWidth - musW - 8 - cameraX;
  const musY = surfaceScreenY - musH + 5;

  // 1. Batched grounded contact shadows (single fillStyle)
  ctx.fillStyle = 'rgba(20, 10, 30, 0.42)';
  ctx.beginPath();
  ctx.ellipse(fuelX + fuelW * 0.5, surfaceScreenY + 1, fuelW * 0.48, 6.5, 0, 0, Math.PI * 2);
  ctx.ellipse(wsX + wsW * 0.47, surfaceScreenY + 1, wsW * 0.45, 6.5, 0, 0, Math.PI * 2);
  ctx.ellipse(musX + musW * 0.475, surfaceScreenY + 1, musW * 0.46, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. Fast blits of pre-baked 2x station PNG sprites
  const fuelImg = getDrawableSprite(assets.stationFuel);
  if (fuelImg) {
    ctx.drawImage(fuelImg, fuelX, fuelY, fuelW, fuelH);
  } else {
    ctx.fillStyle = '#3b253f';
    ctx.fillRect(fuelX + 12, surfaceScreenY - 78, fuelW - 24, 78);
  }

  const wsImg = getDrawableSprite(assets.stationWorkshop);
  if (wsImg) {
    ctx.drawImage(wsImg, wsX, wsY, wsW, wsH);
  } else {
    ctx.fillStyle = '#3b2844';
    ctx.fillRect(wsX + 16, surfaceScreenY - 82, wsW - 32, 82);
  }

  const musImg = getDrawableSprite(assets.stationMuseum);
  if (musImg) {
    ctx.drawImage(musImg, musX, musY, musW, musH);
  } else {
    ctx.fillStyle = '#5c3f34';
    ctx.fillRect(musX + 20, surfaceScreenY - 120, musW - 40, 120);
  }

  // 3. Single batched additive ('lighter') pass for all station glows & hologram sparkles!
  const fuelPulse = 0.5 + 0.5 * Math.sin(t * 2.6);
  const antennaBlink = Math.sin(t * 3.8) > 0.25 ? 1 : 0.2;
  const wsPulse = 0.5 + 0.5 * Math.sin(t * 1.9 + 1.2);
  const mastBlink = Math.sin(t * 2.9 + 0.7) > 0.35 ? 1 : 0.22;
  const relicFactor = Math.min(1, Math.max(0, discoveredRelicCount / 6));
  const orbPulse = 0.5 + 0.5 * Math.sin(t * 2.2);
  const orbCx = musX + musW * 0.505;
  const orbCy = musY + musH * 0.225;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  blitGlow(ctx, 'cyan', fuelX + fuelW * 0.37, surfaceScreenY - fuelH * 0.21, 34, (0.20 + fuelPulse * 0.10) * nightBoost);
  blitGlow(ctx, 'magenta', fuelX + fuelW * 0.77, surfaceScreenY - fuelH * 0.19, 30, (0.18 + (1 - fuelPulse) * 0.10) * nightBoost);
  blitGlow(ctx, 'crimson', fuelX + fuelW * 0.47, fuelY + 4, 14, 0.45 * antennaBlink);

  blitGlow(ctx, 'cyan', wsX + wsW * 0.37, surfaceScreenY - wsH * 0.17, 54, (0.24 + wsPulse * 0.09) * nightBoost);
  blitGlow(ctx, 'cyan', wsX + wsW * 0.495, wsY + wsH * 0.16, 12, 0.38 * mastBlink);

  blitGlow(
    ctx,
    'cyan',
    orbCx,
    orbCy,
    68 + orbPulse * 14 + relicFactor * 18,
    (0.28 + orbPulse * 0.14 + relicFactor * 0.14) * nightBoost
  );

  // Two orbiting holographic light motes around the apex sphere
  ctx.fillStyle = 'rgba(180, 252, 255, 0.85)';
  for (let i = 0; i < 2; i++) {
    const angle = t * (1.35 + i * 0.55) + i * Math.PI;
    const tilt = i === 0 ? -0.38 : 0.42;
    const lx = Math.cos(angle) * 44;
    const ly = Math.sin(angle) * 14;
    const px = orbCx + lx * Math.cos(tilt) - ly * Math.sin(tilt);
    const py = orbCy + lx * Math.sin(tilt) + ly * Math.cos(tilt);
    ctx.fillRect(px - 2, py - 2, 4, 4);
  }
  ctx.restore();

  // 4. 6 Relic Progress Gems cleanly embedded along the Museum plinth base
  if (discoveredRelicCount >= 0) {
    const gemStartX = musX + musW * 0.50 - 38;
    const gemY = surfaceScreenY - 10;
    ctx.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      const lit = i < discoveredRelicCount;
      const gx = gemStartX + i * 14;
      ctx.fillStyle = lit ? '#00f2fe' : 'rgba(25, 16, 38, 0.72)';
      ctx.strokeStyle = lit ? '#d8fbff' : 'rgba(255, 210, 150, 0.45)';
      ctx.fillRect(gx, gemY, 8, 4.5);
      ctx.strokeRect(gx, gemY, 8, 4.5);
    }
  }
}

/**
 * Renders the crisp desert surface sand rim and Neon Desert station landing pads
 * with glowing edge rails and sequential landing guide LEDs.
 */
export function renderNeonDesertSurfacePads(
  ctx: CanvasRenderingContext2D,
  world: Tile[][],
  cameraX: number,
  surfaceScreenY: number,
  viewportWidth: number,
  viewportHeight: number,
  nowMs: number
): void {
  if (surfaceScreenY < -TILE_SIZE || surfaceScreenY > viewportHeight + TILE_SIZE) return;

  // Warm desert-ochre surface crust cap with crisp dark Moebius ink edge
  const surfaceRow = world[SURFACE_ROW];
  if (surfaceRow) {
    const startCol = Math.max(0, Math.floor(cameraX / TILE_SIZE));
    const endCol = Math.min(GRID_WIDTH, Math.ceil((cameraX + viewportWidth) / TILE_SIZE) + 1);
    for (let x = startCol; x < endCol; x++) {
      if (surfaceRow[x]?.type !== TileType.DIRT) continue;
      const sx = x * TILE_SIZE - cameraX;
      ctx.fillStyle = '#d99a6c';
      ctx.fillRect(sx, surfaceScreenY - 1.5, TILE_SIZE, 4.5);
      ctx.fillStyle = '#1d1229';
      ctx.fillRect(sx, surfaceScreenY - 2.5, TILE_SIZE, 1.8);
    }
  }

  const drawPadOverlay = (padStartCol: number, label: string, accentColor: string) => {
    const padX = padStartCol * TILE_SIZE - cameraX;
    const padW = STATION_PAD_WIDTH * TILE_SIZE;
    const centerX = padX + padW * 0.5;

    ctx.fillStyle = 'rgba(25, 16, 38, 0.90)';
    ctx.fillRect(padX + 1, surfaceScreenY - 1, padW - 2, 10);

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(padX + 5, surfaceScreenY + 1);
    ctx.lineTo(padX + padW - 5, surfaceScreenY + 1);
    ctx.stroke();

    const badgeW = 66;
    const badgeH = 16;
    ctx.fillStyle = 'rgba(20, 12, 34, 0.92)';
    ctx.fillRect(centerX - badgeW / 2, surfaceScreenY + 15, badgeW, badgeH);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.25;
    ctx.strokeRect(centerX - badgeW / 2, surfaceScreenY + 15, badgeW, badgeH);

    ctx.fillStyle = '#f8f2fc';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, centerX, surfaceScreenY + 23.5);

    const activeLed = Math.floor(nowMs / 280) % STATION_PAD_WIDTH;
    for (let i = 0; i < STATION_PAD_WIDTH; i++) {
      ctx.fillStyle = i === activeLed ? accentColor : '#381b4d';
      ctx.beginPath();
      ctx.arc(padX + (i + 0.5) * TILE_SIZE, surfaceScreenY + TILE_SIZE - 7, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  drawPadOverlay(FUEL_PAD_START_COL, 'İKMAL', '#ff3fa4');
  drawPadOverlay(SHOP_PAD_START_COL, 'ATÖLYE', '#00e5ff');
  drawPadOverlay(MUSEUM_PAD_START_COL, 'MÜZE', '#ffb830');
}
