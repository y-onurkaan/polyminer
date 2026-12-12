import { Tile, TileType } from '../types';
import {
  TILE_SIZE,
  GRID_WIDTH,
  SURFACE_ROW,
  STATION_PAD_WIDTH,
  FUEL_PAD_WIDTH,
  SHOP_PAD_WIDTH,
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
  discoveredRelicCount: number = 0,
  hasAncientCore: boolean = false,
  saturnWarpProgress: number = 0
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

  const shopPadCenterX = (SHOP_PAD_START_COL + SHOP_PAD_WIDTH * 0.5) * TILE_SIZE;
  const wsW = 238;
  const wsH = Math.round(wsW * (228 / 341)); // 159px
  const wsX = Math.round(shopPadCenterX - wsW * 0.5 + 14) - cameraX;
  const wsY = surfaceScreenY - wsH + 5;

  const musW = 304;
  const musH = Math.round(musW * (611 / 620)); // 300px (tall monumental dark-tesseract cube apex)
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
  const orbCx = musX + musW * 0.502;
  const orbCy = musY + musH * 0.288;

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
    68 + orbPulse * 14 + relicFactor * 18 + saturnWarpProgress * 46,
    (0.28 + orbPulse * 0.14 + relicFactor * 0.14 + saturnWarpProgress * 0.45) * nightBoost
  );

  if (hasAncientCore || saturnWarpProgress > 0) {
    blitGlow(
      ctx,
      'magenta',
      orbCx,
      orbCy,
      44 + orbPulse * 10 + saturnWarpProgress * 38,
      (0.32 + orbPulse * 0.16 + saturnWarpProgress * 0.35) * nightBoost
    );
  }

  // 6 radial relic energy rays emanating from the Museum's apex hologram orb
  const rayColors = ['#fbbf24', '#ff9254', '#c084fc', '#2cf2ff', '#a78bfa', '#ff4ca4'];
  for (let i = 0; i < 6; i++) {
    const active = i < discoveredRelicCount || saturnWarpProgress > 0;
    const angle = -Math.PI / 2 + i * (Math.PI / 3) + t * 0.18;
    const innerR = 14;
    const outerR = active ? 32 + orbPulse * 7 + saturnWarpProgress * 22 : 21;
    ctx.strokeStyle = active ? rayColors[i] : 'rgba(130, 170, 210, 0.22)';
    ctx.lineWidth = active ? 2.1 + saturnWarpProgress * 1.4 : 1.0;
    ctx.globalAlpha = active ? 0.78 + orbPulse * 0.2 : 0.32;
    ctx.beginPath();
    ctx.moveTo(orbCx + Math.cos(angle) * innerR, orbCy + Math.sin(angle) * innerR);
    ctx.lineTo(orbCx + Math.cos(angle) * outerR, orbCy + Math.sin(angle) * outerR);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Saturn Warp Beam (when 7/7 portal is ignited -> shoots straight to the ringed planet in the sky)
  if (saturnWarpProgress > 0) {
    const beamEase = Math.min(1, saturnWarpProgress * 1.45);
    const saturnX = 964 - cameraX;
    const saturnY = surfaceScreenY - 344;
    const tipX = orbCx + (saturnX - orbCx) * beamEase;
    const tipY = orbCy + (saturnY - orbCy) * beamEase;

    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(44, 242, 255, 0.32)';
    ctx.lineWidth = 26 + saturnWarpProgress * 18;
    ctx.beginPath();
    ctx.moveTo(orbCx, orbCy);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 190, 59, 0.62)';
    ctx.lineWidth = 10 + saturnWarpProgress * 8;
    ctx.beginPath();
    ctx.moveTo(orbCx, orbCy);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.lineWidth = 3.2 + saturnWarpProgress * 3.5;
    ctx.beginPath();
    ctx.moveTo(orbCx, orbCy);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Rising warp energy rings along the beam
    for (let r = 0; r < 4; r++) {
      const frac = ((saturnWarpProgress * 2.8 + r * 0.25) % 1) * beamEase;
      const rx = orbCx + (saturnX - orbCx) * frac;
      const ry = orbCy + (saturnY - orbCy) * frac;
      ctx.strokeStyle = 'rgba(180, 252, 255, 0.82)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(rx, ry, 16 + (1 - frac) * 12, 5 + (1 - frac) * 4, -0.32, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (beamEase > 0.72) {
      blitGlow(ctx, 'gold', saturnX, saturnY, 72 + saturnWarpProgress * 58, 0.55 + saturnWarpProgress * 0.35);
      blitGlow(ctx, 'cyan', saturnX, saturnY, 48 + saturnWarpProgress * 44, 0.65);
    }
  }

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

function traceChamferRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cut: number
): void {
  const c = Math.min(cut, w * 0.4, h * 0.4);
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

function drawPadVectorEmblem(
  ctx: CanvasRenderingContext2D,
  kind: 'fuel' | 'workshop' | 'museum',
  cx: number,
  cy: number,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (kind === 'fuel') {
    ctx.strokeRect(cx - 5.2, cy - 5.5, 6.8, 11);
    ctx.globalAlpha = 0.45;
    ctx.fillRect(cx - 3.6, cy - 3.6, 3.6, 3.2);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(cx + 1.6, cy - 2);
    ctx.lineTo(cx + 4.4, cy - 1);
    ctx.lineTo(cx + 4.4, cy + 4);
    ctx.lineTo(cx + 6.0, cy + 3);
    ctx.lineTo(cx + 6.0, cy - 3.2);
    ctx.stroke();
  } else if (kind === 'workshop') {
    ctx.beginPath();
    ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + Math.PI / 6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 4.2, cy + Math.sin(a) * 4.2);
      ctx.lineTo(cx + Math.cos(a) * 6.4, cy + Math.sin(a) * 6.4);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, 1.3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(cx - 6, cy + 5.2);
    ctx.lineTo(cx + 6, cy + 5.2);
    ctx.moveTo(cx - 4.5, cy + 5.2);
    ctx.lineTo(cx - 4.5, cy - 0.5);
    ctx.moveTo(cx, cy + 5.2);
    ctx.lineTo(cx, cy - 0.5);
    ctx.moveTo(cx + 4.5, cy + 5.2);
    ctx.lineTo(cx + 4.5, cy - 0.5);
    ctx.moveTo(cx - 5.8, cy - 0.5);
    ctx.lineTo(cx, cy - 4.4);
    ctx.lineTo(cx + 5.8, cy - 0.5);
    ctx.closePath();
    ctx.stroke();
    // Apex cyan holographic cube (rotated diamond/tesseract)
    ctx.fillStyle = '#2cf2ff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7.8);
    ctx.lineTo(cx + 2.3, cy - 5.6);
    ctx.lineTo(cx, cy - 3.4);
    ctx.lineTo(cx - 2.3, cy - 5.6);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Renders the crisp desert surface sand rim and Phase 5 Neon Desert station landing pads
 * with glowing edge rails, animated chevron guides, and chamfered holo-signplates.
 */
export function renderNeonDesertSurfacePads(
  ctx: CanvasRenderingContext2D,
  world: Tile[][],
  cameraX: number,
  surfaceScreenY: number,
  viewportWidth: number,
  viewportHeight: number,
  nowMs: number,
  discoveredRelicCount: number = 0,
  hasAncientCore: boolean = false
): void {
  if (surfaceScreenY < -TILE_SIZE * 2 || surfaceScreenY > viewportHeight + TILE_SIZE) return;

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

  const drawPadOverlay = (
    padStartCol: number,
    padWidthTiles: number,
    label: string,
    subLabel: string,
    accentColor: string,
    accentSoft: string,
    glowTone: 'magenta' | 'cyan' | 'amber',
    iconKind: 'fuel' | 'workshop' | 'museum'
  ) => {
    const padX = padStartCol * TILE_SIZE - cameraX;
    const padW = padWidthTiles * TILE_SIZE;
    const centerX = padX + padW * 0.5;
    if (padX + padW < -40 || padX > viewportWidth + 40) return;

    // 1. Armored landing deck embedded in the top crust
    ctx.save();
    traceChamferRect(ctx, padX + 1, surfaceScreenY - 1, padW - 2, 12, 3);
    ctx.fillStyle = 'rgba(22, 12, 40, 0.94)';
    ctx.fill();
    ctx.strokeStyle = accentSoft;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Glowing top contact rail
    ctx.fillStyle = accentColor;
    ctx.fillRect(padX + 7, surfaceScreenY - 0.5, padW - 14, 2.2);

    // 5 animated chevron landing guides on deck
    const wave = (nowMs * 0.0042) % 5;
    ctx.lineWidth = 1.45;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < 5; i++) {
      const cx = padX + 20 + i * ((padW - 40) / 4);
      const dist = Math.min(Math.abs(i - wave), 5 - Math.abs(i - wave));
      const alpha = Math.max(0.24, 1 - dist * 0.36);
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(cx - 3.6, surfaceScreenY + 7.5);
      ctx.lineTo(cx, surfaceScreenY + 4.4);
      ctx.lineTo(cx + 3.6, surfaceScreenY + 7.5);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Subtle additive holo-glow behind deck & signplate (cached texture, 60 FPS safe)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    blitGlow(ctx, glowTone, centerX, surfaceScreenY + 2, 46, 0.14);
    blitGlow(ctx, glowTone, centerX, surfaceScreenY + 30, 52, 0.12);
    ctx.restore();

    // Twin holo anchor stalks connecting deck to signplate
    ctx.fillStyle = accentSoft;
    ctx.fillRect(centerX - 34, surfaceScreenY + 11, 1.5, 5);
    ctx.fillRect(centerX + 32.5, surfaceScreenY + 11, 1.5, 5);

    // 2. Chamfered Dark-Violet Glass Holo-Signplate
    const signW = 132;
    const signH = 32;
    const signX = Math.round(centerX - signW * 0.5);
    const signY = Math.round(surfaceScreenY + 15);
    const cut = 6;

    traceChamferRect(ctx, signX, signY, signW, signH, cut);
    ctx.fillStyle = 'rgba(18, 10, 34, 0.92)';
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Top bright neon accent rail on signplate
    ctx.fillStyle = accentColor;
    ctx.fillRect(signX + cut + 4, signY + 1.2, signW - (cut + 4) * 2, 1.6);

    // Corner telemetry brackets
    ctx.strokeStyle = 'rgba(255, 245, 255, 0.58)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(signX, signY + cut + 7);
    ctx.lineTo(signX, signY + cut);
    ctx.lineTo(signX + cut, signY);
    ctx.lineTo(signX + cut + 7, signY);
    ctx.moveTo(signX + signW, signY + signH - cut - 7);
    ctx.lineTo(signX + signW, signY + signH - cut);
    ctx.lineTo(signX + signW - cut, signY + signH);
    ctx.lineTo(signX + signW - cut - 7, signY + signH);
    ctx.stroke();

    // Left vector icon bay
    const iconBoxX = signX + 6;
    const iconBoxY = signY + 5;
    const iconBoxS = 22;
    traceChamferRect(ctx, iconBoxX, iconBoxY, iconBoxS, iconBoxS, 3.5);
    ctx.fillStyle = accentSoft;
    ctx.globalAlpha = 0.24;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = accentSoft;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    drawPadVectorEmblem(ctx, iconKind, iconBoxX + iconBoxS * 0.5, iconBoxY + iconBoxS * 0.5, accentColor);

    // Sharp sci-fi display title + micro subcode
    const textX = iconBoxX + iconBoxS + 8;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#faf6ff';
    ctx.font = '700 12px "Chakra Petch", "DIN Alternate", sans-serif';
    ctx.fillText(label, textX, signY + 12.5);

    ctx.fillStyle = accentColor;
    ctx.font = '700 7px "JetBrains Mono", Menlo, monospace';
    ctx.fillText(subLabel, textX, signY + 23.5);

    ctx.restore();
  };

  drawPadOverlay(
    FUEL_PAD_START_COL,
    FUEL_PAD_WIDTH,
    'İKMAL',
    'YAKIT · ONARIM',
    '#ff4ca4',
    'rgba(255, 76, 164, 0.45)',
    'magenta',
    'fuel'
  );
  drawPadOverlay(
    SHOP_PAD_START_COL,
    SHOP_PAD_WIDTH,
    'ATÖLYE',
    'TİCARET · YÜKSELT',
    '#2cf2ff',
    'rgba(44, 242, 255, 0.45)',
    'cyan',
    'workshop'
  );
  drawPadOverlay(
    MUSEUM_PAD_START_COL,
    STATION_PAD_WIDTH,
    'MÜZE',
    `SATÜRN PORTALI · ${discoveredRelicCount + (hasAncientCore ? 1 : 0)}/7`,
    '#ffbe3b',
    'rgba(255, 190, 59, 0.48)',
    'amber',
    'museum'
  );
}
