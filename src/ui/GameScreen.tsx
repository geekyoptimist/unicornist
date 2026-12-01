import type { BoardProps } from 'boardgame.io/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Board3D, BoardInset, Pick } from './Board3D';
import {
  bankRate,
  canAfford,
  canPivot,
  hackTargets,
  legalFeatures,
  legalFundings,
  legalSetupFundings,
  legalUnicorns,
  longestChain,
  pivotHexes,
  pivotLegal,
  publicValuation,
  valuation,
} from '../game/rules';
import { COSTS, G, Hand, Offer, RDType, RD_LABEL, RD_TEXT, RESOURCES, RESOURCE_LABEL, Resource, emptyHand, handSize } from '../game/types';
import { CLASSIC_LABEL } from '../game/types';
import { PLAYER_COLORS, SECTOR_COLOR, money } from './theme';
import { ResIcon, StatIcon } from './icons';
import { classicHints, countGamePlayed, getSpeed, setSpeed, SPEEDS, usePrefs } from './prefs';
import { sfx, isMuted, setMuted } from './sound';
import { LineKey, PERSONA_BY_ID, pickLine } from '../bots/founders';
import { RulesModal } from './Rules';
import { GameOver } from './GameOver';
import { HUMAN_OFFER_WINDOW_MS, botStep, newMemory } from '../bots/bot';

export interface ExtraProps {
  onExit: () => void;
  online?: boolean;
  inviteUrl?: string;
  turnSeconds?: number;
  solo?: boolean;
  onGameOver?: () => void;
}

type Mode = null | 'feature' | 'funding' | 'unicorn' | 'pivot';

const isTouch = typeof window !== 'undefined' && matchMedia('(pointer: coarse)').matches;
/** Phone layout breakpoint (matches the CSS). */
const PHONE_Q = '(max-width: 820px)';
/** At this width and up, the log column on the right is always reserved, so the board never moves when it fills. */
const SIDE_MIN_W = 1100;

function useMedia(q: string) {
  const [m, setM] = useState(() => typeof window !== 'undefined' && matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, [q]);
  return m;
}

function ResChip({ r, n, size = 'm' }: { r: Resource; n?: number; size?: 's' | 'm' }) {
  return (
    <span className={`chip chip-${size} ${n === 1 ? 'n1' : ''}`} style={{ ['--c' as any]: SECTOR_COLOR[r] }} title={n != null ? `${n} ${RESOURCE_LABEL[r]}` : RESOURCE_LABEL[r]}>
      <span className="chip-ico"><ResIcon r={r} /></span>
      {n != null && <b>{n}</b>}
    </span>
  );
}

function CostRow({ cost }: { cost: Hand }) {
  return (
    <span className="cost">
      {RESOURCES.filter((r) => cost[r] > 0).map((r) => (
        <ResChip key={r} r={r} n={cost[r]} size="s" />
      ))}
    </span>
  );
}

function Die({ v, rolling }: { v: number; rolling: boolean }) {
  const dots: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  return (
    <div className={`die ${rolling ? 'rolling' : ''}`}>
      {Array.from({ length: 9 }).map((_, i) => (
        <span key={i} className={dots[v]?.includes(i) ? 'pip' : ''} />
      ))}
    </div>
  );
}

const LINE_FOR: Record<string, LineKey> = { funding: 'funding', unicorn: 'unicorn', feature: 'feature' };

function Avatar({ G, pid, size }: { G: G; pid: string; size?: number }) {
  const p = G.players[pid];
  const col = PLAYER_COLORS[p.color];
  const persona = p.persona ? PERSONA_BY_ID[p.persona] : null;
  return (
    <span className="avatar" style={{ ['--pc' as any]: col.hex, ['--pt' as any]: col.text, ...(size ? { width: size, height: size, fontSize: size * 0.5 } : {}) }}>
      {persona ? persona.emoji : p.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

type Gain = { n: number; key: number };

export function GameScreen(props: BoardProps<G> & ExtraProps) {
  const { G, ctx, moves, playerID, onExit } = props;
  usePrefs();
  const phone = useMedia(PHONE_Q);
  const hints = classicHints() && !phone;
  const spectator = playerID == null;
  const me = playerID ?? G.order[0] ?? '0';
  const my = G.players[me];
  const isMyTurn = !spectator && ctx.currentPlayer === me && !ctx.gameover;
  const [mode, setMode] = useState<Mode>(null);
  const [pivotSel, setPivotSel] = useState<number[]>([]);
  const [tradeOpen, setTradeOpen] = useState(false);
  const [tradeGive, setTradeGive] = useState<Hand>(emptyHand());
  const [counterFor, setCounterFor] = useState<Offer | null>(null);
  const [chatText, setChatText] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chipOpen, setChipOpen] = useState<string | null>(null);
  const [rdPick, setRdPick] = useState<RDType | null>(null);
  const [muted, setMutedState] = useState(isMuted());
  const [rolling, setRolling] = useState(false);
  const [bubbles, setBubbles] = useState<Record<string, { text: string; key: number }>>({});
  const [toast, setToast] = useState<{ text: string; key: number; kind?: string } | null>(null);
  const [banner, setBanner] = useState<{ text: string; sub?: string; key: number; kind: string } | null>(null);
  const [logOpen, setLogOpen] = useState(() => !isTouch && typeof window !== 'undefined' && window.innerWidth >= SIDE_MIN_W);
  const [recenterKey, setRecenterKey] = useState(0);
  const [rollPulse, setRollPulse] = useState(0);
  const [gains, setGains] = useState<Partial<Record<Resource, Gain>>>({});
  const [handNone, setHandNone] = useState(0);
  const lastDice = useRef<[number, number] | null>(null);
  if (G.dice) lastDice.current = G.dice;
  const [intro, setIntro] = useState(() => {
    try {
      return !spectator && G.stage.startsWith('setup') && localStorage.getItem('uni-intro') !== '1';
    } catch {
      return !spectator && G.stage.startsWith('setup');
    }
  });
  const closeIntro = () => {
    setIntro(false);
    try {
      localStorage.setItem('uni-intro', '1');
    } catch {
      /* ignore */
    }
  };
  const seen = useRef(G.fxSeq);
  const startRef = useRef<number>(Date.now());
  const endRef = useRef<number | null>(null);
  if (ctx.gameover && endRef.current == null) {
    endRef.current = Date.now();
    if (!spectator) countGamePlayed();
    props.onGameOver?.();
  }
  const say = (text: string, kind?: string) => setToast({ text, key: Date.now(), kind });

  useEffect(() => {
    if (G.startedAt == null && !spectator && me === '0' && G.stage !== 'lobby') moves.markStart?.(Date.now());
  }, [G.stage]); // eslint-disable-line react-hooks/exhaustive-deps

  // Clear build mode / trade builder when they stop making sense
  useEffect(() => {
    if (!isMyTurn || G.stage !== 'main') {
      setMode(null);
      setPivotSel([]);
      setTradeOpen(false);
    }
  }, [isMyTurn, G.stage]);

  // ---------- layout: what part of the screen the HUD covers, so the camera frames the board in the rest ----------
  const topRef = useRef<HTMLDivElement>(null);
  const playersRef = useRef<HTMLElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const [inset, setInset] = useState<BoardInset>({ top: 60, right: 0, bottom: 170, left: 0 });
  const [dockH, setDockH] = useState(170);
  const measure = useCallback(() => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const dock = dockRef.current?.getBoundingClientRect();
    const bottom = dock ? Math.max(0, H - dock.top) + 8 : 170;
    let next: BoardInset;
    if (W <= 820) {
      const top = Math.max(topRef.current?.getBoundingClientRect().bottom ?? 0, playersRef.current?.getBoundingClientRect().bottom ?? 0) + 4;
      next = { top, right: 4, bottom, left: 4 };
    } else {
      const top = (topRef.current?.getBoundingClientRect().bottom ?? 52) + 6;
      const left = (playersRef.current?.getBoundingClientRect().right ?? 282) + 10;
      const right = W >= SIDE_MIN_W ? W - (sideRef.current?.getBoundingClientRect().left ?? W - 312) + 10 : 12;
      next = { top, right, bottom, left };
    }
    setDockH(bottom);
    setInset((cur) =>
      Math.abs(cur.top - next.top) + Math.abs(cur.right - next.right) + Math.abs(cur.bottom - next.bottom) + Math.abs(cur.left - next.left) > 3 ? next : cur,
    );
  }, []);
  useLayoutEffect(() => {
    measure();
    const ro = new ResizeObserver(() => measure());
    for (const r of [topRef, playersRef, dockRef]) if (r.current) ro.observe(r.current);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure, phone]);

  // ---------- your-quarter moment ----------
  const prevCur = useRef(ctx.currentPlayer);
  useEffect(() => {
    if (prevCur.current !== ctx.currentPlayer) {
      prevCur.current = ctx.currentPlayer;
      if (ctx.currentPlayer === me && !ctx.gameover && !spectator) {
        sfx.turn();
        const setup = G.stage.startsWith('setup');
        setBanner({ text: setup ? 'Your Seed Round pick' : 'Your quarter', sub: setup ? undefined : 'Roll the market', key: Date.now(), kind: 'turn' });
        setRollPulse(Date.now());
      }
    }
  }, [ctx.currentPlayer]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- income: bump the matching hand cell with "+n" ----------
  const pendingGain = useRef<Partial<Record<Resource, number>>>({});
  const bump = useCallback((res: Resource, n: number) => {
    if (n <= 0) return;
    setGains((g) => ({ ...g, [res]: { n: (g[res] && Date.now() - g[res]!.key < 900 ? g[res]!.n : 0) + n, key: Date.now() } }));
  }, []);
  useEffect(() => {
    // The board's revenue chips announce themselves when they land in the hand.
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (String(d.playerId) !== String(me) || !RESOURCES.includes(d.res)) return;
      const n = Number(d.n) || 1;
      const left = pendingGain.current[d.res as Resource] || 0;
      pendingGain.current[d.res as Resource] = Math.max(0, left - n);
      bump(d.res, n);
    };
    window.addEventListener('uni:income', on);
    return () => window.removeEventListener('uni:income', on);
  }, [me, bump]);
  useEffect(() => {
    if (!Object.keys(gains).length) return;
    const t = setTimeout(() => setGains((g) => Object.fromEntries(Object.entries(g).filter(([, v]) => Date.now() - v!.key < 1200))), 1250);
    return () => clearTimeout(t);
  }, [gains]);

  // ---------- FX: sounds, bot lines, toasts ----------
  const noGainCheck = useRef<number | null>(null);
  useEffect(() => {
    const fresh = G.fx.filter((e) => e.seq > seen.current);
    seen.current = G.fxSeq;
    for (const e of fresh) {
      const p = e.pid ? G.players[e.pid] : null;
      const line = (pid: string, key: LineKey) => {
        const pl = G.players[pid];
        if (!pl?.isBot) return;
        const l = pickLine(pl.persona, key, e.seq);
        if (l) setBubbles((b) => ({ ...b, [pid]: { text: l, key: e.seq } }));
      };
      switch (e.type) {
        case 'roll':
          sfx.roll();
          setRolling(true);
          setTimeout(() => setRolling(false), 650);
          if (e.data.total === 7) {
            setTimeout(() => setBanner({ text: '7: Burn Rate and the Hack', key: e.seq, kind: 'hack' }), 500);
            if (e.pid) line(e.pid, 'roll7');
          } else if (e.pid === me && !spectator) {
            const seq = e.seq;
            noGainCheck.current = seq;
            setTimeout(() => {
              if (noGainCheck.current === seq) setHandNone(Date.now());
            }, 900);
          }
          break;
        case 'revenue': {
          const mine: Hand | undefined = e.data?.gains?.[me];
          if (mine && handSize(mine) > 0) {
            noGainCheck.current = null;
            setTimeout(() => sfx.coin(0), 350);
            // Fallback when the board never reports the chip landing: bump after the flight would have ended.
            for (const r of RESOURCES) if (mine[r]) pendingGain.current[r] = (pendingGain.current[r] || 0) + mine[r];
            setTimeout(() => {
              for (const r of RESOURCES) {
                const n = pendingGain.current[r] || 0;
                if (n > 0) bump(r, n);
                pendingGain.current[r] = 0;
              }
            }, 1700);
          }
          break;
        }
        case 'build':
          if (e.data.kind === 'unicorn') sfx.unicorn();
          else sfx.build();
          if (e.pid && G.stage !== 'setupFeature' && G.stage !== 'setupFunding' && LINE_FOR[e.data.kind] && (e.data.kind !== 'feature' || e.seq % 3 === 0)) line(e.pid, LINE_FOR[e.data.kind]);
          break;
        case 'hack':
          sfx.hack();
          if (e.pid) line(e.pid, 'hack');
          break;
        case 'steal':
          sfx.steal();
          if (!spectator && e.data.victim === me) setToast({ text: `−1 ${RESOURCE_LABEL[e.data.res as Resource]} to ${p?.name}`, key: e.seq, kind: 'bad' });
          else if (!spectator && e.pid === me) setToast({ text: `You stole 1 ${RESOURCE_LABEL[e.data.res as Resource]}`, key: e.seq });
          line(e.data.victim, 'hacked');
          break;
        case 'trade':
          sfx.trade();
          if (e.data?.a) {
            line(e.data.a, 'tradeYes');
            line(e.data.b, 'tradeYes');
          }
          break;
        case 'rd':
          sfx.rd();
          if (e.pid && e.data?.bought && e.pid !== me && e.seq % 2 === 0) line(e.pid, 'rd');
          break;
        case 'bonus':
          sfx.unicorn();
          setBanner({ text: `${p?.name} ${e.data.bonus === 'pmf' ? 'hits PMF' : 'takes Board Control'} (+$200M)`, key: e.seq, kind: 'bonus' });
          if (e.pid && e.data.bonus === 'pmf') line(e.pid, 'pmf');
          break;
        case 'ipo':
          sfx.ipo();
          if (e.pid) line(e.pid, 'win');
          break;
      }
    }
  }, [G.fxSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bubble, toast and banner timers
  useEffect(() => {
    if (!Object.keys(bubbles).length) return;
    const t = setTimeout(() => setBubbles({}), 3800);
    return () => clearTimeout(t);
  }, [bubbles]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === 'why' ? 2200 : 3200);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), banner.kind === 'turn' ? 1500 : 1800);
    return () => clearTimeout(t);
  }, [banner]);

  // Turn timer (online)
  const [now, setNow] = useState(Date.now());
  const turnStart = useRef(Date.now());
  useEffect(() => {
    turnStart.current = Date.now();
  }, [ctx.turn]);
  useEffect(() => {
    if (!props.turnSeconds) return;
    const iv = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(iv);
  }, [props.turnSeconds]);
  const timeLeft = props.turnSeconds ? Math.max(0, props.turnSeconds - Math.floor((now - turnStart.current) / 1000)) : null;
  const autoMem = useRef(newMemory());
  const autoLast = useRef(0);
  useEffect(() => {
    const mustDiscard = !spectator && G.stage === 'discard' && !!G.discardPending[me];
    if (timeLeft !== 0 || !(isMyTurn || mustDiscard)) return;
    if (Date.now() - autoLast.current < 1200) return;
    autoLast.current = Date.now();
    // Out of time: autopilot finishes the turn (or the discard) for you
    const a = botStep(G, ctx, me, autoMem.current);
    if (a && a.move !== 'offerTrade') (moves as any)[a.move](...a.args);
    else if (G.stage === 'main') moves.endTurn();
  }, [timeLeft, now, G, isMyTurn, spectator]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- term sheets from bots: never stall the table ----------
  // Sheets you can't pay for are turned down for you, and you see at most one sheet per bot per quarter.
  const shownFrom = useRef<{ turn: string; from: Record<string, number> }>({ turn: '', from: {} });
  const autoDeclined = useRef<Set<number>>(new Set());
  const turnKey = `${G.turn}:${ctx.turn}`;
  if (shownFrom.current.turn !== turnKey) shownFrom.current = { turn: turnKey, from: {} };
  const incomingAll = G.offers.filter((o) => o.from !== me && (o.to === 'all' || o.to === me) && !(o.to === 'all' && o.responses[me]));
  const skipOffer = (o: Offer) => {
    if (o.to !== 'all' || !G.players[o.from]?.isBot) return false;
    if (!canAfford(my.hand, o.want)) return true;
    const first = shownFrom.current.from[o.from];
    return first != null && first !== o.id;
  };
  for (const o of incomingAll) if (o.to === 'all' && G.players[o.from]?.isBot && shownFrom.current.from[o.from] == null && !skipOffer(o)) shownFrom.current.from[o.from] = o.id;
  const incoming = incomingAll.filter((o) => !skipOffer(o));
  useEffect(() => {
    if (spectator || isMyTurn || G.stage !== 'main') return;
    for (const o of incomingAll) {
      if (!skipOffer(o) || autoDeclined.current.has(o.id)) continue;
      // Bots already skip founders who visibly hold too few cards: no answer needed (avoids racing their close).
      if (handSize(my.hand) < handSize(o.want)) continue;
      autoDeclined.current.add(o.id);
      moves.respondOffer(o.id, false);
    }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const counterLive = counterFor && G.stage === 'main' && G.offers.some((o) => o.id === counterFor.id) ? counterFor : null;
  const counterExpired = !!counterFor && !counterLive;
  const myOffers = G.offers.filter((o) => o.from === me);
  const counters = G.offers.filter((o) => o.to === me && o.counterTo != null);

  // ---------- what can the board be clicked for ----------
  const pick: Pick | null = useMemo(() => {
    if (!isMyTurn) return null;
    if (G.stage === 'setupFunding') return { kind: 'vertex', ids: legalSetupFundings(G), onPick: (v) => moves.placeFunding(v) };
    if (G.stage === 'setupFeature') return { kind: 'edge', ids: legalFeatures(G, me, G.setupLastVertex), onPick: (e) => moves.placeFeature(e) };
    if (G.stage === 'moveHack') return { kind: 'hex', ids: hackTargets(G, me), onPick: (h) => moves.moveHack(h) };
    if (G.freeFeatures > 0 && (G.stage === 'main' || G.stage === 'preroll')) return { kind: 'edge', ids: legalFeatures(G, me), onPick: (e) => moves.buildFeature(e) };
    if (G.stage !== 'main') return null;
    if (mode === 'feature')
      return {
        kind: 'edge',
        ids: legalFeatures(G, me),
        onPick: (e) => {
          moves.buildFeature(e);
          if (!canAfford(subtract(my.hand, COSTS.feature), COSTS.feature)) setMode(null);
        },
      };
    if (mode === 'funding') return { kind: 'vertex', ids: legalFundings(G, me), onPick: (v) => (moves.buildFunding(v), setMode(null)) };
    if (mode === 'unicorn') return { kind: 'vertex', ids: legalUnicorns(G, me), style: 'unicorn', onPick: (v) => (moves.buildUnicorn(v), setMode(null)) };
    if (mode === 'pivot') {
      const all = pivotHexes(G, me);
      // Only offer picks that can still make a legal swap (the 6-and-8 rule)
      const ids =
        pivotSel.length === 1
          ? all.filter((h) => h === pivotSel[0] || pivotLegal(G, me, pivotSel[0], h))
          : all.filter((a) => all.some((b) => pivotLegal(G, me, a, b)));
      return {
        kind: 'hex',
        ids,
        selected: pivotSel,
        onPick: (h) => {
          const sel = pivotSel.includes(h) ? pivotSel.filter((x) => x !== h) : [...pivotSel, h];
          if (sel.length === 2) {
            if (pivotLegal(G, me, sel[0], sel[1])) moves.playRD('pivot', { a: sel[0], b: sel[1] });
            else say("Can't swap those: two 6s or 8s would touch", 'why');
            setPivotSel([]);
            setMode(null);
          } else setPivotSel(sel);
        },
      };
    }
    return null;
  }, [G, isMyTurn, mode, pivotSel, me]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dev-only test hook for scripted playtests (stripped from production builds)
  if ((import.meta as any).env?.DEV) (window as any).__uni = { G, ctx, me, pick, moves, inset };

  // Hack: who is protected, and why a tile was refused
  const protectedRivals = G.options.friendlyHack ? G.order.filter((p) => p !== me && publicValuation(G, p) <= 2) : [];
  const allProtected = G.options.friendlyHack && G.order.filter((p) => p !== me).every((p) => publicValuation(G, p) <= 2);
  const onHexClick = (h: number) => {
    if (!pick || pick.kind !== 'hex' || pick.ids.includes(h)) return;
    if (G.stage === 'moveHack') {
      if (h === G.hack) return say('The Hack is already there: pick another tile', 'why');
      const owners = [...new Set(G.board.hexes[h].vertices.map((v) => G.buildings[v]?.owner).filter((o): o is string => !!o))];
      const names = owners.filter((o) => o !== me).map((o) => G.players[o].name);
      if (names.length) return say(`${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} protected until $300M (too small to hack)`, 'why');
      return say('Only your own pieces are there and you are protected too: pick a glowing tile', 'why');
    }
    if (mode === 'pivot') say('Pivot swaps numbers between your own tiles: pick a glowing one', 'why');
  };

  const cur = G.players[ctx.currentPlayer];
  const prompt = (() => {
    if (ctx.gameover) return '';
    if (!isMyTurn) {
      if (G.stage === 'discard' && G.discardPending[me]) return `Burn Rate: discard ${G.discardPending[me]} cards`;
      return `${cur?.name} is ${G.stage === 'setupFunding' || G.stage === 'setupFeature' ? 'placing' : 'playing'}…`;
    }
    switch (G.stage) {
      case 'setupFunding':
        return G.setupIndex < G.order.length ? 'Seed Round: place your first Funding on a glowing spot' : 'Place your second Funding. You collect what touches it.';
      case 'setupFeature':
        return 'Now place a Feature next to it';
      case 'preroll':
        return G.freeFeatures > 0 ? `Place ${G.freeFeatures} free Feature${G.freeFeatures > 1 ? 's' : ''}` : 'Your quarter: roll the market';
      case 'discard':
        return G.discardPending[me] ? `Burn Rate: discard ${G.discardPending[me]} cards` : 'Waiting for others to discard…';
      case 'moveHack':
        return allProtected
          ? 'All rivals are ≤$200M and protected: park the Hack on an open tile'
          : protectedRivals.length
            ? `Hack a rival: tap a glowing tile (${protectedRivals.map((p) => G.players[p].name).join(', ')} protected)`
            : 'Hack a rival: tap a glowing tile';
      case 'steal':
        return 'Pick who to breach';
      case 'main':
        if (G.freeFeatures > 0) return `Hackathon: place ${G.freeFeatures} free Feature${G.freeFeatures > 1 ? 's' : ''}`;
        if (mode === 'feature') return 'Tap a glowing edge to ship a Feature';
        if (mode === 'funding') return 'Tap a glowing spot to close a Funding round';
        if (mode === 'unicorn') return 'Tap one of your Fundings to make it a Unicorn';
        if (mode === 'pivot') return `Pivot: pick ${2 - pivotSel.length} of your tiles to swap numbers`;
        return 'Build, trade, then end your quarter';
    }
    return '';
  })();

  const order = G.order.length ? G.order : Object.keys(G.players);
  const chipOrder = spectator ? order : [me, ...order.filter((p) => p !== me)];
  const rdUsable = (t: RDType) =>
    t === 'hackathon' ? my.piecesLeft.feature > 0 && legalFeatures(G, me).length > 0 : t === 'pivot' ? canPivot(G, me) : true;
  const rdPlayable = (t: RDType) =>
    isMyTurn && !G.rdPlayedThisTurn && (G.stage === 'main' || G.stage === 'preroll') && t !== 'patent' && my.rd.some((c) => c.type === t && c.bought < G.turn) && rdUsable(t);

  const playRD = (t: RDType) => {
    sfx.click();
    if (t === 'hacker' || t === 'hackathon' || t === 'demoday') moves.playRD(t);
    else if (t === 'pivot') setMode('pivot');
    else setRdPick(t);
  };

  const myRdGroups = useMemo(() => {
    const m: Record<string, { n: number; ready: number }> = {};
    for (const c of my?.rd || []) {
      m[c.type] = m[c.type] || { n: 0, ready: 0 };
      m[c.type].n++;
      if (c.bought < G.turn) m[c.type].ready++;
    }
    return m;
  }, [my?.rd, G.turn]);

  const canBuild = (k: keyof typeof COSTS) => isMyTurn && G.stage === 'main' && canAfford(my.hand, COSTS[k]);
  /** "Need 1 Talent, 2 IP" when it's your turn and you can't afford it */
  const need = (k: keyof typeof COSTS) => {
    if (!isMyTurn || G.stage !== 'main') return undefined;
    const miss = RESOURCES.filter((r) => COSTS[k][r] > my.hand[r]).map((r) => `${COSTS[k][r] - my.hand[r]} ${RESOURCE_LABEL[r]}`);
    return miss.length ? `Need ${miss.join(', ')}` : undefined;
  };
  const fundingSpots = isMyTurn && G.stage === 'main' ? legalFundings(G, me).length : 0;
  const can = {
    feature: canBuild('feature') && my.piecesLeft.feature > 0 && legalFeatures(G, me).length > 0,
    funding: canBuild('funding') && my.piecesLeft.funding > 0 && fundingSpots > 0,
    unicorn: canBuild('unicorn') && my.piecesLeft.unicorn > 0 && legalUnicorns(G, me).length > 0,
    rd: canBuild('rd') && G.deck.length > 0,
  };
  const canTrade = isMyTurn && G.stage === 'main' && G.freeFeatures === 0;
  const canRoll = isMyTurn && G.stage === 'preroll' && G.freeFeatures === 0;
  const canEnd = isMyTurn && G.stage === 'main' && G.freeFeatures === 0;
  const elapsedMin = Math.max(1, Math.round(((G.endedAt ?? endRef.current ?? Date.now()) - (G.startedAt ?? startRef.current)) / 60000));

  const openTrade = () => {
    if (!canTrade) return;
    sfx.click();
    setMode(null);
    setTradeGive(emptyHand());
    setTradeOpen(true);
    if (phone) setLogOpen(false);
  };
  const toggleMode = (m: Exclude<Mode, null>) => {
    setTradeOpen(false);
    setMode(mode === m ? null : m);
  };
  const endQuarter = () => {
    sfx.click();
    setTradeOpen(false);
    setMode(null);
    moves.endTurn();
  };

  // ---------- keyboard: Space/Enter roll then end, Esc closes/cancels, 1-4 build, T trade, M mute ----------
  const keyRef = useRef<((e: KeyboardEvent) => void) | null>(null);
  keyRef.current = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      if (document.querySelector('.modal')) return; // the modal closes itself
      if (menuOpen) return setMenuOpen(false);
      if (counterFor) return setCounterFor(null);
      if (tradeOpen) return setTradeOpen(false);
      if (mode) {
        setMode(null);
        setPivotSel([]);
      }
      return;
    }
    if (k === 'm') {
      setMuted(!muted);
      setMutedState(!muted);
      return;
    }
    if (!isMyTurn || document.querySelector('.modal')) return;
    const go = k === ' ' || k === 'enter';
    if ((go || k === 'r') && canRoll) {
      e.preventDefault();
      sfx.click();
      moves.roll();
    } else if (G.stage !== 'main' || G.freeFeatures > 0) return;
    else if ((go && !mode && !tradeOpen) || k === 'e') {
      e.preventDefault();
      endQuarter();
    } else if (k === 't') openTrade();
    else if (k === '1' && can.feature) toggleMode('feature');
    else if (k === '2' && can.funding) toggleMode('funding');
    else if (k === '3' && can.unicorn) toggleMode('unicorn');
    else if (k === '4' && can.rd) (sfx.click(), moves.buyRD());
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA') return;
      // Space/Enter on a focused button would click it too: let our shortcut win
      if ((e.key === ' ' || e.key === 'Enter') && t?.tagName === 'BUTTON' && !t.closest('.modal')) t.blur();
      keyRef.current?.(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!my) return null;

  const toggleMute = () => {
    setMuted(!muted);
    setMutedState(!muted);
  };
  const speedBtn = props.solo && (
    <button className="btn ghost" title="Bot speed" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(getSpeed() as any) + 1) % SPEEDS.length])}>
      Bots {getSpeed()}x
    </button>
  );
  const inSetup = G.stage.startsWith('setup');
  const dice = G.dice ?? lastDice.current;

  // ---------- trade status of my own term sheet ----------
  const offerStatus = (o: Offer) => {
    const wantN = handSize(o.want);
    return G.order
      .filter((p) => p !== me)
      .map((pid) => {
        const pl = G.players[pid];
        const r = o.responses[pid];
        const countered = G.offers.some((x) => x.from === pid && x.counterTo === o.id);
        const broke = (pl.handCount ?? handSize(pl.hand)) < wantN;
        const state = r === 'accept' ? 'yes' : countered ? 'counter' : r === 'decline' ? (broke ? 'broke' : 'no') : broke ? 'broke' : 'wait';
        return { pid, state };
      });
  };
  const STATE_LABEL: Record<string, string> = { yes: 'Accepts', no: 'Declines', counter: 'Countered', broke: "Can't pay", wait: 'Thinking…' };

  const tradeArea = (
    <>
      {(tradeOpen || counterFor) && (
        <TradePanel
          key={counterFor ? `c${counterFor.id}` : 'trade'}
          G={G}
          me={me}
          moves={moves}
          counter={counterFor ?? undefined}
          expired={counterExpired}
          give={tradeGive}
          setGive={setTradeGive}
          onClose={() => (counterFor ? setCounterFor(null) : setTradeOpen(false))}
        />
      )}
      {!spectator &&
        !isMyTurn &&
        G.stage === 'main' &&
        incoming
          .filter((o) => o.id !== counterFor?.id)
          .map((o) => {
            const canPay = canAfford(my.hand, o.want);
            return (
              <div key={o.id} className="offer" style={{ ['--pc' as any]: PLAYER_COLORS[G.players[o.from].color].hex }}>
                <div className="offer-head">
                  <Avatar G={G} pid={o.from} size={26} /> {G.players[o.from].name} sends a term sheet
                </div>
                {G.players[o.from].isBot && <div className="offer-clock" title="Answer before the offer expires" style={{ animationDuration: `${HUMAN_OFFER_WINDOW_MS}ms` }} />}
                <div className="offer-body">
                  <span>You get</span> <CostRow cost={o.give} />
                  <span>You give</span> <CostRow cost={o.want} />
                </div>
                <div className="offer-actions">
                  <button className="btn primary" disabled={!canPay} onClick={() => (sfx.click(), moves.respondOffer(o.id, true))}>
                    {canPay ? 'Accept' : "Can't afford"}
                  </button>
                  {o.to === 'all' && (
                    <button className="btn" onClick={() => setCounterFor(o)}>
                      Counter
                    </button>
                  )}
                  <button className="btn" onClick={() => moves.respondOffer(o.id, false)}>
                    Decline
                  </button>
                </div>
              </div>
            );
          })}
      {isMyTurn &&
        G.stage === 'main' &&
        myOffers.map((o) => {
          const st = offerStatus(o);
          const pending = st.some((s) => s.state === 'wait');
          const anyYes = st.some((s) => s.state === 'yes');
          return (
            <div key={o.id} className="offer mine">
              <div className="offer-head">Your term sheet</div>
              <div className="offer-body">
                <span>You give</span> <CostRow cost={o.give} />
                <span>You get</span> <CostRow cost={o.want} />
              </div>
              <ul className="answers">
                {st.map(({ pid, state }) => (
                  <li key={pid} className={`ans ans-${state}`}>
                    <Avatar G={G} pid={pid} size={28} />
                    <span className="ans-name">{G.players[pid].name}</span>
                    {state === 'yes' ? (
                      <button className="btn primary sm" onClick={() => moves.acceptOffer(o.id, pid)}>
                        Deal ✓
                      </button>
                    ) : (
                      <span className="ans-state">
                        {state === 'wait' ? <i className="spin" /> : state === 'no' ? '✗ ' : state === 'counter' ? '↺ ' : ''}
                        {STATE_LABEL[state]}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              <div className="offer-resp">
                {!anyYes && !pending && <span className="muted">No takers this time.</span>}
                <button className="btn ghost" onClick={() => moves.cancelOffer(o.id)}>
                  Withdraw
                </button>
              </div>
            </div>
          );
        })}
      {isMyTurn &&
        G.stage === 'main' &&
        counters.map((o) => (
          <div key={o.id} className="offer" style={{ ['--pc' as any]: PLAYER_COLORS[G.players[o.from].color].hex }}>
            <div className="offer-head">
              <Avatar G={G} pid={o.from} size={26} /> {G.players[o.from].name} counters
            </div>
            <div className="offer-body">
              <span>You get</span> <CostRow cost={o.give} />
              <span>You give</span> <CostRow cost={o.want} />
            </div>
            <div className="offer-actions">
              <button className="btn primary" disabled={!canAfford(my.hand, o.want)} onClick={() => moves.acceptOffer(o.id)}>
                Accept
              </button>
              <button className="btn" onClick={() => moves.cancelOffer(o.id)}>
                Decline
              </button>
            </div>
          </div>
        ))}
    </>
  );
  const hasTradeContent =
    tradeOpen || !!counterFor || (!spectator && !isMyTurn && G.stage === 'main' && incoming.length > 0) || (isMyTurn && G.stage === 'main' && (myOffers.length > 0 || counters.length > 0));

  const logList = (
    <div className="log-list">
      {G.log
        .slice(-40)
        .reverse()
        .map((l) => (
          <div key={l.n} className={`log-row k-${l.kind}`} style={l.pid ? { ['--pc' as any]: PLAYER_COLORS[G.players[l.pid]?.color ?? 0].hex } : undefined}>
            {l.text}
          </div>
        ))}
    </div>
  );
  const chat = props.online && !spectator && (
    <form
      className="chat"
      onSubmit={(e) => {
        e.preventDefault();
        if (chatText.trim()) moves.chat(chatText.trim());
        setChatText('');
      }}
    >
      <div className="chat-quick">
        {['Need Code?', 'Anyone have IP?', 'Nice move', 'GG'].map((q) => (
          <button key={q} type="button" className="chip-btn" onClick={() => moves.chat(q)}>
            {q}
          </button>
        ))}
      </div>
      <input value={chatText} maxLength={140} placeholder="Say something…" onChange={(e) => setChatText(e.target.value)} aria-label="Chat message" />
    </form>
  );

  const kbd = (k: string) => !phone && !isTouch && <kbd>{k}</kbd>;

  return (
    <div className={`game ${isMyTurn ? 'my-turn' : ''} ${phone ? 'phone' : ''}`} style={{ ['--dock-h' as any]: `${dockH}px` }}>
      <div className="board-wrap">
        <Board3D G={G} pick={pick} fx={G.fx} inset={inset} recenterKey={recenterKey} onHexClick={onHexClick} />
      </div>
      <button className="recenter" style={{ bottom: dockH + 4, right: phone ? 10 : inset.right + 4 }} onClick={() => setRecenterKey((k) => k + 1)} title="Recenter the board" aria-label="Recenter the board">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <circle cx="12" cy="12" r="6" />
          <circle cx="12" cy="12" r="1.6" fill="currentColor" />
          <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
        </svg>
      </button>

      <header className="topbar" ref={topRef}>
        <button className="logo" onClick={() => (spectator || ctx.gameover ? onExit() : setLeaveOpen(true))} title="Leave game">
          <span className="logo-mark">◆</span>
          <span className="logo-word"> Unicornist</span>
        </button>
        <div className="quarter">{inSetup ? (phone ? 'Seed' : 'Seed Round') : phone ? `Q${G.turn}` : `Quarter ${G.turn}`}</div>
        {!ctx.gameover && cur && (
          <div className={`turn-pill ${isMyTurn ? 'mine' : ''}`} style={{ ['--pc' as any]: PLAYER_COLORS[cur.color].hex, ['--pt' as any]: PLAYER_COLORS[cur.color].text }}>
            {isMyTurn ? (inSetup ? 'Your pick' : 'Your quarter') : `${cur.name}${phone ? '' : `'s ${inSetup ? 'pick' : 'quarter'}`}`}
          </div>
        )}
        {timeLeft != null && (isMyTurn || (!spectator && G.stage === 'discard' && G.discardPending[me] > 0)) && <div className={`timer ${timeLeft <= 10 ? 'low' : ''}`}>{timeLeft}s</div>}
        <div className="top-actions">
          {phone ? (
            <>
              <button className="btn ghost icon tap" aria-label="Log" onClick={() => setLogOpen(!logOpen)}>
                ☰
              </button>
              <button className="btn ghost icon tap" aria-label="More" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
                ⋯
              </button>
              {menuOpen && (
                <div className="menu" onClick={() => setMenuOpen(false)}>
                  {props.inviteUrl && <button className="btn ghost" onClick={() => navigator.clipboard?.writeText(props.inviteUrl!).then(() => say('Invite link copied'))}>Invite</button>}
                  {speedBtn}
                  <button className="btn ghost" onClick={() => setRulesOpen(true)}>
                    Rules
                  </button>
                  <button className="btn ghost" onClick={toggleMute}>
                    {muted ? '🔇 Sound off' : '🔊 Sound on'}
                  </button>
                  <button className="btn ghost" onClick={() => (spectator || ctx.gameover ? onExit() : setLeaveOpen(true))}>
                    Leave game
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              {props.inviteUrl && (
                <button className="btn ghost" onClick={() => navigator.clipboard?.writeText(props.inviteUrl!).then(() => say('Invite link copied'))}>
                  Invite
                </button>
              )}
              {speedBtn}
              <button className="btn ghost" onClick={() => setRulesOpen(true)}>
                Rules
              </button>
              <button className="btn ghost icon" aria-label={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
                {muted ? '🔇' : '🔊'}
              </button>
            </>
          )}
        </div>
      </header>

      <aside className="players" ref={playersRef}>
        {(phone ? chipOrder : order).map((pid) => {
          const p = G.players[pid];
          const col = PLAYER_COLORS[p.color];
          const val = pid === me ? valuation(G, pid) : publicValuation(G, pid);
          const cards = p.handCount ?? handSize(p.hand);
          const stats = (
            <div className="pstats">
              <span title={`${cards} cards in hand`}>
                <StatIcon k="cards" /> {cards}
              </span>
              <span title={`${p.rdCount} R&D cards`}>
                <StatIcon k="rd" /> {p.rdCount}
              </span>
              <span title="Longest Feature chain (PMF at 5+)">
                <StatIcon k="chain" /> {longestChain(G, pid)}
              </span>
              <span title="Hackers played (Board Control at 3+)">
                <StatIcon k="hacker" /> {p.hackersPlayed}
              </span>
            </div>
          );
          const badges = (
            <span className="badges">
              {G.pmf.holder === pid && (
                <span className="badge" title="PMF: longest Feature chain (+$200M)">
                  PMF
                </span>
              )}
              {G.boardControl.holder === pid && (
                <span className="badge" title="Board Control: most Hackers played (+$200M)">
                  BC
                </span>
              )}
            </span>
          );
          return (
            <div
              key={pid}
              className={`player ${ctx.currentPlayer === pid ? 'active' : ''} ${pid === me ? 'me' : ''} ${chipOpen === pid ? 'open' : ''}`}
              style={{ ['--pc' as any]: col.hex, ['--pt' as any]: col.text }}
              onClick={phone ? () => setChipOpen(chipOpen === pid ? null : pid) : undefined}
            >
              <Avatar G={G} pid={pid} />
              <div className="pinfo">
                <div className="pname">
                  {p.name}
                  {pid === me && !spectator && <span className="you">you</span>}
                </div>
                {!phone && stats}
              </div>
              <div className="pval" title={`Valuation: ${val} of ${G.options.target} points to IPO`}>
                {money(val)}
                <span className="pvp">
                  {val}/{G.options.target}
                </span>
                {!phone && (
                  <div className="pbar">
                    <i style={{ width: `${Math.min(100, (val / G.options.target) * 100)}%` }} />
                  </div>
                )}
              </div>
              {badges}
              {phone && chipOpen === pid && (
                <div className="chip-pop">
                  <b>{p.name}</b>
                  {stats}
                </div>
              )}
              {bubbles[pid] && (!phone || bubbles[pid].key === Math.max(...Object.values(bubbles).map((b) => b.key))) && (
                <div className="bubble" key={bubbles[pid].key}>
                  {bubbles[pid].text}
                </div>
              )}
            </div>
          );
        })}
      </aside>

      <section className={`side ${logOpen ? 'log-open' : ''} ${hasTradeContent ? 'has-trade' : ''}`} ref={sideRef}>
        {!phone && (
          <button className="log-toggle" onClick={() => setLogOpen(!logOpen)}>
            {logOpen ? 'Hide log' : 'Log'}
          </button>
        )}
        {hasTradeContent && <div className="trade-dock">{tradeArea}</div>}
        {logOpen && (
          <div className="log">
            {chat}
            {logList}
          </div>
        )}
      </section>

      <footer className={`dock ${inSetup ? 'setup' : ''}`} ref={dockRef}>
        <div className="hand-wrap">
          <div className={`hand ${tradeOpen ? 'pickable' : ''} ${handNone ? 'none' : ''}`} key={handNone} aria-label="Your cards">
            {RESOURCES.map((r) => {
              const g = gains[r];
              return (
                <button
                  key={r}
                  type="button"
                  className={`card ${my.hand[r] ? '' : 'zero'} ${g ? 'bump' : ''}`}
                  style={{ ['--c' as any]: SECTOR_COLOR[r] }}
                  tabIndex={tradeOpen ? 0 : -1}
                  title={tradeOpen ? `Add 1 ${RESOURCE_LABEL[r]} to what you give` : RESOURCE_LABEL[r]}
                  onClick={() => {
                    if (!tradeOpen || counterFor) return;
                    if (tradeGive[r] < my.hand[r]) setTradeGive({ ...tradeGive, [r]: tradeGive[r] + 1 });
                  }}
                >
                  <span className="card-ico"><ResIcon r={r} size={phone ? 22 : 30} /></span>
                  <span className="card-n" key={`n${g?.key ?? 0}`}>{my.hand[r]}</span>
                  <span className="card-l">{RESOURCE_LABEL[r]}</span>
                  {hints && <span className="card-classic">{CLASSIC_LABEL[r]}</span>}
                  {g && (
                    <span className="gain" key={`g${g.key}`} style={{ ['--c' as any]: SECTOR_COLOR[r] }}>
                      +{g.n}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {Object.keys(myRdGroups).length > 0 && (
            <div className="rds">
              {Object.entries(myRdGroups).map(([t, g]) => {
                const playable = rdPlayable(t as RDType);
                return (
                  <button key={t} className={`rdcard ${playable ? 'ready' : ''}`} disabled={!playable} onClick={() => playRD(t as RDType)} title={RD_TEXT[t as RDType]}>
                    <span className="rd-n">{g.n > 1 ? `×${g.n}` : ''}</span>
                    <span className="rd-t">{RD_LABEL[t as RDType]}</span>
                    <span className="rd-s">{t === 'patent' ? '+$100M' : playable ? 'Play' : g.ready && !rdUsable(t as RDType) ? 'No legal move' : g.ready ? (G.rdPlayedThisTurn ? 'Next turn' : 'Your turn') : 'Next turn'}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="center">
          {!inSetup && (
            <div className={`dice ${G.dice ? '' : 'stale'}`} title={dice ? `Rolled ${dice[0] + dice[1]}` : 'No roll yet'} aria-label={dice ? `Dice: ${dice[0]} and ${dice[1]}, total ${dice[0] + dice[1]}` : 'Dice'}>
              <Die v={dice ? dice[0] : 0} rolling={rolling} />
              <span className={`total ${dice && dice[0] + dice[1] === 7 ? 'seven' : ''}`} key={rolling ? 'r' : 's'}>
                {rolling ? '·' : dice ? dice[0] + dice[1] : '–'}
              </span>
              <Die v={dice ? dice[1] : 0} rolling={rolling} />
            </div>
          )}
          <div className="act">
            <div className="prompt" title={prompt}>
              <span className="prompt-t">{prompt}</span>
            </div>
            <div className="act-btns">
              {(mode || (tradeOpen && !phone)) && (
                <button className="btn ghost tap" onClick={() => (setMode(null), setPivotSel([]), setTradeOpen(false))}>
                  Cancel {kbd('Esc')}
                </button>
              )}
              {canRoll && (
                <button className="btn primary big tap roll-btn" key={rollPulse} onClick={() => (sfx.click(), moves.roll())}>
                  🎲 Roll {kbd('Space')}
                </button>
              )}
              {canEnd && (
                <button className="btn primary big tap" onClick={endQuarter}>
                  End quarter {kbd('Space')}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="builds">
          <BuildBtn label="Feature" k={kbd('1')} cost={COSTS.feature} active={mode === 'feature'} enabled={can.feature} left={my.piecesLeft.feature} hint={need('feature')} onClick={() => toggleMode('feature')} />
          <BuildBtn label="Funding" k={kbd('2')} cost={COSTS.funding} active={mode === 'funding'} enabled={can.funding} left={my.piecesLeft.funding} hint={need('funding') ?? (canBuild('funding') && fundingSpots === 0 ? 'No spot: extend with Features' : undefined)} onClick={() => toggleMode('funding')} />
          <BuildBtn label="Unicorn" k={kbd('3')} cost={COSTS.unicorn} active={mode === 'unicorn'} enabled={can.unicorn} left={my.piecesLeft.unicorn} hint={need('unicorn')} onClick={() => toggleMode('unicorn')} />
          <BuildBtn label="R&D card" k={kbd('4')} cost={COSTS.rd} enabled={can.rd} left={G.deck.length} hint={need('rd')} onClick={() => (sfx.click(), moves.buyRD())} />
          <button className={`btn trade-btn ${tradeOpen ? 'active' : ''}`} disabled={!canTrade} onClick={() => (tradeOpen ? setTradeOpen(false) : openTrade())}>
            Trade {kbd('T')}
          </button>
        </div>
      </footer>

      {banner && (
        <div className={`banner b-${banner.kind}`} key={banner.key}>
          {banner.text}
          {banner.sub && <small>{banner.sub}</small>}
        </div>
      )}
      {toast && (
        <div className={`toast ${toast.kind ? `t-${toast.kind}` : ''}`} key={toast.key} role="status">
          {toast.text}
        </div>
      )}

      {G.stage === 'discard' && G.discardPending[me] > 0 && <DiscardModal hand={my.hand} need={G.discardPending[me]} onDone={(h) => moves.discard(h)} />}
      {isMyTurn && G.stage === 'steal' && (
        <Modal title="Data Breach" onClose={undefined}>
          <p>Pick a player on that tile to steal 1 random card from.</p>
          <div className="steal-list">
            {G.stealCandidates.map((pid) => (
              <button key={pid} className="btn big" style={{ ['--pc' as any]: PLAYER_COLORS[G.players[pid].color].hex }} onClick={() => moves.steal(pid)}>
                {G.players[pid].name} <span className="muted">({G.players[pid].handCount ?? handSize(G.players[pid].hand)} cards)</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {rdPick && (
        <ResourcePicker
          type={rdPick}
          bank={G.bank}
          onClose={() => setRdPick(null)}
          onPick={(res) => {
            if (rdPick === 'grant') moves.playRD('grant', { res });
            else moves.playRD('takeover', { res: res[0] });
            setRdPick(null);
          }}
        />
      )}
      {rulesOpen && <RulesModal onClose={() => setRulesOpen(false)} />}
      {intro && (
        <Modal title="Welcome, founder" onClose={closeIntro}>
          <ul className="intro">
            <li>
              <b>Win:</b> be first to a <b>{G.options.target === 10 ? '$1 billion' : money(G.options.target)} valuation</b>. Each Funding is $100M, each Unicorn $200M.
            </li>
            <li>
              <b>Start:</b> place 2 Fundings and 2 Features. Pick spots touching high-odds numbers (more dots) and different colors.
            </li>
            <li>
              <b>Each turn:</b> roll, collect Revenue from tiles with that number, then trade and build.
            </li>
            <li>
              <b>Watch out:</b> a 7 sends the Hack, which blocks a tile and steals a card.
            </li>
            {!isTouch && (
              <li>
                <b>Keys:</b> Space rolls and ends your quarter, 1 to 4 build, T trades, Esc cancels.
              </li>
            )}
          </ul>
          <button className="btn primary big wide" onClick={closeIntro}>
            Let's build
          </button>
        </Modal>
      )}
      {leaveOpen && (
        <Modal title="Leave this game?" onClose={() => setLeaveOpen(false)}>
          <p>{props.online ? 'You can rejoin from the room link while the game is running.' : 'This solo game will end and your progress will be lost.'}</p>
          <div className="go-actions">
            <button className="btn big" onClick={() => setLeaveOpen(false)}>
              Keep playing
            </button>
            <button className="btn primary big" onClick={onExit}>
              Leave
            </button>
          </div>
        </Modal>
      )}
      {ctx.gameover && <GameOver G={G} me={me} minutes={elapsedMin} onExit={onExit} />}
    </div>
  );
}

function clampHand(h: Hand, max: Hand): Hand {
  const o = { ...h };
  for (const r of RESOURCES) o[r] = Math.min(o[r], max[r]);
  return o;
}

function subtract(h: Hand, c: Hand): Hand {
  const o = { ...h };
  for (const r of RESOURCES) o[r] -= c[r];
  return o;
}

function BuildBtn({ label, cost, enabled, active, onClick, left, hint, k }: { label: string; cost: Hand; enabled: boolean; active?: boolean; onClick: () => void; left: number; hint?: string; k?: React.ReactNode }) {
  return (
    <button className={`build ${enabled ? 'can' : ''} ${active ? 'active' : ''}`} disabled={!enabled && !active} onClick={onClick} title={hint}>
      <span className="build-l">
        {label} {k}
      </span>
      <CostRow cost={cost} />
      {hint && !enabled ? <span className="build-need">{hint}</span> : <span className="build-left">{left} left</span>}
    </button>
  );
}

export function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose?: () => void; wide?: boolean }) {
  // Esc closes any closable modal
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && close.current) {
        e.stopPropagation();
        close.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className={`modal ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          {onClose && (
            <button className="btn ghost icon" onClick={onClose} aria-label="Close">
              ✕
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

function Stepper({ r, value, max, onChange }: { r: Resource; value: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="stepper" style={{ ['--c' as any]: SECTOR_COLOR[r] }}>
      <button className="btn icon" disabled={value <= 0} onClick={() => onChange(value - 1)} aria-label={`Less ${RESOURCE_LABEL[r]}`}>
        −
      </button>
      <span className="step-v" title={RESOURCE_LABEL[r]}>
        <ResIcon r={r} /> {value}
      </span>
      <button className="btn icon" disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`More ${RESOURCE_LABEL[r]}`}>
        +
      </button>
    </div>
  );
}

function DiscardModal({ hand, need, onDone }: { hand: Hand; need: number; onDone: (h: Hand) => void }) {
  const [sel, setSel] = useState<Hand>(emptyHand());
  const n = handSize(sel);
  return (
    <Modal title="Burn Rate">
      <p>A 7 was rolled and you hold more than 7 cards. Discard {need}.</p>
      <div className="steppers">
        {RESOURCES.map((r) => (
          <Stepper key={r} r={r} value={sel[r]} max={Math.min(hand[r], sel[r] + need - n)} onChange={(v) => setSel({ ...sel, [r]: v })} />
        ))}
      </div>
      <button className="btn primary big wide" disabled={n !== need} onClick={() => onDone(sel)}>
        {n === need ? `Discard ${need}` : `Pick ${need - n} more`}
      </button>
    </Modal>
  );
}

function ResourcePicker({ type, bank, onPick, onClose }: { type: RDType; bank: Hand; onPick: (r: Resource[]) => void; onClose: () => void }) {
  const [sel, setSel] = useState<Resource[]>([]);
  const n = type === 'grant' ? 2 : 1;
  return (
    <Modal title={RD_LABEL[type]} onClose={onClose}>
      <p>{type === 'grant' ? 'Pick 2 resources from the bank (the same one twice is fine).' : 'Name a resource. Every rival hands you all of it.'}</p>
      <div className="res-grid">
        {RESOURCES.map((r) => (
          <button
            key={r}
            className="res-pick"
            style={{ ['--c' as any]: SECTOR_COLOR[r] }}
            disabled={type === 'grant' && bank[r] <= sel.filter((x) => x === r).length}
            onClick={() => {
              const s = [...sel, r];
              if (s.length >= n) onPick(s);
              else setSel(s);
            }}
          >
            <span><ResIcon r={r} /></span>
            {RESOURCE_LABEL[r]}
            {sel.filter((x) => x === r).length > 0 && <b> ×{sel.filter((x) => x === r).length}</b>}
          </button>
        ))}
      </div>
    </Modal>
  );
}

/**
 * Docked trade builder (beside the board, never over it). B2B tab: steppers, and tapping your hand adds to
 * "You give". Open Market tab: pick what to give, then what to get. A counter mirrors the rival's sheet and has
 * no Open Market tab; if the sheet expires while you edit, the panel says so instead of vanishing.
 */
function TradePanel({
  G,
  me,
  onClose,
  moves,
  counter,
  expired,
  give,
  setGive,
}: {
  G: G;
  me: string;
  onClose: () => void;
  moves: any;
  counter?: Offer;
  expired?: boolean;
  give: Hand;
  setGive: (h: Hand) => void;
}) {
  const hand = G.players[me].hand;
  // A counter starts from the mirror of their offer: you give what they asked for, you want what they offered
  const [cGive, setCGive] = useState<Hand>(() => (counter ? clampHand(counter.want, hand) : emptyHand()));
  const g = counter ? cGive : give;
  const setG = counter ? setCGive : setGive;
  const [want, setWant] = useState<Hand>(() => (counter ? { ...counter.give } : emptyHand()));
  const [tab, setTab] = useState<'b2b' | 'bank'>('b2b');
  const valid = handSize(g) > 0 && handSize(want) > 0 && RESOURCES.every((r) => !(g[r] > 0 && want[r] > 0)) && canAfford(hand, g);
  const short = counter ? RESOURCES.filter((r) => counter.want[r] > hand[r]) : [];
  return (
    <div className="offer trade-panel" style={counter ? { ['--pc' as any]: PLAYER_COLORS[G.players[counter.from].color].hex } : undefined}>
      <div className="tp-head">
        {counter ? (
          <b>Counter {G.players[counter.from].name}</b>
        ) : (
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'b2b'} className={`tab ${tab === 'b2b' ? 'on' : ''}`} onClick={() => setTab('b2b')}>
              B2B Deal
            </button>
            <button role="tab" aria-selected={tab === 'bank'} className={`tab ${tab === 'bank' ? 'on' : ''}`} onClick={() => setTab('bank')}>
              Open Market
            </button>
          </div>
        )}
        <button className="btn ghost icon" onClick={onClose} aria-label="Close trade">
          ✕
        </button>
      </div>
      {expired ? (
        <div className="tp-expired">
          <p>
            <b>Offer expired.</b> {G.players[counter!.from].name} moved on before your counter went out. You can send these terms as your own term sheet on your quarter.
          </p>
          <button className="btn wide" onClick={onClose}>
            OK
          </button>
        </div>
      ) : tab === 'b2b' ? (
        <>
          <p className="muted tp-hint">
            {counter
              ? short.length
                ? `You hold fewer ${short.map((r) => RESOURCE_LABEL[r]).join(', ')} than they asked for: adjust and send.`
                : 'Change the terms and send them back.'
              : 'Tap your cards below to add them, or use the steppers.'}
          </p>
          <div className="trade-cols">
            <div>
              <h3>You give</h3>
              <div className="steppers">
                {RESOURCES.map((r) => (
                  <Stepper key={r} r={r} value={g[r]} max={hand[r]} onChange={(v) => setG({ ...g, [r]: v })} />
                ))}
              </div>
            </div>
            <div>
              <h3>You want</h3>
              <div className="steppers">
                {RESOURCES.map((r) => (
                  <Stepper key={r} r={r} value={want[r]} max={5} onChange={(v) => setWant({ ...want, [r]: v })} />
                ))}
              </div>
            </div>
          </div>
          <button
            className="btn primary big wide"
            disabled={!valid}
            onClick={() => {
              sfx.click();
              if (counter) moves.counterOffer(counter.id, g, want);
              else moves.offerTrade(g, want);
              onClose();
            }}
          >
            {counter ? 'Send counter' : 'Send term sheet'}
          </button>
        </>
      ) : (
        <BankTrade G={G} me={me} moves={moves} onDone={onClose} />
      )}
    </div>
  );
}

function BankTrade({ G, me, moves, onDone }: { G: G; me: string; moves: any; onDone: () => void }) {
  const hand = G.players[me].hand;
  const [give, setGive] = useState<Resource | null>(null);
  return (
    <div>
      <p className="muted tp-hint">Give, then get 1. Accelerators (2:1 and 3:1 harbours on the coast) give better rates.</p>
      <h3>Give</h3>
      <div className="res-grid">
        {RESOURCES.map((r) => {
          const rate = bankRate(G, me, r);
          return (
            <button key={r} className={`res-pick ${give === r ? 'on' : ''}`} style={{ ['--c' as any]: SECTOR_COLOR[r] }} disabled={hand[r] < rate} onClick={() => setGive(r)} title={`${rate} ${RESOURCE_LABEL[r]} for 1`}>
              <span><ResIcon r={r} /></span>
              {rate}:1
            </button>
          );
        })}
      </div>
      <h3>Get 1</h3>
      <div className="res-grid">
        {RESOURCES.map((r) => (
          <button
            key={r}
            className="res-pick"
            style={{ ['--c' as any]: SECTOR_COLOR[r] }}
            disabled={!give || give === r || G.bank[r] < 1}
            title={RESOURCE_LABEL[r]}
            onClick={() => {
              moves.bankTrade(give, r);
              setGive(null);
              onDone();
            }}
          >
            <span><ResIcon r={r} /></span>
            {RESOURCE_LABEL[r]}
          </button>
        ))}
      </div>
    </div>
  );
}

export { longestChain };
