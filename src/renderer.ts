import { Tile, TileType, RemotePlayerState, OreDefinition } from './types';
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
import { PlayerExtendedState, PLAYER_WIDTH, PLAYER_HEIGHT, MAX_FALL_SPEED, getBlockTier } from './player';
import { getWorldRenderVersion, findAncientCoreCoords } from './world';
import { getDamageFlashAlpha, getBiomeBanner } from './effects';

let radarCacheCanvas: HTMLCanvasElement | null = null;
let radarCacheVersion = -1;
let radarCacheWidth = 0;
let radarCacheHeight = 0;

/**
 * Deterministic fast integer hash in [0, 1) for per-tile visual variety without allocation.
 */
function tileHash(x: number, y: number): number {
  let n = ((x * 374761393) + (y * 668265263)) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967296;
}

function getBiomeHighlightColor(biomeId: string): string {
  switch (biomeId) {
    case 'quartz':
      return '#b45fa8';
    case 'basalt':
      return '#00e5ff';
    case 'magma':
      return '#ff2a85';
    default:
      return '#ff9e7d';
  }
}

function isRevealedOpen(world: Tile[][], gx: number, gy: number): boolean {
  if (gy < 0 || gy >= world.length || gx < 0 || gx >= GRID_WIDTH) return false;
  const t = world[gy]?.[gx];
  return !!(t && t.revealed && t.type === TileType.EMPTY);
}

function isRevealedNeighbor(world: Tile[][], gx: number, gy: number): boolean {
  if (gy < 0 || gy >= world.length || gx < 0 || gx >= GRID_WIDTH) return false;
  return !!world[gy]?.[gx]?.revealed;
}

// Parallax background stars
const STARS = Array.from({ length: 48 }, () => ({
  x: Math.random() * (GRID_WIDTH * TILE_SIZE),
  y: Math.random() * (SURFACE_ROW * TILE_SIZE - 20),
  radius: 0.7 + Math.random() * 1.3,
  brightness: 0.4 + Math.random() * 0.6,
  speed: 0.08 + Math.random() * 0.15
}));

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

// Drifting minimalist clouds (serene drift speed)
const CLOUDS = [
  { x: 60, y: 32, speed: 4.5, puffs: [{ dx: 0, dy: 0, r: 16 }, { dx: 18, dy: -6, r: 22 }, { dx: 38, dy: -2, r: 18 }, { dx: 54, dy: 4, r: 12 }] },
  { x: 360, y: 56, speed: 6.8, puffs: [{ dx: 0, dy: 0, r: 14 }, { dx: 16, dy: -8, r: 20 }, { dx: 36, dy: -4, r: 24 }, { dx: 60, dy: 2, r: 15 }] },
  { x: 680, y: 26, speed: 3.8, puffs: [{ dx: 0, dy: 0, r: 18 }, { dx: 22, dy: -6, r: 24 }, { dx: 45, dy: 0, r: 18 }] },
  { x: 960, y: 48, speed: 5.5, puffs: [{ dx: 0, dy: 0, r: 15 }, { dx: 20, dy: -7, r: 22 }, { dx: 42, dy: -3, r: 19 }, { dx: 62, dy: 3, r: 13 }] }
];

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

function fillSocketPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  rotation: number
): void {
  const step = (Math.PI * 2) / sides;
  const start = -Math.PI / 2 + rotation;
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = start + i * step;
    const px = cx + radius * Math.cos(a);
    const py = cy + radius * Math.sin(a);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(6, 9, 15, 0.48)';
  ctx.fill();
}

function drawFacetedPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  style: OreVisualStyle,
  rotation: number = 0,
  isSatellite: boolean = false
): void {
  if (sides < 3) return;
  const step = (Math.PI * 2) / sides;
  const startAngle = -Math.PI / 2 + rotation;
  const innerR = radius * style.tableRatio;

  const outerX: number[] = new Array(sides);
  const outerY: number[] = new Array(sides);
  const innerX: number[] = new Array(sides);
  const innerY: number[] = new Array(sides);

  for (let i = 0; i < sides; i++) {
    const a = startAngle + i * step;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    outerX[i] = cx + radius * ca;
    outerY[i] = cy + radius * sa;
    innerX[i] = cx + innerR * ca;
    innerY[i] = cy + innerR * sa;
  }

  ctx.save();

  // 1. Directional Low-Poly Outer Bevels (lit from top-left (-0.7071, -0.7071))
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    const midAngle = startAngle + (i + 0.5) * step;
    const dot = -(Math.cos(midAngle) * 0.7071 + Math.sin(midAngle) * 0.7071);

    if (dot > 0.45) ctx.fillStyle = style.spec;
    else if (dot > 0.06) ctx.fillStyle = style.light;
    else if (dot > -0.35) ctx.fillStyle = style.base;
    else if (dot > -0.72) ctx.fillStyle = style.shadow;
    else ctx.fillStyle = style.deep;

    ctx.beginPath();
    ctx.moveTo(outerX[i], outerY[i]);
    ctx.lineTo(outerX[next], outerY[next]);
    ctx.lineTo(innerX[next], innerY[next]);
    ctx.lineTo(innerX[i], innerY[i]);
    ctx.closePath();
    ctx.fill();
  }

  // 2. Inner Crown Table
  const traceInnerTable = () => {
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      if (i === 0) ctx.moveTo(innerX[i], innerY[i]);
      else ctx.lineTo(innerX[i], innerY[i]);
    }
    ctx.closePath();
  };

  traceInnerTable();
  ctx.fillStyle = style.material === 'gem' ? style.light : style.base;
  ctx.fill();

  if (!isSatellite) {
    // Upper-left specular wedge or diagonal metallic sheen clipped inside table
    ctx.save();
    traceInnerTable();
    ctx.clip();
    if (style.material === 'gem' || style.material === 'relic') {
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = style.spec;
      ctx.beginPath();
      ctx.moveTo(cx - innerR, cy - innerR);
      ctx.lineTo(cx + innerR * 0.55, cy - innerR);
      ctx.lineTo(cx - innerR, cy + innerR * 0.55);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = style.spec;
      ctx.beginPath();
      ctx.moveTo(cx - innerR * 0.95, cy + innerR * 0.10);
      ctx.lineTo(cx + innerR * 0.10, cy - innerR * 0.95);
      ctx.lineTo(cx + innerR * 0.55, cy - innerR * 0.50);
      ctx.lineTo(cx - innerR * 0.50, cy + innerR * 0.55);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Gem internal star refraction spokes
    if (style.material === 'gem') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        ctx.moveTo(cx, cy);
        ctx.lineTo(innerX[i], innerY[i]);
      }
      ctx.stroke();
    }

    // Crisp facet ridge lines from outer to inner table vertices
    ctx.lineWidth = 0.8;
    for (let i = 0; i < sides; i++) {
      const va = startAngle + i * step;
      const dot = -(Math.cos(va) * 0.7071 + Math.sin(va) * 0.7071);
      ctx.strokeStyle = dot > 0 ? 'rgba(255, 255, 255, 0.28)' : 'rgba(0, 0, 0, 0.22)';
      ctx.beginPath();
      ctx.moveTo(outerX[i], outerY[i]);
      ctx.lineTo(innerX[i], innerY[i]);
      ctx.stroke();
    }
  }

  // 3. Crisp Deep Contrast Rim
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    if (i === 0) ctx.moveTo(outerX[i], outerY[i]);
    else ctx.lineTo(outerX[i], outerY[i]);
  }
  ctx.closePath();
  ctx.strokeStyle = style.deep;
  ctx.lineWidth = isSatellite ? 0.9 : 1.25;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 4. Top-Left Specular Edge Rim Accent
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = isSatellite ? 0.6 : 0.9;
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    const midAngle = startAngle + (i + 0.5) * step;
    const dot = -(Math.cos(midAngle) * 0.7071 + Math.sin(midAngle) * 0.7071);
    if (dot > 0.18) {
      ctx.beginPath();
      ctx.moveTo(outerX[i], outerY[i]);
      ctx.lineTo(outerX[next], outerY[next]);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawStarGlint(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  alpha: number,
  color: string
): void {
  if (alpha <= 0.02 || radius <= 0.5) return;
  const arm = radius;
  const waist = radius * 0.24;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - arm);
  ctx.lineTo(x + waist, y - waist);
  ctx.lineTo(x + arm, y);
  ctx.lineTo(x + waist, y + waist);
  ctx.lineTo(x, y + arm);
  ctx.lineTo(x - waist, y + waist);
  ctx.lineTo(x - arm, y);
  ctx.lineTo(x - waist, y - waist);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function renderEmbeddedOreTile(
  ctx: CanvasRenderingContext2D,
  screenX: number,
  screenY: number,
  x: number,
  y: number,
  ore: OreDefinition,
  now: number
): void {
  // Super-Faceted 24-Facet 8-Gon Ice Star for Diamond (Alt B)
  if (ore.id === 'diamond') {
    const cx = screenX + TILE_SIZE * 0.5;
    const cy = screenY + TILE_SIZE * 0.5;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.005 + x * 5 + y * 9);

    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(cx, cy); ctx.lineTo(screenX + 6, screenY + 9);
    ctx.moveTo(cx, cy); ctx.lineTo(screenX + 42, screenY + 14);
    ctx.moveTo(cx, cy); ctx.lineTo(screenX + 10, screenY + 42);
    ctx.stroke();

    const aura = ctx.createRadialGradient(cx, cy, 4, cx, cy, 22);
    aura.addColorStop(0, 'rgba(255,255,255,0.75)');
    aura.addColorStop(0.5, `rgba(56,189,248,${0.28 + pulse * 0.14})`);
    aura.addColorStop(1, 'rgba(56,189,248,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fill();

    const sides = 8;
    const step = (Math.PI * 2) / sides;
    const outerR = 16.5;
    const midR = 10.5;
    const innerR = 5.2;
    const colors = ['#ffffff', '#e0f2fe', '#bae6fd', '#7dd3fc', '#38bdf8', '#0284c7', '#0369a1', '#7dd3fc'];

    for (let i = 0; i < sides; i++) {
      const a1 = -Math.PI / 2 + i * step;
      const a2 = a1 + step;
      const am = a1 + step * 0.5;

      ctx.beginPath();
      ctx.moveTo(cx + outerR * Math.cos(a1), cy + outerR * Math.sin(a1));
      ctx.lineTo(cx + outerR * Math.cos(a2), cy + outerR * Math.sin(a2));
      ctx.lineTo(cx + midR * Math.cos(am), cy + midR * Math.sin(am));
      ctx.closePath();
      ctx.fillStyle = colors[i];
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx + outerR * Math.cos(a1), cy + outerR * Math.sin(a1));
      ctx.lineTo(cx + midR * Math.cos(am), cy + midR * Math.sin(am));
      ctx.lineTo(cx + innerR * Math.cos(a1), cy + innerR * Math.sin(a1));
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#bae6fd';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx + outerR * Math.cos(a2), cy + outerR * Math.sin(a2));
      ctx.lineTo(cx + midR * Math.cos(am), cy + midR * Math.sin(am));
      ctx.lineTo(cx + innerR * Math.cos(a2), cy + innerR * Math.sin(a2));
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? '#38bdf8' : '#7dd3fc';
      ctx.fill();
    }

    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = -Math.PI / 2 + i * step;
      const px = cx + innerR * Math.cos(a);
      const py = cy + innerR * Math.sin(a);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#f0f9ff';
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = -Math.PI / 2 + i * step;
      const px = cx + outerR * Math.cos(a);
      const py = cy + outerR * Math.sin(a);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = '#0c4a6e';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    drawStarGlint(ctx, cx - 8, cy - 9, 4.8 + pulse * 1.6, 0.92, '#ffffff');
    drawStarGlint(ctx, cx + 9, cy + 7, 2.8 + (1 - pulse) * 1.0, 0.8, '#e0f2fe');
    ctx.restore();
    return;
  }

  const style = getOreVisualStyle(ore.id, ore.color);
  const h1 = tileHash(x, y);
  const h2 = tileHash(x * 7 + 13, y * 11 + 5);
  const h3 = tileHash(x * 17 + 3, y * 19 + 7);

  const radius = TILE_SIZE * 0.33;
  const cx = screenX + TILE_SIZE * 0.5 + (h1 - 0.5) * 2.5;
  const cy = screenY + TILE_SIZE * 0.5 + (h2 - 0.5) * 2.0;
  const rot = (h3 - 0.5) * 0.22;

  // 1. Hairline Mineral Veins Radiating into Host Rock
  const veinCount = h3 > 0.45 ? 3 : 2;
  ctx.save();
  ctx.strokeStyle = style.veinColor;
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  const baseVeinAngle = h1 * Math.PI * 2;
  for (let i = 0; i < veinCount; i++) {
    const va = baseVeinAngle + i * ((Math.PI * 2) / veinCount) + (h2 - 0.5) * 0.5;
    const midLen = radius * 0.95;
    const endLen = radius * (1.28 + (i % 2) * 0.22);
    const mx = Math.max(screenX + 3, Math.min(screenX + TILE_SIZE - 3, cx + Math.cos(va) * midLen));
    const my = Math.max(screenY + 3, Math.min(screenY + TILE_SIZE - 3, cy + Math.sin(va) * midLen));
    const ex = Math.max(screenX + 3, Math.min(screenX + TILE_SIZE - 3, cx + Math.cos(va + 0.18) * endLen));
    const ey = Math.max(screenY + 3, Math.min(screenY + TILE_SIZE - 3, cy + Math.sin(va + 0.18) * endLen));
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(va) * (radius * 0.55), cy + Math.sin(va) * (radius * 0.55));
    ctx.lineTo(mx, my);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }
  ctx.restore();

  // 2. Soft Alpha Aura for Rare Tiers (Zero Canvas shadowBlur overhead)
  if (style.auraRgb) {
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.0045 + x * 5 + y * 9);
    ctx.fillStyle = `rgba(${style.auraRgb}, ${0.10 + pulse * 0.08})`;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.38, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(${style.auraRgb}, ${0.14 + pulse * 0.10})`;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.05, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Embedded Dark Socket Shadow Behind Single Crystal
  fillSocketPolygon(ctx, cx + 1.2, cy + 1.8, radius * 1.07, ore.sides, rot);

  // 4. Single Multi-Faceted Mineral Specimen
  drawFacetedPolygon(ctx, cx, cy, radius, ore.sides, style, rot, false);

  // 5. Periodic Desynchronized Specular Star Glint (Silver+)
  if (style.sparkle) {
    const twinkleWave = Math.sin(now * 0.0032 + h1 * 18 + h2 * 11);
    const twinkle = twinkleWave > 0 ? Math.pow(twinkleWave, 6) : 0;
    if (twinkle > 0.12) {
      const glintAngle = -Math.PI * 0.75 + rot * 0.5;
      const gx = cx + Math.cos(glintAngle) * (radius * 0.88);
      const gy = cy + Math.sin(glintAngle) * (radius * 0.88);
      const glintColor = ore.id === 'gold' ? '#fef9c3' : '#ffffff';
      drawStarGlint(ctx, gx, gy, 3.2 + twinkle * 2.4, Math.min(0.95, twinkle), glintColor);
    }
  }
}

/**
 * Renders the sky with dynamic Day/Night cycle, Sun/Moon orbits, drifting clouds, stars, and industrial horizon.
 */
function renderAtmosphere(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  cameraY: number,
  viewportWidth: number,
  viewportHeight: number,
  surfaceScreenY: number,
  nowMs: number,
  skyParams: ReturnType<typeof getSkyParameters>
): void {
  const skyBottom = Math.max(0, surfaceScreenY);
  const INK = '#191026';

  if (skyBottom > 0) {
    // 1. Vapor-Moebius Multi-Stop Twilight Sky Gradient
    const skyGrad = ctx.createLinearGradient(0, -cameraY * 0.4, 0, surfaceScreenY);
    skyGrad.addColorStop(0.0, skyParams.topColor);
    skyGrad.addColorStop(0.55, '#a83c72');
    skyGrad.addColorStop(1.0, skyParams.bottomColor);

    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, viewportWidth, skyBottom);

    // 2. Parallax Crisp Stars (always faintly visible in upper twilight, brighter at night)
    const starSpan = Math.max(viewportWidth, GRID_WIDTH * TILE_SIZE);
    ctx.save();
    for (const star of STARS) {
      const starScreenX = (((star.x - cameraX * 0.25) % starSpan) + starSpan) % starSpan;
      const starScreenY = star.y - cameraY * star.speed;
      if (starScreenX >= 0 && starScreenX <= viewportWidth && starScreenY >= 0 && starScreenY <= surfaceScreenY * 0.72) {
        const twinkle = 0.72 + 0.28 * Math.sin(nowMs * 0.003 + star.x);
        const starAlpha = star.brightness * Math.max(0.32, skyParams.night) * twinkle;
        ctx.fillStyle = `rgba(255, 241, 224, ${starAlpha})`;
        ctx.fillRect(starScreenX, starScreenY, star.radius + 0.3, star.radius + 0.3);
      }
    }
    ctx.restore();

    // 3. Moebius Crescent Moon (high left-center)
    if (surfaceScreenY > 45) {
      const moonX = viewportWidth * 0.16;
      const moonY = Math.max(26, surfaceScreenY - 96);
      ctx.save();
      ctx.fillStyle = '#fff1e0';
      ctx.beginPath();
      ctx.arc(moonX, moonY, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = skyParams.topColor;
      ctx.beginPath();
      ctx.arc(moonX + 4.5, moonY - 3, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4. Giant Sliced Synthwave Sun with Ligne-Claire Ink Rim
    if (surfaceScreenY > 24) {
      const sunX = viewportWidth * 0.54;
      const sunR = Math.min(54, Math.max(32, surfaceScreenY * 0.38));
      const sunY = surfaceScreenY - sunR * 0.72;

      ctx.save();
      const halo = ctx.createRadialGradient(sunX, sunY, sunR * 0.35, sunX, sunY, sunR * 1.9);
      halo.addColorStop(0, 'rgba(255, 184, 48, 0.42)');
      halo.addColorStop(0.55, 'rgba(255, 42, 133, 0.20)');
      halo.addColorStop(1, 'rgba(255, 42, 133, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR * 1.9, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
      ctx.clip();

      const sunGrad = ctx.createLinearGradient(sunX, sunY - sunR, sunX, sunY + sunR);
      sunGrad.addColorStop(0.0, '#fff2a6');
      sunGrad.addColorStop(0.38, '#ffb830');
      sunGrad.addColorStop(0.72, '#ff5e7e');
      sunGrad.addColorStop(1.0, '#ff2a85');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(sunX - sunR, sunY - sunR, sunR * 2, sunR * 2);

      // Synthwave horizontal scan slices
      ctx.fillStyle = '#381b4d';
      const slices = [
        { y: 0.16, h: 0.045 },
        { y: 0.30, h: 0.06 },
        { y: 0.46, h: 0.075 },
        { y: 0.64, h: 0.095 },
        { y: 0.82, h: 0.11 }
      ];
      for (const s of slices) {
        ctx.fillRect(sunX - sunR, sunY + sunR * s.y, sunR * 2, sunR * s.h);
      }
      ctx.restore();

      // Ligne-claire upper ink ring
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR, Math.PI * 1.06, Math.PI * 1.94);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Drifting Cel-Shaded Pastel Clouds
    ctx.save();
    ctx.fillStyle = 'rgba(255, 224, 200, 0.32)';
    for (const cloud of CLOUDS) {
      const cloudWrap = viewportWidth + 240;
      const cloudBaseX = ((((cloud.x + (nowMs / 1000) * cloud.speed - cameraX * 0.18) % cloudWrap) + cloudWrap) % cloudWrap) - 100;
      const cloudScreenY = cloud.y - cameraY * 0.12;
      if (cloudScreenY > -30 && cloudScreenY < surfaceScreenY - 24) {
        ctx.beginPath();
        for (const puff of cloud.puffs) {
          ctx.arc(cloudBaseX + puff.dx, cloudScreenY + puff.dy, puff.r * 0.85, 0, Math.PI * 2);
        }
        ctx.fill();
      }
    }
    ctx.restore();

    // 6. Layered Moebius Desert Mesas & Perspective Synth Horizon Grid
    if (surfaceScreenY >= -50 && surfaceScreenY <= viewportHeight + 100) {
      ctx.save();
      const worldWidth = GRID_WIDTH * TILE_SIZE;

      // Far stepped mesas (plum-violet with crisp ink outline)
      ctx.fillStyle = '#6b2f5b';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-cameraX, surfaceScreenY);
      const mesas: [number, number][] = [
        [0.0, 26], [0.06, 26], [0.09, 54], [0.17, 54], [0.20, 24],
        [0.29, 24], [0.33, 44], [0.42, 44], [0.46, 16], [0.60, 16],
        [0.64, 58], [0.74, 58], [0.78, 30], [0.87, 30], [0.91, 48], [1.0, 48]
      ];
      for (const [rx, mh] of mesas) {
        ctx.lineTo(rx * worldWidth - cameraX, surfaceScreenY - mh);
      }
      ctx.lineTo(worldWidth - cameraX, surfaceScreenY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Near warm terracotta desert dune band
      const duneH = 22;
      const duneGrad = ctx.createLinearGradient(0, surfaceScreenY - duneH, 0, surfaceScreenY);
      duneGrad.addColorStop(0, '#e07a5f');
      duneGrad.addColorStop(1, '#b84a62');
      ctx.fillStyle = duneGrad;
      ctx.beginPath();
      ctx.moveTo(-cameraX, surfaceScreenY);
      ctx.lineTo(-cameraX, surfaceScreenY - 14);
      ctx.quadraticCurveTo(worldWidth * 0.25 - cameraX, surfaceScreenY - 26, worldWidth * 0.5 - cameraX, surfaceScreenY - 12);
      ctx.quadraticCurveTo(worldWidth * 0.78 - cameraX, surfaceScreenY - 24, worldWidth - cameraX, surfaceScreenY - 14);
      ctx.lineTo(worldWidth - cameraX, surfaceScreenY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Subtle cyan synthwave perspective grid on desert horizon strip
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.28)';
      ctx.lineWidth = 1;
      const horizonTop = surfaceScreenY - 15;
      for (let gx = -120; gx <= viewportWidth + 120; gx += 48) {
        const vx = viewportWidth * 0.54;
        ctx.beginPath();
        ctx.moveTo(vx + (gx - vx) * 0.42, horizonTop);
        ctx.lineTo(gx, surfaceScreenY);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(0, surfaceScreenY - 9);
      ctx.lineTo(viewportWidth, surfaceScreenY - 9);
      ctx.moveTo(0, surfaceScreenY - 4);
      ctx.lineTo(viewportWidth, surfaceScreenY - 4);
      ctx.stroke();

      ctx.restore();
    }
  }

  // 7. Subterranean Deep Plum-Indigo Backdrop with Faint Cyan Shaft Grid
  if (surfaceScreenY < viewportHeight) {
    const undergroundTop = Math.max(0, surfaceScreenY);
    ctx.fillStyle = '#140b24';
    ctx.fillRect(0, undergroundTop, viewportWidth, viewportHeight - undergroundTop);

    ctx.save();
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.055)';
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

/**
 * Draws industrial station buildings above surface pads.
 */
function renderSurfaceStations(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  surfaceScreenY: number,
  viewportHeight: number,
  nightIntensity: number = 0,
  discoveredRelicCount: number = 0
): void {
  if (surfaceScreenY < -100 || surfaceScreenY > viewportHeight + 100) return;

  const INK = '#191026';
  const CREAM = '#fff1e0';
  const PEACH = '#ff9e7d';
  const CORAL = '#f25f5c';
  const MAGENTA = '#ff2a85';
  const CYAN = '#00e5ff';
  const GOLD = '#ffb830';

  ctx.save();

  // --- LEFT: NEON VAHASI (Nomad Canopy + Magenta Fuel Tank) ---
  const fuelX = FUEL_PAD_START_COL * TILE_SIZE - cameraX;
  const fuelW = STATION_PAD_WIDTH * TILE_SIZE; // 144px
  const depotBaseY = surfaceScreenY;

  // Magenta fuel tank canister
  ctx.fillStyle = '#381b4d';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.fillRect(fuelX + 26, depotBaseY - 34, 34, 34);
  ctx.strokeRect(fuelX + 26, depotBaseY - 34, 34, 34);
  ctx.fillStyle = MAGENTA;
  ctx.fillRect(fuelX + 32, depotBaseY - 28, 22, 22);
  ctx.fillStyle = '#ff99c8';
  ctx.fillRect(fuelX + 35, depotBaseY - 25, 4, 16);

  // Cream-ivory cyan pump unit
  ctx.fillStyle = CREAM;
  ctx.fillRect(fuelX + 74, depotBaseY - 28, 30, 28);
  ctx.strokeRect(fuelX + 74, depotBaseY - 28, 30, 28);
  ctx.fillStyle = CYAN;
  ctx.fillRect(fuelX + 80, depotBaseY - 23, 18, 10);
  ctx.strokeRect(fuelX + 80, depotBaseY - 23, 18, 10);

  // Tent support poles
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(fuelX + 18, depotBaseY);
  ctx.lineTo(fuelX + 24, depotBaseY - 46);
  ctx.moveTo(fuelX + fuelW - 18, depotBaseY);
  ctx.lineTo(fuelX + fuelW - 24, depotBaseY - 46);
  ctx.stroke();

  // Swooping coral Moebius desert awning
  ctx.beginPath();
  ctx.moveTo(fuelX + 8, depotBaseY - 42);
  ctx.quadraticCurveTo(fuelX + fuelW / 2, depotBaseY - 64, fuelX + fuelW - 8, depotBaseY - 42);
  ctx.lineTo(fuelX + fuelW - 18, depotBaseY - 50);
  ctx.quadraticCurveTo(fuelX + fuelW / 2, depotBaseY - 74, fuelX + 18, depotBaseY - 50);
  ctx.closePath();
  ctx.fillStyle = CORAL;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Glowing cyan neon under-strip on canopy
  ctx.save();
  ctx.shadowColor = CYAN;
  ctx.shadowBlur = 6 + nightIntensity * 5;
  ctx.strokeStyle = CYAN;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(fuelX + 16, depotBaseY - 43);
  ctx.quadraticCurveTo(fuelX + fuelW / 2, depotBaseY - 60, fuelX + fuelW - 16, depotBaseY - 43);
  ctx.stroke();
  ctx.restore();

  // Floating holographic magenta fuel drop
  ctx.fillStyle = MAGENTA;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(fuelX + fuelW / 2, depotBaseY - 82);
  ctx.quadraticCurveTo(fuelX + fuelW / 2 + 10, depotBaseY - 70, fuelX + fuelW / 2, depotBaseY - 64);
  ctx.quadraticCurveTo(fuelX + fuelW / 2 - 10, depotBaseY - 70, fuelX + fuelW / 2, depotBaseY - 82);
  ctx.fill();
  ctx.stroke();

  // --- RIGHT-FAR: PRİZMA PİRAMİT (Solar Synth Museum) ---
  const museumX = MUSEUM_PAD_START_COL * TILE_SIZE - cameraX;
  const museumW = STATION_PAD_WIDTH * TILE_SIZE; // 144px
  const museumMidX = museumX + museumW / 2;

  // Stepped terracotta sandstone plinth
  ctx.fillStyle = CORAL;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.fillRect(museumX + 10, depotBaseY - 14, museumW - 20, 14);
  ctx.strokeRect(museumX + 10, depotBaseY - 14, museumW - 20, 14);

  ctx.fillStyle = PEACH;
  ctx.fillRect(museumX + 20, depotBaseY - 23, museumW - 40, 9);
  ctx.strokeRect(museumX + 20, depotBaseY - 23, museumW - 40, 9);

  // Translucent cyan-violet-magenta glass pyramid
  const pyrGrad = ctx.createLinearGradient(museumMidX, depotBaseY - 78, museumMidX, depotBaseY - 23);
  pyrGrad.addColorStop(0.0, 'rgba(0, 229, 255, 0.82)');
  pyrGrad.addColorStop(0.55, 'rgba(74, 37, 94, 0.78)');
  pyrGrad.addColorStop(1.0, 'rgba(255, 42, 133, 0.72)');
  ctx.beginPath();
  ctx.moveTo(museumMidX, depotBaseY - 78);
  ctx.lineTo(museumMidX + 46, depotBaseY - 23);
  ctx.lineTo(museumMidX - 46, depotBaseY - 23);
  ctx.closePath();
  ctx.fillStyle = pyrGrad;
  ctx.fill();

  // Wireframe cyan lattice inside pyramid
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.75)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(museumMidX, depotBaseY - 78); ctx.lineTo(museumMidX, depotBaseY - 23);
  ctx.moveTo(museumMidX, depotBaseY - 78); ctx.lineTo(museumMidX - 22, depotBaseY - 23);
  ctx.moveTo(museumMidX, depotBaseY - 78); ctx.lineTo(museumMidX + 22, depotBaseY - 23);
  ctx.moveTo(museumMidX - 20, depotBaseY - 54); ctx.lineTo(museumMidX + 20, depotBaseY - 54);
  ctx.moveTo(museumMidX - 33, depotBaseY - 38); ctx.lineTo(museumMidX + 33, depotBaseY - 38);
  ctx.stroke();

  // Floating solar-gold relic diamond inside pyramid
  ctx.fillStyle = GOLD;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(museumMidX, depotBaseY - 54);
  ctx.lineTo(museumMidX + 8, depotBaseY - 43);
  ctx.lineTo(museumMidX, depotBaseY - 32);
  ctx.lineTo(museumMidX - 8, depotBaseY - 43);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Outer crisp ink triangle
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(museumMidX, depotBaseY - 78);
  ctx.lineTo(museumMidX + 46, depotBaseY - 23);
  ctx.lineTo(museumMidX - 46, depotBaseY - 23);
  ctx.closePath();
  ctx.stroke();

  // 6 relic progress gems across plinth
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i < discoveredRelicCount ? GOLD : '#381b4d';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    const gx = museumX + 26 + i * 16;
    ctx.fillRect(gx, depotBaseY - 10, 8, 5);
    ctx.strokeRect(gx, depotBaseY - 10, 8, 5);
  }

  // --- RIGHT: GÖÇEBE KEMER (Cyber-Nomad Rounded Arch Hangar) ---
  const shopX = SHOP_PAD_START_COL * TILE_SIZE - cameraX;
  const shopW = STATION_PAD_WIDTH * TILE_SIZE; // 144px
  const shopMidX = shopX + shopW / 2;

  // Rounded Moebius adobe-cream hangar arch
  ctx.beginPath();
  ctx.moveTo(shopX + 10, depotBaseY);
  ctx.lineTo(shopX + 10, depotBaseY - 34);
  ctx.quadraticCurveTo(shopX + 10, depotBaseY - 64, shopMidX, depotBaseY - 64);
  ctx.quadraticCurveTo(shopX + shopW - 10, depotBaseY - 64, shopX + shopW - 10, depotBaseY - 34);
  ctx.lineTo(shopX + shopW - 10, depotBaseY);
  ctx.closePath();
  ctx.fillStyle = CREAM;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Right peach cel-shadow band
  ctx.fillStyle = PEACH;
  ctx.beginPath();
  ctx.moveTo(shopX + shopW - 32, depotBaseY);
  ctx.lineTo(shopX + shopW - 32, depotBaseY - 56);
  ctx.quadraticCurveTo(shopX + shopW - 10, depotBaseY - 50, shopX + shopW - 10, depotBaseY - 34);
  ctx.lineTo(shopX + shopW - 10, depotBaseY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Deep violet hangar bay opening
  ctx.beginPath();
  ctx.moveTo(shopX + 32, depotBaseY);
  ctx.lineTo(shopX + 32, depotBaseY - 28);
  ctx.quadraticCurveTo(shopX + 32, depotBaseY - 46, shopMidX, depotBaseY - 46);
  ctx.quadraticCurveTo(shopX + shopW - 32, depotBaseY - 46, shopX + shopW - 32, depotBaseY - 28);
  ctx.lineTo(shopX + shopW - 32, depotBaseY);
  ctx.closePath();
  ctx.fillStyle = '#140b24';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Glowing cyan overhead gantry crane inside bay
  ctx.strokeStyle = CYAN;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(shopX + 38, depotBaseY - 32);
  ctx.lineTo(shopX + shopW - 38, depotBaseY - 32);
  ctx.moveTo(shopMidX, depotBaseY - 32);
  ctx.lineTo(shopMidX, depotBaseY - 18);
  ctx.stroke();

  ctx.fillStyle = GOLD;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(shopMidX, depotBaseY - 16, 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Glowing magenta neon arch trim
  ctx.save();
  ctx.shadowColor = MAGENTA;
  ctx.shadowBlur = 6 + nightIntensity * 4;
  ctx.strokeStyle = MAGENTA;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(shopMidX, depotBaseY - 30, 44, Math.PI * 1.14, Math.PI * 1.86);
  ctx.stroke();
  ctx.restore();

  // Roof cyan beacon antenna
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(shopMidX, depotBaseY - 64);
  ctx.lineTo(shopMidX, depotBaseY - 76);
  ctx.stroke();
  ctx.fillStyle = CYAN;
  ctx.beginPath();
  ctx.arc(shopMidX, depotBaseY - 78, 3.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function renderTexturedDirtBlock(
  ctx: CanvasRenderingContext2D,
  screenX: number,
  screenY: number,
  x: number,
  y: number,
  biome: ReturnType<typeof getBiomeForDepth>,
  now: number
): void {
  const h = tileHash(x, y);
  const h2 = tileHash(x * 3 + 7, y * 5 + 11);

  ctx.fillStyle = biome.dirtColor;
  ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);

  // Stratified sedimentary bands (Moebius warm cel-shaded strata)
  const bandOffset = (y % 2) * 14;
  ctx.fillStyle = 'rgba(25, 16, 38, 0.14)';
  ctx.fillRect(screenX, screenY + bandOffset, TILE_SIZE, 11);
  ctx.fillStyle = 'rgba(255, 241, 224, 0.06)';
  ctx.fillRect(screenX, screenY + ((bandOffset + 24) % TILE_SIZE), TILE_SIZE, 7);

  if (h > 0.65) {
    ctx.fillStyle = 'rgba(255, 184, 138, 0.06)';
    ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
  } else if (h < 0.30) {
    ctx.fillStyle = 'rgba(25, 16, 38, 0.10)';
    ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
  }

  // Subtle Moebius diagonal ink hatching on selected tiles
  if (h2 > 0.45) {
    ctx.strokeStyle = 'rgba(25, 16, 38, 0.22)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(screenX + 10, screenY + 6);
    ctx.lineTo(screenX + 4, screenY + 18);
    ctx.moveTo(screenX + 18, screenY + 6);
    ctx.lineTo(screenX + 12, screenY + 18);
    ctx.moveTo(screenX + TILE_SIZE - 8, screenY + TILE_SIZE - 16);
    ctx.lineTo(screenX + TILE_SIZE - 14, screenY + TILE_SIZE - 4);
    ctx.stroke();
  }

  // Crisp #191026 ligne-claire block border
  ctx.strokeStyle = 'rgba(25, 16, 38, 0.62)';
  ctx.lineWidth = 1.1;
  ctx.strokeRect(screenX + 0.5, screenY + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);

  // Biome geological flavor (Vapor-Moebius neon veins)
  if (biome.id === 'quartz' && h > 0.42) {
    ctx.fillStyle = 'rgba(255, 42, 133, 0.45)';
    ctx.fillRect(screenX + TILE_SIZE - 11, screenY + 6, 3.5, 6);
    ctx.fillStyle = 'rgba(0, 229, 255, 0.38)';
    ctx.fillRect(screenX + 7, screenY + TILE_SIZE - 10, 5, 3);
  } else if (biome.id === 'basalt') {
    ctx.fillStyle = 'rgba(25, 16, 38, 0.32)';
    ctx.fillRect(screenX + 3, screenY + Math.floor(TILE_SIZE * (0.35 + h * 0.3)), TILE_SIZE - 6, 2);
    if (h > 0.55) {
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.32)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(screenX + 8, screenY + 14);
      ctx.lineTo(screenX + 26, screenY + 20);
      ctx.stroke();
    }
  } else if (biome.id === 'magma' && h > 0.32) {
    const glow = 0.28 + 0.22 * Math.sin(now * 0.005 + x * 2 + y);
    ctx.strokeStyle = `rgba(255, 42, 133, ${glow})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(screenX + 6, screenY + TILE_SIZE - 8);
    ctx.lineTo(screenX + TILE_SIZE * 0.55, screenY + TILE_SIZE * 0.52);
    ctx.lineTo(screenX + TILE_SIZE - 8, screenY + TILE_SIZE * 0.65);
    ctx.stroke();
  }
}

function renderTunnelEdgeBevels(
  ctx: CanvasRenderingContext2D,
  world: Tile[][],
  x: number,
  y: number,
  screenX: number,
  screenY: number,
  biomeHighlight: string
): void {
  if (y > SURFACE_ROW && isRevealedOpen(world, x, y - 1)) {
    ctx.fillStyle = biomeHighlight;
    ctx.fillRect(screenX, screenY, TILE_SIZE, 2.5);
    ctx.fillStyle = 'rgba(0, 229, 255, 0.38)';
    ctx.fillRect(screenX, screenY, TILE_SIZE, 1.2);
  }
  if (isRevealedOpen(world, x, y + 1)) {
    ctx.fillStyle = '#191026';
    ctx.fillRect(screenX, screenY + TILE_SIZE - 3.5, TILE_SIZE, 3.5);
    ctx.fillStyle = 'rgba(0, 229, 255, 0.24)';
    ctx.fillRect(screenX, screenY + TILE_SIZE - 1.5, TILE_SIZE, 1.5);
  }
  if (isRevealedOpen(world, x - 1, y)) {
    ctx.fillStyle = 'rgba(0, 229, 255, 0.35)';
    ctx.fillRect(screenX, screenY, 2.2, TILE_SIZE);
  }
  if (isRevealedOpen(world, x + 1, y)) {
    ctx.fillStyle = '#191026';
    ctx.fillRect(screenX + TILE_SIZE - 3, screenY, 3, TILE_SIZE);
    ctx.fillStyle = 'rgba(0, 229, 255, 0.26)';
    ctx.fillRect(screenX + TILE_SIZE - 1.5, screenY, 1.5, TILE_SIZE);
  }
}

function renderUnifiedSurfacePads(
  ctx: CanvasRenderingContext2D,
  world: Tile[][],
  cameraX: number,
  surfaceScreenY: number,
  viewportWidth: number,
  viewportHeight: number,
  now: number
): void {
  if (surfaceScreenY < -TILE_SIZE || surfaceScreenY > viewportHeight + TILE_SIZE) return;

  // Warm peach-coral desert sand crust with crisp ink edge on surface row
  const surfaceRow = world[SURFACE_ROW];
  if (surfaceRow) {
    const startCol = Math.max(0, Math.floor(cameraX / TILE_SIZE));
    const endCol = Math.min(GRID_WIDTH, Math.ceil((cameraX + viewportWidth) / TILE_SIZE) + 1);
    for (let x = startCol; x < endCol; x++) {
      if (surfaceRow[x]?.type !== TileType.DIRT) continue;
      const sx = x * TILE_SIZE - cameraX;
      ctx.fillStyle = '#ff9e7d';
      ctx.fillRect(sx, surfaceScreenY - 2, TILE_SIZE, 4.5);
      ctx.fillStyle = '#191026';
      ctx.fillRect(sx, surfaceScreenY - 2.5, TILE_SIZE, 1.5);
    }
  }

  const drawPadOverlay = (padStartCol: number, label: string, accentColor: string) => {
    const padX = padStartCol * TILE_SIZE - cameraX;
    const centerTileX = (padStartCol + 1) * TILE_SIZE - cameraX;

    // Centered nameplate across the 3-tile platform
    ctx.fillStyle = '#191026';
    ctx.fillRect(centerTileX - 7, surfaceScreenY + 15, TILE_SIZE + 14, 16);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(centerTileX - 7, surfaceScreenY + 15, TILE_SIZE + 14, 16);

    ctx.fillStyle = '#fff1e0';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, centerTileX + TILE_SIZE / 2, surfaceScreenY + 23);

    // Sequential animated landing guide LEDs
    const activeLed = Math.floor(now / 280) % STATION_PAD_WIDTH;
    for (let i = 0; i < STATION_PAD_WIDTH; i++) {
      ctx.fillStyle = i === activeLed ? accentColor : '#381b4d';
      ctx.beginPath();
      ctx.arc(padX + (i + 0.5) * TILE_SIZE, surfaceScreenY + TILE_SIZE - 7, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  drawPadOverlay(FUEL_PAD_START_COL, 'İKMAL', '#ff2a85');
  drawPadOverlay(MUSEUM_PAD_START_COL, 'MÜZE', '#ffb830');
  drawPadOverlay(SHOP_PAD_START_COL, 'ATÖLYE', '#00e5ff');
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

  // 1. Atmosphere, celestial cycle (Sun / Moon), drifting clouds, stars, and industrial skyline
  renderAtmosphere(ctx, cameraX, cameraY, viewportWidth, viewportHeight, surfaceScreenY, now, skyParams);

  // 2. Surface Station Architecture Silhouettes
  renderSurfaceStations(ctx, cameraX, surfaceScreenY, viewportHeight, skyParams.night, player?.discoveredRelics?.length ?? 0);

  const startRow = Math.max(0, Math.floor(cameraY / TILE_SIZE));
  const endRow = Math.min(GRID_HEIGHT, Math.ceil((cameraY + viewportHeight) / TILE_SIZE) + 1);
  const startCol = Math.max(0, Math.floor(cameraX / TILE_SIZE));
  const endCol = Math.min(GRID_WIDTH, Math.ceil((cameraX + viewportWidth) / TILE_SIZE) + 1);

  // 3. Tile Grid
  for (let y = startRow; y < endRow; y++) {
    const row = world[y];
    if (!row) continue;

    const screenY = y * TILE_SIZE - cameraY;
    const biome = getBiomeForDepth(y);

    for (let x = startCol; x < endCol; x++) {
      const tile = row[x];
      const screenX = x * TILE_SIZE - cameraX;

      // FOG OF WAR (Subterranean Unrevealed Layer with Soft Edge Feathering)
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

        // Radar Lv.3+: faint amber sonar shimmer for nearby hidden relics under fog
        if (player && (player.upgrades.radar || 1) >= 3 && tile.relicId) {
          const pGx = (player.x + PLAYER_WIDTH / 2) / TILE_SIZE;
          const pGy = (player.y + PLAYER_HEIGHT / 2) / TILE_SIZE;
          const dist = Math.hypot(x + 0.5 - pGx, y + 0.5 - pGy);
          const scanMax = (player.radarRadius || 4) + 2.5;
          if (dist <= scanMax) {
            const fade = Math.max(0.2, 1 - dist / (scanMax + 0.5));
            const pulse = 0.5 + 0.5 * Math.sin(now * 0.006 + x * 3 + y * 5);
            const cx = screenX + TILE_SIZE / 2;
            const cy = screenY + TILE_SIZE / 2;
            ctx.save();
            ctx.strokeStyle = `rgba(251, 191, 36, ${(0.28 + pulse * 0.35) * fade})`;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(cx, cy, 8 + pulse * 6, 0, Math.PI * 2);
            ctx.stroke();

            ctx.fillStyle = `rgba(254, 240, 138, ${(0.3 + pulse * 0.35) * fade})`;
            ctx.beginPath();
            ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
        continue; // Never draw ores or rocks on unrevealed tiles!
      }

      // REVEALED TILES
      switch (tile.type) {
        case TileType.EMPTY:
          if (y >= SURFACE_ROW) {
            ctx.fillStyle = '#0f1016';
            ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
            ctx.lineWidth = 0.5;
            ctx.strokeRect(screenX, screenY, TILE_SIZE, TILE_SIZE);

            // Subtle subterranean backwall strata
            ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
            ctx.fillRect(screenX + 4, screenY + 10, TILE_SIZE - 8, 2);
            ctx.fillRect(screenX + 10, screenY + TILE_SIZE * 0.65, TILE_SIZE - 20, 2);

            // Industrial Steel Elevator Shaft & Glowing Cyan Power Line
            if (tile.hasElevator) {
              // 1. Steel lattice guide rails (Left & Right beams)
              ctx.fillStyle = '#334155';
              ctx.fillRect(screenX + 4, screenY, 4, TILE_SIZE);
              ctx.fillRect(screenX + TILE_SIZE - 8, screenY, 4, TILE_SIZE);

              // 2. Diagonal cross-struts / metal lattice truss
              ctx.strokeStyle = 'rgba(71, 85, 105, 0.65)';
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              // Top diagonal cross
              ctx.moveTo(screenX + 8, screenY + 4);
              ctx.lineTo(screenX + TILE_SIZE - 8, screenY + TILE_SIZE / 2);
              ctx.moveTo(screenX + TILE_SIZE - 8, screenY + 4);
              ctx.lineTo(screenX + 8, screenY + TILE_SIZE / 2);
              // Bottom diagonal cross
              ctx.moveTo(screenX + 8, screenY + TILE_SIZE / 2);
              ctx.lineTo(screenX + TILE_SIZE - 8, screenY + TILE_SIZE - 4);
              ctx.moveTo(screenX + TILE_SIZE - 8, screenY + TILE_SIZE / 2);
              ctx.lineTo(screenX + 8, screenY + TILE_SIZE - 4);
              ctx.stroke();

              // 3. Central Glowing Cyan Electromagnetic Energy Cable
              const cablePulse = 0.5 + 0.5 * Math.sin(now * 0.008 + y * 0.5);
              ctx.save();
              ctx.shadowColor = '#06b6d4';
              ctx.shadowBlur = 6 + cablePulse * 6;
              ctx.strokeStyle = '#22d3ee';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.moveTo(screenX + TILE_SIZE / 2, screenY);
              ctx.lineTo(screenX + TILE_SIZE / 2, screenY + TILE_SIZE);
              ctx.stroke();

              // Super-bright core pulse node
              ctx.fillStyle = '#cffafe';
              ctx.beginPath();
              ctx.arc(screenX + TILE_SIZE / 2, screenY + TILE_SIZE / 2, 2.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();

              // Metallic structural joint rivets
              ctx.fillStyle = '#94a3b8';
              ctx.fillRect(screenX + 5, screenY + 2, 2, 2);
              ctx.fillRect(screenX + TILE_SIZE - 7, screenY + 2, 2, 2);
              ctx.fillRect(screenX + 5, screenY + TILE_SIZE - 4, 2, 2);
              ctx.fillRect(screenX + TILE_SIZE - 7, screenY + TILE_SIZE - 4, 2, 2);
            }
          }
          break;

        case TileType.DIRT: {
          renderTexturedDirtBlock(ctx, screenX, screenY, x, y, biome, now);
          break;
        }

        case TileType.ROCK: {
          const rockHash = tileHash(x, y);
          ctx.fillStyle = rockHash > 0.5 ? '#354357' : '#2e3b4e';
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);

          ctx.strokeStyle = '#4b5b73';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(screenX + 1.5, screenY + 1.5, TILE_SIZE - 3, TILE_SIZE - 3);

          ctx.strokeStyle = '#1e293b';
          ctx.beginPath();
          if (rockHash > 0.35) {
            ctx.moveTo(screenX + 5, screenY + 5);
            ctx.lineTo(screenX + TILE_SIZE - 5, screenY + TILE_SIZE - 5);
          } else {
            ctx.moveTo(screenX + TILE_SIZE - 6, screenY + 6);
            ctx.lineTo(screenX + 10, screenY + TILE_SIZE - 8);
          }
          ctx.moveTo(screenX + TILE_SIZE * 0.5, screenY + TILE_SIZE * 0.5);
          ctx.lineTo(screenX + TILE_SIZE - 6, screenY + TILE_SIZE * 0.35);
          ctx.stroke();

          // Chisel indicator based on real biome-tier drill rule
          if (player) {
            const rockTier = getBlockTier(tile, y);
            const drillTier = player.upgrades.drill || 1;
            if (drillTier >= rockTier) {
              ctx.fillStyle = '#4ade80';
              ctx.fillRect(screenX + TILE_SIZE - 8, screenY + 4, 4, 4);
            } else if (drillTier === rockTier - 1) {
              ctx.fillStyle = '#facc15';
              ctx.fillRect(screenX + TILE_SIZE - 8, screenY + 4, 4, 4);
            }
          }
          break;
        }

        case TileType.BEDROCK: {
          // Sealed Ancient Temple Monolith (Bedrock Alt C)
          ctx.fillStyle = '#120a18';
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);

          ctx.strokeStyle = '#3b1c4a';
          ctx.lineWidth = 2;
          ctx.strokeRect(screenX + 2, screenY + 2, TILE_SIZE - 4, TILE_SIZE - 4);

          const isNearCore = y >= GRID_HEIGHT - 8;
          ctx.strokeStyle = isNearCore ? 'rgba(236, 72, 153, 0.62)' : 'rgba(192, 132, 252, 0.35)';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(screenX + 8, screenY + 8, TILE_SIZE - 16, TILE_SIZE - 16);

          // Sacred geometric diamond seal
          const bx = screenX + TILE_SIZE / 2;
          const by = screenY + TILE_SIZE / 2;
          ctx.beginPath();
          ctx.moveTo(bx, screenY + 12);
          ctx.lineTo(screenX + TILE_SIZE - 12, by);
          ctx.lineTo(bx, screenY + TILE_SIZE - 12);
          ctx.lineTo(screenX + 12, by);
          ctx.closePath();
          ctx.stroke();

          ctx.fillStyle = isNearCore ? '#f472b6' : '#a855f7';
          ctx.beginPath();
          ctx.arc(bx, by, 2.5, 0, Math.PI * 2);
          ctx.fill();
          break;
        }

        case TileType.GAS_POCKET: {
          // Pressurized Shale Crack with Billowing Toxic Smoke Cloud (A1)
          const gasPulse = 0.5 + 0.5 * Math.sin(now * 0.0055 + (x * 7 + y * 13));
          const drift = Math.sin(now * 0.003 + x * 5) * 1.6;
          const cx = screenX + TILE_SIZE / 2;
          const cy = screenY + TILE_SIZE / 2;

          ctx.fillStyle = '#1b2620';
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = '#141e18';
          ctx.fillRect(screenX + 2, screenY + 2, TILE_SIZE - 4, TILE_SIZE - 4);

          ctx.strokeStyle = `rgba(132, 204, 22, ${0.45 + gasPulse * 0.35})`;
          ctx.lineWidth = 1.6;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(screenX + 6, screenY + 32);
          ctx.lineTo(screenX + 18, screenY + 29);
          ctx.lineTo(cx, cy + 8);
          ctx.lineTo(screenX + 34, screenY + 32);
          ctx.lineTo(screenX + 42, screenY + 37);
          ctx.moveTo(cx, cy + 8);
          ctx.lineTo(screenX + 22, screenY + 42);
          ctx.stroke();

          ctx.fillStyle = '#09120c';
          ctx.beginPath();
          ctx.ellipse(cx, cy + 9, 8.5, 4.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#65a30d';
          ctx.lineWidth = 1;
          ctx.stroke();

          const haze = ctx.createRadialGradient(cx, cy - 2, 2, cx, cy - 2, 21);
          haze.addColorStop(0, `rgba(163, 230, 53, ${0.42 + gasPulse * 0.18})`);
          haze.addColorStop(0.65, `rgba(101, 163, 13, ${0.22 + gasPulse * 0.1})`);
          haze.addColorStop(1, 'rgba(20, 30, 24, 0)');
          ctx.fillStyle = haze;
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);

          const puffs = [
            { px: cx - 5 + drift * 0.4, py: cy + 4, r: 6.5, a: 0.55 },
            { px: cx + 5 - drift * 0.3, py: cy + 3, r: 6.0, a: 0.50 },
            { px: cx + drift * 0.6, py: cy - 3, r: 8.2, a: 0.62 },
            { px: cx - 7 + drift * 0.5, py: cy - 6, r: 6.2, a: 0.48 },
            { px: cx + 7 + drift * 0.8, py: cy - 8, r: 5.8, a: 0.44 },
            { px: cx - 1 + drift, py: cy - 12, r: 5.5, a: 0.38 }
          ];
          for (const p of puffs) {
            ctx.fillStyle = `rgba(163, 230, 53, ${p.a})`;
            ctx.beginPath();
            ctx.arc(p.px, p.py, p.r, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.fillStyle = `rgba(236, 252, 203, ${0.48 + gasPulse * 0.25})`;
          ctx.beginPath();
          ctx.arc(cx - 1 + drift * 0.5, cy - 3, 4.2, 0, Math.PI * 2);
          ctx.arc(cx + 4, cy + 2, 2.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = 'rgba(217, 249, 157, 0.65)';
          ctx.beginPath();
          ctx.arc(screenX + 15, screenY + 8 - gasPulse * 2, 1.8, 0, Math.PI * 2);
          ctx.arc(screenX + 34, screenY + 10 - gasPulse * 1.5, 1.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = '#293b30';
          ctx.lineWidth = 1;
          ctx.strokeRect(screenX + 0.5, screenY + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
          break;
        }

        case TileType.MAGMA_ROCK: {
          // Wide Molten Lava Channels & Floating Obsidian Islands (A1)
          const magmaPulse = 0.5 + 0.5 * Math.sin(now * 0.006 + (x * 5 + y * 11));
          const cx = screenX + TILE_SIZE / 2;
          const cy = screenY + TILE_SIZE / 2;

          const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 32);
          grad.addColorStop(0.0, '#fef9c3');
          grad.addColorStop(0.28, '#facc15');
          grad.addColorStop(0.58, '#f97316');
          grad.addColorStop(0.85, '#dc2626');
          grad.addColorStop(1.0, '#991b1b');
          ctx.fillStyle = grad;
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);

          ctx.strokeStyle = `rgba(254, 249, 195, ${0.7 + magmaPulse * 0.25})`;
          ctx.lineWidth = 3.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(screenX + 4, screenY + 24);
          ctx.quadraticCurveTo(screenX + 24, screenY + 20, screenX + 44, screenY + 27);
          ctx.moveTo(screenX + 23, screenY + 4);
          ctx.quadraticCurveTo(screenX + 27, screenY + 24, screenX + 20, screenY + 44);
          ctx.stroke();

          const islands: [number, number][][] = [
            [[2, 2], [17, 2], [14, 13], [8, 16], [2, 14]],
            [[31, 2], [46, 2], [46, 17], [35, 16], [30, 10]],
            [[2, 31], [13, 32], [16, 46], [2, 46]],
            [[33, 32], [46, 31], [46, 46], [29, 46], [30, 38]]
          ];
          for (const pts of islands) {
            ctx.beginPath();
            pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(screenX + px, screenY + py) : ctx.lineTo(screenX + px, screenY + py)));
            ctx.closePath();
            ctx.fillStyle = '#1c0d0e';
            ctx.fill();
            ctx.strokeStyle = '#7f1d1d';
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(screenX + 24, screenY + 23, 2.2 + magmaPulse * 1.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fef08a';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(screenX + 18, screenY + 28, 2.5 + (1 - magmaPulse) * 1.2, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = '#5c1111';
          ctx.lineWidth = 1;
          ctx.strokeRect(screenX + 0.5, screenY + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
          break;
        }

        case TileType.FUEL_PAD: {
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = '#dc2626';
          ctx.fillRect(screenX, screenY, TILE_SIZE, 4);
          ctx.fillStyle = '#7f1d1d';
          ctx.fillRect(screenX, screenY + 4, TILE_SIZE, 5);
          ctx.fillStyle = '#f87171';
          for (let k = 0; k < 3; k++) {
            ctx.fillRect(screenX + k * 16 + 2, screenY + 5, 6, 3);
          }
          break;
        }

        case TileType.SHOP_PAD: {
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = '#16a34a';
          ctx.fillRect(screenX, screenY, TILE_SIZE, 4);
          ctx.fillStyle = '#14532d';
          ctx.fillRect(screenX, screenY + 4, TILE_SIZE, 5);
          ctx.fillStyle = '#4ade80';
          for (let k = 0; k < 3; k++) {
            ctx.fillRect(screenX + k * 16 + 2, screenY + 5, 6, 3);
          }
          break;
        }

        case TileType.MUSEUM_PAD: {
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = '#d97706';
          ctx.fillRect(screenX, screenY, TILE_SIZE, 4);
          ctx.fillStyle = '#78350f';
          ctx.fillRect(screenX, screenY + 4, TILE_SIZE, 5);
          ctx.fillStyle = '#fbbf24';
          for (let k = 0; k < 3; k++) {
            ctx.fillRect(screenX + k * 16 + 2, screenY + 5, 6, 3);
          }
          break;
        }

        case TileType.ORE: {
          renderTexturedDirtBlock(ctx, screenX, screenY, x, y, biome, now);

          if (tile.ore) {
            renderEmbeddedOreTile(ctx, screenX, screenY, x, y, tile.ore, now);
          }
          break;
        }

        case TileType.ANCIENT_CORE: {
          // Super-Faceted 36-Facet Brilliant-Cut Star Diamond Heart (Crystal Alt B)
          ctx.fillStyle = '#120616';
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
          ctx.strokeStyle = 'rgba(244, 63, 94, 0.45)';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(screenX + 0.5, screenY + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);

          const cx = screenX + TILE_SIZE / 2;
          const cy = screenY + TILE_SIZE / 2;
          const pulse = 0.5 + 0.5 * Math.sin(now * 0.0055);
          const rot = now * 0.00055;

          const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, 23);
          halo.addColorStop(0, 'rgba(255,255,255,0.9)');
          halo.addColorStop(0.4, 'rgba(56,189,248,0.45)');
          halo.addColorStop(0.7, 'rgba(236,72,153,0.35)');
          halo.addColorStop(1, 'rgba(18,6,22,0)');
          ctx.fillStyle = halo;
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);

          const sides = 12;
          const step = (Math.PI * 2) / sides;
          const outerR = 17.5;
          const midR = 11.2;
          const innerR = 5.4;
          const palette = [
            '#e0f2fe', '#7dd3fc', '#38bdf8', '#818cf8', '#c084fc', '#e879f9',
            '#f472b6', '#ec4899', '#be185d', '#7e22ce', '#4f46e5', '#0284c7'
          ];

          ctx.save();
          for (let i = 0; i < sides; i++) {
            const a1 = -Math.PI / 2 + rot + i * step;
            const a2 = a1 + step;
            const am = a1 + step * 0.5;

            ctx.beginPath();
            ctx.moveTo(cx + outerR * Math.cos(a1), cy + outerR * Math.sin(a1));
            ctx.lineTo(cx + outerR * Math.cos(a2), cy + outerR * Math.sin(a2));
            ctx.lineTo(cx + midR * Math.cos(am), cy + midR * Math.sin(am));
            ctx.closePath();
            ctx.fillStyle = palette[i];
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(cx + outerR * Math.cos(a1), cy + outerR * Math.sin(a1));
            ctx.lineTo(cx + midR * Math.cos(am), cy + midR * Math.sin(am));
            ctx.lineTo(cx + innerR * Math.cos(a1), cy + innerR * Math.sin(a1));
            ctx.closePath();
            ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.85)' : palette[(i + 2) % sides];
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(cx + outerR * Math.cos(a2), cy + outerR * Math.sin(a2));
            ctx.lineTo(cx + midR * Math.cos(am), cy + midR * Math.sin(am));
            ctx.lineTo(cx + innerR * Math.cos(a2), cy + innerR * Math.sin(a2));
            ctx.closePath();
            ctx.fillStyle = i % 2 === 0 ? palette[(i + 5) % sides] : 'rgba(255,255,255,0.55)';
            ctx.fill();
          }

          ctx.beginPath();
          for (let i = 0; i < sides; i++) {
            const a = -Math.PI / 2 + rot + i * step;
            const px = cx + innerR * Math.cos(a);
            const py = cy + innerR * Math.sin(a);
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fillStyle = '#ffffff';
          ctx.fill();

          ctx.beginPath();
          for (let i = 0; i < sides; i++) {
            const a = -Math.PI / 2 + rot + i * step;
            const px = cx + outerR * Math.cos(a);
            const py = cy + outerR * Math.sin(a);
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.strokeStyle = '#f8fafc';
          ctx.lineWidth = 1.2;
          ctx.stroke();

          drawStarGlint(ctx, cx - 7, cy - 8, 5.5 + pulse * 2.0, 0.9, '#ffffff');
          drawStarGlint(ctx, cx + 9, cy + 7, 3.4 + (1 - pulse) * 1.4, 0.8, '#fef08a');
          ctx.restore();
          break;
        }

        case TileType.CHEST: {
          // Domed Brass & Oak Treasure Chest (Alt B)
          renderTexturedDirtBlock(ctx, screenX, screenY, x, y, biome, now);
          const chestPulse = 0.5 + 0.5 * Math.sin(now * 0.005 + (x * 3 + y * 7));

          ctx.fillStyle = `rgba(250, 204, 21, ${0.12 + chestPulse * 0.12})`;
          ctx.beginPath();
          ctx.arc(screenX + 24, screenY + 24, 21, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#5c280b';
          ctx.fillRect(screenX + 7, screenY + 21, 34, 20);

          ctx.beginPath();
          ctx.moveTo(screenX + 7, screenY + 21);
          ctx.lineTo(screenX + 7, screenY + 14);
          ctx.quadraticCurveTo(screenX + 24, screenY + 6, screenX + 41, screenY + 14);
          ctx.lineTo(screenX + 41, screenY + 21);
          ctx.closePath();
          ctx.fillStyle = '#92400e';
          ctx.fill();

          ctx.strokeStyle = '#451a03';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(screenX + 8, screenY + 28);
          ctx.lineTo(screenX + 40, screenY + 28);
          ctx.moveTo(screenX + 8, screenY + 35);
          ctx.lineTo(screenX + 40, screenY + 35);
          ctx.stroke();

          ctx.fillStyle = '#d97706';
          ctx.fillRect(screenX + 11, screenY + 11, 4, 30);
          ctx.fillRect(screenX + 33, screenY + 11, 4, 30);

          ctx.fillStyle = '#f59e0b';
          ctx.fillRect(screenX + 6, screenY + 20, 36, 3.5);

          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(screenX + 7, screenY + 21, 34, 20);

          ctx.fillStyle = '#fde047';
          ctx.fillRect(screenX + 20, screenY + 18, 8, 9);
          ctx.strokeStyle = '#78350f';
          ctx.lineWidth = 1;
          ctx.strokeRect(screenX + 20, screenY + 18, 8, 9);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(screenX + 22.5, screenY + 21, 3, 3);
          break;
        }
      }

      // Autotiling edge bevels & ambient shadows against open subterranean tunnels
      if (
        y >= SURFACE_ROW &&
        tile.type !== TileType.EMPTY &&
        tile.type !== TileType.FUEL_PAD &&
        tile.type !== TileType.SHOP_PAD &&
        tile.type !== TileType.MUSEUM_PAD &&
        tile.type !== TileType.ANCIENT_CORE
      ) {
        renderTunnelEdgeBevels(ctx, world, x, y, screenX, screenY, getBiomeHighlightColor(biome.id));
      }

      // Render Rare Archaeological Relic / Fossil custom glyph per relicId
      if (tile.relicId && (tile.type === TileType.DIRT || tile.type === TileType.ROCK)) {
        const cx = screenX + TILE_SIZE / 2;
        const cy = screenY + TILE_SIZE / 2;
        const relicPulse = 0.5 + 0.5 * Math.sin(now * 0.0055 + (x * 5 + y * 13));

        const drawRelicGlow = (rgb: string) => {
          const g = ctx.createRadialGradient(cx, cy, 3, cx, cy, 20);
          g.addColorStop(0, `rgba(${rgb}, ${0.32 + relicPulse * 0.22})`);
          g.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(cx, cy, 20, 0, Math.PI * 2);
          ctx.fill();
        };

        ctx.save();
        switch (tile.relicId) {
          case 'trilobite': {
            drawRelicGlow('251, 191, 36');
            ctx.fillStyle = 'rgba(20, 12, 5, 0.58)';
            ctx.beginPath();
            ctx.ellipse(cx, cy, 13, 16, 0, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#f59e0b';
            ctx.strokeStyle = '#fef3c7';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.arc(cx, cy - 5, 10, Math.PI, 0);
            ctx.lineTo(cx + 10, cy - 2);
            ctx.lineTo(cx - 10, cy - 2);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            for (let i = 0; i < 4; i++) {
              const ry = cy + i * 3.5;
              const rw = 9.5 - i * 1.3;
              ctx.fillStyle = i % 2 === 0 ? '#fbbf24' : '#d97706';
              ctx.fillRect(cx - rw, ry, rw * 2, 2.5);
            }
            ctx.fillStyle = '#fef08a';
            ctx.beginPath();
            ctx.ellipse(cx, cy + 2, 3.2, 10, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#451a03';
            ctx.fillRect(cx - 5.5, cy - 8, 2, 2.5);
            ctx.fillRect(cx + 3.5, cy - 8, 2, 2.5);
            break;
          }

          case 'amber': {
            drawRelicGlow('245, 158, 11');
            ctx.beginPath();
            ctx.moveTo(cx, cy - 15);
            ctx.lineTo(cx + 11, cy - 4);
            ctx.lineTo(cx + 10, cy + 8);
            ctx.lineTo(cx, cy + 15);
            ctx.lineTo(cx - 10, cy + 8);
            ctx.lineTo(cx - 11, cy - 4);
            ctx.closePath();
            const grad = ctx.createLinearGradient(cx - 10, cy - 14, cx + 10, cy + 14);
            grad.addColorStop(0, '#fef08a');
            grad.addColorStop(0.45, '#f59e0b');
            grad.addColorStop(1, '#92400e');
            ctx.fillStyle = grad;
            ctx.fill();
            ctx.strokeStyle = '#fde68a';
            ctx.lineWidth = 1.3;
            ctx.stroke();

            ctx.fillStyle = '#451a03';
            ctx.beginPath();
            ctx.ellipse(cx, cy + 1, 2.6, 5.2, 0.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#451a03';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(cx, cy - 1); ctx.lineTo(cx - 5, cy - 4);
            ctx.moveTo(cx, cy - 1); ctx.lineTo(cx + 5, cy - 3);
            ctx.moveTo(cx, cy + 2); ctx.lineTo(cx - 4, cy + 5);
            ctx.moveTo(cx, cy + 2); ctx.lineTo(cx + 4, cy + 6);
            ctx.stroke();

            ctx.fillStyle = 'rgba(255,255,255,0.65)';
            ctx.beginPath();
            ctx.moveTo(cx - 1, cy - 12);
            ctx.lineTo(cx - 7, cy - 4);
            ctx.lineTo(cx - 3, cy - 3);
            ctx.closePath();
            ctx.fill();
            break;
          }

          case 'dino_skull': {
            drawRelicGlow('168, 85, 247');
            ctx.fillStyle = 'rgba(15, 7, 28, 0.65)';
            ctx.beginPath();
            ctx.arc(cx, cy, 15, 0, Math.PI * 2);
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(cx - 11, cy - 6);
            ctx.lineTo(cx - 3, cy - 12);
            ctx.lineTo(cx + 7, cy - 10);
            ctx.lineTo(cx + 14, cy - 2);
            ctx.lineTo(cx + 12, cy + 4);
            ctx.lineTo(cx - 1, cy + 4);
            ctx.lineTo(cx - 4, cy + 11);
            ctx.lineTo(cx - 11, cy + 7);
            ctx.closePath();
            ctx.fillStyle = '#c084fc';
            ctx.fill();
            ctx.strokeStyle = '#f3e8ff';
            ctx.lineWidth = 1.2;
            ctx.stroke();

            ctx.fillStyle = '#2e1065';
            ctx.beginPath();
            ctx.moveTo(cx - 5, cy - 6);
            ctx.lineTo(cx + 1, cy - 6);
            ctx.lineTo(cx - 1, cy - 1);
            ctx.lineTo(cx - 6, cy - 2);
            ctx.closePath();
            ctx.fill();
            ctx.fillRect(cx + 8, cy - 4, 2.5, 2);

            ctx.fillStyle = '#ffffff';
            for (let i = 0; i < 4; i++) {
              const tx = cx + 1 + i * 3;
              ctx.beginPath();
              ctx.moveTo(tx, cy + 4);
              ctx.lineTo(tx + 1.3, cy + 8.5);
              ctx.lineTo(tx + 2.6, cy + 4);
              ctx.closePath();
              ctx.fill();
            }
            break;
          }

          case 'alien_gear': {
            drawRelicGlow('6, 182, 212');
            const teeth = 8;
            const outerR = 14.5;
            const innerR = 10.5;
            const rot = now * 0.0005;
            ctx.beginPath();
            for (let i = 0; i < teeth * 2; i++) {
              const a = rot + (i * Math.PI) / teeth;
              const r = i % 2 === 0 ? outerR : innerR;
              const px = cx + r * Math.cos(a);
              const py = cy + r * Math.sin(a);
              if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fillStyle = '#0891b2';
            ctx.fill();
            ctx.strokeStyle = '#67e8f9';
            ctx.lineWidth = 1.3;
            ctx.stroke();

            ctx.fillStyle = '#083344';
            ctx.beginPath();
            ctx.arc(cx, cy, 6.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#22d3ee';
            ctx.lineWidth = 1.2;
            ctx.stroke();

            ctx.fillStyle = '#cffafe';
            ctx.beginPath();
            ctx.arc(cx, cy, 2.6 + relicPulse * 0.7, 0, Math.PI * 2);
            ctx.fill();
            break;
          }

          case 'obsidian_tablet': {
            drawRelicGlow('148, 163, 184');
            ctx.beginPath();
            ctx.moveTo(cx - 10, cy - 14);
            ctx.lineTo(cx + 7, cy - 14);
            ctx.lineTo(cx + 11, cy - 9);
            ctx.lineTo(cx + 11, cy + 14);
            ctx.lineTo(cx - 11, cy + 14);
            ctx.lineTo(cx - 11, cy - 10);
            ctx.closePath();
            ctx.fillStyle = '#1e293b';
            ctx.fill();
            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 1.4;
            ctx.stroke();

            ctx.strokeStyle = '#475569';
            ctx.lineWidth = 0.9;
            ctx.strokeRect(cx - 8, cy - 11, 16, 22);

            ctx.strokeStyle = `rgba(186, 230, 253, ${0.65 + relicPulse * 0.35})`;
            ctx.lineWidth = 1.5;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(cx, cy - 8); ctx.lineTo(cx + 4, cy - 4); ctx.lineTo(cx, cy); ctx.lineTo(cx - 4, cy - 4); ctx.closePath();
            ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + 8);
            ctx.moveTo(cx - 4, cy + 4); ctx.lineTo(cx, cy + 8); ctx.lineTo(cx + 4, cy + 4);
            ctx.stroke();
            break;
          }

          case 'core_shard': {
            drawRelicGlow('236, 72, 153');
            ctx.beginPath();
            ctx.moveTo(cx, cy - 16);
            ctx.lineTo(cx + 9, cy - 3);
            ctx.lineTo(cx + 6, cy + 12);
            ctx.lineTo(cx, cy + 16);
            ctx.lineTo(cx - 8, cy + 9);
            ctx.lineTo(cx - 9, cy - 4);
            ctx.closePath();
            ctx.fillStyle = '#ec4899';
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(cx, cy - 16);
            ctx.lineTo(cx - 9, cy - 4);
            ctx.lineTo(cx - 2, cy + 3);
            ctx.lineTo(cx, cy - 4);
            ctx.closePath();
            ctx.fillStyle = '#f9a8d4';
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(cx, cy - 4);
            ctx.lineTo(cx + 9, cy - 3);
            ctx.lineTo(cx + 6, cy + 12);
            ctx.lineTo(cx, cy + 16);
            ctx.closePath();
            ctx.fillStyle = '#9d174d';
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(cx, cy - 16);
            ctx.lineTo(cx + 9, cy - 3);
            ctx.lineTo(cx + 6, cy + 12);
            ctx.lineTo(cx, cy + 16);
            ctx.lineTo(cx - 8, cy + 9);
            ctx.lineTo(cx - 9, cy - 4);
            ctx.closePath();
            ctx.strokeStyle = '#fdf2f8';
            ctx.lineWidth = 1.2;
            ctx.stroke();

            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(cx - 2, cy - 6, 2.0 + relicPulse * 0.8, 0, Math.PI * 2);
            ctx.fill();
            break;
          }

          default: {
            drawRelicGlow('245, 158, 11');
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.arc(cx, cy, 7, 0, Math.PI * 1.5);
            ctx.arc(cx, cy, 4, Math.PI * 1.5, Math.PI * 3);
            ctx.stroke();
            break;
          }
        }
        ctx.restore();
      }

      // Progressive 3-stage fracture overlay on block currently being drilled
      if (player?.isDrilling && player.drillTarget?.gx === x && player.drillTarget?.gy === y) {
        const p = Math.max(0, Math.min(1, player.drillProgress || 0));
        const crackAlpha = 0.25 + p * 0.65;
        const jx = p > 0.68 ? (Math.random() - 0.5) * 1.6 : 0;
        const jy = p > 0.68 ? (Math.random() - 0.5) * 1.6 : 0;

        ctx.save();
        ctx.strokeStyle = `rgba(245, 158, 11, ${0.4 + p * 0.6})`;
        ctx.lineWidth = 1.5 + p;
        ctx.strokeRect(screenX + 1, screenY + 1, TILE_SIZE - 2, TILE_SIZE - 2);

        if (p > 0.05) {
          ctx.strokeStyle = `rgba(255, 255, 255, ${crackAlpha * 0.7})`;
          ctx.lineWidth = 1.4;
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
          const glowColor = player.isStruggling
            ? '#ef4444'
            : tile.ore?.color || '#f59e0b';
          ctx.strokeStyle = glowColor;
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(screenX + TILE_SIZE * 0.5 + jx, screenY + 6 + jy);
          ctx.lineTo(screenX + TILE_SIZE * 0.5 + jx, screenY + TILE_SIZE - 6 + jy);
          ctx.moveTo(screenX + 7 + jx, screenY + TILE_SIZE * 0.5 + jy);
          ctx.lineTo(screenX + TILE_SIZE - 7 + jx, screenY + TILE_SIZE * 0.5 + jy);
          ctx.stroke();

          ctx.fillStyle = `rgba(254, 240, 138, ${Math.min(0.65, (p - 0.68) * 2)})`;
          ctx.beginPath();
          ctx.arc(screenX + TILE_SIZE / 2 + jx, screenY + TILE_SIZE / 2 + jy, 4 + p * 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // Depth label on the margin
    if (y >= SURFACE_ROW && (y - SURFACE_ROW) % 5 === 0) {
      const depthMeters = (y - SURFACE_ROW) * 2;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`${depthMeters}m`, 4, screenY + 3);
    }
  }

  // Surface Landing Platforms (İKMAL / MÜZE / ATÖLYE) & Layered Horizon Rim
  renderUnifiedSurfacePads(ctx, world, cameraX, surfaceScreenY, viewportWidth, viewportHeight, now);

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

interface MiningRigRenderParams {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 'left' | 'right' | 'down' | 'up';
  isDrilling: boolean;
  drillProgress: number;
  isThrusting: boolean;
  drillTier: number;
  color: string;
  hullRatio?: number;
  hullLevel?: number;
  engineLevel?: number;
  radarLevel?: number;
  cargoRatio?: number;
  isStruggling?: boolean;
  isOverdrive?: boolean;
  drillBarColorOverride?: string;
}

/**
 * Shared Mecha Mining Rig renderer used for both local and remote Co-op players.
 */
function renderMiningRig(
  ctx: CanvasRenderingContext2D,
  rig: MiningRigRenderParams,
  cameraX: number,
  cameraY: number,
  gameTime: number
): void {
  const screenX = rig.x - cameraX;
  const screenY = rig.y - cameraY;
  const palette = getDrillPalette(rig.drillTier || 1);
  const customColor = rig.color || '#00f2fe';
  const hullRatio = rig.hullRatio ?? 1.0;
  const hullLevel = rig.hullLevel ?? 1;
  const engineLevel = rig.engineLevel ?? 1;
  const radarLevel = rig.radarLevel ?? 1;
  const cargoRatio = rig.cargoRatio;
  const isStruggling = !!rig.isStruggling;
  const isOverdrive = !!rig.isOverdrive;

  ctx.save();

  // 0. Subterranean Headlight Cone (When underground)
  if (rig.y >= SURFACE_ROW * TILE_SIZE && rig.facing !== 'up') {
    const pcx = screenX + PLAYER_WIDTH / 2;
    const pcy = screenY + PLAYER_HEIGHT / 2;
    const beamLength = 155;

    ctx.save();
    if (rig.facing === 'down') {
      const originY = screenY + PLAYER_HEIGHT - 2;
      const grad = ctx.createRadialGradient(pcx, originY, 8, pcx, originY, beamLength);
      grad.addColorStop(0.0, 'rgba(254, 240, 138, 0.38)');
      grad.addColorStop(0.3, 'rgba(254, 240, 138, 0.20)');
      grad.addColorStop(0.7, 'rgba(254, 240, 138, 0.06)');
      grad.addColorStop(1.0, 'rgba(254, 240, 138, 0.00)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(pcx - 10, originY);
      ctx.lineTo(pcx - 72, originY + beamLength);
      ctx.lineTo(pcx + 72, originY + beamLength);
      ctx.lineTo(pcx + 10, originY);
      ctx.closePath();
      ctx.fill();
    } else if (rig.facing === 'left') {
      const originX = screenX + 2;
      const grad = ctx.createRadialGradient(originX, pcy, 8, originX, pcy, beamLength);
      grad.addColorStop(0.0, 'rgba(254, 240, 138, 0.38)');
      grad.addColorStop(0.3, 'rgba(254, 240, 138, 0.20)');
      grad.addColorStop(0.7, 'rgba(254, 240, 138, 0.06)');
      grad.addColorStop(1.0, 'rgba(254, 240, 138, 0.00)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(originX, pcy - 10);
      ctx.lineTo(originX - beamLength, pcy - 68);
      ctx.lineTo(originX - beamLength, pcy + 68);
      ctx.lineTo(originX, pcy + 10);
      ctx.closePath();
      ctx.fill();
    } else if (rig.facing === 'right') {
      const originX = screenX + PLAYER_WIDTH - 2;
      const grad = ctx.createRadialGradient(originX, pcy, 8, originX, pcy, beamLength);
      grad.addColorStop(0.0, 'rgba(254, 240, 138, 0.38)');
      grad.addColorStop(0.3, 'rgba(254, 240, 138, 0.20)');
      grad.addColorStop(0.7, 'rgba(254, 240, 138, 0.06)');
      grad.addColorStop(1.0, 'rgba(254, 240, 138, 0.00)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(originX, pcy - 10);
      ctx.lineTo(originX + beamLength, pcy - 68);
      ctx.lineTo(originX + beamLength, pcy + 68);
      ctx.lineTo(originX, pcy + 10);
      ctx.closePath();
      ctx.fill();
    }

    // Small headlight bulb glint
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#fef08a';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(
      rig.facing === 'left' ? screenX + 3 : rig.facing === 'right' ? screenX + PLAYER_WIDTH - 3 : pcx,
      rig.facing === 'down' ? screenY + PLAYER_HEIGHT - 3 : pcy,
      3,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();
  }

  // 1. Dual VTOL Rocket Lift Exhaust Flames (Scale & shift to plasma cyan at engine Lv.3+)
  if (rig.isThrusting) {
    const flameHeight = 14 + (engineLevel - 1) * 2.5 + Math.random() * 9;
    const isPlasma = engineLevel >= 3;
    const isCorePlasma = engineLevel >= 5;
    const thrusterPositions = [screenX + 6, screenX + PLAYER_WIDTH - 14];

    for (const tx of thrusterPositions) {
      ctx.fillStyle = isCorePlasma ? '#22d3ee' : isPlasma ? '#38bdf8' : '#06b6d4';
      ctx.beginPath();
      ctx.moveTo(tx, screenY + PLAYER_HEIGHT - 2);
      ctx.lineTo(tx + 4, screenY + PLAYER_HEIGHT + flameHeight);
      ctx.lineTo(tx + 8, screenY + PLAYER_HEIGHT - 2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = isPlasma ? '#bae6fd' : '#f97316';
      ctx.beginPath();
      ctx.moveTo(tx + 1.5, screenY + PLAYER_HEIGHT - 2);
      ctx.lineTo(tx + 4, screenY + PLAYER_HEIGHT + flameHeight * 0.7);
      ctx.lineTo(tx + 6.5, screenY + PLAYER_HEIGHT - 2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = isPlasma ? '#ffffff' : '#fef08a';
      ctx.beginPath();
      ctx.moveTo(tx + 2.5, screenY + PLAYER_HEIGHT - 2);
      ctx.lineTo(tx + 4, screenY + PLAYER_HEIGHT + flameHeight * 0.4);
      ctx.lineTo(tx + 5.5, screenY + PLAYER_HEIGHT - 2);
      ctx.closePath();
      ctx.fill();
    }
  }

  // 2. Centered & Rotated Mecha Mining Rig Vehicle
  const centerX = screenX + PLAYER_WIDTH / 2;
  const centerY = screenY + PLAYER_HEIGHT / 2;

  ctx.save();
  ctx.translate(centerX, centerY);

  let rotation = 0;
  if (rig.facing === 'left') {
    rotation = Math.PI / 2;
  } else if (rig.facing === 'right') {
    rotation = -Math.PI / 2;
  }
  ctx.rotate(rotation);

  // Rear Engine Nozzle (wider & lit core at higher engine levels) & Directional Vector Boost
  const nozzleW = 12 + (engineLevel - 1) * 1.5;
  ctx.fillStyle = engineLevel >= 4 ? '#334155' : '#1A1A1A';
  ctx.fillRect(-nozzleW / 2, -16, nozzleW, 4);
  if (engineLevel >= 3) {
    ctx.fillStyle = engineLevel >= 5 ? '#38bdf8' : '#f59e0b';
    ctx.fillRect(-nozzleW / 2 + 2, -15, nozzleW - 4, 2);
  }

  if (rig.isThrusting) {
    const flicker = Math.sin(gameTime * 0.05) * 3;
    const isPlasma = engineLevel >= 3;
    ctx.beginPath();
    ctx.moveTo(-6, -15);
    ctx.lineTo(0, -25 - flicker - (engineLevel - 1) * 1.5);
    ctx.lineTo(6, -15);
    ctx.closePath();
    ctx.fillStyle = isPlasma ? 'rgba(56, 189, 248, 0.88)' : 'rgba(255, 69, 0, 0.85)';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(-3, -15);
    ctx.lineTo(0, -20 - flicker * 0.6);
    ctx.lineTo(3, -15);
    ctx.closePath();
    ctx.fillStyle = isPlasma ? 'rgba(224, 242, 254, 0.96)' : 'rgba(255, 215, 0, 0.95)';
    ctx.fill();
  }

  // Roof Radar Antenna (Lv.3+ & active pulse arc at Lv.4-5)
  if (radarLevel >= 3) {
    ctx.save();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-7, -12);
    ctx.lineTo(-10, -21);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(-10, -21, 2, 0, Math.PI * 2);
    ctx.fill();

    if (radarLevel >= 4) {
      const radarPulse = 0.5 + 0.5 * Math.sin(gameTime * 0.008);
      ctx.strokeStyle = `rgba(56, 189, 248, ${0.25 + radarPulse * 0.4})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(-10, -21, 4 + radarPulse * 4, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Alarm & Damage state check (hull < 25%)
  const INK = '#191026';
  const isAlarmOn = hullRatio < 0.25 && (Math.floor(gameTime / 200) % 2 === 0);
  const accentColor = isAlarmOn ? '#ff2a85' : customColor;
  const visorGlowColor = isAlarmOn ? '#ff2a85' : '#00e5ff';

  // Retro-Futuristic Moebius Side Winglets (with cyan neon edge)
  ctx.fillStyle = '#f25f5c';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-12, -2);
  ctx.lineTo(-19, -11);
  ctx.lineTo(-12, -13);
  ctx.lineTo(-9, -4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(12, -2);
  ctx.lineTo(19, -11);
  ctx.lineTo(12, -13);
  ctx.lineTo(9, -4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-17, -10);
  ctx.lineTo(-12, -3);
  ctx.moveTo(17, -10);
  ctx.lineTo(12, -3);
  ctx.stroke();

  // Bolted Side Armor Fins (Hull Lv.2+)
  if (hullLevel >= 2) {
    const plateW = hullLevel >= 4 ? 4.5 : 3;
    ctx.fillStyle = hullLevel >= 4 ? '#381b4d' : '#5b2b63';
    ctx.strokeStyle = hullLevel >= 5 ? '#ffb830' : '#00e5ff';
    ctx.lineWidth = 1;
    ctx.fillRect(-15 - (plateW - 3), -4, plateW, 10);
    ctx.strokeRect(-15 - (plateW - 3), -4, plateW, 10);
    ctx.fillRect(12, -4, plateW, 10);
    ctx.strokeRect(12, -4, plateW, 10);
  }

  // Bulbous Moebius / Mirage MK-IV Pod Hull (cream ivory + coral terracotta band)
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, -1, 14, 12.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#fff1e0';
  ctx.fill();
  ctx.clip();

  // Cel-shaded right shadow crescent
  ctx.fillStyle = '#e6c8b0';
  ctx.beginPath();
  ctx.ellipse(6, 2, 13, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  // Terracotta-coral belly stripe + cyan racing line
  ctx.fillStyle = '#f25f5c';
  ctx.fillRect(-15, 4, 30, 8);
  ctx.fillStyle = customColor;
  ctx.fillRect(-15, 2.2, 30, 2);
  ctx.restore();

  // Crisp #191026 outer ink outline of hull
  ctx.beginPath();
  ctx.ellipse(0, -1, 14, 12.5, 0, 0, Math.PI * 2);
  ctx.strokeStyle = rig.isDrilling ? '#ffb830' : INK;
  ctx.lineWidth = 1.9;
  ctx.stroke();

  // Cargo Fill LEDs (3 miniature indicators on coral band)
  if (cargoRatio !== undefined) {
    const clampedRatio = Math.max(0, Math.min(1, cargoRatio));
    const litCount = clampedRatio <= 0.05 ? 0 : clampedRatio < 0.45 ? 1 : clampedRatio < 0.8 ? 2 : 3;
    const cargoLedColor =
      clampedRatio >= 0.9
        ? (Math.floor(gameTime / 180) % 2 === 0 ? '#ff2a85' : '#4a153b')
        : clampedRatio >= 0.6
          ? '#ffb830'
          : '#00e5ff';
    [-4, 0, 4].forEach((lx, idx) => {
      ctx.fillStyle = idx < litCount ? cargoLedColor : '#191026';
      ctx.fillRect(lx - 1.2, 5.5, 2.4, 2.4);
    });
  }

  // Panoramic Glass Cockpit Dome + Pilot Silhouette & Glowing Synth Visor
  ctx.beginPath();
  ctx.ellipse(0, -3.5, 8.5, 6.5, 0, 0, Math.PI * 2);
  const glassGrad = ctx.createLinearGradient(-7, -9, 7, 3);
  glassGrad.addColorStop(0, '#2b1d52');
  glassGrad.addColorStop(0.6, '#140b24');
  glassGrad.addColorStop(1, '#4a255e');
  ctx.fillStyle = glassGrad;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Pilot head silhouette + glowing cyan goggles
  ctx.fillStyle = '#0f091c';
  ctx.beginPath();
  ctx.arc(0, -3.5, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = visorGlowColor;
  ctx.fillRect(-3, -4.8, 6, 2.2);

  // Crisp cel glass highlight arc
  ctx.strokeStyle = 'rgba(255, 241, 224, 0.85)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(-1.8, -4.5, 4.8, Math.PI * 1.15, Math.PI * 1.55);
  ctx.stroke();

  // Side accent beacons
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(-9.5, 4.5, 1.6, 0, Math.PI * 2);
  ctx.arc(9.5, 4.5, 1.6, 0, Math.PI * 2);
  ctx.fill();

  // Dynamic Plasma Drill Bit (Mirage MK-IV)
  ctx.save();
  let drillShakeX = 0;
  let drillShakeY = 0;
  if (rig.isDrilling) {
    const intensity = isStruggling ? 3.0 : 1.5;
    drillShakeX = (Math.random() - 0.5) * intensity;
    drillShakeY = Math.sin(gameTime * (isStruggling ? 0.2 : 0.1)) * (isStruggling ? 2.2 : 1.2);
  }
  ctx.translate(drillShakeX, 10 + drillShakeY);

  // Mechanical dark-plum collar with magenta energy slits
  ctx.fillStyle = '#381b4d';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;
  ctx.fillRect(-8, -0.5, 16, 4);
  ctx.strokeRect(-8, -0.5, 16, 4);
  ctx.fillStyle = '#ff2a85';
  ctx.fillRect(-5.5, 0.8, 3, 1.6);
  ctx.fillRect(-1.5, 0.8, 3, 1.6);
  ctx.fillRect(2.5, 0.8, 3, 1.6);

  if (isOverdrive) {
    ctx.shadowColor = '#ff2a85';
    ctx.shadowBlur = 12 + Math.sin(gameTime * 0.015) * 5;
  } else if (palette.aura) {
    ctx.shadowColor = palette.aura;
    ctx.shadowBlur = 9;
  }

  const coneGrad = ctx.createLinearGradient(-7, 3.5, 7, 20);
  coneGrad.addColorStop(0, isOverdrive ? '#ff2a85' : palette.base);
  coneGrad.addColorStop(0.55, isOverdrive ? '#ffb830' : palette.tipGlint);
  coneGrad.addColorStop(1, isOverdrive ? '#fff2a6' : '#ff2a85');
  ctx.fillStyle = coneGrad;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;

  ctx.beginPath();
  ctx.moveTo(-7.5, 3.5);
  ctx.lineTo(0, 20.5);
  ctx.lineTo(7.5, 3.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const animOffset = rig.isDrilling ? (gameTime * 0.04) % 6 : 0;
  ctx.strokeStyle = isOverdrive ? '#fff2a6' : palette.groove;
  ctx.lineWidth = 1.4;
  for (let i = 5; i < 16.5; i += 3.5) {
    const yPos = i + animOffset;
    if (yPos < 18.5) {
      const ratio = (20.5 - yPos) / 17;
      const width = 7.2 * ratio;
      ctx.beginPath();
      ctx.moveTo(-width, yPos);
      ctx.lineTo(width, yPos + 1.3);
      ctx.stroke();
    }
  }

  ctx.fillStyle = isOverdrive ? '#ff4500' : palette.tipGlint;
  ctx.beginPath();
  ctx.arc(0, 18.2, isOverdrive ? 2.5 : 1.6, 0, Math.PI * 2);
  ctx.fill();

  if (rig.isDrilling && (isStruggling || isOverdrive)) {
    const sparkCount = isStruggling ? 5 : 3;
    for (let s = 0; s < sparkCount; s++) {
      const angle = (Math.PI / 2) + (Math.random() - 0.5) * Math.PI * 0.8;
      const dist = 4 + Math.random() * (isStruggling ? 14 : 8);
      const spx = Math.cos(angle) * dist;
      const spy = 15 + Math.sin(angle) * dist;
      ctx.fillStyle = isStruggling ? (Math.random() > 0.5 ? '#facc15' : '#ef4444') : '#fb923c';
      ctx.fillRect(spx, spy, 1.5, 1.5);
    }
  }

  ctx.restore();

  if (hullRatio < 0.25 && isAlarmOn) {
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.65)';
    ctx.lineWidth = 2;
    ctx.strokeRect(-18, -18, 36, 36);
  }

  ctx.restore();

  // 3. Drilling Progress Gauge
  if (rig.isDrilling) {
    const barWidth = PLAYER_WIDTH + 6;
    const barHeight = 4;
    const barX = screenX - 3;
    const barY = screenY - 9;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
    ctx.fillRect(barX, barY, barWidth, barHeight);

    const barColor =
      rig.drillBarColorOverride ??
      (isStruggling ? '#f97316' : isOverdrive ? '#fb923c' : palette.base);
    ctx.fillStyle = barColor;
    ctx.fillRect(barX, barY, barWidth * Math.min(1, rig.drillProgress), barHeight);

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.5;
    ctx.strokeRect(barX, barY, barWidth, barHeight);
  }

  ctx.restore();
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

  renderMiningRig(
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

    renderMiningRig(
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
