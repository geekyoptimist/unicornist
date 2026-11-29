import type { Resource, SectorType } from '../game/types';

export const SECTOR_COLOR: Record<SectorType, string> = {
  cash: '#2FBF71',
  code: '#3D5AFE',
  talent: '#FFB627',
  users: '#FF5FA2',
  ip: '#8B5CF6',
  saturated: '#D9CFC1',
};

export const SECTOR_TOP: Record<SectorType, string> = {
  cash: '#5BD893',
  code: '#6F84FF',
  talent: '#FFCB5C',
  users: '#FF8CBD',
  ip: '#A88BFA',
  saturated: '#E8E0D4',
};

export const RES_ICON: Record<Resource, string> = {
  cash: '💵',
  code: '⌨️',
  talent: '🧑‍💻',
  users: '👥',
  ip: '💡',
};

export const PLAYER_COLORS = [
  { name: 'Red', hex: '#E8363F', text: '#FFFFFF' },
  { name: 'White', hex: '#F7F5FF', text: '#1D1640' },
  { name: 'Navy', hex: '#2B2170', text: '#FFFFFF' },
  { name: 'Teal', hex: '#12C2B0', text: '#1D1640' },
];

export const INK = '#1D1640';

export const money = (points: number) => (points >= 10 ? `$${(points / 10).toFixed(1)}B` : `$${points * 100}M`);
