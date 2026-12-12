import { PlayerExtendedState, buyConsumableItem } from './player';
import { OreDefinition, ConsumableInventory, CHASSIS_COLORS } from './types';
import { NetworkManager, RosterPlayer, sanitizeColor, sanitizeName } from './network';
import {
  CONSUMABLES,
  ORES,
  BIOMES,
  RELIC_DEFINITIONS,
  CORE_RELIC_ID,
  CORE_RELIC_DEFINITION,
  TOTAL_PORTAL_RELICS,
  RELIC_LORE,
  MUSEUM_CURATOR_REWARD,
  GAS_POCKET_BASE_DAMAGE,
  GAS_POCKET_HEAT_SPIKE,
  MAGMA_ROCK_BASE_DAMAGE,
  MAGMA_ROCK_HEAT_SPIKE,
  UPGRADES,
  UpgradeConfig,
  UpgradeKey,
  OreRequirement
} from './constants';
import { sounds } from './audio';
import { addFloatingText, spawnSparkBurst } from './effects';
import { emitGameEvent } from './events';
import { UI_ICONS, renderPolygonSvg, renderLevelSegmentsHtml, renderRelicSvg } from './icons';
import { resolveAssetUrl } from './render/assets';

export { UPGRADES, type UpgradeConfig, type OreRequirement };

export function escapeHtml(str: string): string {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class UIManager {
  // HUD Elements
  private depthDisplay: HTMLElement;
  private hullBarFill: HTMLElement;
  private hullVal: HTMLElement;
  private fuelBarFill: HTMLElement;
  private fuelVal: HTMLElement;
  private tempBarFill: HTMLElement;
  private tempVal: HTMLElement;
  private cargoBarFill: HTMLElement | null = null;
  private cargoVal: HTMLElement;
  private hullWrap: HTMLElement | null = null;
  private fuelWrap: HTMLElement | null = null;
  private tempWrap: HTMLElement | null = null;
  private moneyVal: HTMLElement;
  private moneyLabel: HTMLElement;
  private stationStatus: HTMLElement;

  // Consumable Badges & Cached Icon / Touch Elements
  private badgeFuel: HTMLElement;
  private badgeRepair: HTMLElement;
  private badgeTeleport: HTMLElement;
  private badgeDynamite: HTMLElement;
  private badgeRail: HTMLElement;
  private badgeMuseum: HTMLElement;

  private badgeFuelCount: HTMLElement | null = null;
  private badgeRepairCount: HTMLElement | null = null;
  private badgeTeleportCount: HTMLElement | null = null;
  private badgeDynamiteCount: HTMLElement | null = null;
  private badgeRailCount: HTMLElement | null = null;
  private badgeMuseumCount: HTMLElement | null = null;

  private touchBadgeRail: HTMLElement | null = null;
  private touchBadgeFuel: HTMLElement | null = null;
  private touchBadgeRepair: HTMLElement | null = null;
  private touchBadgeDyn: HTMLElement | null = null;
  private touchBadgeTp: HTMLElement | null = null;

  private lastHud: {
    depthMeters?: number;
    hullPct?: number;
    hullRounded?: number;
    maxHull?: number;
    hullColor?: string;
    fuelPct?: number;
    fuelRounded?: number;
    maxFuel?: number;
    fuelColor?: string;
    cargoLen?: number;
    maxCargo?: number;
    cargoColor?: string;
    moneyText?: string;
    isDebt?: boolean;
    fuelCount?: number;
    repairCount?: number;
    tpCount?: number;
    dynCount?: number;
    railCount?: number;
    relicCount?: number;
    stationStatusHtml?: string;
    heatText?: string;
    heatPct?: number;
    heatColor?: string;
  } = {};

  // Top Action Buttons
  private btnToggleSound: HTMLButtonElement;
  private btnOpenHelp: HTMLButtonElement;

  // Shop Modal
  private shopModal: HTMLElement;
  private shopOreList: HTMLElement;
  private shopTotalValue: HTMLElement;
  private btnSellAll: HTMLButtonElement;
  private btnSellSafe: HTMLButtonElement;
  private upgradesContainer: HTMLElement;
  private consumablesContainer: HTMLElement;
  private btnCloseShop: HTMLElement;
  private btnCloseShopFooter: HTMLElement;
  private shopPlayerBalance: HTMLElement | null = null;
  private shopBalanceLabel: HTMLElement | null = null;
  private shopBalanceVal: HTMLElement | null = null;

  // Help Modal
  private helpModal: HTMLElement;
  private btnCloseHelp: HTMLElement;
  private helpOreTable: HTMLElement;

  // Tow Modal
  private towModal: HTMLElement;
  private towTitle: HTMLElement;
  private towDesc: HTMLElement;
  private btnCloseTow: HTMLButtonElement;

  // Victory Modal (120m Final)
  private victoryModal: HTMLElement;
  private victoryTime: HTMLElement;
  private victoryMoney: HTMLElement;
  private victoryCargo: HTMLElement;
  private btnContinueGame: HTMLButtonElement;

  // Co-op Modal
  private btnOpenCoop: HTMLElement | null = null;
  private coopModal: HTMLElement | null = null;
  private btnCloseCoop: HTMLElement | null = null;
  private coopNicknameInput: HTMLInputElement | null = null;
  private coopColorSelector: HTMLElement | null = null;
  private btnCoopCreateRoom: HTMLButtonElement | null = null;
  private coopHostInfo: HTMLElement | null = null;
  private coopDisplayRoomCode: HTMLElement | null = null;
  private btnCoopCopyCode: HTMLButtonElement | null = null;
  private coopJoinInput: HTMLInputElement | null = null;
  private btnCoopJoinRoom: HTMLButtonElement | null = null;
  private coopDisconnectContainer: HTMLElement | null = null;
  private btnCoopDisconnect: HTMLButtonElement | null = null;
  private coopStatusBadge: HTMLElement | null = null;
  private coopRosterList: HTMLElement | null = null;
  private isCoopVisible = false;
  private networkManager: NetworkManager | null = null;

  // Museum Modal & Relic Discovery Pop-up
  private museumModal: HTMLElement | null = null;
  private museumModalContent: HTMLElement | null = null;
  private museumProgressBadge: HTMLElement | null = null;
  private btnCloseMuseum: HTMLElement | null = null;
  private btnCloseMuseumFooter: HTMLElement | null = null;
  private relicDiscoveryOverlay: HTMLElement | null = null;
  private relicDiscoveryTimer: number | null = null;

  // Modal Visibility State
  private isShopVisible = false;
  private isMuseumVisible = false;
  private isHelpVisible = false;
  private isTowVisible = false;
  private isVictoryVisible = false;
  private shopDismissedUntilLeave = false;
  private museumDismissedUntilLeave = false;
  private isOnMuseumPadPrompt = false;

  private playerRef: PlayerExtendedState | null = null;
  private onStateChange: (() => void) | null = null;
  private onConsumableClick: ((itemKey: keyof ConsumableInventory) => void) | null = null;
  private nextTxSeq = 0;
  private pendingPurchases: Map<string, () => void> = new Map();

  constructor() {
    this.depthDisplay = document.getElementById('top-depth') as HTMLElement;
    this.hullBarFill = document.getElementById('top-hull-fill') as HTMLElement;
    this.hullVal = document.getElementById('top-hull-text') as HTMLElement;
    this.fuelBarFill = document.getElementById('top-fuel-fill') as HTMLElement;
    this.fuelVal = document.getElementById('top-fuel-text') as HTMLElement;
    this.tempBarFill = document.getElementById('top-temp-fill') as HTMLElement;
    this.tempVal = document.getElementById('top-temp-text') as HTMLElement;
    this.cargoBarFill = document.getElementById('top-cargo-fill');
    this.cargoVal = document.getElementById('top-cargo') as HTMLElement;
    this.hullWrap = document.getElementById('hud-hull-wrap');
    this.fuelWrap = document.getElementById('hud-fuel-wrap');
    this.tempWrap = document.getElementById('hud-temp-wrap');
    this.moneyVal = document.getElementById('top-money') as HTMLElement;
    this.moneyLabel = document.getElementById('top-money-label') as HTMLElement;
    this.stationStatus = document.getElementById('station-status') as HTMLElement;

    this.badgeFuel = document.getElementById('badge-fuel') as HTMLElement;
    this.badgeRepair = document.getElementById('badge-repair') as HTMLElement;
    this.badgeTeleport = document.getElementById('badge-teleport') as HTMLElement;
    this.badgeDynamite = document.getElementById('badge-dynamite') as HTMLElement;
    this.badgeRail = document.getElementById('badge-rail') as HTMLElement;
    this.badgeMuseum = document.getElementById('badge-museum') as HTMLElement;

    this.badgeFuelCount = this.badgeFuel?.querySelector('.hud-badge-count') ?? this.badgeFuel?.querySelector('.hud-badge-icon') ?? null;
    this.badgeRepairCount = this.badgeRepair?.querySelector('.hud-badge-count') ?? this.badgeRepair?.querySelector('.hud-badge-icon') ?? null;
    this.badgeTeleportCount = this.badgeTeleport?.querySelector('.hud-badge-count') ?? this.badgeTeleport?.querySelector('.hud-badge-icon') ?? null;
    this.badgeDynamiteCount = this.badgeDynamite?.querySelector('.hud-badge-count') ?? this.badgeDynamite?.querySelector('.hud-badge-icon') ?? null;
    this.badgeRailCount = this.badgeRail?.querySelector('.hud-badge-count') ?? this.badgeRail?.querySelector('.hud-badge-icon') ?? null;
    this.badgeMuseumCount = this.badgeMuseum?.querySelector('.hud-badge-count') ?? this.badgeMuseum?.querySelector('.hud-badge-icon') ?? null;

    this.touchBadgeRail = document.getElementById('touch-badge-rail');
    this.touchBadgeFuel = document.getElementById('touch-badge-fuel');
    this.touchBadgeRepair = document.getElementById('touch-badge-repair');
    this.touchBadgeDyn = document.getElementById('touch-badge-dyn');
    this.touchBadgeTp = document.getElementById('touch-badge-tp');

    this.btnToggleSound = document.getElementById('btn-toggle-sound') as HTMLButtonElement;
    this.btnOpenHelp = document.getElementById('btn-open-help') as HTMLButtonElement;

    this.shopModal = document.getElementById('shop-modal') as HTMLElement;
    this.shopOreList = document.getElementById('shop-ore-list') as HTMLElement;
    this.shopTotalValue = document.getElementById('shop-total-value') as HTMLElement;
    this.btnSellAll = document.getElementById('btn-sell-all') as HTMLButtonElement;
    this.btnSellSafe = document.getElementById('btn-sell-safe') as HTMLButtonElement;
    this.upgradesContainer = document.getElementById('upgrades-container') as HTMLElement;
    this.consumablesContainer = document.getElementById('consumables-shop-container') as HTMLElement;
    this.btnCloseShop = document.getElementById('btn-close-shop') as HTMLElement;
    this.btnCloseShopFooter = document.getElementById('btn-close-shop-footer') as HTMLElement;
    this.shopPlayerBalance = document.getElementById('shop-player-balance');
    this.shopBalanceLabel = document.getElementById('shop-balance-label');
    this.shopBalanceVal = document.getElementById('shop-balance-val');

    this.museumModal = document.getElementById('museum-modal');
    this.museumModalContent = document.getElementById('museum-modal-content');
    this.museumProgressBadge = document.getElementById('museum-progress-badge');
    this.btnCloseMuseum = document.getElementById('btn-close-museum');
    this.btnCloseMuseumFooter = document.getElementById('btn-close-museum-footer');
    this.relicDiscoveryOverlay = document.getElementById('relic-discovery-overlay');

    this.helpModal = document.getElementById('help-modal') as HTMLElement;
    this.btnCloseHelp = document.getElementById('btn-close-help') as HTMLElement;
    this.helpOreTable = document.getElementById('help-ore-table') as HTMLElement;

    this.towModal = document.getElementById('tow-modal') as HTMLElement;
    this.towTitle = document.getElementById('tow-title') as HTMLElement;
    this.towDesc = document.getElementById('tow-desc') as HTMLElement;
    this.btnCloseTow = document.getElementById('btn-close-tow') as HTMLButtonElement;

    this.victoryModal = document.getElementById('victory-modal') as HTMLElement;
    this.victoryTime = document.getElementById('victory-time') as HTMLElement;
    this.victoryMoney = document.getElementById('victory-money') as HTMLElement;
    this.victoryCargo = document.getElementById('victory-cargo') as HTMLElement;
    this.btnContinueGame = document.getElementById('btn-continue-game') as HTMLButtonElement;

    // Co-op elements
    this.btnOpenCoop = document.getElementById('btn-open-coop');
    this.coopModal = document.getElementById('coop-modal');
    this.btnCloseCoop = document.getElementById('btn-close-coop');
    this.coopNicknameInput = document.getElementById('coop-nickname-input') as HTMLInputElement | null;
    this.coopColorSelector = document.getElementById('coop-color-selector');
    this.btnCoopCreateRoom = document.getElementById('btn-coop-create-room') as HTMLButtonElement | null;
    this.coopHostInfo = document.getElementById('coop-host-info');
    this.coopDisplayRoomCode = document.getElementById('coop-display-room-code');
    this.btnCoopCopyCode = document.getElementById('btn-coop-copy-code') as HTMLButtonElement | null;
    this.coopJoinInput = document.getElementById('coop-join-input') as HTMLInputElement | null;
    this.btnCoopJoinRoom = document.getElementById('btn-coop-join-room') as HTMLButtonElement | null;
    this.coopDisconnectContainer = document.getElementById('coop-disconnect-container');
    this.btnCoopDisconnect = document.getElementById('btn-coop-disconnect') as HTMLButtonElement | null;
    this.coopStatusBadge = document.getElementById('coop-status-badge');
    this.coopRosterList = document.getElementById('coop-roster-list');

    this.renderHelpOreTable();
    this.setupListeners();
  }

  public setPlayerRef(player: PlayerExtendedState, onStateChange: () => void) {
    this.playerRef = player;
    this.onStateChange = onStateChange;
  }

  public setConsumableClickHandler(handler: (itemKey: keyof ConsumableInventory) => void) {
    this.onConsumableClick = handler;
  }

  private setupListeners() {
    const clickableBadges: [HTMLElement | null, keyof ConsumableInventory][] = [
      [this.badgeFuel, 'fuelCanister'],
      [this.badgeRepair, 'repairKit'],
      [this.badgeTeleport, 'teleporter'],
      [this.badgeDynamite, 'dynamite'],
      [this.badgeRail, 'elevatorRails']
    ];
    for (const [el, itemKey] of clickableBadges) {
      if (el) {
        el.addEventListener('click', () => {
          if (!this.isAnyModalOpen() && this.onConsumableClick) {
            this.onConsumableClick(itemKey);
          }
        });
      }
    }
    this.btnCloseShop.addEventListener('click', () => this.hideShop());
    if (this.btnCloseShopFooter) {
      this.btnCloseShopFooter.addEventListener('click', () => this.hideShop());
    }
    if (this.badgeMuseum) {
      this.badgeMuseum.addEventListener('click', () => {
        if (this.isMuseumVisible) {
          this.hideMuseum();
        } else if (!this.isAnyModalOpen()) {
          this.showMuseum();
        }
      });
    }
    if (this.stationStatus) {
      this.stationStatus.addEventListener('click', () => {
        if (this.isOnMuseumPadPrompt && !this.isAnyModalOpen()) {
          this.showMuseum();
        }
      });
    }
    if (this.btnCloseMuseum) {
      this.btnCloseMuseum.addEventListener('click', () => this.hideMuseum());
    }
    if (this.btnCloseMuseumFooter) {
      this.btnCloseMuseumFooter.addEventListener('click', () => this.hideMuseum());
    }
    this.btnSellAll.addEventListener('click', () => this.sellAllCargo());
    if (this.btnSellSafe) {
      this.btnSellSafe.addEventListener('click', () => this.sellSafeCargo());
    }

    this.btnOpenHelp.addEventListener('click', () => this.showHelp());
    this.btnCloseHelp.addEventListener('click', () => this.hideHelp());
    const btnCloseHelpFooter = document.getElementById('btn-close-help-footer');
    if (btnCloseHelpFooter) {
      btnCloseHelpFooter.addEventListener('click', () => this.hideHelp());
    }

    this.btnToggleSound.addEventListener('click', () => {
      const isMuted = sounds.toggleMute();
      this.btnToggleSound.innerHTML = isMuted ? UI_ICONS.soundOff : UI_ICONS.soundOn;
      this.btnToggleSound.title = isMuted ? 'Sesi Aç' : 'Sesi Kapat';
    });

    this.btnCloseTow.addEventListener('click', () => this.hideTowModal());
    this.btnContinueGame.addEventListener('click', () => this.hideVictory());

    if (this.btnOpenCoop) {
      this.btnOpenCoop.addEventListener('click', () => this.toggleCoop());
    }
    if (this.btnCloseCoop) {
      this.btnCloseCoop.addEventListener('click', () => this.hideCoop());
    }

    // Mobile Virtual Gamepad Toggle
    const btnToggleControls = document.getElementById('btn-toggle-controls');
    const mobileControls = document.getElementById('mobile-controls');
    if (btnToggleControls && mobileControls) {
      btnToggleControls.addEventListener('click', () => {
        if (mobileControls.classList.contains('force-show')) {
          mobileControls.classList.remove('force-show');
          mobileControls.classList.add('force-hide');
          localStorage.setItem('polyminer_touch_controls', 'hide');
        } else if (mobileControls.classList.contains('force-hide')) {
          mobileControls.classList.remove('force-hide');
          mobileControls.classList.add('force-show');
          localStorage.setItem('polyminer_touch_controls', 'show');
        } else {
          const isVisible = window.getComputedStyle(mobileControls).display !== 'none';
          if (isVisible) {
            mobileControls.classList.add('force-hide');
            localStorage.setItem('polyminer_touch_controls', 'hide');
          } else {
            mobileControls.classList.add('force-show');
            localStorage.setItem('polyminer_touch_controls', 'show');
          }
        }
      });

      const savedPref = localStorage.getItem('polyminer_touch_controls');
      if (savedPref === 'show') {
        mobileControls.classList.add('force-show');
      } else if (savedPref === 'hide') {
        mobileControls.classList.add('force-hide');
      }
    }

    window.addEventListener('keydown', (e: KeyboardEvent) => {
      // Prevent game hotkeys if focused on text input
      if ((e.target as HTMLElement)?.tagName === 'INPUT') {
        if (e.key === 'Escape') {
          (e.target as HTMLElement).blur();
          if (this.isCoopVisible) this.hideCoop();
        }
        return;
      }

      if (e.key === 'h' || e.key === 'H') {
        if (!this.isShopVisible && !this.isMuseumVisible && !this.isTowVisible && !this.isVictoryVisible && !this.isCoopVisible) {
          if (this.isHelpVisible) this.hideHelp();
          else this.showHelp();
        }
      }

      if (e.key === 'Escape') {
        if (this.isCoopVisible) this.hideCoop();
        if (this.isShopVisible) this.hideShop();
        if (this.isMuseumVisible) this.hideMuseum();
        if (this.isHelpVisible) this.hideHelp();
        if (this.isTowVisible) this.hideTowModal();
        if (this.isVictoryVisible) this.hideVictory();
      }

      if (this.isMuseumVisible && !e.repeat && (e.code === 'KeyE' || e.key.toLowerCase() === 'e')) {
        e.preventDefault();
        this.hideMuseum();
      }

      if (this.isShopVisible && !e.repeat) {
        if (
          e.code === 'KeyW' || e.key.toLowerCase() === 'w' ||
          e.code === 'KeyA' || e.key.toLowerCase() === 'a' ||
          e.code === 'KeyD' || e.key.toLowerCase() === 'd' ||
          e.code === 'ArrowUp' || e.code === 'ArrowLeft' || e.code === 'ArrowRight'
        ) {
          this.hideShop();
        }
      }

      if (this.isTowVisible) {
        if (e.key === 'Enter' || e.code === 'Space') {
          this.hideTowModal();
        }
      }
    });
  }

  private syncConsumableBadge(
    badgeEl: HTMLElement | null,
    countEl: HTMLElement | null,
    touchEl: HTMLElement | null,
    count: number,
    prevCount: number | undefined,
    activeColor: string,
    titleText: string
  ): number {
    if (count === prevCount) return count;
    if (countEl) countEl.textContent = `${count}`;
    if (badgeEl) {
      badgeEl.title = titleText;
      badgeEl.style.color = count > 0 ? activeColor : '#64748b';
    }
    if (touchEl) touchEl.textContent = `${count}`;
    return count;
  }

  public updateHUD(player: PlayerExtendedState, depthMeters: number, isRefueling: boolean, isOnMuseumPad: boolean = false) {
    // 1. Depth
    if (this.lastHud.depthMeters !== depthMeters) {
      this.lastHud.depthMeters = depthMeters;
      this.depthDisplay.innerText = `${depthMeters}m`;
    }

    // 2. Hull Health
    const hullPct = Math.max(0, Math.min(100, Math.round((player.hull / player.maxHull) * 100)));
    const hullRounded = Math.round(player.hull);
    const hullColor = hullPct <= 25 ? '#ff4d6d' : hullPct <= 55 ? '#fbbf24' : '#34f5c5';
    if (this.lastHud.hullPct !== hullPct) {
      this.lastHud.hullPct = hullPct;
      this.hullVal.innerText = `${hullPct}%`;
      this.hullBarFill.style.width = `${hullPct}%`;
      this.hullWrap?.classList.toggle('is-critical', hullPct <= 25);
    }
    if (this.lastHud.hullRounded !== hullRounded || this.lastHud.maxHull !== player.maxHull) {
      this.lastHud.hullRounded = hullRounded;
      this.lastHud.maxHull = player.maxHull;
      const tip = `Gövde: ${hullRounded} / ${player.maxHull} HP (${hullPct}%)`;
      this.hullVal.title = tip;
      if (this.hullWrap) this.hullWrap.title = tip;
    }
    if (this.lastHud.hullColor !== hullColor) {
      this.lastHud.hullColor = hullColor;
      this.hullBarFill.style.backgroundColor = hullColor;
    }

    // 3. Fuel
    const fuelPct = Math.max(0, Math.min(100, Math.round((player.fuel / player.maxFuel) * 100)));
    const fuelRounded = Math.round(player.fuel);
    const fuelColor = fuelPct <= 20 ? '#ff4d6d' : fuelPct <= 45 ? '#fbbf24' : '#ff4ca4';
    if (this.lastHud.fuelPct !== fuelPct) {
      this.lastHud.fuelPct = fuelPct;
      this.fuelVal.innerText = `${fuelPct}%`;
      this.fuelBarFill.style.width = `${fuelPct}%`;
      this.fuelWrap?.classList.toggle('is-critical', fuelPct <= 20);
    }
    if (this.lastHud.fuelRounded !== fuelRounded || this.lastHud.maxFuel !== player.maxFuel) {
      this.lastHud.fuelRounded = fuelRounded;
      this.lastHud.maxFuel = player.maxFuel;
      const tip = `Yakıt: ${fuelRounded} / ${player.maxFuel} L (${fuelPct}%)`;
      this.fuelVal.title = tip;
      if (this.fuelWrap) this.fuelWrap.title = tip;
    }
    if (this.lastHud.fuelColor !== fuelColor) {
      this.lastHud.fuelColor = fuelColor;
      this.fuelBarFill.style.backgroundColor = fuelColor;
    }

    // 4. Cargo Count + Neon Bar
    const cargoLen = player.cargo.length;
    const cargoPct = Math.max(0, Math.min(100, Math.round((cargoLen / Math.max(1, player.maxCargo)) * 100)));
    const cargoColor = cargoLen >= player.maxCargo ? '#ff4d6d' : cargoLen >= player.maxCargo * 0.8 ? '#fbbf24' : '#68d4ff';
    if (this.lastHud.cargoLen !== cargoLen || this.lastHud.maxCargo !== player.maxCargo) {
      this.lastHud.cargoLen = cargoLen;
      this.lastHud.maxCargo = player.maxCargo;
      this.cargoVal.innerText = `${cargoLen}/${player.maxCargo}`;
      if (this.cargoBarFill) {
        this.cargoBarFill.style.width = `${cargoPct}%`;
      }
    }
    if (this.lastHud.cargoColor !== cargoColor) {
      this.lastHud.cargoColor = cargoColor;
      this.cargoVal.style.color = cargoColor;
      if (this.cargoBarFill) {
        this.cargoBarFill.style.backgroundColor = cargoColor;
      }
    }

    // 5. Money & Debt
    const roundedMoney = Math.round(player.money * 100) / 100;
    const absRounded = Math.abs(roundedMoney);
    const formattedAbs = Number.isInteger(absRounded) ? absRounded.toLocaleString() : absRounded.toFixed(2);
    const isDebt = player.money < 0;
    const moneyText = isDebt ? `-${formattedAbs}` : `${formattedAbs}`;

    if (this.lastHud.isDebt !== isDebt) {
      this.lastHud.isDebt = isDebt;
      if (this.moneyLabel) {
        this.moneyLabel.textContent = isDebt ? '!$' : '$';
        this.moneyLabel.title = isDebt ? 'Acil Kredi Borcu' : 'Bakiye';
        this.moneyLabel.style.color = isDebt ? '#ff4d6d' : '#ffca4a';
      }
      this.moneyVal.style.color = isDebt ? '#ff6b86' : '#ffda72';
    }
    if (this.lastHud.moneyText !== moneyText) {
      this.lastHud.moneyText = moneyText;
      this.moneyVal.innerText = moneyText;
    }

    // 6. Consumable Items Badges & Mobile Touch Badges (Dirty-checked, preserves inline SVGs)
    this.lastHud.fuelCount = this.syncConsumableBadge(
      this.badgeFuel,
      this.badgeFuelCount,
      this.touchBadgeFuel,
      player.inventory.fuelCanister || 0,
      this.lastHud.fuelCount,
      '#ff66b2',
      `Yedek Yakıt [R]: x${player.inventory.fuelCanister || 0} (Acil durumda yakıt ekler)`
    );
    this.lastHud.repairCount = this.syncConsumableBadge(
      this.badgeRepair,
      this.badgeRepairCount,
      this.touchBadgeRepair,
      player.inventory.repairKit || 0,
      this.lastHud.repairCount,
      '#34f5c5',
      `Tamir Kiti [T]: x${player.inventory.repairKit || 0} (Gövdeyi 50 HP onarır ve harareti sıfırlar)`
    );
    this.lastHud.tpCount = this.syncConsumableBadge(
      this.badgeTeleport,
      this.badgeTeleportCount,
      this.touchBadgeTp,
      player.inventory.teleporter || 0,
      this.lastHud.tpCount,
      '#52daff',
      `Yüzeye Işınlayıcı [Q]: x${player.inventory.teleporter || 0} (Acil yüzeye ışınlanma)`
    );
    this.lastHud.dynCount = this.syncConsumableBadge(
      this.badgeDynamite,
      this.badgeDynamiteCount,
      this.touchBadgeDyn,
      player.inventory.dynamite || 0,
      this.lastHud.dynCount,
      '#ff9e5e',
      `Sismik Dinamit [X]: x${player.inventory.dynamite || 0} (Çevredeki kayaları patlatır)`
    );
    this.lastHud.railCount = this.syncConsumableBadge(
      this.badgeRail,
      this.badgeRailCount,
      this.touchBadgeRail,
      player.inventory.elevatorRails || 0,
      this.lastHud.railCount,
      '#2ef2ff',
      `Asansör Rayı [C]: x${player.inventory.elevatorRails || 0} (Dikey asansör hattı döşer)`
    );

    const relicCount = (player.discoveredRelics?.length || 0) + (player.hasAncientCore ? 1 : 0);
    if (this.badgeMuseum && this.lastHud.relicCount !== relicCount) {
      this.lastHud.relicCount = relicCount;
      if (this.badgeMuseumCount) this.badgeMuseumCount.textContent = `${relicCount}/${TOTAL_PORTAL_RELICS}`;
      this.badgeMuseum.title = `Arkeoloji Müzesi & Satürn Portalı: ${relicCount}/${TOTAL_PORTAL_RELICS} kalıntı mühürlendi`;
      this.badgeMuseum.style.color = relicCount >= TOTAL_PORTAL_RELICS ? '#2cf2ff' : relicCount > 0 ? '#fbbf24' : '#9c8db8';
    }

    // 7. Station & Elevator Status (Phase 5 Zero-Emoji Holo Status Pill)
    let nextStatusHtml = '';
    let museumPromptActive = false;
    if (player.elevatorAuto) {
      const dirText = player.elevatorAuto === 'up' ? '▲ OTOMATİK ASANSÖR: YUKARI' : '▼ OTOMATİK ASANSÖR: AŞAĞI';
      nextStatusHtml = `<span class="status-row" style="color:#6ef6ff;">${UI_ICONS.bolt}<span>${dirText}</span><span class="status-kbd kbd-cyan">DURDUR: BOŞLUK</span></span>`;
    } else if (player.isInElevator) {
      nextStatusHtml = `<span class="status-row" style="color:#6ef6ff;">${UI_ICONS.rail}<span>ASANSÖR ŞAFTI</span><span class="status-kbd kbd-cyan">2× [W] YUKARI</span><span class="status-kbd kbd-cyan">2× [S] AŞAĞI</span></span>`;
    } else if (isRefueling) {
      nextStatusHtml = player.money < 0
        ? `<span class="status-row" style="color:#ff9e5e;">${UI_ICONS.fuel}<span>İKMAL &amp; ONARIM YAPILIYOR</span><span class="status-kbd">ACİL KREDİ</span></span>`
        : `<span class="status-row" style="color:#ff7cc2;">${UI_ICONS.fuel}<span>İKMAL &amp; ONARIM YAPILIYOR...</span></span>`;
    } else if (isOnMuseumPad) {
      museumPromptActive = true;
      nextStatusHtml = `<span class="status-row" style="color:#ffd466;">${UI_ICONS.museum}<span>ARKEOLOJİ MÜZESİ (${relicCount}/6)</span><span class="status-kbd">[E] ARŞİVİ AÇ</span></span>`;
    }

    this.isOnMuseumPadPrompt = museumPromptActive;
    this.stationStatus.classList.toggle('clickable', museumPromptActive);

    if (this.lastHud.stationStatusHtml !== nextStatusHtml) {
      this.lastHud.stationStatusHtml = nextStatusHtml;
      if (nextStatusHtml) {
        this.stationStatus.style.display = 'block';
        this.stationStatus.innerHTML = nextStatusHtml;
      } else {
        this.stationStatus.style.display = 'none';
        this.stationStatus.innerHTML = '';
      }
    }

    // 8. Subterranean Active Hararet & Overdrive HUD
    if (this.tempVal && this.tempBarFill) {
      const heatVal = Math.round(player.heat ?? 0);
      const lockout = player.heatLockoutTimer ?? 0;

      let heatText: string;
      let heatPct: number;
      let heatColor: string;
      if (lockout > 0) {
        heatText = `KİLİT ${lockout.toFixed(1)}s`;
        heatPct = 100;
        heatColor = '#ff3b5c';
      } else if (heatVal >= 75) {
        heatText = `OVD ${heatVal}%`;
        heatPct = heatVal;
        heatColor = '#ff6b4a';
      } else {
        heatText = `${heatVal}%`;
        heatPct = heatVal;
        heatColor = heatVal >= 50 ? '#fbbf24' : '#ff8c5a';
      }

      if (this.lastHud.heatText !== heatText) {
        this.lastHud.heatText = heatText;
        this.tempVal.innerText = heatText;
        if (this.tempWrap) {
          this.tempWrap.title = lockout > 0
            ? `Hararet Kilidi (${lockout.toFixed(1)}s)`
            : `Hararet: %${heatVal}${heatVal >= 75 ? ' (Termal Overdrive +%25 Hız)' : ''}`;
          this.tempWrap.classList.toggle('is-critical', lockout > 0 || heatVal >= 75);
        }
      }
      if (this.lastHud.heatPct !== heatPct) {
        this.lastHud.heatPct = heatPct;
        this.tempBarFill.style.width = `${heatPct}%`;
      }
      if (this.lastHud.heatColor !== heatColor) {
        this.lastHud.heatColor = heatColor;
        this.tempBarFill.style.backgroundColor = heatColor;
        this.tempVal.style.color = heatColor === '#f97316' ? '#fb923c' : heatColor;
      }
    }
  }

  public canAutoOpenShop(): boolean {
    return (
      !this.isShopVisible &&
      !this.isMuseumVisible &&
      !this.shopDismissedUntilLeave &&
      !this.isHelpVisible &&
      !this.isTowVisible &&
      !this.isCoopVisible &&
      !this.isVictoryVisible
    );
  }

  public isAnyModalOpen(): boolean {
    return (
      this.isShopVisible ||
      this.isMuseumVisible ||
      this.isTowVisible ||
      this.isHelpVisible ||
      this.isVictoryVisible ||
      this.isCoopVisible
    );
  }

  public refreshShopIfOpen(): void {
    if (this.isShopVisible) {
      this.renderShopContent();
    }
    if (this.isMuseumVisible) {
      this.renderMuseumContent();
    }
  }

  public refreshMuseumIfOpen(): void {
    if (this.isMuseumVisible) {
      this.renderMuseumContent();
    }
  }

  public onLeaveShopPad(): void {
    this.shopDismissedUntilLeave = false;
  }

  public canAutoOpenMuseum(): boolean {
    return !this.isAnyModalOpen() && !this.museumDismissedUntilLeave;
  }

  public onLeaveMuseumPad(): void {
    this.museumDismissedUntilLeave = false;
  }

  public showShop() {
    if (this.isShopVisible || !this.playerRef) return;
    this.isShopVisible = true;
    this.shopModal.style.display = 'flex';
    this.renderShopContent();
  }

  public hideShop() {
    this.isShopVisible = false;
    this.shopModal.style.display = 'none';
    this.shopDismissedUntilLeave = true;
  }

  public showMuseum() {
    if (this.isMuseumVisible || !this.playerRef || !this.museumModal) return;
    this.isMuseumVisible = true;
    this.museumModal.style.display = 'flex';
    this.renderMuseumContent();
  }

  public hideMuseum() {
    this.isMuseumVisible = false;
    if (this.museumModal) {
      this.museumModal.style.display = 'none';
    }
    this.museumDismissedUntilLeave = true;
  }

  public showRelicDiscovery(relicId: string, player: PlayerExtendedState): void {
    if (!this.relicDiscoveryOverlay) return;
    const isCore = relicId === CORE_RELIC_ID;
    const def = isCore ? CORE_RELIC_DEFINITION : RELIC_DEFINITIONS[relicId];
    if (!def) return;

    const allFossils = Object.values(RELIC_DEFINITIONS);
    const armIndex = isCore ? 7 : Math.max(1, allFossils.findIndex(r => r.id === relicId) + 1);
    const totalFound = (player.discoveredRelics?.length || 0) + (player.hasAncientCore ? 1 : 0);
    const lore = RELIC_LORE[relicId] || def.description;
    const spriteUrl = isCore
      ? resolveAssetUrl('assets/underground/ore-ancient-core.png')
      : resolveAssetUrl(`assets/underground/relic-${relicId.replace(/_/g, '-')}.png`);

    if (this.relicDiscoveryTimer !== null) {
      window.clearTimeout(this.relicDiscoveryTimer);
      this.relicDiscoveryTimer = null;
    }

    this.relicDiscoveryOverlay.innerHTML = `
      <div class="relic-discovery-card ${isCore ? 'is-core' : ''}" style="--relic-accent:${def.color};">
        <div class="relic-disc-pedestal">
          <div class="relic-disc-rays" aria-hidden="true">
            <span></span><span></span><span></span><span></span><span></span><span></span>
          </div>
          <div class="relic-disc-ring">
            <img src="${spriteUrl}" alt="${escapeHtml(def.name)}" class="relic-disc-img" onerror="this.style.display='none';" />
          </div>
        </div>
        <div class="relic-disc-body">
          <div class="relic-disc-kicker">${isCore ? '7. MERKEZ ANAHTAR ELDE EDİLDİ' : `KADİM KALINTI KEŞFEDİLDİ`} · ${totalFound} / ${TOTAL_PORTAL_RELICS}</div>
          <div class="relic-disc-title">${escapeHtml(def.name.toUpperCase())}</div>
          <div class="relic-disc-lore">“${escapeHtml(lore)}”</div>
          <div class="relic-disc-badges">
            <span class="relic-disc-buff">${escapeHtml(def.buffLabel)}</span>
            <span class="relic-disc-arm">${isCore ? 'MERKEZ PORTAL ÇEKİRDEĞİ AKTİF' : `MÜZE IŞIN KOLU #${armIndex} AKTİF`}</span>
          </div>
          <div class="relic-disc-hint">Müze platformuna çıkarak portalı incele · [BOŞLUK] veya Tıkla ile kapat</div>
        </div>
        <div class="relic-disc-timer"><div class="relic-disc-timer-fill"></div></div>
      </div>
    `;

    this.relicDiscoveryOverlay.classList.remove('active');
    void this.relicDiscoveryOverlay.offsetWidth;
    this.relicDiscoveryOverlay.classList.add('active');

    const card = this.relicDiscoveryOverlay.querySelector('.relic-discovery-card');
    if (card) {
      card.addEventListener('click', () => this.dismissRelicDiscovery(), { once: true });
    }

    this.relicDiscoveryTimer = window.setTimeout(() => {
      this.dismissRelicDiscovery();
    }, 3400);
  }

  public dismissRelicDiscovery(): void {
    if (this.relicDiscoveryTimer !== null) {
      window.clearTimeout(this.relicDiscoveryTimer);
      this.relicDiscoveryTimer = null;
    }
    if (this.relicDiscoveryOverlay) {
      this.relicDiscoveryOverlay.classList.remove('active');
    }
  }

  public isRelicDiscoveryVisible(): boolean {
    return !!this.relicDiscoveryOverlay?.classList.contains('active');
  }

  public isMuseumOpen(): boolean {
    return this.isMuseumVisible;
  }

  public showHelp() {
    this.isHelpVisible = true;
    this.helpModal.style.display = 'flex';
  }

  public hideHelp() {
    this.isHelpVisible = false;
    this.helpModal.style.display = 'none';
  }

  public isShopOpen(): boolean {
    return this.isShopVisible;
  }

  public isHelpOpen(): boolean {
    return this.isHelpVisible;
  }

  private sellAllCargo() {
    if (!this.playerRef || this.playerRef.cargo.length === 0) return;

    const dinoBonus = this.playerRef.discoveredRelics?.includes('dino_skull') ? 1.15 : 1.0;
    const baseTotal = this.playerRef.cargo.reduce((sum, ore) => sum + ore.value, 0);
    const total = Math.round(baseTotal * dinoBonus);

    this.playerRef.money += total;
    this.playerRef.cargo = [];
    sounds.playSellSound();

    const bonusLabel = dinoBonus > 1 ? ` (+$${total - baseTotal} %15 Müze Bonusu)` : '';
    addFloatingText(this.playerRef.x + 19, this.playerRef.y - 14, `+$${total} SATILDI!${bonusLabel}`, '#facc15');

    emitGameEvent('polyminer:wallet-changed', {
      changeAmount: total,
      reason: 'Tüm Madenleri Sat'
    });

    if (this.onStateChange) this.onStateChange();
    this.renderShopContent();
  }

  private sellOreType(oreId: string) {
    if (!this.playerRef || this.playerRef.cargo.length === 0) return;

    const matching = this.playerRef.cargo.filter(o => o.id === oreId);
    if (matching.length === 0) return;

    const dinoBonus = this.playerRef.discoveredRelics?.includes('dino_skull') ? 1.15 : 1.0;
    const baseTotal = matching.reduce((sum, ore) => sum + ore.value, 0);
    const total = Math.round(baseTotal * dinoBonus);
    const oreName = matching[0].name;

    this.playerRef.money += total;
    this.playerRef.cargo = this.playerRef.cargo.filter(o => o.id !== oreId);
    sounds.playSellSound();

    const bonusLabel = dinoBonus > 1 ? ` (+%15 Fosil)` : '';
    addFloatingText(this.playerRef.x + 19, this.playerRef.y - 14, `+$${total} ${oreName} (${matching.length}x) Satıldı!${bonusLabel}`, '#facc15');

    emitGameEvent('polyminer:wallet-changed', {
      changeAmount: total,
      reason: `${oreName} Satışı`
    });

    if (this.onStateChange) this.onStateChange();
    this.renderShopContent();
  }

  private sellSafeCargo() {
    if (!this.playerRef || this.playerRef.cargo.length === 0) return;

    // Calculate needed ores for all current next-tier upgrades
    const neededOres: Record<string, number> = {};
    for (const [key, config] of Object.entries(UPGRADES)) {
      const curLevel = (this.playerRef.upgrades as any)[key] || 1;
      const nextConfig = config.levels.find(l => l.level === curLevel + 1);
      if (nextConfig && nextConfig.oreReqs) {
        for (const [oreId, count] of Object.entries(nextConfig.oreReqs)) {
          neededOres[oreId] = (neededOres[oreId] || 0) + count;
        }
      }
    }

    const keptCounts: Record<string, number> = {};
    const toSell: OreDefinition[] = [];
    const keptCargo: OreDefinition[] = [];

    for (const ore of this.playerRef.cargo) {
      const needed = neededOres[ore.id] || 0;
      const currentKept = keptCounts[ore.id] || 0;
      if (currentKept < needed) {
        keptCounts[ore.id] = currentKept + 1;
        keptCargo.push(ore);
      } else {
        toSell.push(ore);
      }
    }

    if (toSell.length === 0) {
      addFloatingText(this.playerRef.x + 19, this.playerRef.y - 14, 'Tüm madenler yükseltmeler için korundu', '#6ef6ff');
      return;
    }

    const dinoBonus = this.playerRef.discoveredRelics?.includes('dino_skull') ? 1.15 : 1.0;
    const baseTotal = toSell.reduce((sum, ore) => sum + ore.value, 0);
    const total = Math.round(baseTotal * dinoBonus);

    this.playerRef.money += total;
    this.playerRef.cargo = keptCargo;
    sounds.playSellSound();

    const bonusLabel = dinoBonus > 1 ? ` (+%15 Fosil)` : '';
    addFloatingText(this.playerRef.x + 19, this.playerRef.y - 14, `+$${total} SATILDI! (${toSell.length} maden satıldı, ${keptCargo.length} korundu)${bonusLabel}`, '#facc15');

    emitGameEvent('polyminer:wallet-changed', {
      changeAmount: total,
      reason: 'Üretim Harici Maden Satışı'
    });

    if (this.onStateChange) this.onStateChange();
    this.renderShopContent();
  }

  private registerPendingPurchase(rollback: () => void): string | undefined {
    if (!this.networkManager?.isConnected || this.networkManager.getIsHost()) {
      return undefined;
    }
    if (this.pendingPurchases.size >= 16) {
      const oldestKey = this.pendingPurchases.keys().next().value;
      if (oldestKey) this.pendingPurchases.delete(oldestKey);
    }
    const txId = `tx-${++this.nextTxSeq}-${Math.random().toString(36).slice(2, 7)}`;
    this.pendingPurchases.set(txId, rollback);
    return txId;
  }

  public confirmPendingPurchase(txId?: string): void {
    if (txId) {
      this.pendingPurchases.delete(txId);
    }
  }

  public rollbackPendingPurchase(txId?: string): boolean {
    if (!txId) return false;
    const rollback = this.pendingPurchases.get(txId);
    if (!rollback) return false;
    this.pendingPurchases.delete(txId);
    rollback();
    this.refreshShopIfOpen();
    this.showToast('Ortak bakiye yetersiz — satın alma geri alındı', '#ff587a');
    return true;
  }

  private buyUpgrade(key: string) {
    if (!this.playerRef) return;
    const config = UPGRADES[key as UpgradeKey];
    if (!config) return;
    const currentTier = (this.playerRef.upgrades as any)[key] || 1;
    const nextTierConfig = config.levels.find(l => l.level === currentTier + 1);

    if (!nextTierConfig) return;
    if (this.playerRef.money < nextTierConfig.cost) return;

    const prevStats = {
      drillSpeed: this.playerRef.drillSpeed,
      maxFuel: this.playerRef.maxFuel,
      fuel: this.playerRef.fuel,
      maxCargo: this.playerRef.maxCargo,
      thrusterPower: this.playerRef.thrusterPower,
      radarRadius: this.playerRef.radarRadius,
      maxHull: this.playerRef.maxHull,
      hull: this.playerRef.hull
    };
    const consumedOres: OreDefinition[] = [];

    // Check required ores in cargo
    if (nextTierConfig.oreReqs) {
      for (const [oreId, reqCount] of Object.entries(nextTierConfig.oreReqs)) {
        const owned = this.playerRef.cargo.filter(o => o.id === oreId).length;
        if (owned < reqCount) {
          addFloatingText(this.playerRef.x + 19, this.playerRef.y - 14, `Yetersiz Hammadde!`, '#ef4444');
          return;
        }
      }
      // Consume required ores from cargo (keeping exact consumed copies for Co-op rejection rollback)
      for (const [oreId, reqCount] of Object.entries(nextTierConfig.oreReqs)) {
        let toRemove = reqCount;
        this.playerRef.cargo = this.playerRef.cargo.filter(o => {
          if (o.id === oreId && toRemove > 0) {
            toRemove--;
            consumedOres.push(o);
            return false;
          }
          return true;
        });
      }
    }

    this.playerRef.money -= nextTierConfig.cost;
    (this.playerRef.upgrades as any)[key] = nextTierConfig.level;
    sounds.playUpgradeSound();
    spawnSparkBurst(this.playerRef.x + 19, this.playerRef.y + 19, '#38bdf8', 16, 150);
    addFloatingText(
      this.playerRef.x + 19,
      this.playerRef.y - 16,
      `⚡ ${config.name} Sv.${nextTierConfig.level}!`,
      '#38bdf8'
    );

    switch (key) {
      case 'drill':
        this.playerRef.drillSpeed = nextTierConfig.value;
        break;
      case 'fuelTank':
        this.playerRef.maxFuel = nextTierConfig.value;
        this.playerRef.fuel = Math.min(
          this.playerRef.maxFuel,
          this.playerRef.fuel + (nextTierConfig.value - config.levels[currentTier - 1].value)
        );
        break;
      case 'cargo':
        this.playerRef.maxCargo = nextTierConfig.value;
        break;
      case 'engine':
        this.playerRef.thrusterPower = nextTierConfig.value;
        break;
      case 'radar':
        this.playerRef.radarRadius = nextTierConfig.value;
        break;
      case 'hull': {
        const oldMax = this.playerRef.maxHull;
        this.playerRef.maxHull = nextTierConfig.value;
        this.playerRef.hull = Math.min(
          this.playerRef.maxHull,
          this.playerRef.hull + (nextTierConfig.value - oldMax)
        );
        break;
      }
      case 'radiator':
        // Radiator level tier updated in playerRef.upgrades
        break;
    }

    const targetRef = this.playerRef;
    const txId = this.registerPendingPurchase(() => {
      (targetRef.upgrades as any)[key] = currentTier;
      targetRef.drillSpeed = prevStats.drillSpeed;
      targetRef.maxFuel = prevStats.maxFuel;
      targetRef.fuel = Math.min(prevStats.maxFuel, prevStats.fuel);
      targetRef.maxCargo = prevStats.maxCargo;
      targetRef.thrusterPower = prevStats.thrusterPower;
      targetRef.radarRadius = prevStats.radarRadius;
      targetRef.maxHull = prevStats.maxHull;
      targetRef.hull = Math.min(prevStats.maxHull, prevStats.hull);
      for (const ore of consumedOres) {
        if (targetRef.cargo.length < targetRef.maxCargo) {
          targetRef.cargo.push(ore);
        }
      }
    });

    emitGameEvent('polyminer:wallet-changed', {
      changeAmount: -nextTierConfig.cost,
      reason: `${config.name} Seviye ${nextTierConfig.level}`,
      txId
    });

    if (this.onStateChange) this.onStateChange();
    this.renderShopContent();
  }

  private buyConsumable(itemKey: keyof ConsumableInventory, count: number = 1) {
    if (!this.playerRef) return;
    const item = CONSUMABLES[itemKey];
    const result = buyConsumableItem(this.playerRef, itemKey, count);
    if (!result.ok) return;

    sounds.playSellSound();
    addFloatingText(this.playerRef.x + 19, this.playerRef.y - 14, `+${result.addedAmount} ${item.name}`, '#4ade80');

    const targetRef = this.playerRef;
    const addedAmount = result.addedAmount;
    const txId = this.registerPendingPurchase(() => {
      const cur = targetRef.inventory[itemKey] || 0;
      targetRef.inventory[itemKey] = Math.max(0, cur - addedAmount);
    });

    emitGameEvent('polyminer:wallet-changed', {
      changeAmount: -result.totalCost,
      reason: `${item.name} x${count}`,
      txId
    });

    if (this.onStateChange) this.onStateChange();
    this.renderShopContent();
  }

  private renderShopContent() {
    if (!this.playerRef) return;
    const player = this.playerRef;

    // 0. Update Shop Header Live Balance
    const formatShopMoney = (val: number) => {
      const rounded = Math.round(val * 100) / 100;
      return Number.isInteger(rounded) ? rounded.toLocaleString() : rounded.toFixed(2);
    };

    if (this.shopPlayerBalance && this.shopBalanceLabel && this.shopBalanceVal) {
      if (player.money < 0) {
        this.shopBalanceLabel.innerHTML = `${UI_ICONS.debt} <span>BORÇ:</span>`;
        this.shopBalanceLabel.style.color = '#ff7c98';
        this.shopBalanceVal.innerText = `-$${formatShopMoney(Math.abs(player.money))}`;
        this.shopBalanceVal.style.color = '#ff6b86';
        this.shopPlayerBalance.style.borderColor = 'rgba(255, 88, 122, 0.78)';
        this.shopPlayerBalance.style.boxShadow = '0 0 12px rgba(255, 88, 122, 0.28)';
      } else {
        this.shopBalanceLabel.innerHTML = `${UI_ICONS.coin} <span>KASA:</span>`;
        this.shopBalanceLabel.style.color = '#c2b2e0';
        this.shopBalanceVal.innerText = `$${formatShopMoney(player.money)}`;
        this.shopBalanceVal.style.color = '#ffda72';
        this.shopPlayerBalance.style.borderColor = 'rgba(255, 202, 74, 0.68)';
        this.shopPlayerBalance.style.boxShadow = '0 0 12px rgba(255, 202, 74, 0.16)';
      }
    }

    // 1. Mineral Sales Section
    const oreCounts: Record<string, { ore: OreDefinition; count: number }> = {};
    for (const ore of player.cargo) {
      if (!oreCounts[ore.id]) {
        oreCounts[ore.id] = { ore, count: 0 };
      }
      oreCounts[ore.id].count++;
    }

    const items = Object.values(oreCounts);
    const dinoBonus = player.discoveredRelics?.includes('dino_skull') ? 1.15 : 1.0;
    const baseCargoValue = items.reduce((sum, item) => sum + item.count * item.ore.value, 0);
    const totalCargoValue = Math.round(baseCargoValue * dinoBonus);

    if (items.length === 0) {
      this.shopOreList.innerHTML = `
        <div style="color:#9382b5; font-size:12px; padding:20px 0; text-align:center;">
          Kargo haznesi boş. Yeraltından cevher toplayarak dönün.
        </div>`;
      this.btnSellAll.disabled = true;
      this.btnSellAll.innerText = 'KARGO BOŞ ($0)';
      if (this.btnSellSafe) this.btnSellSafe.disabled = true;
      this.shopTotalValue.innerText = '$0';
    } else {
      let html = '';
      for (const item of items) {
        const lineTotal = item.count * item.ore.value;
        const lineBonus = Math.round(lineTotal * dinoBonus);
        const oreSpriteUrl = resolveAssetUrl(`assets/underground/ore-${item.ore.id.replace(/_/g, '-')}.png`);
        html += `
          <div class="ore-row">
            <div style="display:flex; align-items:center; gap:8px;">
              <img src="${oreSpriteUrl}" alt="${escapeHtml(item.ore.name)}" class="ore-sprite-thumb" onerror="this.style.display='none';this.nextElementSibling.style.display='inline-flex';" />
              <span style="display:none;align-items:center;">${renderPolygonSvg(item.ore.sides, item.ore.color, 20)}</span>
              <div>
                <div style="font-family:var(--font-display);font-weight:700;letter-spacing:0.5px;color:${item.ore.color};">${item.ore.name}</div>
                <div style="color:#a899c8;font-family:var(--font-mono);font-size:10px;">${item.count}× · $${item.ore.value}</div>
              </div>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="color:#ffda68; font-family:var(--font-mono); font-weight:700;">$${lineBonus}</span>
              <button class="btn-sell-single-ore" data-ore-id="${item.ore.id}" title="${item.ore.name} türünün tamamını sat">
                SAT
              </button>
            </div>
          </div>`;
      }
      this.shopOreList.innerHTML = html;
      this.shopTotalValue.innerText = dinoBonus > 1 ? `$${totalCargoValue} (+%15 Müze)` : `$${totalCargoValue}`;
      this.btnSellAll.disabled = false;
      this.btnSellAll.innerText = `TÜMÜNÜ SAT (+$${totalCargoValue})`;
      if (this.btnSellSafe) this.btnSellSafe.disabled = false;
    }

    // 2. Upgrades Section
    let upgradesHtml = '';
    for (const [key, config] of Object.entries(UPGRADES)) {
      const currentLevel = (player.upgrades as any)[key] || 1;
      const currentLevelInfo = config.levels[currentLevel - 1];
      const nextLevelInfo = config.levels[currentLevel];
      const isMax = !nextLevelInfo;
      const upgradeIcon = UI_ICONS[key as keyof typeof UI_ICONS] || '';

      let hasOres = true;
      let oreReqHtml = '';
      if (nextLevelInfo && nextLevelInfo.oreReqs) {
        const badges: string[] = [];
        for (const [oreId, reqCount] of Object.entries(nextLevelInfo.oreReqs)) {
          const ownedCount = player.cargo.filter(o => o.id === oreId).length;
          const oreDef = ORES.find(o => o.id === oreId);
          const oreName = oreDef ? oreDef.name : oreId;
          const orePoly = oreDef ? renderPolygonSvg(oreDef.sides, oreDef.color, 14) : '';
          const isMet = ownedCount >= reqCount;
          if (!isMet) hasOres = false;
          const badgeColor = isMet ? '#4cf5c8' : '#ff8aa0';
          const borderColor = isMet ? 'rgba(60, 245, 200, 0.50)' : 'rgba(255, 88, 122, 0.55)';
          badges.push(`<span class="ore-req-chip" style="color:${badgeColor}; border:1px solid ${borderColor};">${orePoly} ${reqCount}× ${oreName} (${ownedCount}/${reqCount})</span>`);
        }
        oreReqHtml = `
          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:5px; margin-top:4px;">
            <span style="font-size:10px; color:#a899c8;">Gereken:</span>
            ${badges.join(' ')}
          </div>`;
      }
      const canAfford = !isMax && player.money >= nextLevelInfo.cost && hasOres;

      upgradesHtml += `
        <div class="upgrade-card ${isMax ? 'maxed' : ''}">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
            <div>
              <div class="upgrade-name-row">
                ${upgradeIcon} <span>${config.name}</span>
                ${renderLevelSegmentsHtml(currentLevel, config.levels.length)}
                <span class="level-badge">SV.${currentLevel}/${config.levels.length}</span>
              </div>
              <div style="font-size:11px; color:#b8aad6; margin-top:2px;">
                ${config.desc}
              </div>
            </div>
            <div>
              ${
                isMax
                  ? `<button class="btn-upgrade" disabled>MAKS</button>`
                  : `<button class="btn-upgrade ${canAfford ? 'can-buy' : ''}" data-key="${key}" ${canAfford ? '' : 'disabled'} title="${!hasOres ? 'Kargoda gereken cevher eksik!' : player.money < nextLevelInfo.cost ? 'Yetersiz bakiye!' : 'Yükselt'}">
                      $${nextLevelInfo.cost}
                    </button>`
              }
            </div>
          </div>
          ${oreReqHtml}
          <div class="stat-comparison" style="margin-top:4px;">
            <span>Mevcut: <strong style="color:#f4ecff;">${currentLevelInfo.label}</strong></span>
            ${
              !isMax
                ? `<span>→ Sonraki: <strong style="color:#4cf5c8;">${nextLevelInfo.label}</strong></span>`
                : `<span style="color:#ffda68; font-weight:700;">MAKSİMUM SEVİYE</span>`
            }
          </div>
        </div>`;
    }
    this.upgradesContainer.innerHTML = upgradesHtml;

    // 3. Consumables Section (rendered in grid)
    const consumableIconMap: Record<string, string> = {
      fuelCanister: UI_ICONS.fuel,
      repairKit: UI_ICONS.repair,
      teleporter: UI_ICONS.teleporter,
      dynamite: UI_ICONS.dynamite,
      elevatorRails: UI_ICONS.rail
    };
    let consumablesHtml = `
      <div style="display:grid; grid-template-columns: repeat(2, 1fr); gap:8px; margin-top:4px;">
    `;
    for (const [key, item] of Object.entries(CONSUMABLES)) {
      const canAfford = player.money >= item.cost;
      const owned = (player.inventory as any)[key] || 0;
      const cIcon = consumableIconMap[key] || '';

      let actionButtons = '';
      if (key === 'elevatorRails') {
        const canAfford10 = player.money >= item.cost * 10;
        actionButtons = `
          <div style="display:flex; gap:6px; margin-top:2px;">
            <button class="btn-upgrade ${canAfford ? 'can-buy' : ''}" data-consumable="${key}" data-count="1" ${canAfford ? '' : 'disabled'} style="flex:1; text-align:center; padding:5px 4px;">
              1× $${item.cost}
            </button>
            <button class="btn-upgrade btn-upgrade-pack ${canAfford10 ? 'can-buy' : ''}" data-consumable="${key}" data-count="10" ${canAfford10 ? '' : 'disabled'} style="flex:1; text-align:center; padding:5px 4px;">
              10× $${item.cost * 10}
            </button>
          </div>
        `;
      } else {
        actionButtons = `
          <button class="btn-upgrade ${canAfford ? 'can-buy' : ''}" data-consumable="${key}" data-count="1" ${canAfford ? '' : 'disabled'} style="width:100%; text-align:center;">
            AL · $${item.cost}
          </button>
        `;
      }

      const isElevator = key === 'elevatorRails';
      consumablesHtml += `
        <div class="consumable-card" ${isElevator ? 'style="grid-column: span 2;"' : ''}>
          <div style="display:flex; justify-content:space-between; align-items:center; font-family:var(--font-display); font-weight:700; font-size:11.5px; letter-spacing:0.4px; color:#f6effc;">
            <span style="display:inline-flex; align-items:center; gap:5px;">${cIcon} [${item.key}] ${item.name}</span>
            <span style="color:#6ef6ff; font-family:var(--font-mono); font-variant-numeric:tabular-nums;">×${owned}</span>
          </div>
          <div style="font-size:10.5px; color:#a899c8; margin:3px 0 7px 0;">${item.desc}</div>
          ${actionButtons}
        </div>
      `;
    }
    consumablesHtml += `</div>`;
    this.consumablesContainer.innerHTML = consumablesHtml;

    // Attach listeners
    this.shopOreList.querySelectorAll('.btn-sell-single-ore[data-ore-id]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const oreId = (e.currentTarget as HTMLElement).getAttribute('data-ore-id');
        if (oreId) this.sellOreType(oreId);
      });
    });

    this.upgradesContainer.querySelectorAll('.btn-upgrade[data-key]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const key = (e.currentTarget as HTMLElement).getAttribute('data-key');
        if (key) this.buyUpgrade(key);
      });
    });

    this.consumablesContainer.querySelectorAll('.btn-upgrade[data-consumable]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const target = e.currentTarget as HTMLElement;
        const key = target.getAttribute('data-consumable') as keyof ConsumableInventory;
        const count = parseInt(target.getAttribute('data-count') || '1', 10);
        if (key) this.buyConsumable(key, count);
      });
    });
  }

  private renderMuseumContent(): void {
    if (!this.playerRef || !this.museumModalContent) return;
    const player = this.playerRef;
    const discovered = player.discoveredRelics || [];
    const hasCore = !!player.hasAncientCore;
    const allRelics = Object.values(RELIC_DEFINITIONS);
    const fossilsCollected = discovered.length >= allRelics.length;
    const portalCount = discovered.length + (hasCore ? 1 : 0);
    const portalReady = fossilsCollected && hasCore;

    if (this.museumProgressBadge) {
      this.museumProgressBadge.textContent = `${portalCount}/${TOTAL_PORTAL_RELICS} MÜHÜRLENDİ`;
    }

    // 6-ray star coordinates in a 760x420 SVG stage (center: 380, 210)
    const nodePositions = [
      { x: 380, y: 46, cls: 'pos-top' },
      { x: 642, y: 126, cls: 'pos-tr' },
      { x: 642, y: 294, cls: 'pos-br' },
      { x: 380, y: 374, cls: 'pos-bot' },
      { x: 118, y: 294, cls: 'pos-bl' },
      { x: 118, y: 126, cls: 'pos-tl' }
    ];

    const beamSvgLines = allRelics.map((relic, i) => {
      const pos = nodePositions[i];
      const isFound = discovered.includes(relic.id);
      const delay = (i * 0.07).toFixed(2);
      if (isFound) {
        return `
          <line class="museum-beam-glow" x1="380" y1="210" x2="${pos.x}" y2="${pos.y}" stroke="${relic.color}" stroke-width="8" stroke-opacity="0.25" style="--beam-delay:${delay}s;" />
          <line class="museum-beam-line active" x1="380" y1="210" x2="${pos.x}" y2="${pos.y}" stroke="${relic.color}" stroke-width="2.2" style="--beam-delay:${delay}s;" />
        `;
      }
      return `<line class="museum-beam-line locked" x1="380" y1="210" x2="${pos.x}" y2="${pos.y}" stroke="rgba(130,110,175,0.45)" stroke-width="1.5" stroke-dasharray="5 5" style="--beam-delay:${delay}s;" />`;
    }).join('');

    const relicNodesHtml = allRelics.map((relic, i) => {
      const pos = nodePositions[i];
      const isFound = discovered.includes(relic.id);
      const spriteUrl = resolveAssetUrl(`assets/underground/relic-${relic.id.replace(/_/g, '-')}.png`);
      const delay = (0.12 + i * 0.07).toFixed(2);
      if (isFound) {
        return `
          <div class="museum-star-node unlocked ${pos.cls}" style="--node-accent:${relic.color}; --node-delay:${delay}s;">
            <div class="relic-sprite-frame">
              <img src="${spriteUrl}" alt="${escapeHtml(relic.name)}" class="relic-sprite-img" onerror="this.style.display='none';this.nextElementSibling.style.display='inline-flex';" />
              <span style="display:none;align-items:center;justify-content:center;">${renderRelicSvg(relic.id, 30)}</span>
            </div>
            <div class="star-node-info">
              <div class="star-node-arm" style="color:${relic.color};">KOL #${i + 1} · AKTİF</div>
              <div class="star-node-name">${escapeHtml(relic.name)}</div>
              <div class="star-node-buff">${escapeHtml(relic.buffLabel)}</div>
            </div>
          </div>
        `;
      }
      return `
        <div class="museum-star-node locked ${pos.cls}" style="--node-delay:${delay}s;">
          <div class="relic-sprite-frame locked-frame">
            <img src="${spriteUrl}" alt="" class="relic-sprite-img relic-silhouette" onerror="this.style.display='none';this.nextElementSibling.style.display='inline-flex';" />
            <span style="display:none;align-items:center;justify-content:center;">${UI_ICONS.lock}</span>
          </div>
          <div class="star-node-info">
            <div class="star-node-arm">KOL #${i + 1} · BEKLİYOR</div>
            <div class="star-node-name">Gizli Fosil</div>
            <div class="star-node-depth">${relic.minDepth}m – ${relic.maxDepth}m · Radar Sv.3+</div>
          </div>
        </div>
      `;
    }).join('');

    const coreSpriteUrl = resolveAssetUrl('assets/underground/ore-ancient-core.png');
    const segmentsHtml = Array.from({ length: TOTAL_PORTAL_RELICS }, (_, idx) => {
      const filled = idx < portalCount;
      const isCoreSeg = idx === TOTAL_PORTAL_RELICS - 1 && hasCore;
      return `<span class="portal-seg ${filled ? 'filled' : ''} ${isCoreSeg ? 'core-seg' : ''}"></span>`;
    }).join('');

    const curatorBlock = fossilsCollected
      ? (!player.museumRewardClaimed
        ? `<button class="btn-primary btn-claim-museum">${UI_ICONS.trophy} <span>KÜRATÖR ÖDÜLÜ (+$${MUSEUM_CURATOR_REWARD.toLocaleString()})</span></button>`
        : `<span class="museum-curator-done">${UI_ICONS.check} Küratör Ödülü Alındı</span>`)
      : '';

    const museumHtml = `
      <div class="museum-star-stage ${portalReady ? 'portal-ready' : ''}">
        <svg class="museum-beam-svg" viewBox="0 0 760 420" preserveAspectRatio="none" aria-hidden="true">
          <circle cx="380" cy="210" r="168" fill="none" stroke="rgba(44,242,255,0.18)" stroke-width="1.1" stroke-dasharray="6 6" />
          <circle cx="380" cy="210" r="98" fill="none" stroke="rgba(255,190,59,0.20)" stroke-width="1.1" />
          ${beamSvgLines}
        </svg>

        ${relicNodesHtml}

        <div class="museum-core-hub ${hasCore ? 'unlocked' : 'locked'}">
          <div class="museum-core-ring">
            <img src="${coreSpriteUrl}" alt="Kadim Çekirdek" class="museum-core-img ${hasCore ? '' : 'relic-silhouette'}" onerror="this.style.display='none';" />
          </div>
          <div class="museum-core-kicker">7. MERKEZ ANAHTAR</div>
          <div class="museum-core-title">KADİM ÇEKİRDEK</div>
          <div class="museum-core-sub">${hasCore ? 'MÜHÜRLENDİ' : '550m · Magma Çekirdeği'}</div>
        </div>
      </div>

      <div class="museum-portal-bar ${portalReady ? 'ready' : ''}">
        <div class="museum-portal-status">
          <div class="museum-portal-label">SATÜRN PORTAL ENERJİSİ: <strong>${portalCount} / ${TOTAL_PORTAL_RELICS}</strong></div>
          <div class="museum-portal-desc">${portalReady ? 'Tüm 7 kalıntı hizalandı! Müze küresi gökyüzündeki halkalı gezegene ışınlanmaya hazır.' : '6 kadim fosil + 7. merkez Kadim Çekirdek tamamlandığında Satürn ışınlanma kapısı açılır.'}</div>
          <div class="museum-portal-segs">${segmentsHtml}</div>
        </div>
        <div class="museum-portal-actions">
          ${curatorBlock}
          <button class="btn-primary btn-saturn-warp" ${portalReady ? '' : 'disabled'}>
            ${UI_ICONS.rocket} <span>${portalReady ? "SATÜRN'E IŞINLAN" : `SATÜRN PORTALI (${portalCount}/7)`}</span>
          </button>
        </div>
      </div>
    `;

    this.museumModalContent.innerHTML = museumHtml;

    const btnClaim = this.museumModalContent.querySelector('.btn-claim-museum');
    if (btnClaim) {
      btnClaim.addEventListener('click', () => {
        if (player.museumRewardClaimed) return;
        emitGameEvent('polyminer:museum-claim');
        if (this.onStateChange) this.onStateChange();
        this.refreshShopIfOpen();
      });
    }

    const btnWarp = this.museumModalContent.querySelector('.btn-saturn-warp');
    if (btnWarp && portalReady) {
      btnWarp.addEventListener('click', () => {
        this.hideMuseum();
        emitGameEvent('polyminer:saturn-warp');
      });
    }
  }

  private renderHelpOreTable() {
    let html = `
      <div style="margin-bottom:8px; font-weight:bold; font-size:11px; color:#94a3b8; text-transform:uppercase;">
        <span style="display:inline-flex; align-items:center; gap:5px;">${renderPolygonSvg(8, '#38bdf8', 14)} Maden Değer & Sertlik Tablosu</span>
      </div>
      <table class="help-table">
        <thead>
          <tr>
            <th>Maden</th>
            <th>Çokgen</th>
            <th>Değer</th>
            <th>Derinlik</th>
          </tr>
        </thead>
        <tbody>
    `;

    for (const ore of ORES) {
      const depthM = Math.max(0, (ore.minDepth - 3) * 2);
      html += `
        <tr>
          <td><strong style="color:${ore.color};">${ore.name}</strong></td>
          <td><span style="display:inline-flex; align-items:center; gap:5px;">${renderPolygonSvg(ore.sides, ore.color, 18)} <span>${ore.sides}G</span></span></td>
          <td style="color:#facc15; font-weight:bold; font-variant-numeric:tabular-nums;">$${ore.value}</td>
          <td style="font-variant-numeric:tabular-nums;">${depthM}m+</td>
        </tr>
      `;
    }

    html += `</tbody></table>`;

    // Add Geologic Biomes Summary with Tiers (Phase 5 Zero-Emoji)
    html += `
      <div class="help-subhead">
        ${UI_ICONS.layers} <span>JEOLOJİK BİYOM KATMANLARI &amp; KADEME</span>
      </div>
      <div style="display:flex; flex-direction:column; gap:5px;">
    `;

    for (const biome of BIOMES) {
      html += `
        <div class="help-biome-row">
          <span><strong style="color:${biome.dirtColor};">■</strong> ${biome.name}</span>
          <span style="font-family:var(--font-display); font-size:10.5px; color:#6ef6ff; font-weight:700;">KADEME ${biome.tier}</span>
          <span style="font-family:var(--font-mono); font-size:10px; color:#a899c8;">${(biome.startRow - 3) * 2}m – ${(biome.endRow - 3) * 2}m</span>
        </div>
      `;
    }
    html += `</div>`;

    // Add Hazard Blocks & Mechanics Warning (Zero-Emoji)
    html += `
      <div class="help-subhead" style="color:#ff8aa0;">
        ${UI_ICONS.alert} <span>YERALTI DİNAMİKLERİ &amp; KURALLAR</span>
      </div>
      <div style="display:flex; flex-direction:column; gap:6px; font-size:11px; color:#d2c4ec; line-height:1.5;">
        <div><strong class="hl-cyan">Matkap Seviyesi vs. Biyom Kademesi:</strong>
          <br/>• <em>drillTier &gt;= blockTier:</em> Tam hızda kazı (%100) + her üst seviye için +%25 hız bonusu.
          <br/>• <em>drillTier == blockTier - 1:</em> <strong>Zorlanarak Kazı:</strong> Yarı hızda (%50) kazarsın ve 2.5× daha fazla hararet üretirsin.
          <br/>• <em>drillTier &lt; blockTier - 1:</em> <strong>Kilitli (Kazılamaz):</strong> Matkap seker ve uyarı verir.
          <br/>• <strong>Sert Kaya (Rock):</strong> Bulunduğu biyomun 1 kademe üstü (Tier + 1) sayılır. 550m Kadim Çekirdek Tier 5'tir.
        </div>
        <div><strong class="hl-amber">Hibrit Geliştirme (Nakit + Ham Cevher):</strong>
          <br/>• Seviye 2: Nakit + 2× Demir · Seviye 3: Nakit + 3× Gümüş
          <br/>• Seviye 4: Nakit + 3× Altın · Seviye 5: Modüle göre Altın / Zümrüt / Elmas karışımı
          <br/>• <strong>Biyom Ayrımı:</strong> Bakır, Demir ve Gümüş 3. ve 4. katmanda çıkmaz; derin damar ve elmas jeodları ağırlıklı olarak kanatlardadır.
          <br/>• Geliştirme yapıldığında kargodaki cevherler tüketilir. Atölyede <em>Üretim Haricini Sat</em> ile gerekenleri koruyabilirsiniz.
        </div>
        <div><strong class="hl-crimson">Aktif Hararet (%0 – %100):</strong> Kazı, roket, 4. katman ortam ısısı ve yakın Magma taşları motoru ısıtır.
          <br/>• <strong>Termal Overdrive (%75–%99):</strong> Matkap +%25 ekstra hız bonusu kazanır.
          <br/>• <strong>Hararet Kilidi (%100):</strong> Motor 2.5s kilitlenir, 15 gövde hasarı verir ve zorunlu soğumaya geçer.
          <br/>• <strong>Soğutma:</strong> Kazı/roketi durdurunca radyatör soğutur; <strong>[T] Tamir Kiti</strong> veya İkmal İstasyonu harareti sıfırlar.
        </div>
        <div><strong class="hl-magenta">İkmal &amp; Asansör Sınırı:</strong> Yüzeyde yakıt $1.00/L, tamir $1.20/HP'dir. <strong>[C] Asansör Rayı</strong> 1–3. katmanda serbesttir, ancak 4. Katman Magma Çekirdeği'nde (406m+) aşırı ısı nedeniyle kurulamaz.</div>
        <div><strong class="hl-mint">Sıkışmış Gaz (Gas Pocket):</strong> Kazılınca patlar (-${GAS_POCKET_BASE_DAMAGE} Gövde &amp; +${GAS_POCKET_HEAT_SPIKE} Hararet).</div>
        <div><strong class="hl-crimson">Magma Taşı (Magma Rock):</strong> -${MAGMA_ROCK_BASE_DAMAGE} Gövde hasarı ve +${MAGMA_ROCK_HEAT_SPIKE} Hararet sıçraması verir; yakınında durmak motoru ısıtır.</div>
        <div><strong class="hl-amber">Kadim Fosiller &amp; Müze:</strong> Fosiller dünya haritasında kanatlara önceden gömülüdür. Radar Sv.3+ yakındaki gömülü fosilleri sis altından parıltıyla işaretler; 6/6 tamamlayınca +$${MUSEUM_CURATOR_REWARD.toLocaleString()} küratör ödülü açılır.</div>
        <div><strong class="hl-magenta">Kadim Çekirdek &amp; Zırhlı Oda:</strong> Eksen dışı bir kanatta kırılmaz <strong>Temel Kaya (Bedrock)</strong> ile mühürlüdür ve dinamite bağışıktır. İçe bakan yan duvardaki 2 blokluk Magma kapısından girilir; Radar Sv.4–5 sismik yön sinyali verir (+$50,000 &amp; Zafer).</div>
        <div><strong class="hl-cyan">Otomatik Kayıt:</strong> İlerlemeniz her 5 saniyede bir ve Atölyeden çıkıldığında otomatik kaydedilir.</div>
      </div>
    `;

    this.helpOreTable.innerHTML = html;
  }

  // --- TOAST NOTIFICATIONS ---
  public showToast(message: string, color: string = '#38bdf8', durationMs: number = 3500): void {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.style.cssText = 'position:fixed; top:50px; left:50%; transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:6px; z-index:99999; pointer-events:none;';
      document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.style.cssText = `
      background: rgba(22, 12, 42, 0.95);
      border: 1.3px solid ${color};
      color: #f8f2ff;
      padding: 8px 16px;
      border-radius: 3px;
      font-family: var(--font-display);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.6px;
      box-shadow: 0 8px 24px rgba(8, 3, 20, 0.80), inset 0 1px 0 rgba(255, 232, 250, 0.10);
      backdrop-filter: blur(8px);
      transition: opacity 0.28s ease, transform 0.28s ease;
      opacity: 0;
      transform: translateY(-8px);
      max-width: 90vw;
      text-align: center;
    `;
    toast.innerText = message;
    container.appendChild(toast);

    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
    });

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-8px)';
      setTimeout(() => toast.remove(), 300);
    }, durationMs);
  }

  // --- VICTORY MODAL ---
  public showVictory(playTime: number, player: PlayerExtendedState, winnerName?: string) {
    this.isVictoryVisible = true;
    const mins = Math.floor(playTime / 60);
    const secs = Math.floor(playTime % 60);
    const timeFormatted = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;

    if (this.victoryTime) this.victoryTime.innerText = timeFormatted;
    if (this.victoryMoney) this.victoryMoney.innerText = `$${player.money.toLocaleString()}`;
    if (this.victoryCargo) this.victoryCargo.innerText = `${player.cargo.length} / ${player.maxCargo}`;

    const victoryTitle = document.getElementById('victory-title');
    const victoryDesc = document.getElementById('victory-desc');
    if (winnerName && victoryTitle) {
      victoryTitle.innerText = `SATÜRN PORTALI [${winnerName.toUpperCase()}] ÖNCÜLÜĞÜNDE AÇILDI`;
      if (victoryDesc) {
        victoryDesc.innerHTML = `6 kadim fosil ve 7. merkez <strong class="hl-magenta">Kadim Çekirdek</strong> Müze küresinde birleşti; ekip gökyüzündeki halkalı gezegen <strong class="hl-cyan">Satürn</strong>'e başarıyla ışınlandı!`;
      }
    } else if (victoryTitle) {
      victoryTitle.innerText = `SATÜRN'E IŞINLANMA BAŞARILI`;
      if (victoryDesc) {
        victoryDesc.innerHTML = `6 kadim fosil ve 7. merkez anahtar <strong class="hl-magenta">Kadim Çekirdek</strong> Müze küresinde hizalandı.<br/>Işık köprüsü gökyüzündeki halkalı gezegen <strong class="hl-cyan">Satürn</strong>'e ulaştı — yolculuk tamamlandı!`;
      }
    }

    if (this.victoryModal) {
      this.victoryModal.style.display = 'flex';
    }
  }

  public hideVictory() {
    this.isVictoryVisible = false;
    if (this.victoryModal) {
      this.victoryModal.style.display = 'none';
    }
  }

  public isVictoryOpen(): boolean {
    return this.isVictoryVisible;
  }

  // --- CO-OP MODAL & MULTIPLAYER LOBBY ---
  public isCoopOpen(): boolean {
    return this.isCoopVisible;
  }

  public showCoop() {
    this.isCoopVisible = true;
    if (this.coopModal) this.coopModal.style.display = 'flex';
    this.renderCoopUI();
  }

  public hideCoop() {
    this.isCoopVisible = false;
    if (this.coopModal) this.coopModal.style.display = 'none';
  }

  public toggleCoop() {
    if (this.isCoopVisible) this.hideCoop();
    else this.showCoop();
  }

  public initCoop(network: NetworkManager) {
    this.networkManager = network;

    if (this.playerRef) {
      this.playerRef.name = network.localName;
      this.playerRef.color = network.localColor;
    }

    // Bind nickname input
    if (this.coopNicknameInput) {
      this.coopNicknameInput.value = network.localName;
      this.coopNicknameInput.addEventListener('input', () => {
        const val = this.coopNicknameInput!.value.trim().slice(0, 16) || 'Madenci';
        network.setProfile(val, network.localColor);
        if (this.playerRef) this.playerRef.name = val;
      });
    }

    // Render 5 color swatches
    this.renderColorSwatches();

    // Bind Host Room button
    if (this.btnCoopCreateRoom) {
      this.btnCoopCreateRoom.addEventListener('click', () => {
        if (!this.networkManager) return;
        if (this.networkManager.isConnected && !this.networkManager.getIsHost()) {
          this.showToast('Oda kurmadan önce mevcut odadan ayrılın', '#ffbe3b');
          return;
        }
        this.btnCoopCreateRoom!.disabled = true;
        this.btnCoopCreateRoom!.innerText = 'ODA OLUŞTURULUYOR...';

        this.networkManager.createRoom(
          (code) => {
            emitGameEvent('polyminer:host-started');
            this.btnCoopCreateRoom!.disabled = false;
            this.btnCoopCreateRoom!.innerText = 'YENİ ODA KUR (HOST)';
            if (this.coopHostInfo) this.coopHostInfo.style.display = 'block';
            if (this.coopDisplayRoomCode) this.coopDisplayRoomCode.innerText = code;
            if (this.coopDisconnectContainer) this.coopDisconnectContainer.style.display = 'block';
            this.showToast(`Oda kuruldu: ${code}`, '#34f5c5');
          },
          (err) => {
            this.btnCoopCreateRoom!.disabled = false;
            this.btnCoopCreateRoom!.innerText = 'YENİ ODA KUR (HOST)';
            this.showToast(`Oda kurulamadı: ${err?.type || 'Bağlantı hatası'}`, '#ff587a');
          }
        );
      });
    }

    // Bind Copy Code button
    if (this.btnCoopCopyCode) {
      this.btnCoopCopyCode.addEventListener('click', () => {
        const code = this.coopDisplayRoomCode?.innerText;
        if (code) {
          navigator.clipboard.writeText(code).then(() => {
            this.showToast(`Oda kodu kopyalandı: ${code}`, '#34f5c5');
          }).catch(() => {
            this.showToast(`Oda Kodu: ${code}`, '#6ef6ff');
          });
        }
      });
    }

    // Bind Join Room button
    if (this.btnCoopJoinRoom && this.coopJoinInput) {
      this.btnCoopJoinRoom.addEventListener('click', () => {
        const inputVal = this.coopJoinInput!.value.trim();
        if (!inputVal) {
          this.showToast('Lütfen bir oda kodu girin', '#ffbe3b');
          return;
        }

        this.btnCoopJoinRoom!.disabled = true;
        this.btnCoopJoinRoom!.innerText = 'BAĞLANIYOR...';

        // Pre-save solo game before connecting to any remote host
        emitGameEvent('polyminer:pre-join');

        this.networkManager!.joinRoom(
          inputVal,
          () => {
            this.btnCoopJoinRoom!.disabled = false;
            this.btnCoopJoinRoom!.innerText = 'BAĞLAN';
            if (this.coopDisconnectContainer) this.coopDisconnectContainer.style.display = 'block';
            if (this.coopHostInfo) this.coopHostInfo.style.display = 'none';
            this.showToast('Odaya bağlanıldı', '#34f5c5');
          },
          (err) => {
            this.btnCoopJoinRoom!.disabled = false;
            this.btnCoopJoinRoom!.innerText = 'BAĞLAN';
            const msg = err?.type === 'invalid-room-code'
              ? 'Geçersiz oda kodu (Örn: A7K9M2 veya POLY-A7K9M2)'
              : `Odaya bağlanılamadı (${err?.type || 'Hata'})`;
            this.showToast(msg, err?.type === 'invalid-room-code' ? '#ffbe3b' : '#ff587a');
          }
        );
      });
    }

    // Bind Disconnect button
    if (this.btnCoopDisconnect) {
      this.btnCoopDisconnect.addEventListener('click', () => {
        const isHost = this.networkManager?.getIsHost();
        this.networkManager?.disconnect();
        if (this.coopHostInfo) this.coopHostInfo.style.display = 'none';
        if (this.coopDisconnectContainer) this.coopDisconnectContainer.style.display = 'none';
        if (isHost) {
          this.showToast('Oda kapatıldı', '#b8aad6');
        }
      });
    }
  }

  private renderColorSwatches() {
    if (!this.coopColorSelector || !this.networkManager) return;
    this.coopColorSelector.innerHTML = '';

    for (const color of CHASSIS_COLORS) {
      const swatch = document.createElement('div');
      swatch.className = `color-swatch ${this.networkManager.localColor === color.hex ? 'active' : ''}`;
      swatch.style.backgroundColor = color.hex;
      swatch.title = `${color.name} Şasi`;
      swatch.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block; pointer-events:none;">
          <!-- Drill Collar -->
          <rect x="5" y="2" width="10" height="2.2" rx="0.5" fill="#0f172a" />
          <!-- Conical Drill Bit -->
          <path d="M 5 4.2 L 15 4.2 L 10 17.8 Z" fill="#0f172a" stroke="#0f172a" stroke-width="0.4" stroke-linejoin="round" />
          <!-- Spiral Grooves (White/Silver highlights like in-game) -->
          <path d="M 6.2 7 L 13.8 8.2" stroke="#f8fafc" stroke-width="1.15" stroke-linecap="round" />
          <path d="M 7.2 10.2 L 12.8 11.4" stroke="#f8fafc" stroke-width="1.15" stroke-linecap="round" />
          <path d="M 8.2 13.4 L 11.8 14.4" stroke="#f8fafc" stroke-width="1.15" stroke-linecap="round" />
          <!-- Tip Glint -->
          <circle cx="10" cy="17.2" r="0.75" fill="#ffffff" />
        </svg>
      `;

      swatch.addEventListener('click', () => {
        if (!this.networkManager) return;
        this.networkManager.setProfile(this.networkManager.localName, color.hex);
        if (this.playerRef) this.playerRef.color = color.hex;

        const all = this.coopColorSelector?.querySelectorAll('.color-swatch');
        all?.forEach(s => s.classList.remove('active'));
        swatch.classList.add('active');
        this.showToast(`Şasi Rengi: ${color.name}`, color.hex, 1800);
      });

      this.coopColorSelector.appendChild(swatch);
    }
  }

  private renderCoopUI() {
    if (!this.networkManager) return;
    if (this.coopNicknameInput) {
      this.coopNicknameInput.value = this.networkManager.localName;
    }
    this.renderColorSwatches();

    if (this.networkManager.isConnected) {
      if (this.coopDisconnectContainer) this.coopDisconnectContainer.style.display = 'block';
      if (this.networkManager.getIsHost() && this.coopHostInfo && this.networkManager.getRoomCode()) {
        const code = this.networkManager.getRoomCode()!;
        this.coopHostInfo.style.display = 'block';
        if (this.coopDisplayRoomCode) {
          this.coopDisplayRoomCode.innerText = code.startsWith('POLY-') ? code : `POLY-${code}`;
        }
      }
    } else {
      if (this.coopDisconnectContainer) this.coopDisconnectContainer.style.display = 'none';
      if (this.coopHostInfo) this.coopHostInfo.style.display = 'none';
    }
  }

  public updateCoopHUD(statusText: string, isConnected: boolean, peerCount: number) {
    if (this.coopStatusBadge) {
      this.coopStatusBadge.innerText = `Durum: ${statusText}`;
      this.coopStatusBadge.style.color = isConnected ? '#4cf5c8' : '#c2b2e0';
      this.coopStatusBadge.style.background = isConnected ? 'rgba(14, 72, 68, 0.56)' : 'rgba(38, 22, 66, 0.80)';
      this.coopStatusBadge.style.border = isConnected ? '1px solid rgba(52, 245, 197, 0.65)' : '1px solid rgba(168, 136, 214, 0.30)';
    }

    if (this.btnOpenCoop) {
      if (isConnected && this.networkManager?.getRoomCode()) {
        const code = this.networkManager.getRoomCode()!;
        const displayCode = code.startsWith('POLY-') ? code : `POLY-${code}`;
        this.btnOpenCoop.innerHTML = `${UI_ICONS.coopOnline}<span>${escapeHtml(displayCode)} (${peerCount})</span>`;
        this.btnOpenCoop.style.borderColor = 'rgba(52, 245, 197, 0.78)';
        this.btnOpenCoop.style.color = '#4cf5c8';
        this.btnOpenCoop.style.background = 'rgba(16, 86, 78, 0.56)';
        this.btnOpenCoop.style.boxShadow = '0 0 10px rgba(52, 245, 197, 0.32)';
      } else {
        this.btnOpenCoop.innerHTML = `${UI_ICONS.coop}<span>CO-OP</span>`;
        this.btnOpenCoop.style.borderColor = 'rgba(44, 242, 255, 0.68)';
        this.btnOpenCoop.style.color = '#7ef6ff';
        this.btnOpenCoop.style.background = 'rgba(12, 74, 98, 0.56)';
        this.btnOpenCoop.style.boxShadow = 'none';
      }
    }
  }

  public updateCoopRoster(roster: RosterPlayer[]) {
    if (!this.coopRosterList) return;
    if (roster.length === 0) {
      this.coopRosterList.innerHTML = `
        <div style="color:#9382b5; font-size:11.5px; text-align:center; padding:12px;">
          Henüz bağlı oyuncu yok.
        </div>
      `;
      return;
    }

    const localId = this.networkManager?.getLocalId();
    let html = '';
    for (const p of roster) {
      const isMe = localId ? p.id === localId : this.networkManager?.localName === p.name;
      const safeColor = sanitizeColor(p.color, '#2cf2ff');
      const safeName = escapeHtml(sanitizeName(p.name, 'Misafir'));
      html += `
        <div class="roster-card" style="border-left: 3px solid ${safeColor};">
          <div style="display:flex; align-items:center; gap:8px;">
            <div style="width:11px; height:11px; border-radius:50%; background:${safeColor}; box-shadow:0 0 6px ${safeColor};"></div>
            <strong style="color:#f6effc;">${safeName} ${isMe ? '(Sen)' : ''}</strong>
          </div>
          <div style="display:flex; align-items:center; gap:6px;">
            ${p.isHost ? '<span style="background:rgba(16,118,148,0.85); border:1px solid rgba(74,242,255,0.68); color:#e6fcff; font-family:var(--font-display); font-size:9px; letter-spacing:0.6px; padding:1px 6px; border-radius:2px; font-weight:700;">HOST</span>' : '<span style="background:rgba(48,28,84,0.85); border:1px solid rgba(168,136,214,0.35); color:#c2b2e0; font-family:var(--font-display); font-size:9px; letter-spacing:0.6px; padding:1px 6px; border-radius:2px;">MİSAFİR</span>'}
          </div>
        </div>
      `;
    }
    this.coopRosterList.innerHTML = html;
  }

  public showTowModal(cause: 'fuel' | 'hull' | 'stuck' = 'fuel') {
    this.isTowVisible = true;
    if (cause === 'hull') {
      this.towTitle.innerText = 'ACİL KURTARMA · GÖVDE PARÇALANDI';
      this.towDesc.innerHTML = `
        Aracın yüksek hızla yere çarpması veya yeraltı patlaması sonucu gövdesi imha oldu.<br />
        <span class="tow-warn">(Kargo haznesindeki tüm madenler onarım masrafı olarak kaybedildi)</span><br />
        Acil durum kurtarma ekibi kapsülü yüzeye çekti ve acil zırh onarımı (%50) sağlandı.
      `;
    } else {
      this.towTitle.innerText = 'ACİL KURTARMA · YAKIT TÜKENDİ';
      this.towDesc.innerHTML = `
        Yeraltında yakıtın tamamen tükendi. Acil durum kurtarma ekibi kapsülünü yüzeye çekti.<br />
        <span class="tow-warn">(Kargo haznesindeki tüm madenler kurtarma masrafı olarak kaybedildi)</span><br />
        Acil durum yakıt rezervi (%30) dolduruldu.
      `;
    }
    this.towModal.style.display = 'flex';
  }

  public hideTowModal() {
    this.isTowVisible = false;
    this.towModal.style.display = 'none';
  }

  public isTowOpen(): boolean {
    return this.isTowVisible;
  }
}
