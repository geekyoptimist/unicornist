// Resource icons: one hand-written SVG per resource, used everywhere (hand, chips, board, share card).
// Each one is a startup object drawn on a classic silhouette (brick, tree, sheep, wheat, ore), so both readings land.
import type { SectorType } from '../game/types';
import { SECTOR_COLOR, SECTOR_DARK } from './theme';

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;

const B = SECTOR_COLOR;
const D = SECTOR_DARK;

export const ICON_SVG: Record<SectorType, string> = {
  // Code: a brick with </> engraved on its face
  code: svg(`
    <path d="M8 27 L18 16 L56 16 L46 27 Z" fill="#E58A75" stroke="${D.code}" stroke-width="3"/>
    <path d="M46 27 L56 16 L56 38 L46 49 Z" fill="#A9442F" stroke="${D.code}" stroke-width="3"/>
    <path d="M8 27 L46 27 L46 49 L8 49 Z" fill="${B.code}" stroke="${D.code}" stroke-width="3"/>
    <path d="M19 32 L14 38 L19 44 M24 44 L30 32 M35 32 L40 38 L35 44" fill="none" stroke="#FFFFFF" stroke-width="3.2"/>`),
  // Talent: a pine tree wearing a graduation cap
  talent: svg(`
    <path d="M28 47 L36 47 L36 57 L28 57 Z" fill="#7A4B21" stroke="${D.talent}" stroke-width="3"/>
    <path d="M32 23 L53 48 L11 48 Z" fill="${B.talent}" stroke="${D.talent}" stroke-width="3"/>
    <path d="M32 14 L47 35 L17 35 Z" fill="#43A047" stroke="${D.talent}" stroke-width="3"/>
    <path d="M24 30 L30 25" fill="none" stroke="#FFFFFF" stroke-width="2.6" opacity="0.8"/>
    <path d="M32 4 L45 9.5 L32 15 L19 9.5 Z" fill="#1D1640" stroke="#1D1640" stroke-width="2"/>
    <path d="M45 9.5 L45 17" fill="none" stroke="#F2B830" stroke-width="2.6"/>`),
  // Users: a fluffy sheep whose wool is three avatar heads
  users: svg(`
    <path d="M24 46 L24 56 M40 47 L40 57" stroke="${D.users}" stroke-width="4"/>
    <circle cx="25" cy="34" r="11" fill="#FFFFFF" stroke="${D.users}" stroke-width="3"/>
    <circle cx="40" cy="27" r="11" fill="#FFFFFF" stroke="${D.users}" stroke-width="3"/>
    <circle cx="45" cy="41" r="10" fill="#FFFFFF" stroke="${D.users}" stroke-width="3"/>
    <circle cx="25" cy="32" r="3.6" fill="${B.users}"/><path d="M19 41 Q25 34 31 41" fill="${B.users}"/>
    <circle cx="40" cy="25" r="3.6" fill="${B.users}"/><path d="M34 34 Q40 27 46 34" fill="${B.users}"/>
    <circle cx="45" cy="39" r="3.2" fill="${B.users}"/><path d="M40 47 Q45 41 50 47" fill="${B.users}"/>
    <ellipse cx="11" cy="38" rx="6" ry="7.5" fill="${D.users}" stroke="${D.users}" stroke-width="2"/>
    <circle cx="9.5" cy="36" r="1.4" fill="#FFFFFF"/>`),
  // Cash: a wheat sheaf whose kernels are coins
  cash: svg(`
    <path d="M32 58 L32 18" stroke="${D.cash}" stroke-width="3.4"/>
    <path d="M32 50 Q22 50 18 42 M32 50 Q42 50 46 42" fill="none" stroke="${D.cash}" stroke-width="3"/>
    <circle cx="24" cy="40" r="6" fill="${B.cash}" stroke="${D.cash}" stroke-width="3"/>
    <circle cx="40" cy="40" r="6" fill="${B.cash}" stroke="${D.cash}" stroke-width="3"/>
    <circle cx="24" cy="28" r="6" fill="${B.cash}" stroke="${D.cash}" stroke-width="3"/>
    <circle cx="40" cy="28" r="6" fill="${B.cash}" stroke="${D.cash}" stroke-width="3"/>
    <circle cx="32" cy="14" r="6.5" fill="${B.cash}" stroke="${D.cash}" stroke-width="3"/>
    <circle cx="22.5" cy="38.5" r="1.6" fill="#FFFFFF"/><circle cx="38.5" cy="38.5" r="1.6" fill="#FFFFFF"/>
    <circle cx="22.5" cy="26.5" r="1.6" fill="#FFFFFF"/><circle cx="38.5" cy="26.5" r="1.6" fill="#FFFFFF"/>
    <circle cx="30.5" cy="12.5" r="1.8" fill="#FFFFFF"/>`),
  // IP: a faceted ore crystal with a lightbulb filament glowing inside
  ip: svg(`
    <path d="M6 55 L13 44 L24 42 L33 46 L47 41 L58 55 Z" fill="${D.ip}" stroke="#3F4B55" stroke-width="3"/>
    <path d="M32 6 L47 23 L41 48 L23 48 L17 23 Z" fill="${B.ip}" stroke="${D.ip}" stroke-width="3"/>
    <path d="M32 6 L27 23 L17 23 M27 23 L23 48" fill="none" stroke="#DCE3E8" stroke-width="2.4"/>
    <circle cx="33" cy="30" r="7.5" fill="#FFE27A" opacity="0.55"/>
    <path d="M29 38 L29 33 Q33 24 37 33 L37 38 M29 38 L37 38" fill="none" stroke="#C08A12" stroke-width="2.6"/>`),
  // Empty: a lone tumbleweed
  saturated: svg(`
    <circle cx="32" cy="34" r="17" fill="${B.saturated}" stroke="${D.saturated}" stroke-width="3"/>
    <path d="M20 28 Q32 18 44 30 M18 38 Q32 46 46 36 M26 20 Q22 34 30 50 M38 19 Q44 34 36 50" fill="none" stroke="${D.saturated}" stroke-width="2.4"/>
    <path d="M8 56 L56 56" stroke="${D.saturated}" stroke-width="3"/>`),
};

export const iconDataUrl = (r: SectorType) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ICON_SVG[r])}`;

export function ResIcon({ r, size = 20, className }: { r: SectorType; size?: number; className?: string }) {
  return <img className={`res-icon ${className ?? ''}`} src={iconDataUrl(r)} width={size} height={size} alt="" draggable={false} />;
}

/** Small line icons for player-card stats (same ink style as the resource set). */
export type StatKind = 'cards' | 'rd' | 'chain' | 'hacker';
const STAT_PATH: Record<StatKind, JSX.Element> = {
  cards: (
    <>
      <rect x="3" y="5" width="10" height="14" rx="2" fill="#fff" />
      <rect x="9" y="3" width="10" height="14" rx="2" fill="#E4DAFF" />
    </>
  ),
  rd: (
    <>
      <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3" fill="#E4DAFF" />
      <path d="M7.5 15h9" />
    </>
  ),
  chain: (
    <>
      <rect x="2.5" y="8" width="9" height="8" rx="4" fill="none" />
      <rect x="12.5" y="8" width="9" height="8" rx="4" fill="none" />
      <path d="M9 12h6" />
    </>
  ),
  hacker: (
    <>
      <path d="M5 20v-6a7 7 0 0 1 14 0v6z" fill="#3a2f6b" />
      <path d="M9 14l2 1.5M15 14l-2 1.5" stroke="#ff5f86" />
    </>
  ),
};
export function StatIcon({ k, size = 15 }: { k: StatKind; size?: number }) {
  return (
    <svg className="stat-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#1D1640" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {STAT_PATH[k]}
    </svg>
  );
}
