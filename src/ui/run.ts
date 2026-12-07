// Viral loops: the Daily Board, "beat my run" challenge links, founder trophies and startup names.
// Everything lives in this browser (localStorage) or in the link itself, so no database is needed.
import type { G, GameOptions } from '../game/types';
import { valuation } from '../game/rules';
import { PERSONAS, PERSONA_BY_ID, randomLineup } from '../bots/founders';
import { resolveSiteUrl } from './origins';

// ---------- storage ----------

function load<T>(key: string, fallback: T): T {
  try {
    const s = localStorage.getItem(key);
    return s ? { ...fallback, ...JSON.parse(s) } : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* private mode */
  }
}

// ---------- the run a solo game belongs to ----------

/** A finished game boiled down to what a challenge or a daily result needs. */
export interface RunScore {
  won: boolean;
  quarters: number; // turns played when the game ended
  val: number; // my valuation in points (10 = $1B)
  rank: number; // 1 = IPO'd first
}

/** A challenge someone sent: their exact board and rivals, plus the score to beat. */
export interface Challenge {
  seed: string;
  bots: string[];
  options: Partial<GameOptions>;
  by: string; // challenger's founder name
  startup?: string;
  score: RunScore;
  day?: number; // set when the run was a Daily Board
}

export type RunKind = 'free' | 'daily' | 'challenge';
export interface Run {
  kind: RunKind;
  seed?: string;
  day?: number;
  challenge?: Challenge;
  solo?: boolean;
  demo?: boolean;
  rematch?: () => void; // set by the solo game: same rivals and options, starts at once
}

/** Which table this browser is in, for analytics. No player names. */
export function runMode(run: Run | undefined): 'solo' | 'daily' | 'challenge' | 'demo' | 'room' {
  if (run?.demo) return 'demo';
  if (run?.solo) return run.kind === 'free' ? 'solo' : run.kind;
  return 'room';
}

let current: Run = { kind: 'free' };
/** The solo game on screen sets this, so the game-over screen knows what to share. */
export const setRun = (r: Run | undefined) => (current = r || { kind: 'free' });
export const getRun = () => current;

/** Better run first: an IPO beats no IPO, then fewer quarters, then a higher valuation. */
export function compareScores(a: RunScore, b: RunScore) {
  if (a.won !== b.won) return a.won ? -1 : 1;
  if (a.won && a.quarters !== b.quarters) return a.quarters - b.quarters;
  if (a.val !== b.val) return b.val - a.val;
  return a.rank - b.rank;
}

export function scoreOf(G: G, me: string): RunScore {
  const order = G.order.slice().sort((a, b) => (a === G.winner ? -1 : b === G.winner ? 1 : valuation(G, b) - valuation(G, a)));
  return { won: G.winner === me, quarters: G.turn, val: valuation(G, me), rank: order.indexOf(me) + 1 };
}

// ---------- Daily Board ----------

const EPOCH = Date.UTC(2026, 11, 1); // Daily #1 = 1 Dec 2026, 00:00 UTC

/** Today's puzzle number from the UTC date, so every timezone shares one board. */
export function dayNumber(now = new Date()) {
  const utc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.max(1, Math.round((utc - EPOCH) / 86400000) + 1);
}

/** Milliseconds until the next 00:00 UTC, when the Daily Board changes. */
export function msUntilNextDaily(now = new Date()) {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(0, next - now.getTime());
}

/** Countdown as a duration, rounded up to the next minute: "12h 19m" or "5m". */
export function formatDailyCountdown(ms: number) {
  const totalMin = Math.min(24 * 60, Math.max(0, Math.ceil(ms / 60000)));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h <= 0) return `${m}m`;
  return `${h}h ${m}m`;
}

/** Placement as an ordinal: 1st, 2nd, 3rd, 4th. */
export function ordinal(n: number) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function hashRand(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

export function dailySetup(day = dayNumber()) {
  const seed = `unicornist-daily-${day}`;
  return { day, seed, bots: randomLineup(3, hashRand(seed)), options: {} as Partial<GameOptions> };
}

interface DailyState {
  streak: number;
  best: number;
  lastDay: number; // last day with a counted result
  results: Record<string, RunScore & { beat: string[] }>;
}
const DAILY_KEY = 'uni-daily';
export const dailyState = () => load<DailyState>(DAILY_KEY, { streak: 0, best: 0, lastDay: 0, results: {} });

/** Only the first finished game of the day counts, like a daily puzzle. Returns the counted result. */
export function recordDaily(day: number, score: RunScore, beat: string[]) {
  const s = dailyState();
  if (s.results[day]) return s;
  s.results[day] = { ...score, beat };
  s.streak = s.lastDay === day - 1 ? s.streak + 1 : 1;
  s.best = Math.max(s.best, s.streak);
  s.lastDay = day;
  save(DAILY_KEY, s);
  return s;
}

/** Streak as the player sees it on this UTC day: it only breaks once a whole UTC day is missed. */
export function liveStreak(now = new Date()) {
  const s = dailyState();
  return s.lastDay >= dayNumber(now) - 1 ? s.streak : 0;
}

/** Spoiler-free result text, Wordle style. */
export function dailyShareText(day: number, score: RunScore, beat: string[], streak: number, startup?: string) {
  const bar = (n: number) => '🟪'.repeat(Math.min(10, n)) + '⬜'.repeat(Math.max(0, 10 - n));
  const place = ordinal(score.rank);
  const head = `Unicornist Daily Board #${day} · ${score.won ? 'IPO 🦄' : `finished ${place}`}`;
  const line = score.won ? `${startup ? `${startup} ` : ''}IPO'd in ${score.quarters} quarters` : `${startup ? `${startup} ` : ''}reached $${score.val * 100}M`;
  const beats = beat.length ? `Beat ${beat.join(', ')}` : '';
  return [head, bar(score.val), line, beats, streak > 1 ? `🔥 ${streak}-day streak` : ''].filter(Boolean).join('\n');
}

// ---------- challenge links ----------

const b64url = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

/** Compact payload: short keys keep the link tweetable. */
export function encodeChallenge(c: Challenge) {
  const o = c.options;
  const opts = (o.balancedDice ? 'b' : '') + (o.friendlyHack === false ? 'h' : '') + (o.target && o.target !== 10 ? `t${o.target}` : '');
  return b64url(JSON.stringify([1, c.seed, c.bots.join('.'), opts, c.by, c.startup || '', c.score.won ? 1 : 0, c.score.quarters, c.score.val, c.score.rank, c.day || 0]));
}

export function decodeChallenge(s: string): Challenge | null {
  try {
    const a = JSON.parse(unb64url(s));
    if (!Array.isArray(a) || a[0] !== 1) return null;
    const bots = String(a[2]).split('.').filter((id) => PERSONA_BY_ID[id]);
    if (bots.length < 2 || bots.length > 3) return null;
    const opts = String(a[3] || '');
    const t = opts.match(/t(\d+)/);
    const options: Partial<GameOptions> = {};
    if (opts.includes('b')) options.balancedDice = true;
    if (opts.includes('h')) options.friendlyHack = false;
    if (t) options.target = Math.min(15, Math.max(5, Number(t[1])));
    const n = (x: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(x) || 0)));
    return {
      seed: String(a[1]).slice(0, 64),
      bots,
      options,
      by: String(a[4] || 'A founder').slice(0, 18),
      startup: String(a[5] || '').slice(0, 24) || undefined,
      score: { won: !!a[6], quarters: n(a[7], 1, 999), val: n(a[8], 0, 20), rank: n(a[9], 1, 4) },
      day: n(a[10], 0, 99999) || undefined,
    };
  } catch {
    return null;
  }
}

export const SITE = () =>
  resolveSiteUrl(
    (import.meta as { env?: { VITE_SITE_URL?: string } }).env?.VITE_SITE_URL,
    typeof location !== 'undefined' && location.protocol.startsWith('http') ? { origin: location.origin, pathname: location.pathname } : null,
  );
export const challengeUrl = (c: Challenge) => `${SITE()}?c=${encodeChallenge(c)}`;
export const dailyUrl = () => `${SITE()}?daily`;

/** Reads a challenge or daily request from the address bar (query string, so link previews work). */
export function runFromLocation(): { challenge?: Challenge; daily?: boolean; badChallenge?: boolean } {
  if (typeof location === 'undefined') return {};
  const q = new URLSearchParams(location.search);
  const c = q.get('c');
  if (c) {
    const ch = decodeChallenge(c);
    if (ch) return { challenge: ch, daily: q.has('daily') };
    return { badChallenge: true, daily: q.has('daily') };
  }
  if (q.has('daily')) return { daily: true };
  return {};
}

/** Drops ?c= / ?daily from the address bar once used, so a refresh doesn't restart it. */
export function clearLocationRun() {
  try {
    const q = new URLSearchParams(location.search);
    if (!q.has('c') && !q.has('daily')) return;
    q.delete('c');
    q.delete('daily');
    const qs = q.toString();
    history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : '') + location.hash);
  } catch {
    /* ignore */
  }
}

/** One line for the result screen: how my run stacks up against the challenger's. */
export function versus(mine: RunScore, theirs: RunScore, by: string, meLabel = 'You') {
  const c = compareScores(mine, theirs);
  const desc = (s: RunScore) => (s.won ? `IPO in ${s.quarters} quarters` : `$${s.val * 100}M, #${s.rank}`);
  return { iWin: c < 0, tie: c === 0, line: `${meLabel}: ${desc(mine)} · ${by}: ${desc(theirs)}`, postLine: `Me: ${desc(mine)} · ${by}: ${desc(theirs)}` };
}

// ---------- founder trophies ----------

interface RivalState {
  beat: Record<string, number>; // times I finished ahead of each founder
  lost: Record<string, number>; // times that founder IPO'd over me
}
const RIVAL_KEY = 'uni-rivals';
export const rivalState = () => load<RivalState>(RIVAL_KEY, { beat: {}, lost: {} });

/** Records a finished solo game. Returns founders beaten for the first time. */
export function recordRivals(G: G, me: string) {
  const s = rivalState();
  const myVal = valuation(G, me);
  const fresh: string[] = [];
  for (const pid of G.order) {
    const p = G.players[pid];
    if (pid === me || !p.persona) continue;
    const ahead = G.winner === me || (G.winner !== pid && myVal > valuation(G, pid));
    if (ahead) {
      if (!s.beat[p.persona]) fresh.push(p.persona);
      s.beat[p.persona] = (s.beat[p.persona] || 0) + 1;
    }
    if (G.winner === pid) s.lost[p.persona] = (s.lost[p.persona] || 0) + 1;
  }
  save(RIVAL_KEY, s);
  return fresh;
}

export function trophyCount() {
  const s = rivalState();
  return PERSONAS.filter((p) => s.beat[p.id]).length;
}

/** The founder who has IPO'd over you most (2 or more times), if any. */
export function nemesis(): { id: string; times: number } | null {
  const s = rivalState();
  let best: { id: string; times: number } | null = null;
  for (const [id, times] of Object.entries(s.lost)) if (PERSONA_BY_ID[id] && times >= 2 && (!best || times > best.times)) best = { id, times };
  return best;
}

// ---------- startup name ----------

const STARTUP_KEY = 'uni-startup';
export const getStartup = () => {
  try {
    return (localStorage.getItem(STARTUP_KEY) || '').trim();
  } catch {
    return '';
  }
};
export const setStartup = (s: string) => {
  try {
    localStorage.setItem(STARTUP_KEY, s.trim().slice(0, 24));
  } catch {
    /* ignore */
  }
};

const PREFIX = ['Hyper', 'Quantum', 'Seed', 'Blitz', 'Moon', 'Pivot', 'Stealth', 'Rocket', 'Lean', 'Vector', 'Nimbus', 'Bolt'];
const SUFFIX = ['ly', 'ify', 'Labs', 'AI', 'Stack', 'Base', 'Forge', 'io', 'Hub', 'Flow', 'Loop', 'Works'];
export function randomStartup() {
  const p = PREFIX[Math.floor(Math.random() * PREFIX.length)];
  const s = SUFFIX[Math.floor(Math.random() * SUFFIX.length)];
  return /^[a-z]/.test(s) ? p + s : `${p} ${s}`;
}
