import { TILE_SIZE, SURFACE_ROW } from '../constants';
import { PLAYER_WIDTH, PLAYER_HEIGHT } from '../player';
import { getVehicleAssets, getDrawableSprite, blitGlow } from './assets';

export interface NomadRigRenderParams {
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

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [255, 68, 178];
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return [255, 68, 178];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function resolvePlasmaAccent(colorHex: string): { rgb: [number, number, number]; isDefault: boolean } {
  const normalized = (colorHex || '#00f2fe').toLowerCase();
  if (normalized === '#00f2fe') {
    return { rgb: [255, 68, 178], isDefault: true };
  }
  return { rgb: hexToRgb(normalized), isDefault: false };
}

function drawHoverPlume(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  halfW: number,
  len: number,
  upward: boolean = false
): void {
  const dir = upward ? -1 : 1;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  blitGlow(ctx, 'cyan', x, y + dir * len * 0.35, len * 0.78, 0.45);

  ctx.fillStyle = 'rgba(36, 226, 255, 0.58)';
  ctx.beginPath();
  ctx.moveTo(x - halfW, y);
  ctx.quadraticCurveTo(x - halfW * 0.72, y + dir * len * 0.55, x, y + dir * len);
  ctx.quadraticCurveTo(x + halfW * 0.72, y + dir * len * 0.55, x + halfW, y);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(226, 254, 255, 0.90)';
  ctx.beginPath();
  ctx.moveTo(x - halfW * 0.55, y);
  ctx.lineTo(x, y + dir * len * 0.62);
  ctx.lineTo(x + halfW * 0.55, y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Renders the Phase 2 Rev 3 Neon Desert Nomad Tracked Mining Rig using a
 * pre-baked 2x weathered copper-rust sprite (`nomad-rig-body.png`) and
 * zero-allocation cached glow blits for silky 60 FPS gameplay.
 */
export function renderNomadMiningRig(
  ctx: CanvasRenderingContext2D,
  rig: NomadRigRenderParams,
  cameraX: number,
  cameraY: number,
  gameTime: number
): void {
  const screenX = rig.x - cameraX;
  const screenY = rig.y - cameraY;
  const t = gameTime * 0.001;
  const drillTier = Math.max(1, Math.min(5, Math.floor(rig.drillTier || 1)));
  const hullRatio = rig.hullRatio ?? 1.0;
  const hullLevel = Math.max(1, Math.min(5, Math.floor(rig.hullLevel ?? 1)));
  const engineLevel = Math.max(1, Math.min(5, Math.floor(rig.engineLevel ?? 1)));
  const radarLevel = Math.max(1, Math.min(5, Math.floor(rig.radarLevel ?? 1)));
  const cargoRatio = rig.cargoRatio;
  const isStruggling = !!rig.isStruggling;
  const isOverdrive = !!rig.isOverdrive;
  const isAlarmOn = hullRatio < 0.25 && Math.floor(gameTime / 200) % 2 === 0;

  const accent = resolvePlasmaAccent(rig.color);
  const [ar, ag, ab] = isAlarmOn ? [255, 48, 92] : accent.rgb;

  const centerX = screenX + PLAYER_WIDTH * 0.5;
  const centerY = screenY + PLAYER_HEIGHT * 0.5;
  const isUnderground = rig.y >= SURFACE_ROW * TILE_SIZE - 8;
  const assets = getVehicleAssets();

  ctx.save();

  // -------------------------------------------------------------------------
  // 0. SUBTERRANEAN WARM HEADLIGHT CONE (fast layered alpha cone, zero heavy radial shader)
  // -------------------------------------------------------------------------
  if (isUnderground && rig.facing !== 'up') {
    const beamLen = 148;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (rig.facing === 'down') {
      const originY = screenY + PLAYER_HEIGHT - 4;
      const grad = ctx.createLinearGradient(centerX, originY, centerX, originY + beamLen);
      grad.addColorStop(0.0, 'rgba(255, 234, 168, 0.30)');
      grad.addColorStop(0.45, 'rgba(255, 206, 128, 0.12)');
      grad.addColorStop(1.0, 'rgba(255, 184, 96, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(centerX - 10, originY);
      ctx.lineTo(centerX - 64, originY + beamLen);
      ctx.lineTo(centerX + 64, originY + beamLen);
      ctx.lineTo(centerX + 10, originY);
      ctx.closePath();
      ctx.fill();
    } else if (rig.facing === 'left') {
      const originX = screenX + 4;
      const grad = ctx.createLinearGradient(originX, centerY, originX - beamLen, centerY);
      grad.addColorStop(0.0, 'rgba(255, 234, 168, 0.30)');
      grad.addColorStop(0.45, 'rgba(255, 206, 128, 0.12)');
      grad.addColorStop(1.0, 'rgba(255, 184, 96, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(originX, centerY - 10);
      ctx.lineTo(originX - beamLen, centerY - 60);
      ctx.lineTo(originX - beamLen, centerY + 60);
      ctx.lineTo(originX, centerY + 10);
      ctx.closePath();
      ctx.fill();
    } else {
      const originX = screenX + PLAYER_WIDTH - 4;
      const grad = ctx.createLinearGradient(originX, centerY, originX + beamLen, centerY);
      grad.addColorStop(0.0, 'rgba(255, 234, 168, 0.30)');
      grad.addColorStop(0.45, 'rgba(255, 206, 128, 0.12)');
      grad.addColorStop(1.0, 'rgba(255, 184, 96, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(originX, centerY - 10);
      ctx.lineTo(originX + beamLen, centerY - 60);
      ctx.lineTo(originX + beamLen, centerY + 60);
      ctx.lineTo(originX, centerY + 10);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 1. DUAL VTOL CYAN HOVER LIFT PLUMES (Always point straight down in world space)
  // -------------------------------------------------------------------------
  if (rig.isThrusting) {
    const flicker = 0.86 + 0.28 * Math.sin(t * 42 + rig.x * 0.04);
    const flameLen = (13.5 + (engineLevel - 1) * 2.2) * flicker;
    drawHoverPlume(ctx, screenX + 9.5, screenY + PLAYER_HEIGHT - 2, 3.5, flameLen, false);
    drawHoverPlume(ctx, screenX + PLAYER_WIDTH - 9.5, screenY + PLAYER_HEIGHT - 2, 3.5, flameLen, false);
  }

  // -------------------------------------------------------------------------
  // 2. CENTERED & SYMMETRICALLY ROTATED NOMAD MINING RIG
  // -------------------------------------------------------------------------
  ctx.save();
  ctx.translate(centerX, centerY);

  let rotation = 0;
  if (rig.facing === 'left') {
    rotation = Math.PI / 2;
  } else if (rig.facing === 'right') {
    rotation = -Math.PI / 2;
  }
  ctx.rotate(rotation);

  // Rear Directional Cyan Boost Plume
  if (rig.isThrusting || rig.isDrilling) {
    const flicker = 0.88 + 0.24 * Math.sin(t * 38);
    const rearLen = (rig.isThrusting ? 11.5 : 8.0) * (1 + (engineLevel - 1) * 0.1) * flicker;
    drawHoverPlume(ctx, 0, -16.2, 4.2, rearLen, true);
  }

  // Roof Radar Antenna & Active Pulse Arc (Lv.3+)
  if (radarLevel >= 3) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#191026';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-7.5, -12);
    ctx.lineTo(-11.2, -20.8);
    ctx.stroke();

    ctx.strokeStyle = '#b4a6be';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-7.5, -12);
    ctx.lineTo(-11.2, -20.8);
    ctx.stroke();

    ctx.fillStyle = '#00e5ff';
    ctx.beginPath();
    ctx.arc(-11.2, -20.8, 2.0, 0, Math.PI * 2);
    ctx.fill();

    if (radarLevel >= 4) {
      const radarPulse = 0.5 + 0.5 * Math.sin(gameTime * 0.008);
      ctx.strokeStyle = `rgba(0, 229, 255, ${0.28 + radarPulse * 0.45})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(-11.2, -20.8, 4.2 + radarPulse * 4.5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    }
  }

  // Fast blit of pre-baked 2x weathered tank-driller sprite (96×96 -> 48×48)
  const bodyImg = getDrawableSprite(assets.nomadRigBody);
  if (bodyImg) {
    ctx.drawImage(bodyImg, -24, -24, 48, 48);
  } else {
    ctx.fillStyle = '#b87c52';
    ctx.strokeStyle = '#191026';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-13, -12);
    ctx.lineTo(13, -12);
    ctx.lineTo(13, 3);
    ctx.lineTo(7, 10);
    ctx.lineTo(-7, 10);
    ctx.lineTo(-13, 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Animated Moving Caterpillar Track Treads
  const isMoving = Math.abs(rig.vx) > 5 || Math.abs(rig.vy) > 5 || rig.isThrusting || rig.isDrilling;
  const trackOffset = isMoving ? (gameTime * (rig.isThrusting ? 0.18 : 0.08)) % 5 : 0;
  ctx.strokeStyle = 'rgba(22, 13, 34, 0.72)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  for (let ty = -12; ty < 8; ty += 5) {
    const curY = ty + trackOffset;
    ctx.moveTo(-17.1, curY);
    ctx.lineTo(-13.1, curY);
    ctx.moveTo(13.1, curY);
    ctx.lineTo(17.1, curY);
  }
  ctx.stroke();

  // Bolted Weathered Side Armor Plates & Shoulder Bumper (Hull Lv.2+)
  if (hullLevel >= 2) {
    const plateW = hullLevel >= 4 ? 4.4 : 3.2;
    ctx.fillStyle = hullLevel >= 4 ? '#784c48' : '#5e4352';
    ctx.strokeStyle = '#191026';
    ctx.lineWidth = 1.2;
    const leftX = -17.6 - (plateW - 2.6);
    const rightX = 15.0;
    ctx.fillRect(leftX, -9.5, plateW, 13.5);
    ctx.strokeRect(leftX, -9.5, plateW, 13.5);
    ctx.fillRect(rightX, -9.5, plateW, 13.5);
    ctx.strokeRect(rightX, -9.5, plateW, 13.5);

    if (hullLevel >= 3) {
      ctx.fillStyle = hullLevel >= 5 ? '#ffb830' : '#00e5ff';
      ctx.fillRect(-12, -13.1, 24, 1.8);
    }
    if (hullLevel >= 5) {
      ctx.fillStyle = 'rgba(255, 196, 72, 0.85)';
      ctx.fillRect(leftX + 1.2, -7.8, 1.4, 9.8);
      ctx.fillRect(rightX + plateW - 2.6, -7.8, 1.4, 9.8);
    }
  }

  // Co-op / Custom Chassis Stripe Highlight
  if (!accent.isDefault || isAlarmOn) {
    ctx.fillStyle = `rgba(${ar}, ${ag}, ${ab}, ${isAlarmOn ? 0.85 : 0.72})`;
    ctx.fillRect(-12.2, 1.9, 24.4, 2.6);
  }

  // 3 Live Cargo Fill LEDs
  if (cargoRatio !== undefined) {
    const clamped = Math.max(0, Math.min(1, cargoRatio));
    const litCount = clamped <= 0.05 ? 0 : clamped < 0.45 ? 1 : clamped < 0.8 ? 2 : 3;
    const ledColor =
      clamped >= 0.9
        ? Math.floor(gameTime / 180) % 2 === 0
          ? '#ff3b6b'
          : '#7f1d38'
        : clamped >= 0.6
          ? '#ffb830'
          : '#00e5ff';
    const positions = [-4.2, 0, 4.2];
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < litCount ? ledColor : '#1f142e';
      ctx.fillRect(positions[i] - 1.15, 5.9, 2.3, 2.3);
    }
  }

  // -------------------------------------------------------------------------
  // 3. LIVE SPINNING SPIRAL CYAN-MAGENTA PLASMA DRILL BIT (Sv.1 -> Sv.5)
  // -------------------------------------------------------------------------
  ctx.save();
  let drillShakeX = 0;
  let drillShakeY = 0;
  if (rig.isDrilling) {
    const intensity = isStruggling ? 2.4 : 1.25;
    drillShakeX = Math.sin(t * 72) * intensity * 0.65;
    drillShakeY = Math.sin(t * (isStruggling ? 88 : 54)) * (isStruggling ? 1.8 : 1.0);
  }
  ctx.translate(drillShakeX, 13.0 + drillShakeY);

  const drillLen = 13.2 + (drillTier - 1) * 1.1;
  const halfW = 6.8 + (drillTier - 1) * 0.22;

  // Metallic-ice drill cone base (crisp two-tone shading without per-frame gradient alloc)
  ctx.beginPath();
  ctx.moveTo(-halfW, 0);
  ctx.lineTo(0, drillLen);
  ctx.lineTo(halfW, 0);
  ctx.closePath();
  ctx.fillStyle = '#52b8eb';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-halfW, 0);
  ctx.lineTo(0, drillLen);
  ctx.lineTo(-halfW * 0.15, 0);
  ctx.closePath();
  ctx.fillStyle = '#d8f7ff';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(halfW * 0.2, 0);
  ctx.lineTo(0, drillLen);
  ctx.lineTo(halfW, 0);
  ctx.closePath();
  ctx.fillStyle = '#24467d';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-halfW, 0);
  ctx.lineTo(0, drillLen);
  ctx.lineTo(halfW, 0);
  ctx.closePath();
  ctx.strokeStyle = '#191026';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Single batched additive ('lighter') pass for plasma coils, drill aura & impact sparks!
  const spinSpeed = rig.isDrilling ? (isOverdrive ? 7.6 : 5.4) : 1.2;
  const phase = (t * spinSpeed) % 1;
  const coilCount = 3 + (drillTier >= 3 ? 1 : 0) + (drillTier >= 5 ? 1 : 0);
  const coilR = isOverdrive ? 255 : ar;
  const coilG = isOverdrive ? 124 : ag;
  const coilB = isOverdrive ? 48 : ab;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';

  // Cached glow sprite blits (zero gradient allocations!)
  blitGlow(
    ctx,
    isOverdrive ? 'amber' : 'cyan',
    0,
    drillLen * 0.52,
    drillLen * (rig.isDrilling ? 0.95 : 0.65),
    (rig.isDrilling ? 0.34 : 0.18) + (drillTier - 1) * 0.04
  );

  for (let k = 0; k < coilCount; k++) {
    const u0 = ((k + phase) / coilCount) * 0.86;
    const u1 = Math.min(0.96, u0 + 0.17);
    if (u0 >= 0.91) continue;
    const y0 = drillLen * u0;
    const y1 = drillLen * u1;
    const ym = (y0 + y1) * 0.5 + drillLen * 0.03;
    const r0 = halfW * (1 - u0) * 1.15;
    const r1 = halfW * (1 - u1) * 1.15;

    ctx.strokeStyle = `rgba(${coilR}, ${coilG}, ${coilB}, ${rig.isDrilling ? 0.92 : 0.74})`;
    ctx.lineWidth = rig.isDrilling ? 2.3 : 1.85;
    ctx.beginPath();
    ctx.moveTo(-r0, y0);
    ctx.quadraticCurveTo(0, ym, r1, y1);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 234, 255, 0.92)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(-r0, y0);
    ctx.quadraticCurveTo(0, ym, r1, y1);
    ctx.stroke();
  }

  if (rig.isDrilling) {
    blitGlow(ctx, isStruggling ? 'crimson' : 'amber', 0, drillLen, isStruggling ? 14 : 10, 0.85);
    const sparkCount = isStruggling ? 6 : 4;
    ctx.lineWidth = 1.1;
    for (let s = 0; s < sparkCount; s++) {
      const ang = -2.55 + (s / Math.max(1, sparkCount - 1)) * 2.0 + Math.sin(t * 44 + s * 2.1) * 0.25;
      const rStart = 1.8;
      const rEnd = 5.2 + ((s * 3 + Math.floor(t * 30)) % 4) * 1.4;
      ctx.strokeStyle = isStruggling
        ? s % 2 === 0
          ? 'rgba(255, 224, 96, 0.95)'
          : 'rgba(255, 86, 60, 0.92)'
        : 'rgba(255, 230, 128, 0.92)';
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * rStart, drillLen + Math.sin(ang) * rStart);
      ctx.lineTo(Math.cos(ang) * rEnd, drillLen + Math.sin(ang) * rEnd);
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.restore(); // End drill transform

  if (hullRatio < 0.25 && isAlarmOn) {
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.72)';
    ctx.lineWidth = 2;
    ctx.strokeRect(-18, -18, 36, 36);
  }

  ctx.restore(); // End rig transform

  // -------------------------------------------------------------------------
  // 4. SLEEK DARK-GLASS DRILLING PROGRESS BAR
  // -------------------------------------------------------------------------
  if (rig.isDrilling) {
    const barWidth = PLAYER_WIDTH + 6;
    const barHeight = 4.5;
    const barX = screenX - 3;
    const barY = screenY - 9;

    ctx.fillStyle = 'rgba(18, 10, 32, 0.86)';
    ctx.fillRect(barX, barY, barWidth, barHeight);

    const barColor =
      rig.drillBarColorOverride ??
      (isStruggling ? '#f97316' : isOverdrive ? '#fb923c' : '#00e5ff');
    ctx.fillStyle = barColor;
    ctx.fillRect(barX, barY, barWidth * Math.max(0, Math.min(1, rig.drillProgress)), barHeight);

    ctx.strokeStyle = 'rgba(216, 200, 248, 0.65)';
    ctx.lineWidth = 0.75;
    ctx.strokeRect(barX, barY, barWidth, barHeight);
  }

  ctx.restore();
}
