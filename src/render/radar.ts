import {
  GRID_WIDTH,
  GRID_HEIGHT,
  TILE_SIZE,
  SURFACE_ROW,
  STATION_PAD_WIDTH,
  FUEL_PAD_WIDTH,
  SHOP_PAD_WIDTH,
  FUEL_PAD_START_COL,
  SHOP_PAD_START_COL,
  MUSEUM_PAD_START_COL,
  MAGMA_NO_RAIL_START_ROW
} from '../constants';
import { PlayerExtendedState, PLAYER_WIDTH, PLAYER_HEIGHT } from '../player';
import { RemotePlayerState, Tile, TileType } from '../types';
import { getWorldRenderVersion, findAncientCoreCoords } from '../world';
import { blitGlow } from './assets';

// Cached static radar layer (rebuilt only when world version or dimensions change)
let radarCacheCanvas: HTMLCanvasElement | null = null;
let radarCacheVersion = -1;
let radarCacheWidth = 0;
let radarCacheHeight = 0;

/**
 * Renders the Neon Desert Phase 4 Bottom-Left Vertical Cyan Depth & Sonar Glass Capsule.
 * Combines the Master Concept's glowing vertical cyan depth indicator with the full
 * cached 550m underground radar map, biome strata, Co-op teammates, and seismic core sensor.
 */
export function renderNeonDesertSonar(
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
  const gaugeColW = 16; // Left vertical glowing cyan depth bar column
  const padX = 7;
  const gapBetween = 6;
  const capsuleW = padX + gaugeColW + gapBetween + cacheW + padX; // 92px sleek capsule
  const capsuleX = 12;

  const mobileControlsEl = typeof document !== 'undefined' ? document.getElementById('mobile-controls') : null;
  const hasTouchOverlay =
    viewportWidth <= 900
      ? !mobileControlsEl?.classList.contains('force-hide')
      : !!mobileControlsEl?.classList.contains('force-show');
  const bottomClearance = hasTouchOverlay ? 148 : 14;
  const topClearance = 56;
  const maxCapsuleH = hasTouchOverlay ? 164 : 258;
  const capsuleH = Math.min(maxCapsuleH, Math.max(124, viewportHeight - bottomClearance - topClearance));
  const capsuleY = Math.max(topClearance, viewportHeight - capsuleH - bottomClearance);
  const now = performance.now();

  ctx.save();

  // 1. Translucent dark-violet glass capsule body
  ctx.fillStyle = 'rgba(18, 10, 36, 0.84)';
  ctx.beginPath();
  ctx.roundRect(capsuleX, capsuleY, capsuleW, capsuleH, 10);
  ctx.fill();

  // Inner subtle cyan-lavender glass rim
  ctx.strokeStyle = 'rgba(110, 206, 242, 0.50)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.roundRect(capsuleX + 0.5, capsuleY + 0.5, capsuleW - 1, capsuleH - 1, 9.5);
  ctx.stroke();

  // Subtle top glass sheen line
  ctx.fillStyle = 'rgba(255, 224, 244, 0.08)';
  ctx.beginPath();
  ctx.roundRect(capsuleX + 4, capsuleY + 2, capsuleW - 8, 3, 1.5);
  ctx.fill();

  // 2. Capsule Header: SONAR (cyan) + 550m (lavender)
  ctx.font = '700 8.5px "Chakra Petch", "DIN Alternate", sans-serif';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#2cf2ff';
  ctx.fillText('SONAR', capsuleX + padX, capsuleY + 5.5);

  ctx.font = '700 7.5px "JetBrains Mono", Menlo, monospace';
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(196, 182, 224, 0.85)';
  ctx.fillText('550m', capsuleX + capsuleW - padX, capsuleY + 6.5);

  // Thin header divider
  ctx.fillStyle = 'rgba(128, 214, 248, 0.18)';
  ctx.fillRect(capsuleX + padX, capsuleY + 17, capsuleW - padX * 2, 1);

  // Content area coordinates
  const innerTop = capsuleY + 22;
  const innerH = Math.max(60, capsuleH - 30);

  // 3. LEFT COLUMN: Glowing Vertical Cyan Depth Gauge (Master Concept signature)
  const trackW = 6;
  const trackX = capsuleX + padX + 2;
  const trackY = innerTop;
  const trackH = innerH;

  // Depth tick marks to the right of the vertical bar
  const biomeTickRows = [SURFACE_ROW, 61, 131, 206, GRID_HEIGHT - 2];
  ctx.fillStyle = 'rgba(116, 212, 246, 0.36)';
  for (const r of biomeTickRows) {
    const ty = trackY + Math.round((r / GRID_HEIGHT) * trackH);
    ctx.fillRect(trackX + trackW + 2, ty, 4, 1);
  }
  // Intermediate fine ticks
  ctx.fillStyle = 'rgba(164, 152, 204, 0.22)';
  for (let i = 1; i < 10; i++) {
    const ty = trackY + Math.round((i / 10) * trackH);
    ctx.fillRect(trackX + trackW + 2, ty, 2.5, 1);
  }

  // Vertical glass track recess
  ctx.fillStyle = 'rgba(10, 14, 34, 0.92)';
  ctx.strokeStyle = 'rgba(72, 208, 244, 0.45)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.roundRect(trackX, trackY, trackW, trackH, 3);
  ctx.fill();
  ctx.stroke();

  // Live player depth fill
  const playerGy = Math.max(0, Math.min(GRID_HEIGHT, (player.y + PLAYER_HEIGHT / 2) / TILE_SIZE));
  const depthRatio = Math.max(0.025, Math.min(1, playerGy / GRID_HEIGHT));
  const fillH = Math.max(4, Math.round((trackH - 2) * depthRatio));

  const depthGrad = ctx.createLinearGradient(0, trackY, 0, trackY + fillH);
  depthGrad.addColorStop(0, '#0ea5e9');
  depthGrad.addColorStop(0.65, '#22f2ff');
  depthGrad.addColorStop(1, '#a5f9ff');
  ctx.fillStyle = depthGrad;
  ctx.beginPath();
  ctx.roundRect(trackX + 1, trackY + 1, trackW - 2, fillH, 2);
  ctx.fill();

  // Cached soft cyan pulse glow at the live depth tip (zero per-frame gradient alloc)
  const tipY = trackY + 1 + fillH;
  const pulse = 0.55 + 0.22 * Math.sin(now * 0.005);
  blitGlow(ctx, 'cyan', trackX + trackW / 2, tipY, 13, pulse);

  // Crisp bright tip marker
  ctx.fillStyle = '#e8ffff';
  ctx.fillRect(trackX + 0.5, tipY - 1.5, trackW - 1, 2.5);

  // 4. RIGHT COLUMN: Cached 550m Underground Mini-Radar Map
  const mapX = capsuleX + padX + gaugeColW + gapBetween;
  const mapY = innerTop;
  const cacheH = innerH;
  const scaleY = cacheH / GRID_HEIGHT;

  // Map recessed dark-plum backing
  ctx.fillStyle = 'rgba(18, 10, 34, 0.92)';
  ctx.strokeStyle = 'rgba(154, 132, 206, 0.34)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.roundRect(mapX - 1, mapY - 1, cacheW + 2, cacheH + 2, 4);
  ctx.fill();
  ctx.stroke();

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

      // Surface horizon line
      cCtx.strokeStyle = 'rgba(44, 242, 255, 0.48)';
      cCtx.lineWidth = 0.8;
      cCtx.beginPath();
      cCtx.moveTo(0, SURFACE_ROW * scaleY);
      cCtx.lineTo(cacheW, SURFACE_ROW * scaleY);
      cCtx.stroke();

      // 4 Neon Desert Geological Biome Zones & Depth Dividers
      const biomeBands = [
        { startRow: SURFACE_ROW, endRow: 61, label: '', line: 'rgba(255, 168, 120, 0.25)', tint: 'rgba(116, 62, 44, 0.22)' },
        { startRow: 61, endRow: 131, label: '116', line: 'rgba(216, 132, 255, 0.42)', tint: 'rgba(82, 34, 98, 0.28)' },
        { startRow: 131, endRow: 206, label: '256', line: 'rgba(56, 226, 255, 0.38)', tint: 'rgba(32, 38, 86, 0.32)' },
        { startRow: 206, endRow: GRID_HEIGHT, label: '406', line: 'rgba(255, 112, 92, 0.44)', tint: 'rgba(88, 22, 44, 0.34)' }
      ];
      for (const band of biomeBands) {
        const by = band.startRow * scaleY;
        const bh = Math.max(1, (band.endRow - band.startRow) * scaleY);
        cCtx.fillStyle = band.tint;
        cCtx.fillRect(0, by, cacheW, bh);

        if (band.label) {
          cCtx.strokeStyle = band.line;
          cCtx.lineWidth = 0.7;
          cCtx.beginPath();
          cCtx.moveTo(0, by);
          cCtx.lineTo(cacheW, by);
          cCtx.stroke();

          cCtx.fillStyle = band.line;
          cCtx.font = '600 6px "JetBrains Mono", monospace';
          cCtx.textAlign = 'right';
          cCtx.textBaseline = 'top';
          cCtx.fillText(band.label, cacheW - 1, by + 1);
        }
      }

      // Discovered tiles, shaft & resources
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
            cCtx.fillStyle = '#22f2ff';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.type === TileType.EMPTY) {
            cCtx.fillStyle = 'rgba(14, 8, 26, 0.85)';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.relicId) {
            cCtx.fillStyle = '#fbbf24';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.type === TileType.ORE && tile.ore) {
            cCtx.fillStyle = tile.ore.color;
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.type === TileType.CHEST) {
            cCtx.fillStyle = '#fbbf24';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.type === TileType.MAGMA_ROCK) {
            cCtx.fillStyle = '#ff4d6d';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.type === TileType.GAS_POCKET) {
            cCtx.fillStyle = '#84f564';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          } else if (tile.type === TileType.BEDROCK) {
            cCtx.fillStyle = '#7c6f9c';
            cCtx.fillRect(tx, ty, scaleX, tileH);
          }
        }
      }

      // Surface station pads indicators (Neon Desert colors: Fuel Magenta, Shop Cyan, Museum Gold)
      cCtx.fillStyle = '#ff4ca4';
      cCtx.fillRect(FUEL_PAD_START_COL * scaleX, SURFACE_ROW * scaleY - 1.5, FUEL_PAD_WIDTH * scaleX, 2.5);
      cCtx.fillStyle = '#22f2ff';
      cCtx.fillRect(SHOP_PAD_START_COL * scaleX, SURFACE_ROW * scaleY - 1.5, SHOP_PAD_WIDTH * scaleX, 2.5);
      cCtx.fillStyle = '#fbbf24';
      cCtx.fillRect(MUSEUM_PAD_START_COL * scaleX, SURFACE_ROW * scaleY - 1.5, STATION_PAD_WIDTH * scaleX, 2.5);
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
      ctx.fillStyle = corePulse ? '#ff4da6' : '#ec4899';
      ctx.fillRect(mapX + coreCoords.gx * scaleX, mapY + coreCoords.gy * scaleY, scaleX * 2, Math.max(2, scaleY * 2));
    } else if (canSenseSeismic) {
      const wave = 0.5 + 0.5 * Math.sin(now * 0.007);
      const isLeftWing = coreCoords.gx < GRID_WIDTH / 2;
      const zoneX = isLeftWing ? mapX : mapX + cacheW / 2;
      const zoneY = mapY + 258 * scaleY;
      const zoneH = Math.max(8, (GRID_HEIGHT - 258) * scaleY);
      ctx.fillStyle = `rgba(255, 68, 168, ${0.14 + wave * 0.22})`;
      ctx.fillRect(zoneX, zoneY, cacheW / 2, zoneH);
    }
  }

  // Viewport Camera Frame Box
  const camStartCol = Math.max(0, cameraX / TILE_SIZE);
  const camEndCol = Math.min(GRID_WIDTH, (cameraX + visibleWorldWidth) / TILE_SIZE);
  const camStartRow = Math.max(0, cameraY / TILE_SIZE);
  const camEndRow = Math.min(GRID_HEIGHT, (cameraY + visibleWorldHeight) / TILE_SIZE);
  ctx.strokeStyle = 'rgba(232, 244, 255, 0.45)';
  ctx.lineWidth = 0.9;
  ctx.strokeRect(
    mapX + camStartCol * scaleX - 0.5,
    mapY + camStartRow * scaleY,
    (camEndCol - camStartCol) * scaleX + 1,
    Math.max(4, (camEndRow - camStartRow) * scaleY)
  );

  // Blinking Remote Players Dots (Online Co-op)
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
  const pDotX = mapX + playerGx * scaleX;
  const pDotY = mapY + playerGy * scaleY;
  const pBlink = Math.sin(now * 0.012) > 0;
  ctx.fillStyle = pBlink ? (player.color || '#2cf2ff') : '#ffffff';
  ctx.fillRect(pDotX - 1.5, pDotY - 1.5, 3, 3);

  ctx.restore();
}
