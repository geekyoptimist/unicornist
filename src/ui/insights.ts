// Fun end-of-game insights for the game-over modal and the share card.
// Every candidate gets a score; the three most interesting win. Pure functions of G.
import type { G } from '../game/types';
import { statsOf } from '../game/types';
import { publicValuation, valuation } from '../game/rules';
import { money } from './theme';

export interface Insight {
  id: string;
  icon: string; // a short glyph drawn in the badge (no emoji: canvas fonts vary)
  title: string; // playful headline
  score: number;
}

/** Who the headlines speak about: the viewer ("you"), the sharer ("me"), or the winner for spectators ("them"). */
type Voice = 'you' | 'me' | 'them';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Insights about one player's own game (subject-less headlines, so they read on any card). */
function ownInsights(G: G, pid: string, voice: Voice): Insight[] {
  const s = statsOf(G, pid);
  const won = G.winner === pid;
  const out: Insight[] = [];
  const add = (id: string, icon: string, title: string, score: number) => out.push({ id, icon, title, score });
  const nameOf = (p: string) => G.players[p]?.name ?? 'Someone';
  const I = voice === 'me' ? 'me' : voice === 'you' ? 'you' : G.players[pid]?.name.split(' ')[0] ?? 'them';

  if (s.hacked >= 2) add('hacked', '!', won ? `Got hacked ${s.hacked} times and still IPO'd` : `Got hacked ${s.hacked} times. The Hack had a favorite`, (won ? 14 : 8) + s.hacked * 6);
  if (s.trades >= 3) add('deals', '⇄', `Closed ${s.trades} B2B deals. Networking pays`, 6 + s.trades * 4);
  if (s.longestChain >= 5) add('chain', '━', `Longest Feature chain: ${s.longestChain}`, 8 + (s.longestChain - 4) * 6);
  if (s.bestHaul >= 4) add('haul', '+', `Biggest single-roll haul: +${s.bestHaul} cards`, 4 + (s.bestHaul - 3) * 9);
  const rolls = s.rolls.map((n, t) => [t, n] as const).filter(([t]) => t >= 2);
  const fav = rolls.slice().sort((a, b) => b[1] - a[1])[0];
  if (fav && fav[1] >= 3) {
    if (fav[0] === 7) add('fav7', '7', `Rolled 7 the most (${fav[1]} times). Agent of chaos`, 10 + fav[1] * 4);
    else add('fav', String(fav[0]), `Rolled ${fav[0]} the most (${fav[1]} times)`, 3 + fav[1] * 3 + (Math.abs(7 - fav[0]) >= 3 ? 8 : 0));
  }
  const thief = Object.entries(s.stolenBy).sort((a, b) => b[1] - a[1])[0];
  if (thief && thief[1] >= 2) add('nemesis', '☠', `Nemesis: ${nameOf(thief[0])} stole from ${I} ${plural(thief[1], 'time')}`, 10 + thief[1] * 7);
  if (won && s.lastAt >= 3) add('comeback', '↗', `Comeback: was dead last in Quarter ${s.lastAt}`, 18 + s.lastAt * 3);
  if (s.steals >= 3) add('thief', '⌁', `Ran ${s.steals} successful Hacks`, 4 + s.steals * 5);
  if (won && G.turn <= 13) add('speed', '»', `IPO'd in just ${plural(G.turn, 'quarter')}`, 10 + (16 - G.turn) * 6);
  if (won && G.turn >= 6 && s.ledQuarters >= Math.max(4, (G.turn - 1) * 0.7)) add('wire', '★', `Led ${s.ledQuarters} of ${G.turn - 1} quarters. Never looked back`, 14 + s.ledQuarters);
  if (s.rdBought >= 4) add('rd', '?', `Funded ${s.rdBought} R&D projects. Lab coat earned`, 4 + s.rdBought * 4);
  const patents = (G.players[pid]?.rd || []).filter((c) => c.type === 'patent').length;
  if (patents >= 1 && valuation(G, pid) > publicValuation(G, pid)) add('patent', '©', `Hid ${plural(patents, 'Patent')} until the very end`, 8 + patents * 9);
  if (s.burned >= 6) add('burn', '~', `Burned ${s.burned} cards to Burn Rate. Spent like a Series A`, 2 + s.burned * 2);
  if (s.bankTrades >= 5) add('bank', '$', `Made ${s.bankTrades} Open Market trades`, s.bankTrades * 2.5);
  if (s.takeover >= 3) add('takeover', '⚑', `One Hostile Takeover grabbed ${s.takeover} cards`, 6 + s.takeover * 5);
  const unicorns = Object.values(G.buildings).filter((b) => b.owner === pid && b.kind === 'unicorn').length;
  if (unicorns >= 3) add('unicorns', 'U', `Built ${unicorns} Unicorns`, 6 + unicorns * 4);
  if (won) {
    const runner = G.order.filter((p) => p !== pid).sort((a, b) => valuation(G, b) - valuation(G, a))[0];
    if (runner && valuation(G, runner) >= G.options.target - 1) add('photo', '◎', `Photo finish: ${nameOf(runner)} was ${money(G.options.target - valuation(G, runner))} away`, 26);
  }
  // Fillers, so there are always three
  if (s.income > 0) add('income', '↓', `Collected ${s.income} cards of Revenue`, 1 + s.income / 20);
  add('built', '▲', `Built ${plural(s.built, 'thing')} in ${plural(G.turn, 'quarter')}`, 1);
  return out;
}

/** "You vs the winner" lines for a player who didn't win. */
function versusInsights(G: G, me: string, voice: Voice): Insight[] {
  const w = G.winner!;
  const a = statsOf(G, me);
  const b = statsOf(G, w);
  const wn = G.players[w].name;
  const I = voice === 'me' ? 'I' : 'you';
  const my = voice === 'me' ? 'my' : 'your';
  const meObj = voice === 'me' ? 'me' : 'you';
  const Cap = (t: string) => t[0].toUpperCase() + t.slice(1);
  const out: Insight[] = [];
  const add = (id: string, icon: string, title: string, score: number) => out.push({ id, icon, title, score });
  const gap = G.options.target - valuation(G, me);
  if (gap <= 2) add('vsgap', '◎', `So close: ${I} ended ${money(gap)} short of the IPO`, 22 - gap * 4);
  else add('vsgap', '◎', `${wn} IPO'd. ${Cap(I)} finished ${money(gap)} short`, 2);
  if ((a.stolenBy[w] || 0) >= 2) add('vsthief', '☠', `${wn} stole from ${meObj} ${plural(a.stolenBy[w], 'time')}`, 12 + a.stolenBy[w] * 6);
  if (b.trades >= a.trades + 2) add('vsdeals', '⇄', `${wn} closed ${b.trades} B2B deals to ${my} ${a.trades}`, 8 + (b.trades - a.trades) * 3);
  if (a.trades >= b.trades + 2) add('vsdeals2', '⇄', `${Cap(I)} closed more deals than ${wn} (${a.trades} vs ${b.trades})`, 6 + (a.trades - b.trades) * 2);
  if (a.income > b.income) add('vsincome', '↓', `${Cap(I)} out-earned ${wn} on Revenue: ${a.income} vs ${b.income}. Unlucky`, 10 + Math.min(10, a.income - b.income));
  if (b.income > a.income + 5) add('vsincome2', '↓', `${wn} collected ${b.income - a.income} more cards from the board than ${meObj}`, 6 + Math.min(10, (b.income - a.income) / 2));
  if (a.longestChain > b.longestChain && a.longestChain >= 5) add('vschain', '━', `${Cap(my)} Feature chain beat ${wn}'s: ${a.longestChain} vs ${b.longestChain}`, 9);
  if ((b.stolenBy[me] || 0) >= 2) add('vsrevenge', '⌁', `${Cap(I)} hacked ${wn} ${plural(b.stolenBy[me], 'time')}. Not enough`, 8 + b.stolenBy[me] * 3);
  if (b.lastAt >= 3) add('vscomeback', '↗', `${wn} was dead last in Quarter ${b.lastAt}, then won`, 16 + b.lastAt * 2);
  return out;
}

/**
 * The three insights to show `me`. A winner (or a spectator) gets the winner's best moments;
 * anyone else gets "you vs the winner" lines, topped up with their own highlights.
 */
export function pickInsights(G: G, me: string | null, voice: Voice = 'you', n = 3): Insight[] {
  if (!G.winner) return [];
  const pov = me && G.players[me] ? me : G.winner;
  let all: Insight[];
  let lead: Insight[] = [];
  if (pov === G.winner) all = ownInsights(G, pov, voice);
  else {
    // A player who lost always gets at least one "you vs the winner" line, the best one first
    const vs = versusInsights(G, pov, voice === 'them' ? 'you' : voice).sort((a, b) => b.score - a.score);
    lead = vs.slice(0, 1);
    all = [...vs.slice(1).map((i) => ({ ...i, score: i.score + 4 })), ...ownInsights(G, pov, voice)];
  }
  const seen = new Set<string>();
  return [...lead, ...all.sort((a, b) => b.score - a.score)]
    .filter((i) => {
      // One insight per theme (e.g. not both "nemesis" and "vsthief")
      const theme = i.id.replace(/^vs/, '').replace(/2$/, '').replace('revenge', 'thief').replace('nemesis', 'thief');
      if (seen.has(theme)) return false;
      seen.add(theme);
      return true;
    })
    .slice(0, n);
}

