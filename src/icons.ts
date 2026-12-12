/**
 * Minimalist Geometric SVG Icon Library & Shop Polygon/Level Helpers for Polyminer
 */

function svgIcon(inner: string, size: number = 13, stroke: string = 'currentColor'): string {
  return (
    `<svg class="ui-svg-icon" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" ` +
    `fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`
  );
}

export const UI_ICONS = {
  // HUD & Actions
  hull: svgIcon('<path d="M12 2l8 4v6c0 5-3.5 9-8 10-4.5-1-8-5-8-10V6l8-4z"/>', 13, '#34f5c5'),
  fuel: svgIcon('<rect x="5" y="4" width="10" height="16" rx="1"/><path d="M15 8h2a2 2 0 0 1 2 2v7a1 1 0 0 0 2 0v-6l-2-2"/><rect x="7" y="7" width="6" height="4" fill="#ff5aa8" stroke="none" opacity="0.45"/>', 13, '#ff5aa8'),
  heat: svgIcon('<path d="M14 14.76V5a2 2 0 0 0-4 0v9.76a4 4 0 1 0 4 0z"/><circle cx="12" cy="17" r="1.5" fill="#ff9254"/>', 13, '#ff9254'),
  cargo: svgIcon('<path d="M6 9l3.2-4 3.8 2.4L16.2 5 19 9z" fill="#ffca4a" stroke="none"/><path d="M3.5 9h17l-2.3 7.5H5.8L3.5 9z" fill="rgba(56,189,248,0.22)" stroke="#38bdf8"/><circle cx="7.8" cy="19.3" r="1.8" stroke="#ffca4a"/><circle cx="16.2" cy="19.3" r="1.8" stroke="#ffca4a"/>', 14, '#38bdf8'),
  coin: svgIcon('<circle cx="12" cy="12" r="8"/><path d="M12 7v10M9.5 10.5c0-1 1-1.5 2.5-1.5s2.5.6 2.5 1.5-1 1.5-2.5 1.5-2.5.6-2.5 1.5 1 1.5 2.5 1.5 2.5-.6 2.5-1.5"/>', 13, '#ffca4a'),
  debt: svgIcon('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/><path d="M7 15h4"/>', 13, '#ff587a'),
  coop: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18"/><path d="M12 3a14 14 0 0 0 0 18"/>', 13, '#2cf2ff'),
  coopOnline: svgIcon('<circle cx="12" cy="12" r="5" fill="#34f5c5" stroke="none"/><circle cx="12" cy="12" r="9" stroke="#34f5c5"/>', 12, '#34f5c5'),
  gamepad: svgIcon('<rect x="3" y="7" width="18" height="10" rx="3"/><path d="M7 12h4M9 10v4"/><circle cx="15.5" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="17.5" cy="13" r="1" fill="currentColor" stroke="none"/>', 14),
  soundOn: svgIcon('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>', 14),
  soundOff: svgIcon('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M22 9l-6 6M16 9l6 6"/>', 14, '#a292c4'),
  help: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 .5c0 1.8-2.5 2-2.5 4"/><circle cx="12" cy="17" r="0.8" fill="currentColor"/>', 14),
  reset: svgIcon('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', 13, '#ff8a96'),
  bolt: svgIcon('<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>', 13, '#2cf2ff'),
  alert: svgIcon('<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>', 13, '#ff587a'),
  layers: svgIcon('<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>', 13, '#b8a4e8'),
  trophy: svgIcon('<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>', 13, '#ffca4a'),
  check: svgIcon('<polyline points="20 6 9 17 4 12"/>', 13, '#34f5c5'),

  // Consumables & Museum
  repair: svgIcon('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4l-5.3 5.3 2 2 5.3-5.3a4 4 0 0 0 5.4-5.4l-2 2-2-2 2-2z"/>', 13, '#34f5c5'),
  teleporter: svgIcon('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>', 13, '#52daff'),
  dynamite: svgIcon('<rect x="6" y="7" width="12" height="12" rx="2"/><path d="M12 7V4l3-2"/>', 13, '#ff9254'),
  rail: svgIcon('<path d="M7 3v18M17 3v18M7 8h10M7 16h10"/>', 13, '#2ef2ff'),
  museum: svgIcon('<path d="M3 10h18M5 10v8M12 10v8M19 10v8M3 19h18M12 4l9 6H3l9-6z"/>', 13, '#ffbe3b'),
  lock: svgIcon('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', 14, '#8d7eb0'),

  // Upgrades & Shop
  drill: svgIcon('<path d="M6 4h12l-6 16L6 4z"/><path d="M8.5 9h7M10 13.5h4"/>', 14, '#ffca4a'),
  fuelTank: svgIcon('<rect x="5" y="4" width="10" height="16" rx="1"/><path d="M15 8h2a2 2 0 0 1 2 2v7"/><rect x="7" y="7" width="6" height="4" fill="#ff5aa8" stroke="none" opacity="0.45"/>', 14, '#ff5aa8'),
  engine: svgIcon('<path d="M12 3l4 8v5l-4 3-4-3v-5l4-8z"/><path d="M9.5 18.5L12 22l2.5-3.5"/>', 14, '#ff9254'),
  radar: svgIcon('<circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4"/><path d="M7.8 16.2a6 6 0 0 1 0-8.4"/><path d="M19 5a10 10 0 0 1 0 14"/>', 14, '#2cf2ff'),
  radiator: svgIcon('<path d="M12 3v18M5 7l14 10M19 7L5 17"/><circle cx="12" cy="12" r="2"/>', 14, '#6ef6ff'),
  shop: svgIcon('<circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M2 12h3M19 12h3M4.93 19.07l2.12-2.12M16.95 7.05l2.12-2.12"/>', 15, '#2cf2ff'),
  shield: svgIcon('<path d="M12 2l8 4v6c0 5-3.5 9-8 10-4.5-1-8-5-8-10V6l8-4z"/>', 13, '#6ef6ff'),
  rocket: svgIcon('<path d="M12 3l4 7v5l-4 3-4-3v-5l4-7z"/><path d="M8 14l-3 2v-3l3-2M16 14l3 2v-3l-3-2"/>', 13, '#f8f2ff')
} as const;

/**
 * Generates an inline SVG depicting a faceted regular mineral polygon matching canvas geometry.
 */
export function renderPolygonSvg(sides: number, color: string, size: number = 16): string {
  const safeSides = Math.max(3, Math.min(24, Math.floor(sides || 3)));
  const c = size / 2;
  const r = size * 0.43;
  const ir = r * 0.48;
  const ox: number[] = new Array(safeSides);
  const oy: number[] = new Array(safeSides);
  const ix: number[] = new Array(safeSides);
  const iy: number[] = new Array(safeSides);
  const outerPts: string[] = new Array(safeSides);
  const innerPts: string[] = new Array(safeSides);
  const step = (Math.PI * 2) / safeSides;

  for (let i = 0; i < safeSides; i++) {
    const a = -Math.PI / 2 + i * step;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    ox[i] = c + r * ca;
    oy[i] = c + r * sa;
    ix[i] = c + ir * ca;
    iy[i] = c + ir * sa;
    outerPts[i] = `${ox[i].toFixed(1)},${oy[i].toFixed(1)}`;
    innerPts[i] = `${ix[i].toFixed(1)},${iy[i].toFixed(1)}`;
  }

  const litBevels: string[] = [];
  const darkBevels: string[] = [];
  const ridges: string[] = [];

  for (let i = 0; i < safeSides; i++) {
    const next = (i + 1) % safeSides;
    const midAngle = -Math.PI / 2 + (i + 0.5) * step;
    const dot = -(Math.cos(midAngle) * 0.7071 + Math.sin(midAngle) * 0.7071);
    const bevelPath =
      `M${ox[i].toFixed(1)},${oy[i].toFixed(1)} ` +
      `L${ox[next].toFixed(1)},${oy[next].toFixed(1)} ` +
      `L${ix[next].toFixed(1)},${iy[next].toFixed(1)} ` +
      `L${ix[i].toFixed(1)},${iy[i].toFixed(1)}Z`;

    if (dot > 0.12) litBevels.push(bevelPath);
    else if (dot < -0.15) darkBevels.push(bevelPath);

    ridges.push(`M${ox[i].toFixed(1)},${oy[i].toFixed(1)} L${ix[i].toFixed(1)},${iy[i].toFixed(1)}`);
  }

  const litPathEl = litBevels.length > 0 ? `<path d="${litBevels.join('')}" fill="rgba(255,255,255,0.34)"/>` : '';
  const darkPathEl = darkBevels.length > 0 ? `<path d="${darkBevels.join('')}" fill="rgba(0,0,0,0.30)"/>` : '';
  const ridgePathEl = `<path d="${ridges.join('')}" stroke="rgba(255,255,255,0.26)" stroke-width="0.65" fill="none"/>`;
  const glintEl =
    safeSides >= 5
      ? `<circle cx="${(c - ir * 0.65).toFixed(1)}" cy="${(c - ir * 0.65).toFixed(1)}" r="${Math.max(0.9, size * 0.065).toFixed(1)}" fill="#ffffff" opacity="0.88"/>`
      : '';

  return (
    `<svg class="ui-svg-icon" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<polygon points="${outerPts.join(' ')}" fill="${color}" stroke="rgba(15,23,42,0.75)" stroke-width="1.15" stroke-linejoin="round"/>` +
    litPathEl +
    darkPathEl +
    ridgePathEl +
    `<polygon points="${innerPts.join(' ')}" fill="rgba(255,255,255,0.26)" stroke="rgba(255,255,255,0.45)" stroke-width="0.6"/>` +
    glintEl +
    `</svg>`
  );
}

/**
 * Generates a segmented 5-bar upgrade level indicator.
 */
export function renderLevelSegmentsHtml(currentLevel: number, maxLevel: number): string {
  const clampedMax = Math.max(1, Math.floor(maxLevel || 1));
  const clampedCur = Math.max(0, Math.min(clampedMax, Math.floor(currentLevel || 0)));
  const isMaxed = clampedCur >= clampedMax;
  let segs = '';
  for (let i = 1; i <= clampedMax; i++) {
    const filledCls = i <= clampedCur ? ' filled' : '';
    const maxedCls = isMaxed && i <= clampedCur ? ' maxed' : '';
    segs += `<span class="level-seg${filledCls}${maxedCls}"></span>`;
  }
  return `<span class="level-segments" aria-label="Seviye ${clampedCur}/${clampedMax}">${segs}</span>`;
}

/**
 * Generates an inline SVG matching each custom Canvas 2D archaeological relic design.
 */
export function renderRelicSvg(relicId: string, size: number = 34): string {
  const wrap = (inner: string) =>
    `<svg class="ui-svg-icon" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 48 48">${inner}</svg>`;

  switch (relicId) {
    case 'trilobite':
      return wrap(
        `<ellipse cx="24" cy="24" rx="14" ry="17" fill="rgba(251,191,36,0.16)"/>` +
        `<path d="M14,22 A10,10 0 0,1 34,22 Z" fill="#f59e0b" stroke="#fef3c7" stroke-width="1.2"/>` +
        `<rect x="14.5" y="24" width="19" height="2.6" rx="1" fill="#fbbf24"/>` +
        `<rect x="15.8" y="27.5" width="16.4" height="2.6" rx="1" fill="#d97706"/>` +
        `<rect x="17.1" y="31" width="13.8" height="2.6" rx="1" fill="#fbbf24"/>` +
        `<rect x="18.4" y="34.5" width="11.2" height="2.6" rx="1" fill="#d97706"/>` +
        `<ellipse cx="24" cy="26" rx="3.2" ry="10" fill="#fef08a"/>` +
        `<rect x="18.5" y="16" width="2.2" height="2.6" fill="#451a03"/>` +
        `<rect x="27.3" y="16" width="2.2" height="2.6" fill="#451a03"/>`
      );
    case 'amber':
      return wrap(
        `<defs><linearGradient id="ambG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fef08a"/><stop offset="45%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#92400e"/></linearGradient></defs>` +
        `<circle cx="24" cy="24" r="19" fill="rgba(245,158,11,0.16)"/>` +
        `<polygon points="24,9 35,20 34,32 24,39 14,32 13,20" fill="url(#ambG)" stroke="#fde68a" stroke-width="1.4" stroke-linejoin="round"/>` +
        `<ellipse cx="24" cy="25" rx="2.7" ry="5.3" transform="rotate(16 24 25)" fill="#451a03"/>` +
        `<path d="M24,23 L19,20 M24,23 L29,21 M24,26 L20,29 M24,26 L28,30" stroke="#451a03" stroke-width="1.2" stroke-linecap="round"/>` +
        `<polygon points="23,12 17,20 21,21" fill="rgba(255,255,255,0.65)"/>`
      );
    case 'dino_skull':
      return wrap(
        `<circle cx="24" cy="24" r="18" fill="rgba(168,85,247,0.18)"/>` +
        `<polygon points="13,18 21,12 31,14 38,22 36,28 23,28 20,35 13,31" fill="#c084fc" stroke="#f3e8ff" stroke-width="1.3" stroke-linejoin="round"/>` +
        `<polygon points="19,18 25,18 23,23 18,22" fill="#2e1065"/>` +
        `<rect x="32" y="20" width="2.6" height="2" fill="#2e1065"/>` +
        `<polygon points="25,28 26.3,32.5 27.6,28" fill="#ffffff"/>` +
        `<polygon points="28,28 29.3,32.5 30.6,28" fill="#ffffff"/>` +
        `<polygon points="31,28 32.3,32.5 33.6,28" fill="#ffffff"/>` +
        `<polygon points="34,28 35.3,32.5 36.6,28" fill="#ffffff"/>`
      );
    case 'alien_gear': {
      const pts: string[] = [];
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8;
        const r = i % 2 === 0 ? 15 : 10.8;
        pts.push(`${(24 + r * Math.cos(a)).toFixed(1)},${(24 + r * Math.sin(a)).toFixed(1)}`);
      }
      return wrap(
        `<circle cx="24" cy="24" r="19" fill="rgba(6,182,212,0.16)"/>` +
        `<polygon points="${pts.join(' ')}" fill="#0891b2" stroke="#67e8f9" stroke-width="1.3" stroke-linejoin="round"/>` +
        `<circle cx="24" cy="24" r="6.2" fill="#083344" stroke="#22d3ee" stroke-width="1.3"/>` +
        `<circle cx="24" cy="24" r="2.8" fill="#cffafe"/>`
      );
    }
    case 'obsidian_tablet':
      return wrap(
        `<circle cx="24" cy="24" r="19" fill="rgba(148,163,184,0.16)"/>` +
        `<polygon points="14,10 31,10 35,15 35,38 13,38 13,14" fill="#1e293b" stroke="#94a3b8" stroke-width="1.4" stroke-linejoin="round"/>` +
        `<rect x="16" y="13" width="16" height="22" fill="none" stroke="#475569" stroke-width="1"/>` +
        `<path d="M24,16 L28,20 L24,24 L20,20 Z M24,24 L24,32 M20,28 L24,32 L28,28" fill="none" stroke="#bae6fd" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`
      );
    case 'core_shard':
      return wrap(
        `<circle cx="24" cy="24" r="19" fill="rgba(236,72,153,0.18)"/>` +
        `<polygon points="24,8 33,21 30,36 24,40 16,33 15,20" fill="#ec4899"/>` +
        `<polygon points="24,8 15,20 22,27 24,20" fill="#f9a8d4"/>` +
        `<polygon points="24,20 33,21 30,36 24,40" fill="#9d174d"/>` +
        `<polygon points="24,8 33,21 30,36 24,40 16,33 15,20" fill="none" stroke="#fdf2f8" stroke-width="1.3" stroke-linejoin="round"/>` +
        `<circle cx="22" cy="18" r="2.3" fill="#ffffff"/>`
      );
    default:
      return wrap(`<circle cx="24" cy="24" r="10" fill="none" stroke="#fbbf24" stroke-width="2"/>`);
  }
}
