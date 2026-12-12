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
import { getSurfaceAssets, LoadedSprite } from './assets';

// Phase 1 locked visual constants (1:1 unstretched panorama proportions)
export const SURFACE_SKY_MAX_HEIGHT = 450;
const SKY_PANORAMA_WIDTH = 1344; // Matches GRID_WIDTH * TILE_SIZE = 28 * 48
const SKY_SRC_CROP_Y = 72;
const SKY_GROUND_OVERLAP = 18;
const SKY_SRC_CROP_H = SURFACE_SKY_MAX_HEIGHT + SKY_GROUND_OVERLAP; // 468px

/**
 * Computes responsive visual sky height above SURFACE_ROW without altering
 * grid coordinates, physics, or save schemas.
 */
export function getSurfaceSkyHeight(visibleWorldHeight: number): number {
  const responsive = Math.round(visibleWorldHeight * 0.56);
  return Math.max(250, Math.min(SURFACE_SKY_MAX_HEIGHT, responsive));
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

const LIVE_STARS: TwinkleStar[] = Array.from({ length: 42 }, (_, i) => ({
  x: ((i * 197 + 43) % SKY_PANORAMA_WIDTH),
  y: 235 + ((i * 89 + 17) % 185),
  r: 0.9 + (i % 3) * 0.55,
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

const DESERT_DUST: DustMote[] = Array.from({ length: 24 }, (_, i) => ({
  x: ((i * 163 + 29) % SKY_PANORAMA_WIDTH),
  y: 12 + ((i * 47 + 11) % 115),
  speed: 9 + (i % 6) * 4.5,
  size: 1.2 + (i % 3) * 0.6,
  phase: i * 0.83
}));

function isSpriteReady(sprite: LoadedSprite): sprite is LoadedSprite & { image: HTMLImageElement } {
  return sprite.ready && sprite.image !== null;
}

function drawAdditiveGlow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rgb: string,
  alpha: number
): void {
  if (alpha <= 0.01 || radius <= 1) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  grad.addColorStop(0, `rgba(${rgb}, ${alpha})`);
  grad.addColorStop(0.45, `rgba(${rgb}, ${alpha * 0.42})`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Renders the 1:1 unstretched Neon Desert sky/horizon panorama plus live
 * Canvas 2D twinkling stars, breathing solar halo, drifting desert dust,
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
    // 1. Seamless upper-indigo fallback/extension above the 430px panorama slice
    const fallbackGrad = ctx.createLinearGradient(0, Math.min(0, surfaceScreenY - SURFACE_SKY_MAX_HEIGHT), 0, surfaceScreenY);
    fallbackGrad.addColorStop(0.0, '#171235');
    fallbackGrad.addColorStop(0.42, '#3a2259');
    fallbackGrad.addColorStop(0.76, '#b04d73');
    fallbackGrad.addColorStop(1.0, '#f3aa82');
    ctx.fillStyle = fallbackGrad;
    ctx.fillRect(0, 0, viewportWidth, skyBottom + 2);

    // 2. High-res painted sky & desert horizon panorama drawn at exact 1:1 ratio (zero stretch)
    if (isSpriteReady(assets.skyHorizon)) {
      const worldWidth = GRID_WIDTH * TILE_SIZE; // 1344px
      const drawX = -cameraX;
      const drawY = surfaceScreenY - SURFACE_SKY_MAX_HEIGHT;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, viewportWidth, skyBottom + 2);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        assets.skyHorizon.image,
        0,
        SKY_SRC_CROP_Y,
        SKY_PANORAMA_WIDTH,
        SKY_SRC_CROP_H,
        drawX,
        drawY,
        worldWidth,
        SKY_SRC_CROP_H
      );
      ctx.restore();
    }

    // 3. Gentle atmospheric dusk modulation (keeps Master Concept palette iconic while living)
    const duskTintAlpha = Math.max(0, Math.min(0.24, (nightIntensity - 0.18) * 0.28));
    if (duskTintAlpha > 0.008) {
      ctx.fillStyle = `rgba(18, 10, 38, ${duskTintAlpha})`;
      ctx.fillRect(0, 0, viewportWidth, skyBottom);
    }

    // 4. Subtle pulsing warm solar halo around the retro setting sun (x ≈ 476 in 1344px panorama)
    const sunScreenX = 476 - cameraX;
    const sunScreenY = surfaceScreenY - 122;
    if (sunScreenX > -160 && sunScreenX < viewportWidth + 160 && sunScreenY < skyBottom + 60) {
      const sunPulse = 0.5 + 0.5 * Math.sin(t * 1.15);
      drawAdditiveGlow(ctx, sunScreenX, sunScreenY, 118 + sunPulse * 14, '255, 192, 118', 0.11 + sunPulse * 0.05);
    }

    // 5. Live twinkling star glints in upper indigo sky
    ctx.save();
    for (const star of LIVE_STARS) {
      const sx = star.x - cameraX;
      const sy = surfaceScreenY - star.y;
      if (sx < -4 || sx > viewportWidth + 4 || sy < 2 || sy > skyBottom - 120) continue;
      const wave = Math.sin(t * star.speed + star.phase);
      if (wave <= 0.15) continue;
      const alpha = Math.pow(wave, 3) * (0.45 + nightIntensity * 0.35);
      ctx.fillStyle = `rgba(255, 244, 228, ${alpha})`;
      ctx.fillRect(sx - star.r * 0.5, sy - star.r * 0.5, star.r, star.r);
      if (wave > 0.78) {
        ctx.fillStyle = `rgba(190, 238, 255, ${alpha * 0.55})`;
        ctx.fillRect(sx - star.r * 1.6, sy - 0.4, star.r * 3.2, 0.8);
        ctx.fillRect(sx - 0.4, sy - star.r * 1.6, 0.8, star.r * 3.2);
      }
    }
    ctx.restore();

    // 6. Drifting warm sunlit desert dust motes near the horizon
    ctx.save();
    const wrapW = GRID_WIDTH * TILE_SIZE;
    for (const dust of DESERT_DUST) {
      const worldX = (((dust.x + t * dust.speed) % wrapW) + wrapW) % wrapW;
      const sx = worldX - cameraX;
      const sy = surfaceScreenY - dust.y + Math.sin(t * 1.3 + dust.phase) * 4;
      if (sx < -4 || sx > viewportWidth + 4 || sy < 0 || sy > skyBottom - 4) continue;
      const alpha = 0.14 + 0.14 * (0.5 + 0.5 * Math.sin(t * 2.1 + dust.phase));
      ctx.fillStyle = `rgba(255, 212, 162, ${alpha})`;
      ctx.beginPath();
      ctx.arc(sx, sy, dust.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 7. Subterranean Deep Plum-Indigo Backdrop
  if (surfaceScreenY < viewportHeight) {
    const undergroundTop = Math.max(0, surfaceScreenY);
    ctx.fillStyle = '#140b24';
    ctx.fillRect(0, undergroundTop, viewportWidth, viewportHeight - undergroundTop);

    ctx.save();
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.045)';
    ctx.lineWidth = 1;
    const gridStep = TILE_SIZE;
    const startX = -((cameraX % gridStep) + gridStep) % gridStep;
    const startY = undergroundTop + ((((surfaceScreenY - undergroundTop) % gridStep) + gridStep) % gridStep);
    for (let gx = startX; gx < viewportWidth; gx += gridStep) {
      ctx.beginPath();
      ctx.moveTo(gx, undergroundTop);
      ctx.lineTo(gx, viewportHeight);
      ctx.stroke();
    }
    for (let gy = startY; gy < viewportHeight; gy += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(viewportWidth, gy);
      ctx.stroke();
    }
    ctx.restore();
  }
}

export interface SurfaceStationRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Renders the 3 Neon Desert surface stations (Fuel, Workshop Hangar, Monumental
 * Archaeology Museum) using transparent high-detail PNG sprites combined with
 * live 60 FPS Canvas 2D contact shadows and bioluminescent lighting accents.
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
  const nightBoost = 0.85 + nightIntensity * 0.45;

  const drawContactShadow = (x: number, w: number) => {
    ctx.save();
    ctx.fillStyle = 'rgba(20, 10, 30, 0.42)';
    ctx.beginPath();
    ctx.ellipse(x + w * 0.5, surfaceScreenY + 1, w * 0.48, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // -----------------------------------------------------------------------
  // 1. LEFT: İKMAL İSTASYONU (Refueling Station — cols 0..2)
  // -----------------------------------------------------------------------
  const fuelW = 224;
  const fuelH = Math.round(fuelW * (690 / 943)); // 164px
  const fuelX = FUEL_PAD_START_COL * TILE_SIZE + 8 - cameraX;
  const fuelY = surfaceScreenY - fuelH + 4;

  drawContactShadow(fuelX, fuelW);
  if (isSpriteReady(assets.stationFuel)) {
    ctx.drawImage(assets.stationFuel.image, fuelX, fuelY, fuelW, fuelH);
  } else {
    ctx.fillStyle = '#3b253f';
    ctx.fillRect(fuelX + 12, surfaceScreenY - 78, fuelW - 24, 78);
  }

  // Live cyan & magenta pump/hose glow + blinking red tower beacon
  const fuelPulse = 0.5 + 0.5 * Math.sin(t * 2.6);
  drawAdditiveGlow(ctx, fuelX + fuelW * 0.37, surfaceScreenY - fuelH * 0.21, 34, '0, 229, 255', (0.20 + fuelPulse * 0.10) * nightBoost);
  drawAdditiveGlow(ctx, fuelX + fuelW * 0.77, surfaceScreenY - fuelH * 0.19, 30, '255, 58, 152', (0.18 + (1 - fuelPulse) * 0.10) * nightBoost);
  const antennaBlink = Math.sin(t * 3.8) > 0.25 ? 1 : 0.2;
  drawAdditiveGlow(ctx, fuelX + fuelW * 0.47, fuelY + 4, 14, '255, 64, 112', 0.45 * antennaBlink);

  // -----------------------------------------------------------------------
  // 2. CENTER-RIGHT: ATÖLYE HANGARI (Workshop Hangar — cols 17..19)
  // -----------------------------------------------------------------------
  // Slight +14px nudge aligns the open cyan hangar bay doorway directly over the ATÖLYE landing pad
  const shopPadCenterX = (SHOP_PAD_START_COL + STATION_PAD_WIDTH * 0.5) * TILE_SIZE;
  const wsW = 238;
  const wsH = Math.round(wsW * (228 / 341)); // 159px
  const wsX = Math.round(shopPadCenterX - wsW * 0.5 + 14) - cameraX;
  const wsY = surfaceScreenY - wsH + 5;

  drawContactShadow(wsX, wsW * 0.94);
  if (isSpriteReady(assets.stationWorkshop)) {
    ctx.drawImage(assets.stationWorkshop.image, wsX, wsY, wsW, wsH);
  } else {
    ctx.fillStyle = '#3b2844';
    ctx.fillRect(wsX + 16, surfaceScreenY - 82, wsW - 32, 82);
  }

  // Live teal-cyan workshop interior spill + roof mast beacon
  const wsPulse = 0.5 + 0.5 * Math.sin(t * 1.9 + 1.2);
  drawAdditiveGlow(ctx, wsX + wsW * 0.37, surfaceScreenY - wsH * 0.17, 54, '0, 232, 240', (0.24 + wsPulse * 0.09) * nightBoost);
  const mastBlink = Math.sin(t * 2.9 + 0.7) > 0.35 ? 1 : 0.22;
  drawAdditiveGlow(ctx, wsX + wsW * 0.495, wsY + wsH * 0.16, 12, '0, 229, 255', 0.38 * mastBlink);

  // -----------------------------------------------------------------------
  // 3. FAR RIGHT: ANITSAL ARKEOLOJİ MÜZESİ (Monumental Museum — cols 23..25+)
  // -----------------------------------------------------------------------
  const musW = 304;
  const musH = Math.round(musW * (209 / 290)); // 219px
  const musX = worldWidth - musW - 8 - cameraX;
  const musY = surfaceScreenY - musH + 5;

  drawContactShadow(musX, musW * 0.95);
  if (isSpriteReady(assets.stationMuseum)) {
    ctx.drawImage(assets.stationMuseum.image, musX, musY, musW, musH);
  } else {
    ctx.fillStyle = '#5c3f34';
    ctx.fillRect(musX + 20, surfaceScreenY - 120, musW - 40, 120);
  }

  // Live breathing cyan holographic orb aura + orbiting energy sparks (grows richer with relics discovered!)
  const relicFactor = Math.min(1, Math.max(0, discoveredRelicCount / 6));
  const orbPulse = 0.5 + 0.5 * Math.sin(t * 2.2);
  const orbCx = musX + musW * 0.505;
  const orbCy = musY + musH * 0.225;
  drawAdditiveGlow(
    ctx,
    orbCx,
    orbCy,
    68 + orbPulse * 14 + relicFactor * 18,
    '0, 234, 255',
    (0.28 + orbPulse * 0.14 + relicFactor * 0.14) * nightBoost
  );

  // Two subtle orbiting holographic light motes around the apex sphere
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 2; i++) {
    const angle = t * (1.35 + i * 0.55) + i * Math.PI;
    const tilt = i === 0 ? -0.38 : 0.42;
    const rx = 44;
    const ry = 14;
    const lx = Math.cos(angle) * rx;
    const ly = Math.sin(angle) * ry;
    const px = orbCx + lx * Math.cos(tilt) - ly * Math.sin(tilt);
    const py = orbCy + lx * Math.sin(tilt) + ly * Math.cos(tilt);
    ctx.fillStyle = 'rgba(180, 252, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(px, py, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 6 Relic Progress Gems cleanly embedded along the right-side sandstone plinth base
  if (discoveredRelicCount >= 0) {
    const gemStartX = musX + musW * 0.50 - 38;
    const gemY = surfaceScreenY - 10;
    for (let i = 0; i < 6; i++) {
      const lit = i < discoveredRelicCount;
      const gx = gemStartX + i * 14;
      ctx.fillStyle = lit ? '#00f2fe' : 'rgba(25, 16, 38, 0.72)';
      ctx.strokeStyle = lit ? '#d8fbff' : 'rgba(255, 210, 150, 0.45)';
      ctx.lineWidth = 1;
      ctx.fillRect(gx, gemY, 8, 4.5);
      ctx.strokeRect(gx, gemY, 8, 4.5);
    }
  }

  ctx.restore();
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

    // Sleek dark-plum metallic surface pad deck
    ctx.save();
    ctx.fillStyle = 'rgba(25, 16, 38, 0.90)';
    ctx.fillRect(padX + 1, surfaceScreenY - 1, padW - 2, 10);

    // Top glowing neon landing rail
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(padX + 5, surfaceScreenY + 1);
    ctx.lineTo(padX + padW - 5, surfaceScreenY + 1);
    ctx.stroke();

    // Compact dark-glass station badge embedded inside the surface slab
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

    // Sequential animated landing guide LEDs
    const activeLed = Math.floor(nowMs / 280) % STATION_PAD_WIDTH;
    for (let i = 0; i < STATION_PAD_WIDTH; i++) {
      ctx.fillStyle = i === activeLed ? accentColor : '#381b4d';
      ctx.beginPath();
      ctx.arc(padX + (i + 0.5) * TILE_SIZE, surfaceScreenY + TILE_SIZE - 7, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  drawPadOverlay(FUEL_PAD_START_COL, 'İKMAL', '#ff3fa4');
  drawPadOverlay(SHOP_PAD_START_COL, 'ATÖLYE', '#00e5ff');
  drawPadOverlay(MUSEUM_PAD_START_COL, 'MÜZE', '#ffb830');
}
