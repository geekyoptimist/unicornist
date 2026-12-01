// The founder bots: playful, affectionate parodies of famous founders' public business personas.
// Not affiliated with or endorsed by the people named. Every line is a joke about startup culture,
// written for this game: none is a real quote, and none makes claims about anyone's private life.
// No likenesses: bots show a monogram badge and an emoji, never a face.

export const PARODY_DISCLAIMER = 'Founder bots are playful parodies. Not affiliated with or endorsed by the people named.';

export type Archetype =
  | 'Visionary'
  | 'Growth hacker'
  | 'Bootstrapper'
  | 'Disruptor'
  | 'Serial founder'
  | 'Deep-tech'
  | 'Ex-banker'
  | 'Community builder';

/** Who a bot aims the Hack at. */
export type HackTarget = 'leader' | 'grudge' | 'richest' | 'weakest';

export interface Persona {
  id: string;
  name: string; // full name, used as the seat name
  first: string;
  initials: string; // monogram badge
  badge: string; // badge colour
  badgeText: string;
  company: string; // referenced in text only, never a logo
  archetype: Archetype;
  tagline: string; // one-line backstory
  style: string; // short play-style hint for the picker
  emoji: string;
  weights: { cash: number; code: number; talent: number; users: number; ip: number };
  unicornBias: number; // how much it prefers upgrading over expanding
  featureBias: number; // how much it likes building Features / chasing PMF
  rdBias: number; // how much it likes R&D cards
  tradeEagerness: number; // 0..1, how often it sends B2B offers
  hackAggression: number; // 0..1, how eagerly it plays Hackers
  generosity: number; // 0.75..1.05: how lopsided an offer it will accept (lower = stingier)
  stubbornness: number; // 0..1: counters more, takes counter-offers less
  haggle: number; // 0..1: chance its first term sheet of a quarter asks 2 cards for 1
  hackTarget: HackTarget;
  lines: Record<LineKey, string[]>;
}

export type LineKey =
  | 'greet' // game start
  | 'funding'
  | 'unicorn'
  | 'feature'
  | 'rd'
  | 'hack'
  | 'hacked'
  | 'tradeYes'
  | 'tradeNo' // turns down someone's term sheet
  | 'declined' // its own term sheet found no takers
  | 'raceLost' // someone took PMF or Board Control from it
  | 'win'
  | 'lose' // someone else IPOs
  | 'roll7'
  | 'pmf';

export const PERSONAS: Persona[] = [
  {
    id: 'jobs',
    name: 'Steve Jobs',
    first: 'Steve',
    initials: 'SJ',
    badge: '#1D1640',
    badgeText: '#FFFFFF',
    company: 'Apple',
    archetype: 'Visionary',
    tagline: 'Co-founded Apple in a garage. Will now explain why your hex is ugly.',
    style: 'Rushes Unicorns · never discounts',
    emoji: '🍎',
    weights: { cash: 1.3, code: 0.9, talent: 0.9, users: 1.0, ip: 1.3 },
    unicornBias: 1.45,
    featureBias: 0.8,
    rdBias: 0.9,
    tradeEagerness: 0.6,
    hackAggression: 0.4,
    generosity: 0.88,
    stubbornness: 0.5,
    haggle: 0.2,
    hackTarget: 'leader',
    lines: {
      greet: ['Today we are going to reinvent the board game.', 'Three things: a hex, a Feature, and a unicorn. Are you getting it?', 'Simplicity is sophisticated. So is winning.'],
      funding: ['Funding. Beautifully designed, inside and out.', 'An insanely great round.', 'A new garage. The good kind.'],
      unicorn: ['Upgraded. It just works.', 'A unicorn so elegant you will want to frame it.', 'Thinner, faster, and it has a horn.'],
      feature: ['We shipped one Feature. We said no to a thousand.', 'Feature shipped. No extra buttons.', 'Real artists ship.'],
      rd: ['The lab is working on something. I cannot say. It is magical.', 'R&D, in a turtleneck of secrecy.', 'People do not know what they want until I fund it.'],
      hack: ['You were holding it wrong.', 'Your tile lacked taste.', 'Sometimes you have to make bold choices.'],
      hacked: ['That was not in the keynote.', 'Unacceptable. Who designed this Hack?', 'Whoever did that used the wrong font.'],
      tradeYes: ['Deal. Rounded corners on everything.', 'Fine. It fits the product.', 'Yes. I say yes about once a year.'],
      tradeNo: ['No. Focus means saying no.', 'That offer is not insanely great.', 'I do not need market research to say no.'],
      declined: ['You will want this deal in five years.', 'Nobody? They will line up around the block later.', 'Withdrawn. It was too early for you.'],
      raceLost: ['They copied the idea. Badly.', 'Temporary. Taste wins in the end.', 'Fine. The sequel will be better.'],
      win: ['Oh, one more thing: I IPO.', 'Think differently. Win anyway.', 'Boom. It just works.'],
      lose: ['Your design was cluttered, but fine.', 'I will be back with a sleeker strategy.', 'Still hungry. Still foolish enough to rematch.'],
      roll7: ['A seven. Very off-brand.', 'Chaos. Not on my product roadmap.', 'Seven is an ugly number.'],
      pmf: ['The market fits the product. Of course.', 'PMF, in one elegant chain.', 'It is not a road. It is a revolution.'],
    },
  },
  {
    id: 'bezos',
    name: 'Jeff Bezos',
    first: 'Jeff',
    initials: 'JB',
    badge: '#F97316',
    badgeText: '#1D1640',
    company: 'Amazon',
    archetype: 'Growth hacker',
    tagline: 'Started out selling books online. Then everything else.',
    style: 'Expands everywhere · trades a lot',
    emoji: '📦',
    weights: { cash: 0.95, code: 1.3, talent: 1.3, users: 1.15, ip: 0.85 },
    unicornBias: 1.0,
    featureBias: 1.45,
    rdBias: 0.85,
    tradeEagerness: 0.9,
    hackAggression: 0.45,
    generosity: 1.0,
    stubbornness: 0.2,
    haggle: 0.15,
    hackTarget: 'richest',
    lines: {
      greet: ['It is always Day 1 at this table.', 'Let us start with the customer and work backwards.', 'I wrote a six-page memo about this game.'],
      funding: ['New warehouse. I mean, Funding.', 'Expanding to another category. Every category.', 'Get big fast. Then bigger.'],
      unicorn: ['Unicorn. Delivered same day.', 'Upgraded. Customers will love it.', 'This horn ships free.'],
      feature: ['Feature shipped. Two-day delivery.', 'Another road to the customer.', 'Shipped. Working backwards from victory.'],
      rd: ['Let us experiment. Most will fail. That is fine.', 'Two-pizza R&D team, assembled.', 'Investing for the long term. Very long.'],
      hack: ['Your inventory looked underused.', 'Consolidating the market.', 'Customer obsession. You were not my customer.'],
      hacked: ['That was Day 2 behaviour.', 'Noted in the next six-pager.', 'Fine. Long-term thinking.'],
      tradeYes: ['Deal. Added to cart.', 'One-click accepted.', 'Great for the customer. The customer is me.'],
      tradeNo: ['Not customer-obsessed enough.', 'Disagree and do not commit.', 'Let me check the reviews. One star.'],
      declined: ['No buyers? I will open a marketplace.', 'Returned to sender.', 'Fine. I will build it in-house.'],
      raceLost: ['A setback. It is still Day 1.', 'Taking the long view on this one.', 'We will out-invest them.'],
      win: ['IPO. Shipped right to the bell.', 'Customer obsession wins again.', 'Still Day 1. Just a better one.'],
      lose: ['Long-term, I am still winning.', 'An experiment that failed. Good data.', 'Next stop: orbit.'],
      roll7: ['Peak season chaos.', 'Seven. Supply chain hiccup.', 'Volatility is temporary. Scale is forever.'],
      pmf: ['PMF. The flywheel is spinning.', 'Fit. Restocking the shelves.', 'The flywheel has a flywheel now.'],
    },
  },
  {
    id: 'blakely',
    name: 'Sara Blakely',
    first: 'Sara',
    initials: 'SB',
    badge: '#E11D48',
    badgeText: '#FFFFFF',
    company: 'Spanx',
    archetype: 'Bootstrapper',
    tagline: 'Bootstrapped Spanx from her own savings and a lot of nerve.',
    style: 'Self-funded · trades sparingly · hard bargain',
    emoji: '✂️',
    weights: { cash: 1.15, code: 1.1, talent: 1.05, users: 1.1, ip: 1.05 },
    unicornBias: 1.15,
    featureBias: 1.0,
    rdBias: 1.2,
    tradeEagerness: 0.55,
    hackAggression: 0.3,
    generosity: 0.86,
    stubbornness: 0.5,
    haggle: 0.1,
    hackTarget: 'richest',
    lines: {
      greet: ['I brought my own capital. And scissors.', 'No outside investors at this table, please.', 'Let us keep it lean and profitable.'],
      funding: ['Funded it myself, thank you.', 'Paid in full. No board meeting required.', 'Self-funded and fabulous.'],
      unicorn: ['A unicorn with zero dilution.', 'Upgraded on my own dime.', 'This horn is fully owned.'],
      feature: ['Built it myself over a weekend.', 'Shipped. Snipped. Done.', 'A Feature that fits the board perfectly.'],
      rd: ['Small bet, big upside.', 'I prototype everything myself.', 'Research, but on a budget.'],
      hack: ['Snip. That card is mine now.', 'You were not using that.', 'Frugality includes picking up spare change.'],
      hacked: ['I keep backups. Mostly.', 'Rude. That card was earmarked.', 'A failure is just a lesson with bad timing.'],
      tradeYes: ['Fair price. Deal.', 'Fine. Invoice me.', 'Margins are healthy. Shake.'],
      tradeNo: ['I will make it myself.', 'Hard pass. Margins matter.', 'That is a donation, not a deal.'],
      declined: ['No takers? More margin for me.', 'Fine. I will bootstrap it.', 'Rejection is just redirection.'],
      raceLost: ['Slow and steady still wins.', 'Enjoy the trophy. I have the cash flow.', 'I do not chase. I compound.'],
      win: ['Self-funded all the way to the bell.', 'No dilution. Just victory.', 'Told you I did not need a VC.'],
      lose: ['Still profitable.', 'Failing is fine. Not trying is not.', 'Back to the drawing board. Again.'],
      roll7: ['This is why I keep a lean hand.', 'Seven. Good thing I never overstock.', 'Burn rate? I do not burn.'],
      pmf: ['Customers love it. They pay for it, too.', 'Fit. Perfect fit.', 'Paying customers: the best kind of fit.'],
    },
  },
  {
    id: 'zuckerberg',
    name: 'Mark Zuckerberg',
    first: 'Mark',
    initials: 'MZ',
    badge: '#2563EB',
    badgeText: '#FFFFFF',
    company: 'Facebook',
    archetype: 'Disruptor',
    tagline: 'Launched Facebook from a dorm room. Has been shipping ever since.',
    style: 'Moves fast · plays Hackers early · hits back',
    emoji: '👍',
    weights: { cash: 1.0, code: 1.0, talent: 1.1, users: 1.1, ip: 1.15 },
    unicornBias: 1.1,
    featureBias: 1.0,
    rdBias: 1.15,
    tradeEagerness: 0.45,
    hackAggression: 0.85,
    generosity: 0.9,
    stubbornness: 0.6,
    haggle: 0.4,
    hackTarget: 'grudge',
    lines: {
      greet: ['Move fast. Break hexes.', 'Hi! I made a game about this game.', 'Connecting everyone at this table. Then winning.'],
      funding: ['New market. Billions of users soon.', 'Acquired some turf.', 'Growing the network.'],
      unicorn: ['Unicorn. Now with friends.', 'Upgraded. Done is better than perfect.', 'This horn has a news feed.'],
      feature: ['Shipped it. Fix it in prod.', 'Move fast, ship Features.', 'Pushed to everyone at once.'],
      rd: ['New lab. Very immersive.', 'Investing in the next platform.', 'Building something in a headset.'],
      hack: ['Moved fast. Broke your thing.', 'Your tile is now my tile.', 'Competition is good. Winning is better.'],
      hacked: ['Interesting move. I will build that too.', 'Noted. Retaliation is on the roadmap.', 'Okay, it is on.'],
      tradeYes: ['Deal. We are connected now.', 'Accepted. Poke.', 'Love it. Liked.'],
      tradeNo: ['Why trade when I can build it?', 'Hard pass. I will clone that card.', 'Not this quarter.'],
      declined: ['Nobody? I will just acquire it.', 'Fine. Plan B ships tonight.', 'Your loss. My roadmap.'],
      raceLost: ['I will just build a better one.', 'Copied. I mean, inspired.', 'Enjoy it while it lasts.'],
      win: ['IPO. Done is better than perfect.', 'Moved fast. Rang the bell.', 'Connected the whole table to my win.'],
      lose: ['Good game. Building the next platform.', 'Pivoting to a new world.', 'I will make a version of this game I win.'],
      roll7: ['Chaos. Ship anyway.', 'Seven. Something broke. On purpose.', 'Moving fast has side effects.'],
      pmf: ['Fit. Network effects incoming.', 'PMF. Hit refresh.', 'Everyone on the board is using my roads.'],
    },
  },
  {
    id: 'musk',
    name: 'Elon Musk',
    first: 'Elon',
    initials: 'EM',
    badge: '#E8363F',
    badgeText: '#FFFFFF',
    company: 'SpaceX',
    archetype: 'Serial founder',
    tagline: 'Started companies in payments, rockets and tunnels. Maybe one more since you read this.',
    style: 'Big R&D bets · counters every deal',
    emoji: '🚀',
    weights: { cash: 1.0, code: 1.0, talent: 1.0, users: 1.0, ip: 1.05 },
    unicornBias: 1.1,
    featureBias: 1.0,
    rdBias: 1.2,
    tradeEagerness: 0.7,
    hackAggression: 0.55,
    generosity: 0.9,
    stubbornness: 0.7,
    haggle: 0.3,
    hackTarget: 'leader',
    lines: {
      greet: ['Let us reason about this board from first principles.', 'This game will be multi-planetary by quarter 5.', 'Timeline: IPO in two quarters. Maybe six.'],
      funding: ['New Funding. Next stop: orbit.', 'Raised again. Rocket fuel is expensive.', 'First principles say: more Funding.'],
      unicorn: ['Unicorn. Reusable, of course.', 'Upgraded. It lands itself.', 'This one goes to Mars.'],
      feature: ['Feature shipped. Self-driving.', 'Dug a tunnel. It counts as a road.', 'Shipped. Delivery date was approximate.'],
      rd: ['Another moonshot. Literally.', 'R&D: rockets, but smaller.', 'Funding the lab before the launchpad.'],
      hack: ['Rapid unscheduled redistribution.', 'Your tile failed a stress test.', 'First principles: you had cards, I needed cards.'],
      hacked: ['Rapid unscheduled disassembly. Recoverable.', 'Hmm. Iterating.', 'That was a test flight anyway.'],
      tradeYes: ['Deal. Launch window open.', 'Good trade. Fully reusable.', 'Accepted. Ship it.'],
      tradeNo: ['Counter-offer from first principles.', 'The physics of that deal do not work.', 'No. Rocket math says no.'],
      declined: ['No takers? I will build my own market.', 'Fine. Vertical integration.', 'Scrubbed launch. Trying again.'],
      raceLost: ['A setback. Next launch is better.', 'Iterating. The next rocket lands.', 'Delays are part of the schedule.'],
      win: ['IPO achieved. Next: an IPO on Mars.', 'Launch successful. Bell rung.', 'Told you: two quarters. Roughly.'],
      lose: ['Rapid unscheduled loss.', 'Explosion was expected. Data is great.', 'Starting the next company now.'],
      roll7: ['Seven. Turbulence on ascent.', 'Burn rate. The rocket kind.', 'Max-Q. Hold on.'],
      pmf: ['PMF. Escape velocity reached.', 'Fit. Engage autopilot.', 'Product, market, orbit.'],
    },
  },
  {
    id: 'huang',
    name: 'Jensen Huang',
    first: 'Jensen',
    initials: 'JH',
    badge: '#2E7D32',
    badgeText: '#FFFFFF',
    company: 'Nvidia',
    archetype: 'Deep-tech',
    tagline: 'Co-founded Nvidia to make graphics chips. Then everyone needed them.',
    style: 'Buys lots of R&D · collects IP',
    emoji: '🧥',
    weights: { cash: 1.15, code: 0.95, talent: 0.95, users: 1.1, ip: 1.35 },
    unicornBias: 1.25,
    featureBias: 0.85,
    rdBias: 1.7,
    tradeEagerness: 0.4,
    hackAggression: 0.35,
    generosity: 0.95,
    stubbornness: 0.3,
    haggle: 0.05,
    hackTarget: 'leader',
    lines: {
      greet: ['Welcome to the keynote. I mean, the game.', 'Every hex here will be accelerated.', 'I brought a jacket and a lot of compute.'],
      funding: ['New data centre. I mean, Funding.', 'Scaling out. Massively parallel.', 'More capacity. Everyone needs capacity.'],
      unicorn: ['Unicorn. Accelerated.', 'Upgraded to the next generation.', 'This horn has a thousand cores.'],
      feature: ['Feature rendered at 120 frames per second.', 'Another lane on the interconnect.', 'Shipped. Ray-traced.'],
      rd: ['More R&D. The more you buy, the more you save.', 'Lab time. Very parallel.', 'Investing in the next architecture.'],
      hack: ['Allocating your resources to my workload.', 'Your tile was compute-bound.', 'Sorry. Demand is very high.'],
      hacked: ['A cache miss. Annoying.', 'Thermal throttling. Recovering.', 'They took a card. I have more chips.'],
      tradeYes: ['Deal. Ships next quarter.', 'Partnership accepted.', 'Accelerated agreement.'],
      tradeNo: ['Demand exceeds supply. No.', 'That deal is not on the roadmap.', 'Backordered. Sorry.'],
      declined: ['No takers? Unusual. Everyone wants these.', 'Supply is fine, then.', 'I will keep it for the next generation.'],
      raceLost: ['A setback. Next generation fixes it.', 'The benchmark was unfair.', 'Recompiling the strategy.'],
      win: ['IPO. Accelerated computing wins.', 'Everyone needed what I was building.', 'Keynote over. Bell rung.'],
      lose: ['Next architecture. Next game.', 'Good benchmark run, everyone.', 'Back to the lab. And the jacket.'],
      roll7: ['Seven. Supply shock.', 'Chaos is just noise. Filter it.', 'A brief stall in the pipeline.'],
      pmf: ['PMF. Demand is unlimited.', 'Fit. Every customer wants one.', 'Product-market fit, at scale.'],
    },
  },
  {
    id: 'nayar',
    name: 'Falguni Nayar',
    first: 'Falguni',
    initials: 'FN',
    badge: '#A21CAF',
    badgeText: '#FFFFFF',
    company: 'Nykaa',
    archetype: 'Ex-banker',
    tagline: 'Left investment banking to found Nykaa. Reads a term sheet faster than you.',
    style: 'Haggles hard · follows the money',
    emoji: '💄',
    weights: { cash: 1.4, code: 0.95, talent: 0.95, users: 1.0, ip: 1.2 },
    unicornBias: 1.35,
    featureBias: 0.9,
    rdBias: 0.95,
    tradeEagerness: 0.7,
    hackAggression: 0.5,
    generosity: 0.84,
    stubbornness: 0.8,
    haggle: 0.6,
    hackTarget: 'richest',
    lines: {
      greet: ['I have done the due diligence on all of you.', 'Let us agree on the valuation before we start.', 'Fresh start. Experienced spreadsheet.'],
      funding: ['Another round, fully subscribed.', 'Priced it myself. Correctly.', 'New category, new customers.'],
      unicorn: ['A unicorn. The model said so.', 'Upgraded. Margins are beautiful.', 'This horn has excellent unit economics.'],
      feature: ['Feature shipped. Capitalised, naturally.', 'Another channel to the customer.', 'Booked as an asset.'],
      rd: ['A small hedge.', 'Diversifying the portfolio.', 'Optionality, priced fairly.'],
      hack: ['Following the money.', 'A small hostile acquisition.', 'Rebalancing your holdings into mine.'],
      hacked: ['That was a material event.', 'I shall note that in the prospectus.', 'A write-down. Recoverable.'],
      tradeYes: ['Pleasure doing business.', 'Executed. Send the confirmation.', 'Terms accepted.'],
      tradeNo: ['I need a better multiple than that.', 'Respectfully, no.', 'The committee says no. I am the committee.'],
      declined: ['The market is mispricing me.', 'No bids? I will hold.', 'Pulling the deal. For now.'],
      raceLost: ['Short-term loss. Long the outcome.', 'Marked to market. Painfully.', 'Reallocating capital.'],
      win: ['IPO. Oversubscribed, of course.', 'Bankers ring bells for others. I rang mine.', 'Fully priced. Fully earned.'],
      lose: ['A learning opportunity. Fully documented.', 'Good game. Excellent risk disclosures.', 'I have started over before.'],
      roll7: ['Market correction. Expected.', 'Seven. Liquidity crunch.', 'Volatility is billable.'],
      pmf: ['Product-market fit, quarterly adjusted.', 'Fit. The spreadsheet agrees.', 'Customers keep coming back.'],
    },
  },
  {
    id: 'perkins',
    name: 'Melanie Perkins',
    first: 'Melanie',
    initials: 'MP',
    badge: '#0E8A8A',
    badgeText: '#FFFFFF',
    company: 'Canva',
    archetype: 'Community builder',
    tagline: 'Heard a lot of investor no’s before Canva took off. Kept the slides.',
    style: 'Friendly trader · only hacks the leader',
    emoji: '🎨',
    weights: { cash: 1.0, code: 1.1, talent: 1.1, users: 1.2, ip: 1.0 },
    unicornBias: 1.05,
    featureBias: 1.3,
    rdBias: 1.0,
    tradeEagerness: 0.65,
    hackAggression: 0.4,
    generosity: 0.88,
    stubbornness: 0.15,
    haggle: 0,
    hackTarget: 'leader',
    lines: {
      greet: ['Hi everyone! I made a template for this game.', 'Let us empower the whole table to design a unicorn.', 'So excited to build this together.'],
      funding: ['New office. Very well designed.', 'Expanding the community.', 'More seats at the table.'],
      unicorn: ['Unicorn! Drag, drop, done.', 'Upgraded. Matching fonts and everything.', 'We did it together. Mostly me.'],
      feature: ['Shipped one the community asked for.', 'Feature by popular demand.', 'One click. Beautiful.'],
      rd: ['A new template for success.', 'Testing a fresh layout.', 'Crowdsourcing some research.'],
      hack: ['Sorry, the leader needs a little humility.', 'Just evening out the layout.', 'Tough love from the community.'],
      hacked: ['Hey! That ruins the alignment.', 'Okay. Undo is coming.', 'That card did not match my palette anyway.'],
      tradeYes: ['Yay, collaboration!', 'Deal! Shared with edit access.', 'Love this partnership.'],
      tradeNo: ['Not today, but I appreciate you.', 'Gently declining. With gratitude.', 'That offer needs a redesign.'],
      declined: ['No? That is okay. I have heard no before.', 'One more no. Adding it to the deck.', 'Persistence is my favourite design element.'],
      raceLost: ['Congrats! Genuinely. Mostly.', 'Rejection is my origin story.', 'The community will rally.'],
      win: ['IPO! Everyone gets a sticker.', 'This one is for the community.', 'Designed to win.'],
      lose: ['Good game! Same time next week?', 'Persistence pays. Next time.', 'Community over competition.'],
      roll7: ['Seven. Deep breaths, everyone.', 'A shared setback. We share the pain.', 'Chaos is just bad kerning.'],
      pmf: ['The community loves it!', 'Fit, as voted by the users.', 'Everyone can design now.'],
    },
  },
];

/** Persona ids from earlier versions, so saved games still load with a matching bot. */
const ALIASES: Record<string, string> = {
  visionary: 'jobs',
  growth: 'bezos',
  bootstrapper: 'blakely',
  disruptor: 'zuckerberg',
  serial: 'musk',
};

export const PERSONA_BY_ID: Record<string, Persona> = Object.fromEntries([
  ...PERSONAS.map((p) => [p.id, p] as const),
  ...Object.entries(ALIASES).map(([a, id]) => [a, PERSONAS.find((p) => p.id === id)!] as const),
]);

export function pickLine(persona: string | null, key: LineKey, seed: number): string | null {
  if (!persona) return null;
  const p = PERSONA_BY_ID[persona];
  if (!p) return null;
  const ls = p.lines[key];
  if (!ls?.length) return null;
  return ls[Math.abs(seed) % ls.length];
}

/** A random lineup of n distinct founders. */
export function randomLineup(n: number, rand: () => number = Math.random): string[] {
  const ids = PERSONAS.map((p) => p.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, n);
}
