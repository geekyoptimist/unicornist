// Small per-browser preferences (safe if storage is blocked).
import { useEffect, useState } from 'react';

const get = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const set = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
};

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

/** Re-render when any preference changes. */
export function usePrefs() {
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    listeners.add(f);
    return () => void listeners.delete(f);
  }, []);
}

// ---- classic name hints ("Code" with a small "Brick" under it) ----
export type HintMode = 'auto' | 'on' | 'off';
export const getHintMode = (): HintMode => (get('unicornist.classicHints') as HintMode) || 'auto';
export const setHintMode = (m: HintMode) => (set('unicornist.classicHints', m), notify());
export const gamesPlayed = () => Number(get('unicornist.gamesPlayed') || 0);
export const countGamePlayed = () => set('unicornist.gamesPlayed', String(gamesPlayed() + 1));
/** Auto = on for a player's first 3 games. */
export const classicHints = () => {
  const m = getHintMode();
  return m === 'on' || (m === 'auto' && gamesPlayed() < 3);
};

// ---- solo bot speed ----
export const SPEEDS = [1, 2, 4] as const;
export const getSpeed = () => {
  const n = Number(get('unicornist.speed'));
  // 1x for a first game, 2x by default after that; an explicit choice is remembered.
  return (SPEEDS as readonly number[]).includes(n) ? n : gamesPlayed() >= 1 ? 2 : 1;
};
export const setSpeed = (n: number) => (set('unicornist.speed', String(n)), notify());

// ---- auto-roll at the start of your quarter (off by default) ----
export const getAutoRoll = () => get('unicornist.autoRoll') === '1';
export const setAutoRoll = (on: boolean) => (set('unicornist.autoRoll', on ? '1' : '0'), notify());
