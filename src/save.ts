import { PlayerExtendedState, PLAYER_WIDTH, PLAYER_HEIGHT } from './player';
import { Tile, TileType } from './types';
import {
  TILE_SIZE,
  GRID_WIDTH,
  GRID_HEIGHT,
  SURFACE_ROW,
  STATION_PAD_WIDTH,
  FUEL_PAD_WIDTH,
  SHOP_PAD_WIDTH,
  FUEL_PAD_START_COL,
  SHOP_PAD_START_COL,
  MUSEUM_PAD_START_COL,
  ORE_DEFINITIONS,
  RELIC_DEFINITIONS,
  getUpgradeLevelValue
} from './constants';
import { computeTileHardness, markWorldDirty } from './world';

export const LEGACY_GRID_WIDTH = 24;

export const VALID_TILE_TYPES: Set<number> = new Set([
  TileType.EMPTY,
  TileType.DIRT,
  TileType.ROCK,
  TileType.ORE,
  TileType.SHOP_PAD,
  TileType.FUEL_PAD,
  TileType.GAS_POCKET,
  TileType.MAGMA_ROCK,
  TileType.ANCIENT_CORE,
  TileType.CHEST,
  TileType.BEDROCK,
  TileType.MUSEUM_PAD
]);

export function isValidTileType(t: unknown): t is TileType {
  return typeof t === 'number' && VALID_TILE_TYPES.has(t);
}

function isValidSavedCell(cell: unknown): cell is SavedTile {
  if (!cell || typeof cell !== 'object') {
    return false;
  }
  const c = cell as Record<string, unknown>;
  if (!Number.isInteger(c.t) || !isValidTileType(c.t)) {
    return false;
  }
  if (c.r !== 0 && c.r !== 1) {
    return false;
  }
  if (c.o !== undefined) {
    if (typeof c.o !== 'string' || !Object.hasOwn(ORE_DEFINITIONS, c.o)) {
      return false;
    }
  }
  if (c.m !== undefined) {
    if (typeof c.m !== 'string' || !Object.hasOwn(RELIC_DEFINITIONS, c.m)) {
      return false;
    }
  }
  if (c.e !== undefined && c.e !== 1) {
    return false;
  }
  return true;
}

function isValidSavedGridWithWidth(grid: unknown, expectedWidth: number): grid is SavedTile[][] {
  if (!Array.isArray(grid) || grid.length !== GRID_HEIGHT) {
    return false;
  }

  for (let y = 0; y < GRID_HEIGHT; y++) {
    const row = grid[y];
    if (!Array.isArray(row) || row.length !== expectedWidth) {
      return false;
    }
    for (let x = 0; x < expectedWidth; x++) {
      if (!isValidSavedCell(row[x])) {
        return false;
      }
    }
  }

  return true;
}

export function isValidSavedGrid(grid: unknown): grid is SavedTile[][] {
  return isValidSavedGridWithWidth(grid, GRID_WIDTH);
}

export const SAVE_KEY = 'polyminer_save_v1';
export const SAVE_KEY_COOP = 'polyminer_save_coop_v1';
export const CURRENT_SAVE_VERSION = 1;

export type SaveSlot = 'solo' | 'coop';

export function getSaveKey(slot: SaveSlot = 'solo'): string {
  return slot === 'coop' ? SAVE_KEY_COOP : SAVE_KEY;
}

export interface SavedTile {
  t: number;      // TileType
  r: number;      // revealed (1 or 0)
  o?: string;     // oreId
  e?: number;     // hasElevator (1 or 0)
  m?: string;     // relicId
}

export interface SaveData {
  version: number;
  timestamp: number;
  playTime: number; // in seconds
  hasWon: boolean;
  legacyGridMigrated?: boolean;
  player: {
    x: number;
    y: number;
    fuel: number;
    maxFuel: number;
    hull: number;
    maxHull: number;
    cargo: string[]; // ore IDs
    maxCargo?: number;
    money: number;
    drillSpeed: number;
    thrusterPower: number;
    radarRadius: number;
    upgrades: PlayerExtendedState['upgrades'];
    inventory: PlayerExtendedState['inventory'];
    heat?: number;
    discoveredRelics?: string[];
    hasAncientCore?: boolean;
    museumRewardClaimed?: boolean;
  };
  grid: SavedTile[][];
}

/**
 * Serializes the world grid into a compact format.
 */
export function serializeWorld(world: Tile[][]): SavedTile[][] {
  return world.map(row =>
    row.map(tile => {
      const item: SavedTile = {
        t: tile.type,
        r: tile.revealed ? 1 : 0
      };
      if (tile.ore) {
        item.o = tile.ore.id.toUpperCase();
      }
      if (tile.hasElevator) {
        item.e = 1;
      }
      if (tile.relicId) {
        item.m = tile.relicId;
      }
      return item;
    })
  );
}

/**
 * Serializes and saves current game state to localStorage.
 */
export function saveGame(
  player: PlayerExtendedState,
  world: Tile[][],
  playTime: number,
  slot: SaveSlot = 'solo'
): boolean {
  try {
    const compactGrid = serializeWorld(world);

    const saveData: SaveData = {
      version: CURRENT_SAVE_VERSION,
      timestamp: Date.now(),
      playTime,
      hasWon: !!player.hasWon,
      player: {
        x: player.x,
        y: player.y,
        fuel: player.fuel,
        maxFuel: player.maxFuel,
        hull: player.hull,
        maxHull: player.maxHull,
        cargo: player.cargo.map(o => o.id.toUpperCase()),
        maxCargo: player.maxCargo,
        money: player.money,
        drillSpeed: player.drillSpeed,
        thrusterPower: player.thrusterPower,
        radarRadius: player.radarRadius,
        upgrades: { ...player.upgrades },
        inventory: { ...player.inventory },
        heat: Math.round(player.heat ?? 0),
        discoveredRelics: [...(player.discoveredRelics || [])],
        hasAncientCore: !!player.hasAncientCore,
        museumRewardClaimed: !!player.museumRewardClaimed
      },
      grid: compactGrid
    };

    localStorage.setItem(getSaveKey(slot), JSON.stringify(saveData));
    return true;
  } catch (err) {
    console.error(`[POLYMINER] Auto-save error (${slot}):`, err);
    return false;
  }
}

function normalizeUpgradeTier(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1;
  return Math.max(1, Math.min(5, Math.floor(raw)));
}

function normalizeNonNegInt(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.floor(raw));
}

/**
 * Migrates older or unversioned save files to the latest schema version.
 */
export function migrateSaveData(raw: unknown): SaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as any;

  if (!d.grid || !Array.isArray(d.grid) || !d.player || typeof d.player !== 'object') {
    return null;
  }

  let legacyGridMigrated = false;
  let migratedGrid: SavedTile[][] = d.grid;

  if (d.grid.length > 0) {
    if (isValidSavedGrid(d.grid)) {
      migratedGrid = d.grid;
    } else if (isValidSavedGridWithWidth(d.grid, LEGACY_GRID_WIDTH)) {
      // Valid legacy 24-column save: preserve all player progression on the newly generated wider world
      legacyGridMigrated = true;
      migratedGrid = [];
    } else {
      return null;
    }
  }

  const p = d.player;
  const rawUpgrades = p.upgrades && typeof p.upgrades === 'object' ? p.upgrades : {};
  const upgrades: PlayerExtendedState['upgrades'] = {
    drill: normalizeUpgradeTier(rawUpgrades.drill),
    fuelTank: normalizeUpgradeTier(rawUpgrades.fuelTank),
    cargo: normalizeUpgradeTier(rawUpgrades.cargo),
    engine: normalizeUpgradeTier(rawUpgrades.engine),
    radar: normalizeUpgradeTier(rawUpgrades.radar),
    hull: normalizeUpgradeTier(rawUpgrades.hull),
    radiator: normalizeUpgradeTier(rawUpgrades.radiator)
  };

  const rawInv = p.inventory && typeof p.inventory === 'object' ? p.inventory : {};
  const inventory: PlayerExtendedState['inventory'] = {
    fuelCanister: normalizeNonNegInt(rawInv.fuelCanister),
    repairKit: normalizeNonNegInt(rawInv.repairKit),
    teleporter: normalizeNonNegInt(rawInv.teleporter),
    dynamite: normalizeNonNegInt(rawInv.dynamite),
    elevatorRails: normalizeNonNegInt(rawInv.elevatorRails)
  };

  const maxFuel = (typeof p.maxFuel === 'number' && Number.isFinite(p.maxFuel) && p.maxFuel > 0)
    ? p.maxFuel
    : getUpgradeLevelValue('fuelTank', upgrades.fuelTank);
  const maxHull = (typeof p.maxHull === 'number' && Number.isFinite(p.maxHull) && p.maxHull > 0)
    ? p.maxHull
    : getUpgradeLevelValue('hull', upgrades.hull);
  const maxCargo = (typeof p.maxCargo === 'number' && Number.isFinite(p.maxCargo) && p.maxCargo > 0)
    ? p.maxCargo
    : getUpgradeLevelValue('cargo', upgrades.cargo);
  const drillSpeed = (typeof p.drillSpeed === 'number' && Number.isFinite(p.drillSpeed) && p.drillSpeed > 0)
    ? p.drillSpeed
    : getUpgradeLevelValue('drill', upgrades.drill);
  const thrusterPower = (typeof p.thrusterPower === 'number' && Number.isFinite(p.thrusterPower) && p.thrusterPower > 0)
    ? p.thrusterPower
    : getUpgradeLevelValue('engine', upgrades.engine);
  const radarRadius = (typeof p.radarRadius === 'number' && Number.isFinite(p.radarRadius) && p.radarRadius > 0)
    ? p.radarRadius
    : getUpgradeLevelValue('radar', upgrades.radar);

  const defaultSpawnX = Math.floor(GRID_WIDTH / 2) * TILE_SIZE + (TILE_SIZE - PLAYER_WIDTH) / 2;
  const defaultSpawnY = (SURFACE_ROW - 1) * TILE_SIZE + (TILE_SIZE - PLAYER_HEIGHT);

  const migratedPlayer: SaveData['player'] = {
    x: legacyGridMigrated ? defaultSpawnX : (typeof p.x === 'number' && Number.isFinite(p.x) ? p.x : 0),
    y: legacyGridMigrated ? defaultSpawnY : (typeof p.y === 'number' && Number.isFinite(p.y) ? p.y : 0),
    fuel: typeof p.fuel === 'number' && Number.isFinite(p.fuel) ? Math.max(0, Math.min(maxFuel, p.fuel)) : maxFuel,
    maxFuel,
    hull: typeof p.hull === 'number' && Number.isFinite(p.hull) ? Math.max(0, Math.min(maxHull, p.hull)) : maxHull,
    maxHull,
    cargo: Array.isArray(p.cargo)
      ? p.cargo.filter((c: unknown): c is string => typeof c === 'string' && Object.hasOwn(ORE_DEFINITIONS, c))
      : [],
    maxCargo,
    money: typeof p.money === 'number' && Number.isFinite(p.money)
      ? Math.max(-100_000, Math.min(1e9, Math.trunc(p.money)))
      : 0,
    drillSpeed,
    thrusterPower,
    radarRadius,
    upgrades,
    inventory,
    heat: typeof p.heat === 'number' && Number.isFinite(p.heat) ? Math.max(0, Math.min(100, Math.round(p.heat))) : 0,
    discoveredRelics: Array.isArray(p.discoveredRelics)
      ? p.discoveredRelics.filter((r: unknown): r is string => typeof r === 'string' && Object.hasOwn(RELIC_DEFINITIONS, r))
      : [],
    hasAncientCore: typeof p.hasAncientCore === 'boolean' ? p.hasAncientCore : !!d.hasWon,
    museumRewardClaimed: !!p.museumRewardClaimed
  };

  return {
    version: CURRENT_SAVE_VERSION,
    timestamp: typeof d.timestamp === 'number' && Number.isFinite(d.timestamp) ? d.timestamp : Date.now(),
    playTime: typeof d.playTime === 'number' && Number.isFinite(d.playTime) && d.playTime >= 0 ? d.playTime : 0,
    hasWon: !!d.hasWon,
    ...(legacyGridMigrated ? { legacyGridMigrated: true } : {}),
    player: migratedPlayer,
    grid: migratedGrid
  };
}

/**
 * Attempts to load saved game from localStorage.
 */
export function loadGame(slot: SaveSlot = 'solo'): SaveData | null {
  try {
    const raw = localStorage.getItem(getSaveKey(slot));
    if (!raw) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
    return migrateSaveData(parsed);
  } catch (err) {
    console.error(`[POLYMINER] Load save error (${slot}):`, err);
    return null;
  }
}

/**
 * Applies saved data onto the live player and world structures.
 */
export function applyLoadedGame(
  saveData: SaveData,
  player: PlayerExtendedState,
  world: Tile[][]
): void {
  // 1. Restore Player State
  player.x = saveData.player.x;
  player.y = saveData.player.y;
  player.lastValidX = player.x;
  player.lastValidY = player.y;
  player.money = saveData.player.money;
  player.upgrades = {
    drill: normalizeUpgradeTier(saveData.player.upgrades?.drill),
    fuelTank: normalizeUpgradeTier(saveData.player.upgrades?.fuelTank),
    cargo: normalizeUpgradeTier(saveData.player.upgrades?.cargo),
    engine: normalizeUpgradeTier(saveData.player.upgrades?.engine),
    radar: normalizeUpgradeTier(saveData.player.upgrades?.radar),
    hull: normalizeUpgradeTier(saveData.player.upgrades?.hull),
    radiator: normalizeUpgradeTier(saveData.player.upgrades?.radiator)
  };

  // Re-sync all derived upgrade capacities and stats from canonical UPGRADES table
  player.maxCargo = getUpgradeLevelValue('cargo', player.upgrades.cargo);
  player.maxFuel = getUpgradeLevelValue('fuelTank', player.upgrades.fuelTank);
  player.maxHull = getUpgradeLevelValue('hull', player.upgrades.hull);
  player.drillSpeed = getUpgradeLevelValue('drill', player.upgrades.drill);
  player.thrusterPower = getUpgradeLevelValue('engine', player.upgrades.engine);
  player.radarRadius = getUpgradeLevelValue('radar', player.upgrades.radar);

  player.fuel = Math.max(0, Math.min(player.maxFuel, saveData.player.fuel));
  player.hull = Math.max(0, Math.min(player.maxHull, saveData.player.hull));

  player.heat = Math.max(0, Math.min(100, saveData.player.heat ?? 0));
  player.maxHeat = 100;
  player.heatLockoutTimer = 0;
  player.isStruggling = false;
  player.inventory = {
    fuelCanister: normalizeNonNegInt(saveData.player.inventory?.fuelCanister),
    repairKit: normalizeNonNegInt(saveData.player.inventory?.repairKit),
    teleporter: normalizeNonNegInt(saveData.player.inventory?.teleporter),
    dynamite: normalizeNonNegInt(saveData.player.inventory?.dynamite),
    elevatorRails: normalizeNonNegInt(saveData.player.inventory?.elevatorRails)
  };
  player.hasWon = !!saveData.hasWon;
  player.hasAncientCore = typeof saveData.player.hasAncientCore === 'boolean'
    ? saveData.player.hasAncientCore
    : !!saveData.hasWon;
  player.discoveredRelics = Array.isArray(saveData.player.discoveredRelics)
    ? saveData.player.discoveredRelics.filter((r): r is string => typeof r === 'string' && Object.hasOwn(RELIC_DEFINITIONS, r))
    : [];
  player.museumRewardClaimed = !!saveData.player.museumRewardClaimed;

  // Restore Cargo
  player.cargo = [];
  if (Array.isArray(saveData.player.cargo)) {
    for (const oreId of saveData.player.cargo) {
      if (typeof oreId === 'string' && Object.hasOwn(ORE_DEFINITIONS, oreId)) {
        player.cargo.push(ORE_DEFINITIONS[oreId]);
      }
    }
  }

  // 2. Restore Grid State only if dimensions match live world
  if (
    Array.isArray(saveData.grid) &&
    saveData.grid.length === world.length &&
    saveData.grid.every((row, y) => Array.isArray(row) && row.length === world[y].length)
  ) {
    applySavedGrid(saveData.grid, world);
    normalizeSurfaceStationPads(world);
  }
}

/**
 * Re-aligns canonical surface station pads on loaded solo saves so older saves
 * match updated surface station pad positions cleanly.
 */
function normalizeSurfaceStationPads(world: Tile[][]): void {
  const surfaceRow = world[SURFACE_ROW];
  if (!surfaceRow) return;

  for (let x = 0; x < surfaceRow.length; x++) {
    const tile = surfaceRow[x];
    if (!tile) continue;
    if (x >= FUEL_PAD_START_COL && x < FUEL_PAD_START_COL + FUEL_PAD_WIDTH) {
      tile.type = TileType.FUEL_PAD;
      tile.revealed = true;
      delete tile.ore;
      tile.hardness = Infinity;
    } else if (x >= SHOP_PAD_START_COL && x < SHOP_PAD_START_COL + SHOP_PAD_WIDTH) {
      tile.type = TileType.SHOP_PAD;
      tile.revealed = true;
      delete tile.ore;
      tile.hardness = Infinity;
    } else if (x >= MUSEUM_PAD_START_COL && x < MUSEUM_PAD_START_COL + STATION_PAD_WIDTH) {
      tile.type = TileType.MUSEUM_PAD;
      tile.revealed = true;
      delete tile.ore;
      tile.hardness = Infinity;
    } else if (
      tile.type === TileType.FUEL_PAD ||
      tile.type === TileType.SHOP_PAD ||
      tile.type === TileType.MUSEUM_PAD
    ) {
      tile.type = TileType.DIRT;
      tile.revealed = true;
      tile.hardness = computeTileHardness(TileType.DIRT, SURFACE_ROW);
    }
  }
  markWorldDirty();
}

/**
 * Applies a compact saved grid onto the live world grid.
 */
export function applySavedGrid(savedGrid: SavedTile[][], world: Tile[][]): void {
  if (!Array.isArray(savedGrid) || !Array.isArray(world)) return;

  for (let y = 0; y < savedGrid.length && y < world.length; y++) {
    const savedRow = savedGrid[y];
    const worldRow = world[y];
    if (!Array.isArray(savedRow) || !Array.isArray(worldRow)) continue;

    for (let x = 0; x < savedRow.length && x < worldRow.length; x++) {
      const savedTile = savedRow[x];
      const targetTile = worldRow[x];
      if (!savedTile || typeof savedTile !== 'object' || !targetTile) continue;

      if (Number.isInteger(savedTile.t) && isValidTileType(savedTile.t)) {
        targetTile.type = savedTile.t;
      }
      targetTile.revealed = savedTile.r === 1;
      targetTile.hasElevator = savedTile.e === 1;
      targetTile.relicId =
        typeof savedTile.m === 'string' && Object.hasOwn(RELIC_DEFINITIONS, savedTile.m)
          ? savedTile.m
          : undefined;

      if (savedTile.o && typeof savedTile.o === 'string' && Object.hasOwn(ORE_DEFINITIONS, savedTile.o)) {
        targetTile.ore = ORE_DEFINITIONS[savedTile.o];
      } else {
        delete targetTile.ore;
      }

      targetTile.hardness = computeTileHardness(targetTile.type, y, targetTile.ore);
    }
  }
  markWorldDirty();
}

/**
 * Removes saved game from localStorage.
 */
export function resetSave(slot: SaveSlot = 'solo'): void {
  localStorage.removeItem(getSaveKey(slot));
}
