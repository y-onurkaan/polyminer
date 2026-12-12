import './style.css';
import {
  GRID_WIDTH,
  GRID_HEIGHT,
  TILE_SIZE,
  SURFACE_ROW,
  RELIC_DEFINITIONS,
  ROCK_HARDNESS,
  FUEL_COST_PER_LITRE,
  MUSEUM_CURATOR_REWARD,
  MAGMA_NO_RAIL_START_ROW,
  getBiomeForDepth
} from './constants';
import { generateWorld, revealAdjacentTiles, markWorldDirty } from './world';
import { renderWorld, renderPlayer, renderRemotePlayers, renderMiniRadar, renderScreenOverlays } from './renderer';
import { getSurfaceMinCameraY } from './render/surface';
import {
  createPlayer,
  updatePlayer,
  towPlayerToSurface,
  useConsumableItem,
  startElevatorAutoGlide,
  PLAYER_WIDTH,
  PLAYER_HEIGHT
} from './player';
import { UIManager } from './ui';
import { updateEffects, renderEffects, addFloatingText, getScreenShakeOffset, showBiomeBanner, clearEffects } from './effects';
import { saveGame, loadGame, applyLoadedGame, resetSave, serializeWorld, applySavedGrid } from './save';
import { updateBoulders, renderBoulders, resetBoulders } from './boulders';
import { NetworkManager, MIN_SHARED_MONEY, MAX_SHARED_MONEY, MAX_DEBT_ALLOWED } from './network';
import { RemotePlayerState, TileType } from './types';
import { sounds } from './audio';
import { emitGameEvent, onGameEvent } from './events';

// Canvas & Full-Bleed Viewport Setup
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;

const WORLD_PIXEL_WIDTH = GRID_WIDTH * TILE_SIZE;
const WORLD_PIXEL_HEIGHT = GRID_HEIGHT * TILE_SIZE;

let viewportWidth = Math.max(320, Math.floor(window.innerWidth));
let viewportHeight = 600;
let deviceDpr = 1;
let worldScale = 1;

// Camera State (world-space top-left)
let cameraX = 0;
let cameraY = 0;

function getVisibleWorldWidth(): number {
  return viewportWidth / worldScale;
}

function getVisibleWorldHeight(): number {
  return viewportHeight / worldScale;
}

function getMaxCameraX(): number {
  return Math.max(0, WORLD_PIXEL_WIDTH - getVisibleWorldWidth());
}

function getMaxCameraY(): number {
  return Math.max(0, WORLD_PIXEL_HEIGHT - getVisibleWorldHeight());
}

function clampCameraX(x: number): number {
  return Math.max(0, Math.min(getMaxCameraX(), x));
}

function getMinCameraY(): number {
  return getSurfaceMinCameraY(getVisibleWorldHeight());
}

function clampCameraY(y: number): number {
  return Math.max(getMinCameraY(), Math.min(getMaxCameraY(), y));
}

function resizeCanvas(): void {
  // Full-bleed viewport: HUD floats over the starry sky without slicing the canvas
  viewportWidth = Math.max(320, Math.floor(window.innerWidth));
  viewportHeight = Math.max(240, Math.floor(window.innerHeight));
  deviceDpr = Math.min(2, window.devicePixelRatio || 1);

  canvas.style.width = `${viewportWidth}px`;
  canvas.style.height = `${viewportHeight}px`;
  canvas.width = Math.round(viewportWidth * deviceDpr);
  canvas.height = Math.round(viewportHeight * deviceDpr);

  worldScale = Math.max(1, viewportWidth / WORLD_PIXEL_WIDTH);
  cameraX = clampCameraX(cameraX);
  cameraY = clampCameraY(cameraY);
}

resizeCanvas();

// World & Player State
const world = generateWorld();
const player = createPlayer();

function snapCameraToPlayer(): void {
  cameraX = clampCameraX(player.x + PLAYER_WIDTH / 2 - getVisibleWorldWidth() / 2);
  cameraY = clampCameraY(player.y + PLAYER_HEIGHT / 2 - getVisibleWorldHeight() / 2);
}

// Remote Players State (Online Co-op)
const remotePlayers: Map<string, RemotePlayerState> = new Map();

// Playtime & Autosave
let playTime = 0;
let autoSaveTimer = 0;
let loadedSavedGame = false;
let migratedLegacyGrid = false;

// Attempt auto-load on start with safety fallback
try {
  const savedGame = loadGame();
  if (savedGame) {
    applyLoadedGame(savedGame, player, world);
    playTime = savedGame.playTime || 0;
    loadedSavedGame = true;
    migratedLegacyGrid = !!savedGame.legacyGridMigrated;
  }
} catch (err) {
  console.error('[POLYMINER] Auto-load error, resetting corrupt save:', err);
  resetSave();
}

snapCameraToPlayer();

// UI Manager
const uiManager = new UIManager();
if (migratedLegacyGrid) {
  saveGame(player, world, playTime, 'solo');
  uiManager.showToast('🗺️ Eski 24 sütunluk kayıt 28 sütunlu yeni haritaya aktarıldı (ilerlemen korundu)!', '#10b981', 4200);
} else if (loadedSavedGame) {
  uiManager.showToast('💾 Kayıt Yüklendi!', '#38bdf8', 2200);
}

const BIOME_ACCENT_COLORS: Record<string, string> = {
  crust: '#d97706',
  quartz: '#a855f7',
  basalt: '#a3e635',
  magma: '#f97316'
};

let lastSubterraneanBiomeId = getBiomeForDepth(
  Math.max(SURFACE_ROW + 1, Math.floor((player.y + PLAYER_HEIGHT / 2) / TILE_SIZE))
).id;

let wasGuestSession = false;
let isReloading = false;
let devPauseAutosave = false;

// Network Manager (P2P WebRTC)
const network = new NetworkManager({
  getGridSyncData: () => serializeWorld(world),
  getSharedMoney: () => player.money,
  getDiscoveredRelics: () => player.discoveredRelics || [],
  getMuseumRewardClaimed: () => !!player.museumRewardClaimed,
  canAcceptVictory: () =>
    world
      .slice(Math.max(0, GRID_HEIGHT - 12))
      .every(row => row.every(tile => tile.type !== TileType.ANCIENT_CORE)),
  onWelcomeSync: (data) => {
    wasGuestSession = true;
    if (data.grid && Array.isArray(data.grid) && data.grid.length === GRID_HEIGHT) {
      applySavedGrid(data.grid, world);
    }
    lastSubterraneanBiomeId = getBiomeForDepth(
      Math.max(SURFACE_ROW + 1, Math.floor((player.y + PLAYER_HEIGHT / 2) / TILE_SIZE))
    ).id;
    if (typeof data.sharedMoney === 'number' && Number.isFinite(data.sharedMoney) && data.sharedMoney >= MIN_SHARED_MONEY) {
      player.money = Math.trunc(data.sharedMoney);
    }
    if (Array.isArray(data.discoveredRelics)) {
      player.discoveredRelics = data.discoveredRelics.filter(
        id => typeof id === 'string' && Object.hasOwn(RELIC_DEFINITIONS, id)
      );
    }
    player.museumRewardClaimed = !!data.museumRewardClaimed;
    uiManager.showToast('🗺️ Host Haritası & Ortak Kasa Eşitlendi!', '#10b981');
  },
  onRemotePlayerUpdate: (rp) => {
    const existing = remotePlayers.get(rp.id);
    remotePlayers.set(rp.id, {
      ...rp,
      renderX: existing?.renderX ?? rp.x,
      renderY: existing?.renderY ?? rp.y,
    });
  },
  onRemotePlayerLeave: (id) => {
    const left = remotePlayers.get(id);
    remotePlayers.delete(id);
    if (left) {
      uiManager.showToast(`👋 ${left.name} odadan ayrıldı.`, '#94a3b8');
    }
  },
  onTileUpdate: (data) => {
    if (Number.isInteger(data.gy) && Number.isInteger(data.gx) &&
        data.gy >= 0 && data.gy < world.length && data.gx >= 0 && data.gx < GRID_WIDTH) {
      const tile = world[data.gy][data.gx];
      if (tile) {
        if (
          tile.type === TileType.BEDROCK ||
          tile.type === TileType.FUEL_PAD ||
          tile.type === TileType.SHOP_PAD ||
          tile.type === TileType.MUSEUM_PAD
        ) {
          return;
        }
        if (data.hasElevator) {
          if (data.gy >= MAGMA_NO_RAIL_START_ROW) {
            return;
          }
          tile.hasElevator = true;
          tile.type = TileType.EMPTY;
          tile.revealed = true;
          delete tile.ore;
          tile.hardness = 0;
          revealAdjacentTiles(world, data.gx, data.gy);
          markWorldDirty();
        } else if (data.tileType === TileType.EMPTY) {
          tile.type = TileType.EMPTY;
          delete tile.ore;
          tile.hardness = 0;
          tile.revealed = true;
          revealAdjacentTiles(world, data.gx, data.gy);
          markWorldDirty();
        } else if (data.tileType === TileType.ROCK) {
          tile.type = TileType.ROCK;
          delete tile.ore;
          tile.hardness = ROCK_HARDNESS;
          tile.revealed = true;
          markWorldDirty();
        }
      }
    }
  },
  onSharedWalletUpdate: (data) => {
    if (
      typeof data.money === 'number' &&
      Number.isFinite(data.money) &&
      data.money >= MIN_SHARED_MONEY &&
      data.money <= MAX_SHARED_MONEY
    ) {
      player.money = Math.trunc(data.money);
    }
    let rolledBack = false;
    if (data.rejected && data.txId) {
      rolledBack = uiManager.rollbackPendingPurchase(data.txId);
    } else if (data.txId) {
      uiManager.confirmPendingPurchase(data.txId);
    }
    const centerRow = Math.floor((player.y + PLAYER_HEIGHT / 2) / TILE_SIZE);
    const depthMeters = Math.max(0, (centerRow - SURFACE_ROW) * 2);
    uiManager.updateHUD(player, depthMeters, false);
    uiManager.refreshShopIfOpen();

    const change = Number(data.changeAmount) || 0;
    if (change === 0 && !rolledBack) {
      uiManager.showToast(`Bakiye eşitlendi (${data.reason})`, '#ffbe3b');
    } else if (change !== 0 && data.actorName !== network.localName) {
      const isGain = change > 0;
      const msg = isGain
        ? `[${data.actorName}] +$${change.toLocaleString()} kazandı (${data.reason})`
        : `[${data.actorName}] ${data.reason} aldı (-$${Math.abs(change).toLocaleString()})`;
      uiManager.showToast(msg, isGain ? '#34f5c5' : '#ffbe3b');
    }
  },
  onSharedRelicUpdate: (data) => {
    if (!player.discoveredRelics) player.discoveredRelics = [];
    if (
      typeof data.relicId === 'string' &&
      Object.hasOwn(RELIC_DEFINITIONS, data.relicId) &&
      !player.discoveredRelics.includes(data.relicId)
    ) {
      player.discoveredRelics.push(data.relicId);
      if (data.actorName !== network.localName) {
        uiManager.showToast(`[${data.actorName}] yeni bir kadim kalıntı keşfetti`, '#ffbe3b');
        sounds.playRelicFound();
      }
    }
  },
  onMuseumRewardClaimed: (data) => {
    player.museumRewardClaimed = true;
    if (data.grantLocally) {
      player.money += MUSEUM_CURATOR_REWARD;
      network.sendWalletDelta(MUSEUM_CURATOR_REWARD, 'Müze Küratör Ödülü');
      sounds.playVictoryFanfare();
      addFloatingText(
        player.x + PLAYER_WIDTH / 2,
        player.y - 14,
        `+$${MUSEUM_CURATOR_REWARD.toLocaleString()} MÜZE ÖDÜLÜ`,
        '#ffbe3b'
      );
    } else {
      sounds.playRelicFound();
    }
    uiManager.showToast(
      `[${data.actorName}] Müze Küratör Ödülünü aldı (+$${MUSEUM_CURATOR_REWARD.toLocaleString()})`,
      '#ffbe3b'
    );
    uiManager.refreshShopIfOpen();
    safeSaveGame();
  },
  onVictory: (data) => {
    sounds.playVictoryFanfare();
    uiManager.showVictory(playTime, player, data.winnerName);
  },
  onStatusChange: (statusText, isConnected, peerCount) => {
    uiManager.updateCoopHUD(statusText, isConnected, peerCount);
    // If was in a guest session and connection dropped (host closed room or network dropped),
    // prevent any autosave and cleanly reload so guest returns safely to their pristine solo save!
    if (wasGuestSession && !isConnected && !isReloading) {
      isReloading = true;
      uiManager.showToast('Bağlantı kesildi · Kendi madenine dönülüyor...', '#ffbe3b');
      setTimeout(() => {
        window.location.reload();
      }, 800);
    }
  },
  onRosterUpdate: (roster) => {
    uiManager.updateCoopRoster(roster);
  }
});

/**
 * Safe save wrapper:
 * Solo/Host session: saves to primary 'solo' slot ('polyminer_save_v1').
 * Guest co-op session: skips local overwrite (Host owns the shared world) so solo save remains 100% pristine!
 */
function safeSaveGame(): boolean {
  if (devPauseAutosave || wasGuestSession || (network.isConnected && !network.getIsHost())) {
    return false;
  }
  return saveGame(player, world, playTime, 'solo');
}

// Pre-save solo game before connecting to any remote host
onGameEvent('polyminer:pre-join', () => {
  saveGame(player, world, playTime);
});

onGameEvent('polyminer:host-started', () => {
  wasGuestSession = false;
});

uiManager.setPlayerRef(player, () => {
  // Callback when purchase/sell happens: save safely!
  safeSaveGame();
});

uiManager.setConsumableClickHandler((itemKey) => {
  if (!uiManager.isAnyModalOpen()) {
    useConsumableItem(player, itemKey, world);
  }
});

// Initialize Co-op Lobby in UI
uiManager.initCoop(network);

// Listen to Custom Game Events & Broadcast Over Network
onGameEvent('polyminer:tile-changed', (d) => {
  network.broadcastTileUpdate(d.gx, d.gy, d.tileType, d.hasElevator);
});

onGameEvent('polyminer:wallet-changed', (d) => {
  if (typeof d.changeAmount === 'number') {
    network.sendWalletDelta(d.changeAmount, d.reason || 'Ortak İşlem', !!d.allowDebt, d.txId);
  }
});

onGameEvent('polyminer:relic-discovered', (d) => {
  if (d.relicId) {
    if (d.relicId !== 'ancient_core') {
      network.broadcastRelicDiscovered(d.relicId);
    }
    uiManager.showRelicDiscovery(d.relicId, player);
    uiManager.refreshMuseumIfOpen();
    safeSaveGame();
  }
});

let saturnWarpActive = false;
let saturnWarpElapsed = 0;
const SATURN_WARP_DURATION = 3.2;

onGameEvent('polyminer:saturn-warp', () => {
  if (saturnWarpActive) return;
  saturnWarpActive = true;
  saturnWarpElapsed = 0;
  clearMovementKeys();
  sounds.playVictoryFanfare();
  uiManager.showToast('MÜZE KÜPÜ ATEŞLENDİ · SATÜRN PORTALI AÇILIYOR!', '#2cf2ff');
});

onGameEvent('polyminer:museum-claim', () => {
  const status = network.requestMuseumRewardClaim();
  if (status === 'already_claimed') {
    player.museumRewardClaimed = true;
    uiManager.refreshShopIfOpen();
    return;
  }
  if (status === 'requested') {
    uiManager.showToast('Müze ödülü Host onayına gönderildi...', '#6ef6ff');
    return;
  }

  player.museumRewardClaimed = true;
  player.money += MUSEUM_CURATOR_REWARD;
  sounds.playVictoryFanfare();
  addFloatingText(
    player.x + PLAYER_WIDTH / 2,
    player.y - 14,
    `+$${MUSEUM_CURATOR_REWARD.toLocaleString()} MÜZE ÖDÜLÜ`,
    '#ffbe3b'
  );
  if (status === 'granted') {
    network.sendWalletDelta(MUSEUM_CURATOR_REWARD, 'Müze Küratör Ödülü');
  }
  safeSaveGame();
  uiManager.refreshShopIfOpen();
});

// Victory Event Listener (When 550m Ancient Core is mined/blasted)
onGameEvent('polyminer:victory', (d) => {
  const winner = d.winnerName || player.name || network.localName || 'Madenci';
  if (network.isConnected) {
    network.broadcastVictory(winner);
    uiManager.showVictory(playTime, player, winner);
  } else {
    uiManager.showVictory(playTime, player);
  }
  safeSaveGame();
});

// Reset / New Game Button
const btnResetGame = document.getElementById('btn-reset-game');
if (btnResetGame) {
  btnResetGame.addEventListener('click', () => {
    if (confirm('Tüm ilerlemeniz, paranız ve harita silinecek, yeni bir oyun başlatılacak. Onaylıyor musunuz?')) {
      resetSave();
      location.reload();
    }
  });
}

// Camera State already initialized above

// Keyboard Tracking
const keysDown: Record<string, boolean> = {};

function clearMovementKeys(): void {
  const movementKeys = [
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'KeyW', 'KeyA', 'KeyS', 'KeyD',
    'w', 'a', 's', 'd', 'W', 'A', 'S', 'D'
  ];
  for (const k of movementKeys) {
    keysDown[k] = false;
  }
}

// Double-tap tracking for elevator auto-glide
let lastUpTapTime = 0;
let lastDownTapTime = 0;
const DOUBLE_TAP_WINDOW_MS = 380;

window.addEventListener('keydown', (e: KeyboardEvent) => {
  if ((e.target as HTMLElement)?.tagName === 'INPUT') {
    return;
  }

  // Ignore OS key-repeat while shop or museum is open so holding the entry key doesn't immediately close it
  if ((uiManager.isShopOpen() || uiManager.isMuseumOpen()) && e.repeat) {
    return;
  }

  keysDown[e.code] = true;
  keysDown[e.key] = true;
  keysDown[e.key.toLowerCase()] = true;

  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }

  // Quick consumable triggers and elevator double-tap when not in modal
  if (!uiManager.isAnyModalOpen() && !e.repeat) {
    const now = performance.now();
    const isUpKey = e.code === 'KeyW' || e.code === 'ArrowUp' || e.key === 'w' || e.key === 'W';
    const isDownKey = e.code === 'KeyS' || e.code === 'ArrowDown' || e.key === 's' || e.key === 'S';

    if (isUpKey) {
      if (now - lastUpTapTime <= DOUBLE_TAP_WINDOW_MS) {
        startElevatorAutoGlide(player, world, 'up');
        lastUpTapTime = 0;
      } else {
        lastUpTapTime = now;
      }
    } else if (isDownKey) {
      if (now - lastDownTapTime <= DOUBLE_TAP_WINDOW_MS) {
        startElevatorAutoGlide(player, world, 'down');
        lastDownTapTime = 0;
      } else {
        lastDownTapTime = now;
      }
    }

    if (playerOnMuseumPad && (e.code === 'KeyE' || e.key.toLowerCase() === 'e' || e.code === 'Enter')) {
      e.preventDefault();
      uiManager.showMuseum();
      return;
    }

    if (e.code === 'KeyR' || e.key.toLowerCase() === 'r') {
      useConsumableItem(player, 'fuelCanister', world);
    } else if (e.code === 'KeyT' || e.key.toLowerCase() === 't') {
      useConsumableItem(player, 'repairKit', world);
    } else if (e.code === 'KeyQ' || e.key.toLowerCase() === 'q') {
      useConsumableItem(player, 'teleporter', world);
    } else if (e.code === 'KeyX' || e.key.toLowerCase() === 'x') {
      useConsumableItem(player, 'dynamite', world);
    }
  }
});

window.addEventListener('keyup', (e: KeyboardEvent) => {
  if ((e.target as HTMLElement)?.tagName === 'INPUT') {
    return;
  }
  keysDown[e.code] = false;
  keysDown[e.key] = false;
  keysDown[e.key.toLowerCase()] = false;
});

window.addEventListener('blur', () => {
  for (const k of Object.keys(keysDown)) {
    keysDown[k] = false;
  }
});

window.addEventListener('resize', resizeCanvas);

// Mobile Virtual Gamepad Bindings
function setupMobileControls() {
  const dpadUp = document.getElementById('btn-touch-up');
  const dpadDown = document.getElementById('btn-touch-down');
  const dpadLeft = document.getElementById('btn-touch-left');
  const dpadRight = document.getElementById('btn-touch-right');

  const btnRail = document.getElementById('btn-touch-rail');
  const btnFuel = document.getElementById('btn-touch-fuel');
  const btnRepair = document.getElementById('btn-touch-repair');
  const btnDyn = document.getElementById('btn-touch-dyn');
  const btnTp = document.getElementById('btn-touch-tp');

  const bindDpadButton = (btn: HTMLElement | null, primaryKey: string, isUp = false, isDown = false) => {
    if (!btn) return;

    const onStart = (e: Event) => {
      e.preventDefault();
      btn.classList.add('active');
      keysDown[primaryKey] = true;
      keysDown[primaryKey.toLowerCase()] = true;
      if (primaryKey === 'ArrowUp') { keysDown['KeyW'] = true; keysDown['w'] = true; keysDown['W'] = true; }
      if (primaryKey === 'ArrowDown') { keysDown['KeyS'] = true; keysDown['s'] = true; keysDown['S'] = true; }
      if (primaryKey === 'ArrowLeft') { keysDown['KeyA'] = true; keysDown['a'] = true; keysDown['A'] = true; }
      if (primaryKey === 'ArrowRight') { keysDown['KeyD'] = true; keysDown['d'] = true; keysDown['D'] = true; }

      // Double-tap for elevator auto-glide
      if (!uiManager.isAnyModalOpen()) {
        const now = performance.now();
        if (isUp) {
          if (now - lastUpTapTime <= DOUBLE_TAP_WINDOW_MS) {
            startElevatorAutoGlide(player, world, 'up');
            lastUpTapTime = 0;
          } else {
            lastUpTapTime = now;
          }
        } else if (isDown) {
          if (now - lastDownTapTime <= DOUBLE_TAP_WINDOW_MS) {
            startElevatorAutoGlide(player, world, 'down');
            lastDownTapTime = 0;
          } else {
            lastDownTapTime = now;
          }
        }
      }
    };

    const onEnd = (e: Event) => {
      e.preventDefault();
      btn.classList.remove('active');
      keysDown[primaryKey] = false;
      keysDown[primaryKey.toLowerCase()] = false;
      if (primaryKey === 'ArrowUp') { keysDown['KeyW'] = false; keysDown['w'] = false; keysDown['W'] = false; }
      if (primaryKey === 'ArrowDown') { keysDown['KeyS'] = false; keysDown['s'] = false; keysDown['S'] = false; }
      if (primaryKey === 'ArrowLeft') { keysDown['KeyA'] = false; keysDown['a'] = false; keysDown['A'] = false; }
      if (primaryKey === 'ArrowRight') { keysDown['KeyD'] = false; keysDown['d'] = false; keysDown['D'] = false; }
    };

    btn.addEventListener('pointerdown', onStart);
    btn.addEventListener('pointerup', onEnd);
    btn.addEventListener('pointercancel', onEnd);
    btn.addEventListener('pointerleave', onEnd);
  };

  bindDpadButton(dpadUp, 'ArrowUp', true, false);
  bindDpadButton(dpadDown, 'ArrowDown', false, true);
  bindDpadButton(dpadLeft, 'ArrowLeft');
  bindDpadButton(dpadRight, 'ArrowRight');

  // Elevator Rails [C]: Tap or Hold to deploy
  if (btnRail) {
    const startRail = (e: Event) => {
      e.preventDefault();
      btnRail.classList.add('active');
      keysDown['KeyC'] = true;
      keysDown['c'] = true;
      keysDown['C'] = true;
      if (!uiManager.isAnyModalOpen()) {
        useConsumableItem(player, 'elevatorRails', world);
      }
    };
    const stopRail = (e: Event) => {
      e.preventDefault();
      btnRail.classList.remove('active');
      keysDown['KeyC'] = false;
      keysDown['c'] = false;
      keysDown['C'] = false;
    };
    btnRail.addEventListener('pointerdown', startRail);
    btnRail.addEventListener('pointerup', stopRail);
    btnRail.addEventListener('pointercancel', stopRail);
    btnRail.addEventListener('pointerleave', stopRail);
  }

  // Instant Consumable Triggers
  const bindConsumable = (btn: HTMLElement | null, itemKey: 'fuelCanister' | 'repairKit' | 'dynamite' | 'teleporter') => {
    if (!btn) return;
    btn.addEventListener('pointerdown', (e: Event) => {
      e.preventDefault();
      btn.classList.add('active');
      if (!uiManager.isAnyModalOpen()) {
        useConsumableItem(player, itemKey, world);
      }
    });
    btn.addEventListener('pointerup', (e: Event) => {
      e.preventDefault();
      btn.classList.remove('active');
    });
    btn.addEventListener('pointercancel', () => btn.classList.remove('active'));
    btn.addEventListener('pointerleave', () => btn.classList.remove('active'));
  };

  bindConsumable(btnFuel, 'fuelCanister');
  bindConsumable(btnRepair, 'repairKit');
  bindConsumable(btnDyn, 'dynamite');
  bindConsumable(btnTp, 'teleporter');
}

setupMobileControls();

// Smooth Frame-Rate Independent Camera Follow (X + Y)
function updateCamera(deltaTime: number) {
  const targetX = clampCameraX(player.x + PLAYER_WIDTH / 2 - getVisibleWorldWidth() / 2);
  const targetY = clampCameraY(player.y + PLAYER_HEIGHT / 2 - getVisibleWorldHeight() / 2);

  const alpha = 1 - Math.exp(-7.5 * deltaTime);
  cameraX = clampCameraX(cameraX + (targetX - cameraX) * alpha);
  cameraY = clampCameraY(cameraY + (targetY - cameraY) * alpha);
}

// Station & Fuel Logic
let refuelAccumulator = 0;
let repairAccumulator = 0;
let pendingStationSpend = 0;
let lastDebtWarnTime = 0;
let playerOnMuseumPad = false;

function handleStations(dt: number): { isRefueling: boolean; isOnMuseumPad: boolean } {
  let isRefueling = false;

  const centerGx = Math.floor((player.x + PLAYER_WIDTH / 2) / TILE_SIZE);
  const bottomGy = Math.floor((player.y + PLAYER_HEIGHT + 2) / TILE_SIZE);
  const standingTile = bottomGy === SURFACE_ROW ? world[SURFACE_ROW]?.[centerGx] : null;

  // 1. FUEL PAD: Refuels and repairs hull up to MAX_DEBT_ALLOWED
  if (standingTile?.type === TileType.FUEL_PAD && player.isGrounded) {
    const needsService = player.fuel < player.maxFuel || player.hull < player.maxHull;
    if (player.money <= MAX_DEBT_ALLOWED) {
      if (needsService) {
        const nowMs = performance.now();
        if (nowMs - lastDebtWarnTime >= 2500) {
          lastDebtWarnTime = nowMs;
          addFloatingText(
            player.x + PLAYER_WIDTH / 2,
            player.y - 24,
            `⛔ Kredi limiti ($${MAX_DEBT_ALLOWED}) doldu!`,
            '#ef4444'
          );
        }
      }
    } else {
      // A. Fuel replenishment ($1.00 per Litre)
      if (player.fuel < player.maxFuel) {
        isRefueling = true;
        const fuelNeeded = player.maxFuel - player.fuel;
        const refuelRate = 45; // Litres per second
        const fuelStep = Math.min(fuelNeeded, refuelRate * dt);
        const costPerLitre = FUEL_COST_PER_LITRE;

        refuelAccumulator += fuelStep * costPerLitre;
        if (refuelAccumulator >= 1) {
          const moneyToDeduct = Math.floor(refuelAccumulator);
          const prevMoney = player.money;
          player.money -= moneyToDeduct;
          pendingStationSpend += moneyToDeduct;
          refuelAccumulator -= moneyToDeduct;

          if (prevMoney >= 0 && player.money < 0) {
            addFloatingText(player.x + PLAYER_WIDTH / 2, player.y - 24, '💳 KREDİ KULLANILDI (BORÇLANDIN)', '#fb923c');
          }
        }
        player.fuel = Math.min(player.maxFuel, player.fuel + fuelStep);
      }

      // B. Hull repair ($1.20 per HP)
      if (player.hull < player.maxHull && player.money > MAX_DEBT_ALLOWED) {
        isRefueling = true;
        const costPerHp = 1.20;
        const repairRate = 35; // HP per second
        const hpStep = Math.min(player.maxHull - player.hull, repairRate * dt);

        repairAccumulator += hpStep * costPerHp;
        if (repairAccumulator >= 1) {
          const moneyToDeduct = Math.floor(repairAccumulator);
          const prevMoney = player.money;
          player.money -= moneyToDeduct;
          pendingStationSpend += moneyToDeduct;
          repairAccumulator -= moneyToDeduct;

          if (prevMoney >= 0 && player.money < 0) {
            addFloatingText(player.x + PLAYER_WIDTH / 2, player.y - 24, '💳 KREDİ KULLANILDI (BORÇLANDIN)', '#fb923c');
          }
        }
        player.hull = Math.min(player.maxHull, player.hull + hpStep);
      }
    }

    // C. Hararet instant reset
    player.heat = 0;
    player.heatLockoutTimer = 0;
  }

  // Batch-sync station expenses to Co-op shared wallet
  if (pendingStationSpend >= 10 || (!isRefueling && pendingStationSpend > 0)) {
    emitGameEvent('polyminer:wallet-changed', {
      changeAmount: -pendingStationSpend,
      reason: 'İstasyon İkmali',
      allowDebt: true
    });
    pendingStationSpend = 0;
  }

  // 2. SHOP PAD
  const isOverShopPad = standingTile?.type === TileType.SHOP_PAD;
  const isOnShopPad = isOverShopPad && player.isGrounded;
  if (isOnShopPad) {
    if (uiManager.canAutoOpenShop()) {
      clearMovementKeys();
      uiManager.showShop();
    }
  } else if (!isOverShopPad) {
    // Only reset dismiss flag when horizontally leaving the shop pad (not on brief vertical liftoff)
    const wasOpen = uiManager.isShopOpen();
    uiManager.onLeaveShopPad();
    if (wasOpen) {
      uiManager.hideShop();
      safeSaveGame();
    }
  }

  // 2.5. MUSEUM PAD (Physical Archaeology Museum Station — exact same open/close feel as Workshop)
  const prevOnMuseumPad = playerOnMuseumPad;
  const isOverMuseumPad = standingTile?.type === TileType.MUSEUM_PAD;
  const isOnMuseumPad = isOverMuseumPad && player.isGrounded;
  playerOnMuseumPad = isOnMuseumPad;
  if (isOnMuseumPad && !saturnWarpActive) {
    if (uiManager.canAutoOpenMuseum()) {
      clearMovementKeys();
      uiManager.showMuseum();
    }
  } else if (!isOverMuseumPad) {
    uiManager.onLeaveMuseumPad();
    if (prevOnMuseumPad && uiManager.isMuseumOpen()) {
      uiManager.hideMuseum();
      safeSaveGame();
    }
  }

  // 3. HULL DESTROYED (ANYWHERE) OR OUT OF FUEL UNDERGROUND CHECK
  const isUnderground = player.y > (SURFACE_ROW + 0.5) * TILE_SIZE;
  if (player.hull <= 0 && !uiManager.isTowOpen()) {
    towPlayerToSurface(player, 'hull');
    uiManager.showTowModal('hull');
  } else if (player.fuel <= 0 && isUnderground && !uiManager.isTowOpen()) {
    towPlayerToSurface(player, 'fuel');
    uiManager.showTowModal('fuel');
  }

  return { isRefueling, isOnMuseumPad };
}

// Main Game Loop
let lastTime = performance.now();
let lastLoopErrorLog = 0;

function gameLoop(now: number) {
  try {
    const deltaTime = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    // Seamless escape: If shop or museum is open and player presses flight/drive keys, close modal and resume flight
    if (uiManager.isShopOpen() || uiManager.isMuseumOpen()) {
      const wantsToMove = !!(
        keysDown['ArrowUp'] || keysDown['KeyW'] || keysDown['w'] || keysDown['W'] ||
        keysDown['ArrowLeft'] || keysDown['KeyA'] || keysDown['a'] || keysDown['A'] ||
        keysDown['ArrowRight'] || keysDown['KeyD'] || keysDown['d'] || keysDown['D']
      );
      if (wantsToMove) {
        if (uiManager.isShopOpen()) uiManager.hideShop();
        if (uiManager.isMuseumOpen()) uiManager.hideMuseum();
      }
    }
    if (uiManager.isRelicDiscoveryVisible() && (keysDown['Space'] || keysDown[' '])) {
      uiManager.dismissRelicDiscovery();
    }

    // Saturn Warp Beam Sequence (3.2s live animation from Museum orb to Ringed Planet)
    let saturnWarpProgress = 0;
    if (saturnWarpActive) {
      saturnWarpElapsed += deltaTime;
      saturnWarpProgress = Math.min(1, saturnWarpElapsed / SATURN_WARP_DURATION);
      if (saturnWarpElapsed >= SATURN_WARP_DURATION) {
        saturnWarpActive = false;
        player.hasWon = true;
        emitGameEvent('polyminer:victory', { winnerName: player.name || 'Madenci' });
      }
    }

    const isModalOpen = uiManager.isAnyModalOpen();

    // Periodic 5-Second Autosave
    playTime += deltaTime;
    autoSaveTimer += deltaTime;
    if (autoSaveTimer >= 5.0) {
      autoSaveTimer = 0;
      safeSaveGame();
    }

    // 1. Station Mechanics & Tow Check
    const { isRefueling, isOnMuseumPad } = handleStations(deltaTime);

    // Continuous Elevator Rail Deployment if [C] is held down
    if (!isModalOpen && (keysDown['KeyC'] || keysDown['c'] || keysDown['C'])) {
      useConsumableItem(player, 'elevatorRails', world);
    }

    // 2. Physics, Controls & Visual Effects
    updatePlayer(player, world, keysDown, deltaTime, isModalOpen);
    if (!isModalOpen) {
      updateBoulders(deltaTime, world, player);
    }
    updateEffects(deltaTime);

    // 3. Camera Tracking & Biome Transition Banner
    updateCamera(deltaTime);
    const centerRow = Math.floor((player.y + PLAYER_HEIGHT / 2) / TILE_SIZE);
    if (centerRow > SURFACE_ROW) {
      const activeBiome = getBiomeForDepth(centerRow);
      if (activeBiome.id !== lastSubterraneanBiomeId) {
        lastSubterraneanBiomeId = activeBiome.id;
        showBiomeBanner(activeBiome.name, activeBiome.tier, BIOME_ACCENT_COLORS[activeBiome.id] || '#38bdf8');
        sounds.playBiomeTransition();
      }
    }

    // Broadcast local player state at 20 Hz
    network.broadcastPlayerState({
      x: player.x,
      y: player.y,
      vx: player.vx,
      vy: player.vy,
      facing: player.facing,
      isDrilling: player.isDrilling,
      drillProgress: player.drillProgress,
      isThrusting: player.isThrusting,
      drillTier: player.upgrades.drill || 1
    });

    // 4. Rendering (Full-Bleed DPR World Layer + Unscaled Screen Overlays & Mini-Radar)
    ctx.setTransform(deviceDpr, 0, 0, deviceDpr, 0, 0);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);

    const visibleW = getVisibleWorldWidth();
    const visibleH = getVisibleWorldHeight();
    const shake = getScreenShakeOffset();
    ctx.save();
    ctx.scale(worldScale, worldScale);
    if (shake.x !== 0 || shake.y !== 0) {
      ctx.translate(shake.x, shake.y);
    }
    renderWorld(ctx, world, cameraX, cameraY, visibleW, visibleH, player, remotePlayers, false, saturnWarpProgress);
    renderBoulders(ctx, cameraX, cameraY);
    renderRemotePlayers(ctx, remotePlayers, cameraX, cameraY, visibleW, visibleH, deltaTime);
    renderPlayer(ctx, player, cameraX, cameraY);
    renderEffects(ctx, cameraX, cameraY);
    ctx.restore();

    renderScreenOverlays(ctx, viewportWidth, viewportHeight, player, world);
    renderMiniRadar(ctx, world, player, cameraX, cameraY, visibleW, visibleH, viewportWidth, viewportHeight, remotePlayers);

    // 5. Update Top HUD
    const depthMeters = Math.max(0, (centerRow - SURFACE_ROW) * 2);
    uiManager.updateHUD(player, depthMeters, isRefueling, isOnMuseumPad);
  } catch (err) {
    if (now - lastLoopErrorLog >= 2000) {
      lastLoopErrorLog = now;
      console.error('[POLYMINER] Frame error:', err);
    }
  } finally {
    requestAnimationFrame(gameLoop);
  }
}

function regenerateWorldInPlace(): void {
  const fresh = generateWorld();
  world.splice(0, world.length, ...fresh);
  resetBoulders();
  clearEffects();

  const startGx = 9; // Open desert center between Fuel (0..4) and Workshop (14..18)
  player.x = startGx * TILE_SIZE + (TILE_SIZE - PLAYER_WIDTH) / 2;
  player.y = (SURFACE_ROW - 1) * TILE_SIZE + (TILE_SIZE - PLAYER_HEIGHT);
  player.lastValidX = player.x;
  player.lastValidY = player.y;
  player.startDrillX = player.x;
  player.startDrillY = player.y;
  player.vx = 0;
  player.vy = 0;
  player.isDrilling = false;
  player.isStruggling = false;
  player.drillProgress = 0;
  player.drillTarget = null;
  player.isThrusting = false;
  player.isGrounded = true;
  player.elevatorAuto = null;
  player.elevatorCol = undefined;
  player.isInElevator = false;
  player.heat = 0;
  player.heatLockoutTimer = 0;
  player.fuel = player.maxFuel;
  player.hull = player.maxHull;
  snapCameraToPlayer();
  lastSubterraneanBiomeId = getBiomeForDepth(SURFACE_ROW + 1).id;
}

// Start
requestAnimationFrame(gameLoop);
console.log('POLYMINER v2.1: Host-Authoritative Co-op, Dedicated Save Slots, Automated CI/Tests Active.');

if (import.meta.env.DEV) {
  import('./devPanel').then(({ initDevPanel }) => {
    initDevPanel({
      player,
      world,
      uiManager,
      setAutosavePaused: (paused) => {
        devPauseAutosave = paused;
      },
      isAutosavePaused: () => devPauseAutosave,
      snapCameraToPlayer,
      regenerateWorld: regenerateWorldInPlace
    });
  });
}

