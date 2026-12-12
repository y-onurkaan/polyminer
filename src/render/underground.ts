import { Tile, TileType } from '../types';
import {
  TILE_SIZE,
  GRID_WIDTH,
  GRID_HEIGHT,
  SURFACE_ROW,
  getBiomeForDepth,
  BiomeConfig
} from '../constants';
import { PlayerExtendedState, PLAYER_WIDTH, PLAYER_HEIGHT, getBlockTier } from '../player';
import { getUndergroundAssets, getDrawableSprite, blitGlow, GlowTone } from './assets';

const ATLAS_CELL_PX = 96; // 384×384 atlas = 4×4 tiles at 2× Retina (96px each)
const ATLAS_TILES = 4;
const INK_COLOR = '#191026';

function isRevealedOpen(world: Tile[][], gx: number, gy: number): boolean {
  if (gy < 0 || gy >= world.length || gx < 0 || gx >= GRID_WIDTH) return false;
  const t = world[gy]?.[gx];
  return !!(t && t.revealed && t.type === TileType.EMPTY);
}

function isRevealedNeighbor(world: Tile[][], gx: number, gy: number): boolean {
  if (gy < 0 || gy >= world.length || gx < 0 || gx >= GRID_WIDTH) return false;
  return !!world[gy]?.[gx]?.revealed;
}

function getBiomeTunnelRimColor(biomeId: string): string {
  switch (biomeId) {
    case 'quartz':
      return 'rgba(180, 95, 168, 0.52)';
    case 'basalt':
      return 'rgba(0, 229, 255, 0.48)';
    case 'magma':
      return 'rgba(255, 102, 56, 0.56)';
    default:
      return 'rgba(255, 164, 120, 0.48)';
  }
}

function getOreGlowTone(oreId: string): GlowTone | null {
  switch (oreId) {
    case 'gold':
      return 'gold';
    case 'emerald':
      return 'green';
    case 'diamond':
      return 'cyan';
    case 'ancient_core':
      return 'magenta';
    default:
      return null;
  }
}

function getRelicGlowTone(relicId: string): GlowTone {
  switch (relicId) {
    case 'alien_gear':
    case 'obsidian_tablet':
      return 'cyan';
    case 'core_shard':
    case 'dino_skull':
      return 'magenta';
    default:
      return 'gold';
  }
}

/**
 * Draws a single tile cell from the biome's seamless 4×4 (384×384) canyon rock atlas.
 * Adjacent tiles flow together continuously with zero internal box grid lines.
 */
function blitBiomeStrataTile(
  ctx: CanvasRenderingContext2D,
  biome: BiomeConfig,
  gx: number,
  gy: number,
  screenX: number,
  screenY: number
): void {
  const assets = getUndergroundAssets();
  const atlas = getDrawableSprite(assets.biomes[biome.id] ?? assets.biomes.crust);
  if (atlas) {
    const sx = (gx % ATLAS_TILES) * ATLAS_CELL_PX;
    const sy = (gy % ATLAS_TILES) * ATLAS_CELL_PX;
    ctx.drawImage(atlas, sx, sy, ATLAS_CELL_PX, ATLAS_CELL_PX, screenX, screenY, TILE_SIZE, TILE_SIZE);
  } else {
    ctx.fillStyle = biome.dirtColor;
    ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
  }
}

/**
 * Draws crisp Moebius hand-inked edges + subtle cyan/biome rim highlights ONLY
 * where solid canyon rock meets an open excavated tunnel.
 */
function renderTunnelEdgeBorders(
  ctx: CanvasRenderingContext2D,
  world: Tile[][],
  gx: number,
  gy: number,
  screenX: number,
  screenY: number,
  rimColor: string
): void {
  const openTop = gy > SURFACE_ROW && isRevealedOpen(world, gx, gy - 1);
  const openBottom = isRevealedOpen(world, gx, gy + 1);
  const openLeft = isRevealedOpen(world, gx - 1, gy);
  const openRight = isRevealedOpen(world, gx + 1, gy);

  if (!openTop && !openBottom && !openLeft && !openRight) return;

  if (openTop) {
    ctx.fillStyle = rimColor;
    ctx.fillRect(screenX, screenY + 1.5, TILE_SIZE, 2.5);
    ctx.fillStyle = INK_COLOR;
    ctx.fillRect(screenX, screenY, TILE_SIZE, 2.0);
  }
  if (openBottom) {
    ctx.fillStyle = INK_COLOR;
    ctx.fillRect(screenX, screenY + TILE_SIZE - 2.2, TILE_SIZE, 2.2);
  }
  if (openLeft) {
    ctx.fillStyle = INK_COLOR;
    ctx.fillRect(screenX, screenY, 2.0, TILE_SIZE);
  }
  if (openRight) {
    ctx.fillStyle = INK_COLOR;
    ctx.fillRect(screenX + TILE_SIZE - 2.0, screenY, 2.0, TILE_SIZE);
  }
}

interface PendingGlow {
  tone: GlowTone;
  cx: number;
  cy: number;
  radius: number;
  alpha: number;
}

/**
 * Renders the complete Phase 3 Neon Desert subterranean tile world at 60 FPS:
 * - Seamless 4-biome canyon rock strata with thin tectonic cyan/magma cracks
 * - Relic-tech electromagnetic elevator shafts
 * - Original-inspired sculpted multi-faceted ores (3→12 sides) in rock sockets
 * - Prestigious ancient-niche museum relics/fossils + Radar Lv.3+ fog shimmer
 * - Hard rock, temple bedrock, toxic gas fissures, magma pools, nomad chests
 * - Progressive 3-stage drilling fracture overlay & depth margin markers
 */
export function renderUndergroundGrid(
  ctx: CanvasRenderingContext2D,
  world: Tile[][],
  cameraX: number,
  cameraY: number,
  viewportWidth: number,
  viewportHeight: number,
  nowMs: number,
  player?: PlayerExtendedState
): void {
  const assets = getUndergroundAssets();
  const startRow = Math.max(0, Math.floor(cameraY / TILE_SIZE));
  const endRow = Math.min(GRID_HEIGHT, Math.ceil((cameraY + viewportHeight) / TILE_SIZE) + 1);
  const startCol = Math.max(0, Math.floor(cameraX / TILE_SIZE));
  const endCol = Math.min(GRID_WIDTH, Math.ceil((cameraX + viewportWidth) / TILE_SIZE) + 1);

  const t = nowMs * 0.001;
  const pendingGlows: PendingGlow[] = [];

  const rockImg = getDrawableSprite(assets.rock);
  const bedrockImg = getDrawableSprite(assets.bedrock);
  const shaftImg = getDrawableSprite(assets.shaft);
  const gasImg = getDrawableSprite(assets.gas);
  const magmaImg = getDrawableSprite(assets.magma);
  const chestImg = getDrawableSprite(assets.chest);
  const ancientCoreImg = getDrawableSprite(assets.ores.ancient_core);

  const playerRadarLevel = player ? player.upgrades.radar || 1 : 1;
  const playerDrillTier = player ? player.upgrades.drill || 1 : 1;
  const pGx = player ? (player.x + PLAYER_WIDTH * 0.5) / TILE_SIZE : 0;
  const pGy = player ? (player.y + PLAYER_HEIGHT * 0.5) / TILE_SIZE : 0;
  const relicScanMax = player ? (player.radarRadius || 4) + 2.5 : 0;

  for (let y = startRow; y < endRow; y++) {
    const row = world[y];
    if (!row) continue;

    const screenY = y * TILE_SIZE - cameraY;
    const biome = getBiomeForDepth(y);
    const rimColor = getBiomeTunnelRimColor(biome.id);

    for (let x = startCol; x < endCol; x++) {
      const tile = row[x];
      const screenX = x * TILE_SIZE - cameraX;

      // ---------------------------------------------------------------------
      // 1. FOG OF WAR (Unrevealed Subterranean Tiles + Radar Lv.3+ Relic Ping)
      // ---------------------------------------------------------------------
      if (y > SURFACE_ROW && !tile.revealed) {
        ctx.fillStyle = biome.fogColor;
        ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);

        const nearTop = y === SURFACE_ROW + 1 || isRevealedNeighbor(world, x, y - 1);
        const nearBottom = isRevealedNeighbor(world, x, y + 1);
        const nearLeft = isRevealedNeighbor(world, x - 1, y);
        const nearRight = isRevealedNeighbor(world, x + 1, y);

        if (nearTop || nearBottom || nearLeft || nearRight) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
          if (nearTop) ctx.fillRect(screenX, screenY, TILE_SIZE, 5);
          if (nearBottom) ctx.fillRect(screenX, screenY + TILE_SIZE - 5, TILE_SIZE, 5);
          if (nearLeft) ctx.fillRect(screenX, screenY, 5, TILE_SIZE);
          if (nearRight) ctx.fillRect(screenX + TILE_SIZE - 5, screenY, 5, TILE_SIZE);
        }

        // Radar Lv.3+: amber/cyan sonar shimmer for buried relics beneath fog
        if (player && playerRadarLevel >= 3 && tile.relicId) {
          const dist = Math.hypot(x + 0.5 - pGx, y + 0.5 - pGy);
          if (dist <= relicScanMax) {
            const fade = Math.max(0.22, 1 - dist / (relicScanMax + 0.5));
            const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.006 + x * 3 + y * 5);
            const cx = screenX + TILE_SIZE * 0.5;
            const cy = screenY + TILE_SIZE * 0.5;
            ctx.strokeStyle = `rgba(255, 206, 84, ${(0.34 + pulse * 0.38) * fade})`;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(cx, cy, 9 + pulse * 6.5, 0, Math.PI * 2);
            ctx.stroke();

            ctx.fillStyle = `rgba(255, 242, 168, ${(0.38 + pulse * 0.4) * fade})`;
            ctx.beginPath();
            ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        continue;
      }

      // ---------------------------------------------------------------------
      // 2. REVEALED TILES
      // ---------------------------------------------------------------------
      switch (tile.type) {
        case TileType.EMPTY: {
          if (y >= SURFACE_ROW) {
            // Deep recessed canyon tunnel cavern background
            ctx.fillStyle = '#120a1f';
            ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
            ctx.fillStyle = 'rgba(255, 224, 192, 0.024)';
            ctx.fillRect(screenX + 4, screenY + 12, TILE_SIZE - 8, 2);
            ctx.fillRect(screenX + 10, screenY + 32, TILE_SIZE - 20, 2);

            // Relic-Tech Electromagnetic Elevator Shaft
            if (tile.hasElevator) {
              if (shaftImg) {
                ctx.drawImage(shaftImg, screenX, screenY, TILE_SIZE, TILE_SIZE);
              } else {
                ctx.fillStyle = '#4a465c';
                ctx.fillRect(screenX + 4, screenY, 5, TILE_SIZE);
                ctx.fillRect(screenX + TILE_SIZE - 9, screenY, 5, TILE_SIZE);
                ctx.fillStyle = '#00e5ff';
                ctx.fillRect(screenX + TILE_SIZE * 0.5 - 1, screenY, 2, TILE_SIZE);
              }
              // Subtle upward-traveling cyan electromagnetic pulse node along the core rail
              const travelY = screenY + TILE_SIZE - (((t * 44 + y * 13) % TILE_SIZE));
              ctx.fillStyle = 'rgba(180, 252, 255, 0.85)';
              ctx.fillRect(screenX + TILE_SIZE * 0.5 - 1.5, travelY - 2, 3, 4);
            }
          }
          break;
        }

        case TileType.DIRT: {
          blitBiomeStrataTile(ctx, biome, x, y, screenX, screenY);
          break;
        }

        case TileType.ORE: {
          blitBiomeStrataTile(ctx, biome, x, y, screenX, screenY);
          if (tile.ore) {
            const oreImg = getDrawableSprite(assets.ores[tile.ore.id]);
            if (oreImg) {
              ctx.drawImage(oreImg, screenX, screenY, TILE_SIZE, TILE_SIZE);
            } else {
              ctx.fillStyle = tile.ore.color;
              ctx.fillRect(screenX + 12, screenY + 12, 24, 24);
            }
            const glowTone = getOreGlowTone(tile.ore.id);
            if (glowTone) {
              const pulse = 0.5 + 0.5 * Math.sin(t * 2.8 + x * 1.9 + y * 3.1);
              pendingGlows.push({
                tone: glowTone,
                cx: screenX + TILE_SIZE * 0.5,
                cy: screenY + TILE_SIZE * 0.5,
                radius: 24 + pulse * 5,
                alpha: 0.14 + pulse * 0.12
              });
            }
          }
          break;
        }

        case TileType.ROCK: {
          blitBiomeStrataTile(ctx, biome, x, y, screenX, screenY);
          if (rockImg) {
            ctx.drawImage(rockImg, screenX, screenY, TILE_SIZE, TILE_SIZE);
          } else {
            ctx.fillStyle = '#403c54';
            ctx.fillRect(screenX + 2, screenY + 2, TILE_SIZE - 4, TILE_SIZE - 4);
          }

          // Preserved drill-tier readability indicator in top-right corner
          if (player) {
            const rockTier = getBlockTier(tile, y);
            if (playerDrillTier >= rockTier) {
              ctx.fillStyle = '#4ade80';
              ctx.fillRect(screenX + TILE_SIZE - 8, screenY + 4, 4, 4);
            } else if (playerDrillTier === rockTier - 1) {
              ctx.fillStyle = '#facc15';
              ctx.fillRect(screenX + TILE_SIZE - 8, screenY + 4, 4, 4);
            }
          }
          break;
        }

        case TileType.BEDROCK: {
          if (bedrockImg) {
            ctx.drawImage(bedrockImg, screenX, screenY, TILE_SIZE, TILE_SIZE);
          } else {
            ctx.fillStyle = '#1c132c';
            ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
          }
          if (y >= GRID_HEIGHT - 8) {
            const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + x + y);
            pendingGlows.push({
              tone: 'magenta',
              cx: screenX + TILE_SIZE * 0.5,
              cy: screenY + TILE_SIZE * 0.5,
              radius: 18,
              alpha: 0.12 + pulse * 0.08
            });
          }
          break;
        }

        case TileType.GAS_POCKET: {
          blitBiomeStrataTile(ctx, biome, x, y, screenX, screenY);
          if (gasImg) {
            ctx.drawImage(gasImg, screenX, screenY, TILE_SIZE, TILE_SIZE);
          } else {
            ctx.fillStyle = '#2d5a34';
            ctx.fillRect(screenX + 6, screenY + 6, TILE_SIZE - 12, TILE_SIZE - 12);
          }
          const pulse = 0.5 + 0.5 * Math.sin(t * 3.4 + x * 2.3 + y * 4.1);
          pendingGlows.push({
            tone: 'green',
            cx: screenX + TILE_SIZE * 0.5,
            cy: screenY + TILE_SIZE * 0.45,
            radius: 26 + pulse * 6,
            alpha: 0.18 + pulse * 0.14
          });
          break;
        }

        case TileType.MAGMA_ROCK: {
          blitBiomeStrataTile(ctx, biome, x, y, screenX, screenY);
          if (magmaImg) {
            ctx.drawImage(magmaImg, screenX, screenY, TILE_SIZE, TILE_SIZE);
          } else {
            ctx.fillStyle = '#f97316';
            ctx.fillRect(screenX + 4, screenY + 4, TILE_SIZE - 8, TILE_SIZE - 8);
          }
          const pulse = 0.5 + 0.5 * Math.sin(t * 3.8 + x * 1.7 + y * 3.3);
          pendingGlows.push({
            tone: 'amber',
            cx: screenX + TILE_SIZE * 0.5,
            cy: screenY + TILE_SIZE * 0.5,
            radius: 28 + pulse * 6,
            alpha: 0.22 + pulse * 0.16
          });
          break;
        }

        case TileType.ANCIENT_CORE: {
          if (bedrockImg) {
            ctx.drawImage(bedrockImg, screenX, screenY, TILE_SIZE, TILE_SIZE);
          } else {
            ctx.fillStyle = '#180922';
            ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
          }
          if (ancientCoreImg) {
            ctx.drawImage(ancientCoreImg, screenX, screenY, TILE_SIZE, TILE_SIZE);
          }
          const pulse = 0.5 + 0.5 * Math.sin(t * 4.2);
          pendingGlows.push({
            tone: 'magenta',
            cx: screenX + TILE_SIZE * 0.5,
            cy: screenY + TILE_SIZE * 0.5,
            radius: 34 + pulse * 10,
            alpha: 0.34 + pulse * 0.22
          });
          break;
        }

        case TileType.CHEST: {
          blitBiomeStrataTile(ctx, biome, x, y, screenX, screenY);
          if (chestImg) {
            ctx.drawImage(chestImg, screenX, screenY, TILE_SIZE, TILE_SIZE);
          } else {
            ctx.fillStyle = '#b45309';
            ctx.fillRect(screenX + 8, screenY + 12, TILE_SIZE - 16, TILE_SIZE - 22);
          }
          const pulse = 0.5 + 0.5 * Math.sin(t * 3.0 + x);
          pendingGlows.push({
            tone: 'gold',
            cx: screenX + TILE_SIZE * 0.5,
            cy: screenY + TILE_SIZE * 0.5,
            radius: 24 + pulse * 5,
            alpha: 0.18 + pulse * 0.12
          });
          break;
        }

        case TileType.FUEL_PAD:
        case TileType.SHOP_PAD:
        case TileType.MUSEUM_PAD: {
          // Dark plum-indigo station foundation slab (topped by renderNeonDesertSurfacePads)
          ctx.fillStyle = '#1b112c';
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
          ctx.fillRect(screenX + 2, screenY + 10, TILE_SIZE - 4, 2);
          ctx.strokeStyle = INK_COLOR;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(screenX + 0.5, screenY + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
          break;
        }
      }

      // ---------------------------------------------------------------------
      // 3. AUTOTILED TUNNEL EDGE BORDERS (Only where solid rock borders EMPTY)
      // ---------------------------------------------------------------------
      if (
        tile.type !== TileType.EMPTY &&
        tile.type !== TileType.FUEL_PAD &&
        tile.type !== TileType.SHOP_PAD &&
        tile.type !== TileType.MUSEUM_PAD
      ) {
        renderTunnelEdgeBorders(ctx, world, x, y, screenX, screenY, rimColor);
      }

      // ---------------------------------------------------------------------
      // 4. PRESTIGIOUS MUSEUM RELICS / FOSSILS (Embedded in revealed DIRT/ROCK)
      // ---------------------------------------------------------------------
      if (tile.relicId && (tile.type === TileType.DIRT || tile.type === TileType.ROCK)) {
        const relicImg = getDrawableSprite(assets.relics[tile.relicId]);
        if (relicImg) {
          ctx.drawImage(relicImg, screenX, screenY, TILE_SIZE, TILE_SIZE);
        }
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.1 + x * 2.1 + y * 3.7);
        pendingGlows.push({
          tone: getRelicGlowTone(tile.relicId),
          cx: screenX + TILE_SIZE * 0.5,
          cy: screenY + TILE_SIZE * 0.5,
          radius: 28 + pulse * 7,
          alpha: 0.24 + pulse * 0.16
        });
      }

      // ---------------------------------------------------------------------
      // 5. PROGRESSIVE 3-STAGE DRILLING FRACTURE OVERLAY ON TARGET BLOCK
      // ---------------------------------------------------------------------
      if (player?.isDrilling && player.drillTarget?.gx === x && player.drillTarget?.gy === y) {
        const p = Math.max(0, Math.min(1, player.drillProgress || 0));
        const crackAlpha = 0.28 + p * 0.65;
        const jx = p > 0.68 ? Math.sin(t * 75) * 1.2 : 0;
        const jy = p > 0.68 ? Math.cos(t * 68) * 1.2 : 0;

        ctx.save();
        ctx.strokeStyle = player.isStruggling
          ? `rgba(249, 115, 22, ${0.5 + p * 0.5})`
          : `rgba(0, 229, 255, ${0.42 + p * 0.55})`;
        ctx.lineWidth = 1.6 + p;
        ctx.strokeRect(screenX + 1, screenY + 1, TILE_SIZE - 2, TILE_SIZE - 2);

        if (p > 0.05) {
          ctx.strokeStyle = `rgba(255, 255, 255, ${crackAlpha * 0.72})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(screenX + 8 + jx, screenY + 8 + jy);
          ctx.lineTo(screenX + TILE_SIZE * 0.52 + jx, screenY + TILE_SIZE * 0.5 + jy);
          ctx.lineTo(screenX + TILE_SIZE - 10 + jx, screenY + TILE_SIZE * 0.3 + jy);
          ctx.stroke();
        }
        if (p > 0.35) {
          ctx.strokeStyle = `rgba(255, 255, 255, ${crackAlpha * 0.85})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(screenX + TILE_SIZE * 0.52 + jx, screenY + TILE_SIZE * 0.5 + jy);
          ctx.lineTo(screenX + 10 + jx, screenY + TILE_SIZE - 10 + jy);
          ctx.moveTo(screenX + TILE_SIZE * 0.45 + jx, screenY + TILE_SIZE * 0.48 + jy);
          ctx.lineTo(screenX + TILE_SIZE - 8 + jx, screenY + TILE_SIZE - 9 + jy);
          ctx.stroke();
        }
        if (p > 0.68) {
          ctx.strokeStyle = player.isStruggling ? '#ef4444' : tile.ore?.color || '#00e5ff';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(screenX + TILE_SIZE * 0.5 + jx, screenY + 6 + jy);
          ctx.lineTo(screenX + TILE_SIZE * 0.5 + jx, screenY + TILE_SIZE - 6 + jy);
          ctx.moveTo(screenX + 7 + jx, screenY + TILE_SIZE * 0.5 + jy);
          ctx.lineTo(screenX + TILE_SIZE - 7 + jx, screenY + TILE_SIZE * 0.5 + jy);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Depth margin indicator every 10 meters (5 rows)
    if (y >= SURFACE_ROW && (y - SURFACE_ROW) % 5 === 0) {
      const depthMeters = (y - SURFACE_ROW) * 2;
      ctx.fillStyle = 'rgba(206, 194, 232, 0.42)';
      ctx.font = '600 9.5px "JetBrains Mono", Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`${depthMeters}m`, 5, screenY + 3);
    }
  }

  // Single batched additive ('lighter') glow pass for all visible gems, relics, gas & magma!
  if (pendingGlows.length > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const g of pendingGlows) {
      blitGlow(ctx, g.tone, g.cx, g.cy, g.radius, g.alpha);
    }
    ctx.restore();
  }
}
