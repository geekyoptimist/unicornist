import type { Resource, SectorType } from '../game/types';

// Classic palette: each resource owns the colour of its classic counterpart
// (Code = brick, Talent = lumber, Users = wool, Cash = grain, IP = ore). No other UI element uses these hues.
export const SECTOR_COLOR: Record<SectorType, string> = {
  code: '#C8553D',
  talent: '#2E7D32',
  users: '#9CCC4A',
  cash: '#F2B830',
  ip: '#8A9BA8',
  saturated: '#E6D3A3',
};

export const SECTOR_TOP: Record<SectorType, string> = {
  code: '#D46A52',
  talent: '#3F8F43',
  users: '#AED65F',
  cash: '#F6C653',
  ip: '#9DADB8',
  saturated: '#EEDFB8',
};

export const SECTOR_DARK: Record<SectorType, string> = {
  code: '#8E3B2A',
  talent: '#1B5E20',
  users: '#6E9A2C',
  cash: '#C08A12',
  ip: '#5D6D7A',
  saturated: '#C2A970',
};

/** Light card backgrounds */
export const SECTOR_LIGHT: Record<SectorType, string> = {
  code: '#F2C4B5',
  talent: '#B9DDB9',
  users: '#E3F2C6',
  cash: '#FCEBB8',
  ip: '#DCE3E8',
  saturated: '#F5EBD3',
};

// Seat colours chosen to stand out on every tile colour (pieces also get an ink outline).
// Purple sits toward magenta (hue ~295) so it never reads as Blue on a small phone board, even with deuteranopia.
export const PLAYER_COLORS = [
  { name: 'Blue', hex: '#2563EB', text: '#FFFFFF' },
  { name: 'Rose', hex: '#E11D48', text: '#FFFFFF' },
  { name: 'Purple', hex: '#A21CAF', text: '#FFFFFF' },
  { name: 'Orange', hex: '#F97316', text: '#1D1640' },
];

export const INK = '#1D1640';

export const money = (points: number) => (points >= 10 ? `$${(points / 10).toFixed(1)}B` : `$${points * 100}M`);
