// Fictional founder archetypes for the bots. None of these are real people.

export interface Persona {
  id: string;
  name: string;
  tagline: string;
  emoji: string;
  weights: { cash: number; code: number; talent: number; users: number; ip: number };
  unicornBias: number; // how much it prefers upgrading over expanding
  featureBias: number; // how much it likes building Features / chasing PMF
  rdBias: number; // how much it likes R&D cards
  tradeEagerness: number; // 0..1, how often it sends B2B offers
  hackAggression: number; // 0..1, how eagerly it plays Hackers
  generosity: number; // 0.75..1: how lopsided an offer it will accept (lower = stingier)
  lines: Record<LineKey, string[]>;
}

export type LineKey =
  | 'funding'
  | 'unicorn'
  | 'feature'
  | 'rd'
  | 'hack'
  | 'hacked'
  | 'tradeYes'
  | 'tradeNo'
  | 'win'
  | 'roll7'
  | 'pmf';

export const PERSONAS: Persona[] = [
  {
    id: 'visionary',
    name: 'The Visionary',
    tagline: 'Thinks in decades, pitches in billions.',
    emoji: '🔭',
    weights: { cash: 1.35, code: 0.9, talent: 0.9, users: 1.0, ip: 1.35 },
    unicornBias: 1.6,
    featureBias: 0.8,
    rdBias: 0.9,
    tradeEagerness: 0.6,
    hackAggression: 0.4,
    generosity: 0.9,
    lines: {
      funding: ['Another round. The deck basically writes itself.', 'Raising again. The vision demands it.'],
      unicorn: ['This is what a category-defining company looks like.', 'Unicorn status. I said this in 2019.'],
      feature: ['Every feature is a step toward the future.'],
      rd: ['Moonshot budget approved.'],
      hack: ['Nothing personal. The market is a harsh teacher.'],
      hacked: ['A setback is just a plot twist.'],
      tradeYes: ['Aligned. Let us build the future together.'],
      tradeNo: ['That deal is not visionary enough.'],
      win: ['Ringing the bell. Told you so, a decade early.'],
      roll7: ['Volatility is opportunity in disguise.'],
      pmf: ['Product-market fit. Obviously.'],
    },
  },
  {
    id: 'growth',
    name: 'The Growth Guru',
    tagline: 'If it moves, A/B test it.',
    emoji: '📈',
    weights: { cash: 0.9, code: 1.3, talent: 1.3, users: 1.15, ip: 0.8 },
    unicornBias: 0.9,
    featureBias: 1.6,
    rdBias: 0.8,
    tradeEagerness: 0.8,
    hackAggression: 0.5,
    generosity: 1.0,
    lines: {
      funding: ['New market unlocked. Up and to the right.', 'Expansion is the strategy.'],
      unicorn: ['Hockey stick, achieved.'],
      feature: ['Shipped. Iterating.', 'Ship fast, measure later.', 'Feature velocity is a moat.'],
      rd: ['Running an experiment.'],
      hack: ['Growth sometimes means taking market share.'],
      hacked: ['Churn happens. We grow through it.'],
      tradeYes: ['Win-win. Love that funnel.'],
      tradeNo: ['The unit economics do not work for me.'],
      win: ['From zero to IPO. Pure compounding.'],
      roll7: ['Burn rate check. Painful but healthy.'],
      pmf: ['PMF reached. Pour fuel on it.'],
    },
  },
  {
    id: 'bootstrapper',
    name: 'The Bootstrapper',
    tagline: 'Profitable since day one. Never took a meeting.',
    emoji: '🥾',
    weights: { cash: 1.1, code: 1.1, talent: 1.0, users: 1.1, ip: 1.0 },
    unicornBias: 1.1,
    featureBias: 1.0,
    rdBias: 1.0,
    tradeEagerness: 0.25,
    hackAggression: 0.3,
    generosity: 0.75,
    lines: {
      funding: ['Funded by revenue, like a grown-up.', 'No VC needed for this one.'],
      unicorn: ['Unicorn without a single board seat sold.'],
      feature: ['Built it myself on a weekend.'],
      rd: ['Small bet, big upside.'],
      hack: ['Frugality includes taking what is lying around.'],
      hacked: ['I keep backups. Mostly.'],
      tradeYes: ['Fair price. Deal.'],
      tradeNo: ['I will just build it myself.', 'Hard pass. Margins matter.'],
      win: ['Ramen profitable to IPO. Zero dilution.'],
      roll7: ['This is why I keep a lean hand.'],
      pmf: ['Customers love it. They pay for it, too.'],
    },
  },
  {
    id: 'disruptor',
    name: 'The Disruptor',
    tagline: 'Move fast. Break your stuff.',
    emoji: '⚡',
    weights: { cash: 1.0, code: 1.0, talent: 1.15, users: 1.15, ip: 1.15 },
    unicornBias: 1.0,
    featureBias: 1.0,
    rdBias: 1.6,
    tradeEagerness: 0.5,
    hackAggression: 0.95,
    generosity: 0.8,
    lines: {
      funding: ['Disrupting another market.'],
      unicorn: ['Legacy players should be nervous.'],
      feature: ['Breaking things on purpose.'],
      rd: ['New weapon in the R&D lab.', 'Stealth mode activated.'],
      hack: ['Your Sector is now my Sector.', 'Disrupted.', 'Should have patched that.'],
      hacked: ['Bold. I respect it. Revenge is queued.'],
      tradeYes: ['Fine. For now.'],
      tradeNo: ['Why trade when I can take?'],
      win: ['The industry has been disrupted. You are welcome.'],
      roll7: ['Chaos is a ladder.'],
      pmf: ['Fit? We broke the market and rebuilt it.'],
    },
  },
  {
    id: 'serial',
    name: 'The Serial Founder',
    tagline: 'Fourth startup. Knows every trick.',
    emoji: '🔁',
    weights: { cash: 1.05, code: 1.05, talent: 1.05, users: 1.05, ip: 1.05 },
    unicornBias: 1.2,
    featureBias: 1.05,
    rdBias: 1.15,
    tradeEagerness: 0.9,
    hackAggression: 0.6,
    generosity: 0.95,
    lines: {
      funding: ['Done this four times. Still exciting.', 'Term sheet signed before lunch.'],
      unicorn: ['Fourth unicorn. Still a rush.'],
      feature: ['Seen this playbook before.'],
      rd: ['Investing in the long game.'],
      hack: ['Classic move. Learned it at startup number two.'],
      hacked: ['Been hacked before. Recovered every time.'],
      tradeYes: ['Good deal. Let us both win.'],
      tradeNo: ['I have seen this deal before. It ends badly.'],
      win: ['Exit number four. Same time next year?'],
      roll7: ['Every company hits a down quarter.'],
      pmf: ['Pattern recognized. PMF.'],
    },
  },
];

export const PERSONA_BY_ID: Record<string, Persona> = Object.fromEntries(PERSONAS.map((p) => [p.id, p]));

export function pickLine(persona: string | null, key: LineKey, seed: number): string | null {
  if (!persona) return null;
  const p = PERSONA_BY_ID[persona];
  if (!p) return null;
  const ls = p.lines[key];
  return ls[Math.abs(seed) % ls.length];
}
