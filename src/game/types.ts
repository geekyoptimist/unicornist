// Core types for Unicornist. All state is plain JSON so boardgame.io can sync it.

// Classic order everywhere in the UI: Code, Talent, Users, Cash, IP (brick, lumber, wool, grain, ore)
export const RESOURCES = ['code', 'talent', 'users', 'cash', 'ip'] as const;
export type Resource = (typeof RESOURCES)[number];
export type Hand = Record<Resource, number>;

export type SectorType = Resource | 'saturated';

export const RESOURCE_LABEL: Record<Resource, string> = {
  cash: 'Cash',
  code: 'Code',
  talent: 'Talent',
  users: 'Users',
  ip: 'IP',
};

/** Count of one. "Users" is the only label that changes; the others are already singular or mass nouns. */
export const RESOURCE_ONE: Record<Resource, string> = {
  cash: 'Cash',
  code: 'Code',
  talent: 'Talent',
  users: 'User',
  ip: 'IP',
};

/** "1 User", "2 Users", "1 Code". */
export function resourceQty(n: number, r: Resource): string {
  return `${n} ${n === 1 ? RESOURCE_ONE[r] : RESOURCE_LABEL[r]}`;
}

export const SECTOR_LABEL: Record<SectorType, string> = {
  cash: 'Cash',
  code: 'Code',
  talent: 'Talent',
  users: 'Users',
  ip: 'IP',
  saturated: 'Empty',
};

/** Classic names, shown as an optional hint for players who know the genre. Never the trademarked game's name. */
export const CLASSIC_LABEL: Record<SectorType, string> = {
  code: 'Brick',
  talent: 'Lumber',
  users: 'Wool',
  cash: 'Grain',
  ip: 'Ore',
  saturated: 'Desert',
};

export interface Hex {
  id: number;
  q: number;
  r: number;
  x: number;
  y: number;
  sector: SectorType;
  demand: number | null; // 2..12, null for the Empty tile
  vertices: number[];
  edges: number[];
}

export interface Vertex {
  id: number;
  x: number;
  y: number;
  hexes: number[];
  adj: number[]; // neighbouring vertex ids
  edges: number[];
}

export interface Edge {
  id: number;
  v: [number, number];
  hexes: number[];
}

export type PortKind = Resource | 'any';
export interface Port {
  id: number;
  kind: PortKind;
  ratio: number; // 2 or 3
  edge: number;
  vertices: [number, number];
  x: number; // label position (outside the coast)
  y: number;
}

export interface Board {
  hexes: Hex[];
  vertices: Vertex[];
  edges: Edge[];
  ports: Port[];
}

export type RDType = 'hacker' | 'patent' | 'grant' | 'hackathon' | 'takeover' | 'pivot' | 'demoday';

export const RD_LABEL: Record<RDType, string> = {
  hacker: 'Hacker',
  patent: 'Patent',
  grant: 'Grant',
  hackathon: 'Hackathon',
  takeover: 'Hostile Takeover',
  pivot: 'Pivot',
  demoday: 'Demo Day',
};

export const RD_TEXT: Record<RDType, string> = {
  hacker: 'Move the Hack to another tile and steal 1 card from a founder there. Can be played before you roll.',
  patent: '+1 Valuation ($100M). Hidden from rivals until the game ends. On your score it is marked as hidden.',
  grant: 'Take any 2 resources from the Open Market.',
  hackathon: 'Build 2 Features for free right away.',
  takeover: 'Name a resource. Every rival hands you all of it.',
  pivot: 'New in Unicornist: swap the number tokens of two tiles you touch. A 6 or 8 still can\'t end up next to another 6 or 8.',
  demoday: 'New in Unicornist: for the rest of this quarter, your Open Market trades are 2 for 1.',
};

export interface RDCard {
  type: RDType;
  bought: number; // turn number it was bought on
}

export interface PlayerState {
  name: string;
  isBot: boolean;
  persona: string | null; // founder archetype id for bots
  color: number; // index into the colour palette
  hand: Hand;
  rd: RDCard[]; // hidden from rivals in playerView
  rdCount: number; // public count
  handCount?: number; // set in player views (rivals' hands are hidden)
  hackersPlayed: number;
  piecesLeft: { feature: number; funding: number; unicorn: number };
  missed?: number; // online: quarters in a row the turn clock ran out
}

export interface Building {
  owner: string;
  kind: 'funding' | 'unicorn';
}

export type Stage =
  | 'lobby'
  | 'setupFunding'
  | 'setupFeature'
  | 'preroll'
  | 'discard'
  | 'moveHack'
  | 'steal'
  | 'main'
  | 'over';

/** How long a human gets to answer a bot's term sheet before the bot withdraws it. */
export const OFFER_WINDOW_MS = 12000;

export interface Offer {
  id: number;
  from: string;
  to: string | 'all';
  give: Hand; // what `from` gives
  want: Hand; // what `from` receives
  responses: Record<string, 'accept' | 'decline'>;
  counterTo?: number; // id of the offer this counters
  /** Wall-clock ms when the sheet was sent. The open window is real time, not bot-speed time. */
  openedAt?: number;
}

export interface LogEntry {
  n: number;
  pid: string | null;
  text: string;
  kind?: 'roll' | 'build' | 'hack' | 'trade' | 'rd' | 'win' | 'info' | 'chat';
}

/** Something that happened, for animations and sounds. Keyed by an increasing seq. */
export interface FxEvent {
  seq: number;
  type:
    | 'roll'
    | 'revenue'
    | 'build'
    | 'hack'
    | 'steal'
    | 'trade'
    | 'rd'
    | 'burn'
    | 'ipo'
    | 'bonus';
  pid?: string;
  data?: any;
}

export interface GameOptions {
  balancedDice: boolean;
  friendlyHack: boolean; // "Too small to hack"
  target: number; // Valuation needed to IPO (10)
  turnSeconds?: number; // online rooms: shared turn clock (0 or unset = no clock)
}

export interface G {
  board: Board;
  stage: Stage;
  players: Record<string, PlayerState>;
  order: string[]; // seating order for normal play
  setupQueue: string[]; // snake order for the Seed Round
  setupIndex: number;
  setupLastVertex: number | null;
  buildings: Record<number, Building>;
  features: Record<number, string>;
  hack: number; // hex id
  bank: Hand;
  deck: RDType[];
  diceDeck: number[]; // for balanced dice
  dice: [number, number] | null;
  turn: number;
  rdPlayedThisTurn: boolean;
  freeFeatures: number;
  demoDay: boolean;
  discardPending: Record<string, number>;
  stealCandidates: string[];
  hackReturnStage: Stage; // stage to go back to after a Hacker card
  pmf: { holder: string | null; length: number };
  boardControl: { holder: string | null; count: number };
  offers: Offer[];
  nextOfferId: number;
  log: LogEntry[];
  logN: number;
  fx: FxEvent[];
  fxSeq: number;
  winner: string | null;
  options: GameOptions;
  deadline?: number | null; // online: server time (ms) when the turn clock runs out
  startedAt: number | null; // ms timestamp from the first client, for share card
  endedAt: number | null;
  stats: Record<string, PlayerStats>;
}

/**
 * Per-player counters for the end screen and share card. Bookkeeping only: no rule reads them.
 * Everything after `built` was added later, so saved games may lack it: read through `statsOf`.
 */
export interface PlayerStats {
  trades: number; // B2B deals closed
  hacked: number; // times a card was stolen from this player
  built: number;
  rolls?: number[]; // own dice totals, index = total
  stolenBy?: Record<string, number>; // thief pid -> cards taken from this player
  steals?: number; // cards this player stole
  income?: number; // cards collected as Revenue
  bestHaul?: number; // most Revenue cards from a single roll
  burned?: number; // cards lost to Burn Rate
  bankTrades?: number; // Open Market trades
  rdBought?: number;
  longestChain?: number; // longest Feature chain ever held
  takeover?: number; // most cards from one Hostile Takeover
  lastAt?: number; // latest quarter that ended with this player alone in last place
  ledQuarters?: number; // quarters that ended with this player alone in the lead
}

export const newStats = (): Required<PlayerStats> => ({
  trades: 0,
  hacked: 0,
  built: 0,
  rolls: Array(13).fill(0),
  stolenBy: {},
  steals: 0,
  income: 0,
  bestHaul: 0,
  burned: 0,
  bankTrades: 0,
  rdBought: 0,
  longestChain: 0,
  takeover: 0,
  lastAt: 0,
  ledQuarters: 0,
});

/** A player's stats with defaults for counters an older saved game doesn't have. */
export function statsOf(G: Pick<G, 'stats'>, pid: string): Required<PlayerStats> {
  const s = G.stats?.[pid];
  const d = newStats();
  if (!s) return d;
  return { ...d, ...s, rolls: s.rolls ?? d.rolls, stolenBy: s.stolenBy ?? d.stolenBy } as Required<PlayerStats>;
}

export const emptyHand = (): Hand => ({ cash: 0, code: 0, talent: 0, users: 0, ip: 0 });

export const handSize = (h: Hand) => RESOURCES.reduce((s, r) => s + h[r], 0);

export const COSTS = {
  feature: { cash: 0, code: 1, talent: 1, users: 0, ip: 0 } as Hand,
  funding: { cash: 1, code: 1, talent: 1, users: 1, ip: 0 } as Hand,
  unicorn: { cash: 2, code: 0, talent: 0, users: 0, ip: 3 } as Hand,
  rd: { cash: 1, code: 0, talent: 0, users: 1, ip: 1 } as Hand,
};

export type BuildKind = keyof typeof COSTS;

export const PIECES = { feature: 15, funding: 5, unicorn: 4 };

export const PMF_MIN = 5;
export const BOARD_CONTROL_MIN = 3;
