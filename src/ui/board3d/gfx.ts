// Graphics quality tier for the 3D board.
//
// 'high' = post-processing (bloom, vignette, MSAA), full particle counts, dpr up to 2.
// 'low'  = no post-processing, fewer particles and cloud detail, dpr up to 1.5.
//
// Picked once per page load: `?gfx=high|low` wins, then a saved choice (localStorage `unicornist.gfx`),
// then a hardware guess. While playing, a frame-rate monitor can drop 'high' to 'low' (see Board3D);
// that drop is remembered for the session so the next game starts on the tier that worked.

export type GfxTier = 'high' | 'low';

const KEY = 'unicornist.gfx';
const SESSION_KEY = 'unicornist.gfx.auto';

function read(store: () => Storage, key: string): string | null {
  try {
    return store().getItem(key);
  } catch {
    return null;
  }
}

function guess(): GfxTier {
  if (typeof navigator === 'undefined') return 'high';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency || 8;
  const mem = nav.deviceMemory || 8;
  if (cores <= 4 || mem <= 3) return 'low';
  return 'high';
}

function initial(): GfxTier {
  if (typeof window === 'undefined') return 'high';
  const q = new URLSearchParams(location.search).get('gfx');
  if (q === 'high' || q === 'low') return q;
  const saved = read(() => localStorage, KEY);
  if (saved === 'high' || saved === 'low') return saved;
  const auto = read(() => sessionStorage, SESSION_KEY);
  if (auto === 'low') return 'low';
  return guess();
}

let tier: GfxTier = initial();
const listeners = new Set<(t: GfxTier) => void>();

export const getGfx = () => tier;

/** Was the tier forced by the URL or a saved setting? Then the frame-rate monitor leaves it alone. */
export const gfxPinned = () => {
  if (typeof window === 'undefined') return false;
  const q = new URLSearchParams(location.search).get('gfx');
  return q === 'high' || q === 'low' || !!read(() => localStorage, KEY);
};

export function setGfx(t: GfxTier, opts: { save?: boolean; auto?: boolean } = {}) {
  if (t === tier) return;
  tier = t;
  try {
    if (opts.save) localStorage.setItem(KEY, t);
    if (opts.auto) sessionStorage.setItem(SESSION_KEY, t);
  } catch {
    /* storage blocked: the choice still applies to this page */
  }
  listeners.forEach((l) => l(t));
}

export function onGfx(l: (t: GfxTier) => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
