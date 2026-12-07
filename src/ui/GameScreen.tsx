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
import { COSTS, G, Hand, Offer, RDType, RD_LABEL, RD_TEXT, RESOURCES, RESOURCE_LABEL, Resource, emptyHand, handSize, resourceQty } from '../game/types';
import { CLASSIC_LABEL } from '../game/types';
import { PLAYER_COLORS, SECTOR_COLOR, money } from './theme';
import { ResIcon, StatIcon, iconDataUrl } from './icons';
import { classicHints, countGamePlayed, getAutoRoll, getSpeed, setAutoRoll, setSpeed, SPEEDS, usePrefs } from './prefs';
import { sfx, isMuted, setMuted } from './sound';
import { LineKey, PERSONA_BY_ID, pickLine } from '../bots/founders';
import { RulesModal } from './Rules';
import { GameOver } from './GameOver';
import { HUMAN_OFFER_WINDOW_MS, setOfferHold } from '../bots/bot';
import { setBotsPaused } from '../bots/runner';

export interface ExtraProps {
  onExit: () => void;
  online?: boolean;
  inviteUrl?: string;
  turnSeconds?: number;
  solo?: boolean;
  onGameOver?: () => void;
  /** Online rooms: open a rematch with the same seats (host), or follow the host into it (everyone else). */
  rematch?: { host: boolean; start: () => Promise<void>; find: () => Promise<string | null>; join: (id: string) => void };
}

type Mode = null | 'feature' | 'funding' | 'unicorn' | 'pivot';

const isTouch = typeof window !== 'undefined' && matchMedia('(pointer: coarse)').matches;
/** Phone layout breakpoint (matches the CSS). */
const PHONE_Q = '(max-width: 820px)';
/** At this width and up, the log column on the right is always reserved, so the board never moves when it fills. */
const SIDE_MIN_W = 1100;
/** Below this width the log starts collapsed so it does not cover the board. */
const LOG_OPEN_MIN_W = 900;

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
      <span className={`chip chip-${size} ${n === 1 ? 'n1' : ''}`} style={{ ['--c' as any]: SECTOR_COLOR[r] }} title={n != null ? resourceQty(n, r) : RESOURCE_LABEL[r]}>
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
    <span className={`avatar ${persona ? 'mono' : ''}`} title={persona ? `${persona.name} (parody bot)` : undefined} style={{ ['--pc' as any]: col.hex, ['--pt' as any]: col.text, ...(size ? { width: size, height: size, fontSize: size * (persona ? 0.38 : 0.5) } : {}) }}>
      {persona ? persona.initials : p.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

type Gain = { n: number; key: number };

const REDUCED = typeof window !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Fly a DOM copy of a revenue chip from where the board's chip stopped (x, y: CSS px) to `target`
 * along a slight arc (~500 ms, ease-in-out), then call `onLand`. Rival chips (`small`) shrink and fade.
 * One element and one Web Animation per chip; nothing runs per frame on our side.
 */
function flyChip(res: Resource, seat: string, x: number, y: number, size: number, target: Element, small: boolean, onLand: () => void) {
  const tr = target.getBoundingClientRect();
  if (!tr.width || !Number.isFinite(x) || !Number.isFinite(y)) return onLand();
  const S = Math.round(Math.max(22, Math.min(40, size || 28)));
  const tx = tr.left + tr.width / 2;
  const ty = tr.top + tr.height / 2;
  const dx = tx - x;
  const dy = ty - y;
  const lift = -Math.min(90, 0.22 * Math.hypot(dx, dy) + 20);
  const endScale = small ? 0.5 : 26 / S;
  const el = document.createElement('div');
  el.className = 'fly-chip';
  el.style.cssText = `left:${x - S / 2}px;top:${y - S / 2}px;width:${S}px;height:${S}px;--pc:${seat}`;
  const img = document.createElement('img');
  img.src = iconDataUrl(res);
  img.alt = '';
  el.appendChild(img);
  document.body.appendChild(el);
  // sample a quadratic arc: start -> control (midpoint, lifted) -> target
  const frames: Keyframe[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const bx = 2 * (1 - t) * t * (dx / 2) + t * t * dx;
    const by = 2 * (1 - t) * t * (dy / 2 + lift) + t * t * dy;
    const sc = 1 + (endScale - 1) * t + (small ? 0 : 0.12 * Math.sin(Math.PI * t));
    frames.push({ transform: `translate(${bx.toFixed(1)}px, ${by.toFixed(1)}px) scale(${sc.toFixed(3)})`, opacity: small && t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1 });
  }
  const anim = el.animate(frames, { duration: REDUCED ? 250 : small ? 420 : 500, easing: 'ease-in-out', fill: 'forwards' });
  let landed = false;
  const land = () => {
    if (landed) return;
    landed = true;
    el.remove();
    onLand();
  };
  anim.onfinish = land;
  anim.oncancel = land;
  window.setTimeout(land, 1200); // never strand a chip
}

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
  const [logOpen, setLogOpen] = useState(() => !isTouch && typeof window !== 'undefined' && window.innerWidth >= LOG_OPEN_MIN_W);
  const narrowLog = useMedia(`(max-width: ${LOG_OPEN_MIN_W - 1}px)`);
  // Narrow windows and phones start with the log collapsed, including when a wide window is resized down.
  useEffect(() => {
    if (phone || narrowLog) setLogOpen(false);
  }, [phone, narrowLog]);
  const logSeen = useRef(G.logN);
  if (logOpen) logSeen.current = G.logN;
  const logUnread = !logOpen && G.logN > logSeen.current;
  const [recenterKey, setRecenterKey] = useState(0);
  const [rollPulse, setRollPulse] = useState(0);
  const [gains, setGains] = useState<Partial<Record<Resource, Gain>>>({});
  const [handNone, setHandNone] = useState(0);
  // Burn Rate picks live here so taps on the hand can add to them
  const [burnSel, setBurnSel] = useState<Hand>(emptyHand());
  const burnNeed = !spectator && G.stage === 'discard' ? G.discardPending[me] || 0 : 0;
  useEffect(() => {
    if (!burnNeed) setBurnSel(emptyHand());
  }, [burnNeed]);
  const lastDice = useRef<[number, number] | null>(null);
  if (G.dice) lastDice.current = G.dice;
  const [intro, setIntro] = useState(() => {
    try {
      return !spectator && G.stage.startsWith('setup') && localStorage.getItem('uni-intro') !== '1';
    } catch {
      return !spectator && G.stage.startsWith('setup');
    }
  });
  useEffect(() => {
    setBotsPaused(!!intro && !ctx.gameover);
    return () => setBotsPaused(false);
  }, [intro]);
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
      // The trade sheet sits on top of the board. Count it as covered space so the island, harbors included, stays above it.
      const side = sideRef.current?.getBoundingClientRect();
      const sheet = side && side.height > 24 && side.top < (dock?.top ?? H) ? Math.max(0, H - side.top) + 8 : 0;
      next = { top, right: 4, bottom: Math.max(bottom, sheet), left: 4 };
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
    for (const r of [topRef, playersRef, dockRef, sideRef]) if (r.current) ro.observe(r.current);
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

  const rolledAt = useRef(0);
  useEffect(() => {
    if (G.dice) rolledAt.current = Date.now();
  }, [G.dice]);
  // Online presence: a human seat whose browser has disconnected (bots play from the server)
  const offline = (pid: string) => !!props.online && !G.players[pid]?.isBot && props.matchData?.find((m) => String(m.id) === pid)?.isConnected === false;
  // ---------- optional auto-roll at the start of your quarter (off by default, ⋯ menu) ----------
  const autoRoll = getAutoRoll();
  const autoRolled = useRef('');
  useEffect(() => {
    if (!autoRoll || !isMyTurn || G.stage !== 'preroll' || G.freeFeatures > 0) return;
    // Holding a ready Hacker? You may want to play it before rolling, so leave the roll to you.
    if (!G.rdPlayedThisTurn && my?.rd?.some((c) => c.type === 'hacker' && c.bought < G.turn)) return;
    const k = `${G.turn}:${ctx.turn}`;
    if (autoRolled.current === k) return;
    const t = setTimeout(() => {
      autoRolled.current = k;
      moves.roll();
    }, 900);
    return () => clearTimeout(t);
  }, [autoRoll, isMyTurn, G.stage, G.freeFeatures, ctx.turn]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- income: chips fly from the tile into the hand cell, which bumps with "+n" on arrival ----------
  const pendingGain = useRef<Partial<Record<Resource, number>>>({});
  const lastCoin = useRef(0);
  const bump = useCallback((res: Resource, n: number) => {
    if (n <= 0) return;
    setGains((g) => ({ ...g, [res]: { n: (g[res] && Date.now() - g[res]!.key < 900 ? g[res]!.n : 0) + n, key: Date.now() } }));
  }, []);
  const gRef = useRef(G);
  gRef.current = G;
  useEffect(() => {
    // The board's revenue chips hand themselves over (with their screen position) when their rise ends.
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (!RESOURCES.includes(d.res) || d.playerId == null) return;
      const res = d.res as Resource;
      const n = Number(d.n) || 1;
      const pid = String(d.playerId);
      const seat = gRef.current.players[pid];
      const seatHex = seat ? PLAYER_COLORS[seat.color].hex : '#FFFFFF';
      if (pid === String(me) && !spectator) {
        const cell = document.querySelector(`.hand .card[data-res="${res}"]`);
        const landed = () => {
          // Only bump what the fallback timer hasn't bumped yet
          const left = pendingGain.current[res] || 0;
          const k = Math.min(n, left);
          pendingGain.current[res] = left - k;
          bump(res, k);
          if (k > 0 && Date.now() - lastCoin.current > 110) {
            lastCoin.current = Date.now();
            sfx.coin(0);
          }
        };
        if (cell && d.x != null) flyChip(res, seatHex, d.x, d.y, d.size, cell, false, landed);
        else landed();
      } else {
        const card = document.querySelector(`.players .player[data-pid="${pid}"] .avatar`);
        if (card && d.x != null) flyChip(res, seatHex, d.x, d.y, (d.size || 28) * 0.7, card, true, () => {});
      }
    };
    window.addEventListener('uni:income', on);
    return () => window.removeEventListener('uni:income', on);
  }, [me, bump, spectator]);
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
            setTimeout(() => setBanner({ text: '7 rolled', sub: handSize(my?.hand || emptyHand()) > 7 && !spectator ? `You hold more than 7 cards: burn half · the Hack moves` : 'Over 7 cards burn half · the Hack moves', key: e.seq, kind: 'hack' }), 500);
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
            // Fallback when the board never hands a chip over (hidden tab, lost frame): bump after every flight would have landed.
            for (const r of RESOURCES) if (mine[r]) pendingGain.current[r] = (pendingGain.current[r] || 0) + mine[r];
            setTimeout(() => {
              for (const r of RESOURCES) {
                const n = pendingGain.current[r] || 0;
                if (n > 0) (bump(r, n), sfx.coin(0));
                pendingGain.current[r] = 0;
              }
            }, 2600);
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
          if (!spectator && e.data.victim === me) setToast({ text: `${p?.name} hacked you: −${resourceQty(1, e.data.res as Resource)}`, key: e.seq, kind: 'bad' });
          else if (!spectator && e.pid === me) setToast({ text: `You hacked ${G.players[e.data.victim]?.name}: +${resourceQty(1, e.data.res as Resource)}`, key: e.seq });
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
          if (e.pid === me && e.data?.bought && !spectator) {
            const c = G.players[me]?.rd[G.players[me].rd.length - 1];
            if (c && c.type !== ('hidden' as any)) setToast({ text: `You drew ${RD_LABEL[c.type]}: ${RD_TEXT[c.type]}${c.type === 'patent' ? '' : ' Playable from next quarter.'}`, key: e.seq });
          }
          break;
        case 'bonus':
          sfx.unicorn();
          setBanner({
            text: `${p?.name} ${e.data.bonus === 'pmf' ? 'hits PMF' : 'takes Board Control'} (+$200M)`,
            sub: e.data.bonus === 'pmf' ? 'Longest Feature chain (5+). A longer chain takes it.' : 'Most Hackers played (3+). Play more to take it.',
            key: e.seq,
            kind: 'bonus',
          });
          if (e.pid && e.data.bonus === 'pmf') line(e.pid, 'pmf');
          if (e.data?.prev && e.data.prev !== e.pid) line(e.data.prev, 'raceLost');
          break;
        case 'ipo':
          sfx.ipo();
          if (e.pid) line(e.pid, 'win');
          for (const o of G.order) if (o !== e.pid) line(o, 'lose');
          break;
      }
    }
  }, [G.fxSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  // More founder chatter: greetings, turned-down term sheets, sheets nobody took
  const botLine = (pid: string, key: LineKey, seed: number) => {
    const pl = G.players[pid];
    if (!pl?.isBot) return;
    const l = pickLine(pl.persona, key, seed);
    if (l) setBubbles((b) => ({ ...b, [pid]: { text: l, key: Date.now() } }));
  };
  useEffect(() => {
    if (G.turn > 0 || G.setupIndex > 0 || !G.stage.startsWith('setup')) return;
    const bots = G.order.filter((p) => G.players[p].isBot && G.players[p].persona);
    const salt = Math.floor(Math.random() * 3);
    const ts = bots.map((pid, i) => setTimeout(() => botLine(pid, 'greet', i + salt), 500 + i * 1300));
    return () => ts.forEach(clearTimeout);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const offerSeen = useRef<{ resp: Set<string>; open: Map<number, string> }>({ resp: new Set(), open: new Map() });
  useEffect(() => {
    const seen = offerSeen.current;
    const open = new Map<number, string>();
    for (const o of G.offers) {
      if (o.to === 'all') open.set(o.id, o.from);
      for (const [pid, r] of Object.entries(o.responses)) {
        const k = `${o.id}:${pid}`;
        if (seen.resp.has(k)) continue;
        seen.resp.add(k);
        // A bot turning down a human's term sheet says why, now and then
        if (r === 'decline' && !G.players[o.from]?.isBot && (o.id + Number(pid)) % 2 === 0) botLine(pid, 'tradeNo', o.id + Number(pid));
      }
    }
    for (const [id, from] of seen.open) {
      if (open.has(id) || !G.players[from]?.isBot || id % 2) continue;
      if (G.log.slice(-3).some((l) => l.pid === from && /withdraws? the B2B Deal\.$/.test(l.text))) botLine(from, 'declined', id);
    }
    seen.open = open;
    if (seen.resp.size > 400) seen.resp.clear();
  }, [G.offers]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every B2B outcome is a trade log line. Toast the newest one so it is visible even when the log is collapsed.
  const tradeSeen = useRef(G.logN);
  const answerWatch = useRef<{ id: number; logN: number; accept: boolean } | null>(null);
  useEffect(() => {
    const fresh = G.log.filter((l) => l.n > tradeSeen.current && l.kind === 'trade');
    tradeSeen.current = G.logN;
    const watched = answerWatch.current;
    if (watched && (fresh.length > 0 || !G.offers.some((o) => o.id === watched.id))) {
      answerWatch.current = null;
      if (!fresh.length) say(watched.accept ? 'That B2B Deal expired before it closed.' : 'That B2B Deal is no longer open.', 'why');
    }
    if (!fresh.length || spectator) return;
    const last = fresh[fresh.length - 1];
    say(last.text, /failed|withdraw|decline/i.test(last.text) ? 'why' : undefined);
  }, [G.logN, G.offers]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // Turn clock (online rooms): one deadline stamped by the server, visible to everyone.
  // When it runs out, every connected client asks the server to time the idle player out, so a closed tab never
  // freezes the table. The server checks the clock, so early or duplicate calls are simply refused.
  const [now, setNow] = useState(Date.now());
  const deadline = G.options.turnSeconds && G.stage !== 'lobby' && !G.winner ? G.deadline || null : null;
  useEffect(() => {
    if (!deadline) return;
    const iv = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(iv);
  }, [deadline]);
  const timeLeft = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
  const timeoutAsked = useRef(0);
  useEffect(() => {
    if (!deadline || spectator || now < deadline + 1500) return;
    if (Date.now() - timeoutAsked.current < 3000) return;
    timeoutAsked.current = Date.now();
    (moves as any).timeout?.();
  }, [now, deadline, spectator]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- term sheets from bots: never stall the table ----------
  // Sheets you can't pay for are passed for you, and you see at most one sheet per bot per quarter.
  // Those passes are not a Decline press, so the log must not say you declined.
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
      moves.respondOffer(o.id, false, canAfford(my.hand, o.want) ? 'extra' : 'cantpay');
    }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const counterLive = counterFor && G.stage === 'main' && G.offers.some((o) => o.id === counterFor.id) ? counterFor : null;
  // Pause a bot sheet's clock while you point at it or write a counter to it (bot side caps the pause at 15 s)
  const [hoverOffer, setHoverOffer] = useState<number | null>(null);
  const heldId = counterLive?.id ?? hoverOffer;
  useEffect(() => {
    if (heldId == null) return;
    setOfferHold(heldId, true);
    return () => setOfferHold(heldId, false);
  }, [heldId]);
  useEffect(() => {
    if (hoverOffer != null && !G.offers.some((o) => o.id === hoverOffer)) setHoverOffer(null);
  }, [G.offers, hoverOffer]);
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
    if (pick?.kind === 'hex') {
      if (pick.ids.includes(h)) return;
      if (G.stage === 'moveHack') {
        if (h === G.hack) return say('The Hack is already there: pick another tile', 'why');
        const owners = [...new Set(G.board.hexes[h].vertices.map((v) => G.buildings[v]?.owner).filter((o): o is string => !!o))];
        const names = owners.filter((o) => o !== me).map((o) => G.players[o].name);
        if (names.length) return say(`${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} protected until $300M (too small to hack)`, 'why');
        return say('Only your own pieces are there and you are protected too: pick a glowing tile', 'why');
      }
      if (mode === 'pivot') return say('Pivot swaps numbers between your own tiles: pick a glowing one', 'why');
      return;
    }
    if (!isMyTurn || !pick) return;
    if (pick.kind === 'vertex' && pick.style === 'unicorn') return say("Can't build there: tap one of your own Fundings", 'why');
    if (pick.kind === 'vertex' && G.stage === 'setupFunding') return say("Can't build there: too close to another building", 'why');
    if (pick.kind === 'vertex') return say("Can't build there: it has to touch your network, two spots from any building", 'why');
    if (pick.kind === 'edge' && G.stage === 'setupFeature') return say("Can't build there: the Feature has to touch the Funding you just placed", 'why');
    if (pick.kind === 'edge') return say("Can't build there: a Feature has to connect to your network", 'why');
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
        return G.setupIndex < G.order.length
          ? 'Seed Round (1 of 2): place a Funding on a glowing spot, then a Feature next to it. More dots on a number = rolled more often.'
          : 'Seed Round (2 of 2): place your second Funding, then a Feature next to it. It pays 1 card from each tile it touches.';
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

  const [rdSheet, setRdSheet] = useState(false);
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
    const miss = RESOURCES.filter((r) => COSTS[k][r] > my.hand[r]).map((r) => resourceQty(COSTS[k][r] - my.hand[r], r));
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
    // A double-click or double-tap on Roll lands here: give the roll a moment before End can fire
    if (Date.now() - rolledAt.current < 900) return;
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
      rolledAt.current = Date.now();
      moves.roll();
    } else if (G.stage !== 'main' || G.freeFeatures > 0) return;
    else if (go && Date.now() - rolledAt.current < 1500) return; // a double-tap on Space shouldn't skip your quarter
    else if ((go && !mode && !tradeOpen) || k === 'e') {
      e.preventDefault();
      endQuarter();
    } else if (k === 't') openTrade();
    else if (k === '1' && can.feature) toggleMode('feature');
    else if (k === '2' && can.funding) toggleMode('funding');
    else if (k === '3' && can.unicorn) toggleMode('unicorn');
    else if (k === '4' && can.rd) (sfx.click(), moves.buyRD());
    else if (k === 'd' && my.rd.length) setRdSheet(true);
  };
  useEffect(() => {
    // Window level, capture phase: shortcuts work wherever focus is, except while typing in a text field.
    const typing = (t: HTMLElement | null) =>
      !!t && (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable || (t.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'range', 'submit'].includes((t as HTMLInputElement).type)));
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || typing(t)) return;
      // Space/Enter on a focused control belongs to that control (keyboard players press buttons this way).
      // Mouse clicks blur buttons right away (below), so a focused button here was reached with Tab.
      if ((e.key === ' ' || e.key === 'Enter') && t && t !== document.body && t.closest?.('button, a, summary, label, [role="tab"], [tabindex]:not(canvas)')) return;
      keyRef.current?.(e);
    };
    // A mouse click shouldn't leave focus parked on a HUD button (it would swallow the next Space)
    const onClick = (e: MouseEvent) => {
      const b = (e.target as HTMLElement | null)?.closest?.('button');
      if (b && e.detail > 0 && !b.closest('.modal')) setTimeout(() => b.blur(), 0);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('click', onClick, true);
    };
  }, []);

  if (!my) return null;

  const toggleMute = () => {
    setMuted(!muted);
    setMutedState(!muted);
  };
  const speedBtn = props.solo && (
    <button className="btn ghost" title="Bot speed" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(getSpeed() as any) + 1) % SPEEDS.length])}>
      Bot speed {getSpeed()}x
    </button>
  );
  const autoRollBtn = (
    <button className={`btn ghost ${autoRoll ? 'on' : ''}`} aria-pressed={autoRoll} title="Roll for me at the start of my quarter" onClick={() => setAutoRoll(!autoRoll)}>
      Auto-roll {autoRoll ? 'on' : 'off'}
    </button>
  );
  const inSetup = G.stage.startsWith('setup');
  // On your own quarter before the roll, show blank dice (not the last founder's 7 while you play a Hacker)
  const dice = G.dice ?? (isMyTurn && G.stage === 'preroll' ? null : lastDice.current);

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
              <div
                key={o.id}
                className={`offer ${hoverOffer === o.id ? 'held' : ''}`}
                style={{ ['--pc' as any]: PLAYER_COLORS[G.players[o.from].color].hex }}
                onPointerEnter={() => setHoverOffer(o.id)}
                onPointerDown={() => setHoverOffer(o.id)}
                onPointerLeave={(e) => e.pointerType === 'mouse' && setHoverOffer((h) => (h === o.id ? null : h))}
              >
                <div className="offer-head">
                  <Avatar G={G} pid={o.from} size={26} /> {G.players[o.from].name} offers a B2B Deal
                </div>
                {G.players[o.from].isBot && <div className="offer-clock" title="Paused while you're on it" style={{ animationDuration: `${HUMAN_OFFER_WINDOW_MS}ms`, ['--clock' as any]: `${HUMAN_OFFER_WINDOW_MS}ms` }} />}
                <div className="offer-body">
                  <span>You give</span> <CostRow cost={o.want} />
                  <span>You get</span> <CostRow cost={o.give} />
                </div>
                <div className="offer-actions">
                  <button className="btn primary" disabled={!canPay} onClick={() => (sfx.click(), (answerWatch.current = { id: o.id, logN: G.logN, accept: true }), moves.respondOffer(o.id, true))}>
                    {canPay ? 'Accept' : "Can't afford"}
                  </button>
                  {o.to === 'all' && (
                    <button className="btn" onClick={() => setCounterFor(o)}>
                      Counter
                    </button>
                  )}
                  <button className="btn" onClick={() => (sfx.click(), (answerWatch.current = { id: o.id, logN: G.logN, accept: false }), moves.respondOffer(o.id, false))}>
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
              <div className="offer-head">Your B2B Deal</div>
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
              <span>You give</span> <CostRow cost={o.want} />
              <span>You get</span> <CostRow cost={o.give} />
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

  const kbd = (k: string) => !phone && !isTouch && (
    <kbd className="keycap" title={`Keyboard shortcut ${k}`}>
      {k}
    </kbd>
  );

  return (
    <div className={`game ${isMyTurn ? 'my-turn' : ''} ${phone ? 'phone' : ''}`} style={{ ['--dock-h' as any]: `${dockH}px` }}>
      {props.online && props.isConnected === false && <div className="net-banner" role="status">Reconnecting to the room…</div>}
      <div className="rotate-hint">
        Turn your phone upright to play 📱
      </div>
      <div className="board-wrap">
        <Board3D G={G} pick={pick} fx={G.fx} inset={inset} recenterKey={recenterKey} onHexClick={onHexClick} snap={phone || isTouch} />
      </div>
      {!(phone && logOpen) && <button className="recenter" style={{ bottom: dockH + 4, right: phone ? 10 : inset.right + 4 }} onClick={() => setRecenterKey((k) => k + 1)} title="Recenter the board" aria-label="Recenter the board">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <circle cx="12" cy="12" r="6" />
          <circle cx="12" cy="12" r="1.6" fill="currentColor" />
          <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
        </svg>
      </button>}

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
        {timeLeft != null && (
          <div className={`timer ${timeLeft <= 10 ? 'low' : ''} ${isMyTurn || (!spectator && G.discardPending[me] > 0) ? '' : 'other'}`} title="Quarter clock: when it runs out, the quarter is played out automatically">
            {timeLeft}s
          </div>
        )}
        <div className="top-actions">
          {phone ? (
            <>
              <button className={`btn ghost icon tap log-btn ${logOpen ? 'on' : ''}`} aria-label={logUnread ? 'Game log (new activity)' : 'Game log'} aria-pressed={logOpen} onClick={() => setLogOpen(!logOpen)}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 5h16v11H9l-5 4z" />
                  <path d="M8 9h8M8 12.5h5" />
                </svg>
                {logUnread && <i className="dot" />}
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
                  {autoRollBtn}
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
              {!spectator && autoRollBtn}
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
          // At game over hidden Patents are revealed, so every card shows the true valuation
          const pub = publicValuation(G, pid);
          const full = valuation(G, pid);
          const hiddenPts = !ctx.gameover && pid === me && !spectator ? Math.max(0, full - pub) : 0;
          const shown = ctx.gameover ? full : pub;
          const barVal = ctx.gameover || hiddenPts > 0 ? full : pub;
          const cards = p.handCount ?? handSize(p.hand);
          const stats = (
            <div className="pstats">
              <span title={cards > 7 ? `${cards} cards in hand: a 7 would burn ${Math.floor(cards / 2)} (Burn Rate)` : `${cards} cards in hand`} className={cards > 7 ? 'burn-risk' : ''}>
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
                <span className="badge" title="PMF: longest Feature chain, 5+ (classic: longest road, +$200M)">
                  PMF
                </span>
              )}
              {G.boardControl.holder === pid && (
                <span className="badge" title="Board Control: most Hackers played, 3+ (classic: largest army, +$200M)">
                  BC
                </span>
              )}
            </span>
          );
          return (
            <div
              key={pid}
              data-pid={pid}
              className={`player ${ctx.currentPlayer === pid ? 'active' : ''} ${pid === me ? 'me' : ''} ${chipOpen === pid ? 'open' : ''} ${offline(pid) ? 'offline' : ''}`}
              title={offline(pid) ? `${p.name} is offline. The quarter clock keeps the game moving.` : undefined}
              style={{ ['--pc' as any]: col.hex, ['--pt' as any]: col.text }}
              onClick={phone ? () => setChipOpen(chipOpen === pid ? null : pid) : undefined}
            >
              <Avatar G={G} pid={pid} />
              <div className="pinfo">
                <div className="pname">
                  {p.name}
                  {pid === me && !spectator && p.name.trim().toLowerCase() !== 'you' && <span className="you">you</span>}
                </div>
                {!phone && stats}
              </div>
              <div className="pval" title={valuationBreakdown(G, pid, pid === me && !spectator)}>
                {money(shown)}
                {hiddenPts > 0 && (
                  <span className="phidden" title="Hidden from rivals until the game ends">
                    +{money(hiddenPts)} hidden
                  </span>
                )}
                {!phone && (
                  <div className="pbar">
                    <i style={{ width: `${Math.min(100, (barVal / G.options.target) * 100)}%` }} />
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
          <div className={`hand ${tradeOpen || burnNeed ? 'pickable' : ''} ${burnNeed ? 'burning' : ''} ${handNone ? 'none' : ''}`} key={handNone} aria-label="Your cards">
            {RESOURCES.map((r) => {
              const g = gains[r];
              const left = my.hand[r] - (burnNeed ? burnSel[r] : 0);
              return (
                <button
                  key={r}
                  type="button"
                  data-res={r}
                  className={`card ${left ? '' : 'zero'} ${g ? 'bump' : ''}`}
                  style={{ ['--c' as any]: SECTOR_COLOR[r] }}
                  tabIndex={tradeOpen || burnNeed ? 0 : -1}
                  title={burnNeed ? `Burn ${resourceQty(1, r)}` : tradeOpen ? `Add ${resourceQty(1, r)} to what you give` : RESOURCE_LABEL[r]}
                  onClick={() => {
                    if (burnNeed) {
                      if (burnSel[r] < my.hand[r] && handSize(burnSel) < burnNeed) setBurnSel({ ...burnSel, [r]: burnSel[r] + 1 });
                      return;
                    }
                    if (!tradeOpen || counterFor) return;
                    if (tradeGive[r] < my.hand[r]) setTradeGive({ ...tradeGive, [r]: tradeGive[r] + 1 });
                  }}
                >
                  <span className="card-ico"><ResIcon r={r} size={phone ? 22 : 30} /></span>
                  <span className="card-n" key={`n${g?.key ?? 0}`}>{left}</span>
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
              {(() => {
                // One tile for all your R&D cards (never clipped, however many kinds you hold); it opens the card sheet
                const n = my.rd.length;
                const anyPlayable = Object.keys(myRdGroups).some((t) => rdPlayable(t as RDType));
                const kinds = Object.keys(myRdGroups);
                const single = kinds.length === 1 ? (kinds[0] as RDType) : null;
                return (
                  <button className={`rdcard ${anyPlayable ? 'ready' : ''}`} onClick={() => (sfx.click(), setRdSheet(true))} title="Your R&D cards (D)" aria-label={`R&D cards: ${n}${anyPlayable ? ', one is ready to play' : ''}`}>
                    <span className="rd-n">{n > 1 ? `×${n}` : ''}</span>
                    <span className="rd-t">{single ? RD_LABEL[single] : 'R&D'}</span>
                    <span className="rd-s">{anyPlayable ? 'Play' : single === 'patent' ? '+$100M hidden' : 'View'}</span>
                  </button>
                );
              })()}
            </div>
          )}
        </div>

        <div className="center">
          {!inSetup && !(phone && mode) && (
            <div className={`dice ${G.dice ? '' : 'stale'} ${rolling ? 'rolling' : ''}`} title={dice ? `Rolled ${dice[0] + dice[1]}` : 'No roll yet'} aria-label={dice ? `Dice: ${dice[0]} and ${dice[1]}, total ${dice[0] + dice[1]}` : 'Dice'}>
              <Die v={dice ? dice[0] : 0} rolling={rolling} />
              {/* the total lands (with a pop) the moment the tumble ends, and stays for the whole quarter */}
              <span className={`total ${dice && dice[0] + dice[1] === 7 ? 'seven' : ''} ${rolling ? 'hidden' : ''} ${!dice ? 'none' : ''}`} key={rolling ? 'r' : `s${dice ? dice[0] * 10 + dice[1] : 0}`}>
                {rolling ? '' : dice ? dice[0] + dice[1] : '–'}
              </span>
              <Die v={dice ? dice[1] : 0} rolling={rolling} />
            </div>
          )}
          <div className={`act ${phone && mode ? 'building' : ''}`}>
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
              {canEnd && !(phone && mode) && (
                <button className="btn primary big tap" onClick={endQuarter}>
                  End quarter {kbd('Space')}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="builds">
          <BuildBtn label="Feature" k={kbd('1')} cost={COSTS.feature} active={mode === 'feature'} enabled={can.feature} left={my.piecesLeft.feature} hint={need('feature')} onClick={() => toggleMode('feature')} />
          <BuildBtn label="Funding" k={kbd('2')} cost={COSTS.funding} active={mode === 'funding'} enabled={can.funding} left={my.piecesLeft.funding} hint={need('funding') ?? (canBuild('funding') && fundingSpots === 0 ? (phone ? 'No open spot' : 'No spot: extend with Features') : undefined)} onClick={() => toggleMode('funding')} />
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

      {burnNeed > 0 && <DiscardSheet hand={my.hand} need={burnNeed} sel={burnSel} setSel={setBurnSel} onDone={(h) => moves.discard(h)} />}
      {isMyTurn && G.stage === 'steal' && (
        <Modal title="Hack" onClose={undefined}>
          <p>Pick a founder on that tile. The Hack steals 1 random card from them.</p>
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
      {rdSheet && (
        <Modal title="Your R&D cards" onClose={() => setRdSheet(false)}>
          <ul className="rd-sheet">
            {Object.entries(myRdGroups).map(([t, g]) => {
              const type = t as RDType;
              const playable = rdPlayable(type);
              const status =
                type === 'patent'
                  ? 'Hidden from rivals until the game ends. On your score it is marked as hidden.'
                  : playable
                    ? null
                    : g.ready === 0
                      ? 'Playable next quarter (not the quarter you buy it).'
                      : G.rdPlayedThisTurn
                        ? 'One R&D card per quarter: play it next quarter.'
                        : !isMyTurn
                          ? 'Play it on your own quarter.'
                          : !rdUsable(type)
                            ? 'No legal move for it right now.'
                            : 'Roll first, or play a Hacker before rolling.';
              return (
                <li key={t} className={playable ? 'ready' : ''}>
                  <div>
                    <b>
                      {RD_LABEL[type]}
                      {g.n > 1 ? ` ×${g.n}` : ''}
                    </b>
                    {classicRD[type] && classicHints() && <span className="muted"> (classic: {classicRD[type]})</span>}
                    <p>{RD_TEXT[type]}</p>
                    {status && <p className="muted small">{status}</p>}
                  </div>
                  {playable && (
                    <button
                      className="btn primary"
                      onClick={() => {
                        setRdSheet(false);
                        playRD(type);
                      }}
                    >
                      Play
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </Modal>
      )}
      {intro && !ctx.gameover && (
        <Modal title="Welcome, founder" onClose={closeIntro}>
          <ul className="intro">
            <li>
              <b>Win:</b> be first to a <b>{G.options.target === 10 ? '$1 billion' : money(G.options.target)} valuation</b>, on your own quarter. Each Funding is $100M. A Unicorn is $200M total (+$100M over a Funding).
            </li>
            <li>
              <b>Start:</b> place 2 Fundings and 2 Features. Pick spots touching high-odds numbers (more dots) and different colors.
            </li>
            <li>
              <b>Each quarter:</b> roll, collect Revenue from tiles with that number, then trade and build.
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
      {ctx.gameover && <GameOver G={G} me={me} minutes={elapsedMin} onExit={onExit} spectator={spectator} />}
      {ctx.gameover && props.rematch && !spectator && <RematchBar r={props.rematch} />}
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
    <button className={`build ${enabled ? 'can' : ''} ${active ? 'active' : ''}`} disabled={!enabled && !active} onClick={onClick} title={hint || (k ? 'The key in the corner is a keyboard shortcut, not a cost' : undefined)}>
      <span className="build-l">{label}</span>
      {k}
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
  // Move focus into the dialog, keep Tab inside it, and hand focus back to whatever opened it
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = box.current;
    (el?.querySelector<HTMLElement>('button:not([disabled]), [href], input, select') || el)?.focus({ preventScroll: true });
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !el) return;
      const f = Array.from(el.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input, select, [tabindex]:not([tabindex="-1"])'));
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
      else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
    };
    el?.addEventListener('keydown', trap);
    return () => {
      el?.removeEventListener('keydown', trap);
      if (opener && document.contains(opener) && opener !== document.body) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div ref={box} tabIndex={-1} className={`modal ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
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

/** Burn Rate picker, docked just above your hand (no backdrop) so the board stays in view; hand taps add to it. */
function DiscardSheet({ hand, need, sel, setSel, onDone }: { hand: Hand; need: number; sel: Hand; setSel: (h: Hand) => void; onDone: (h: Hand) => void }) {
  const n = handSize(sel);
  return (
    <div className="discard-sheet" role="dialog" aria-label="Burn Rate">
      <div className="ds-head">
        <b>Burn Rate</b>
        <span className="muted">
          A 7 was rolled: discard {need} (tap your cards or use the steppers). <b className="ds-count">{n}/{need}</b>
        </span>
      </div>
      <div className="steppers ds-steppers">
        {RESOURCES.map((r) => (
          <Stepper key={r} r={r} value={sel[r]} max={Math.min(hand[r], sel[r] + need - n)} onChange={(v) => setSel({ ...sel, [r]: v })} />
        ))}
      </div>
      <button className="btn primary big wide" disabled={n !== need} onClick={() => onDone(sel)}>
        {n === need ? `Discard ${need}` : `Pick ${need - n} more`}
      </button>
    </div>
  );
}

function RematchBar({ r }: { r: NonNullable<ExtraProps['rematch']> }) {
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const look = () => r.find().then((id) => live && id && setNext(id)).catch(() => {});
    look();
    const iv = setInterval(look, 3000);
    return () => {
      live = false;
      clearInterval(iv);
    };
  }, [r]);
  return (
    <div className="rematch-bar" role="status">
      {next ? (
        <button className="btn primary big" onClick={() => r.join(next)}>
          Join the rematch
        </button>
      ) : r.host ? (
        <button className="btn primary big" disabled={busy} onClick={() => (setBusy(true), r.start().catch(() => setBusy(false)))}>
          {busy ? 'Opening…' : 'Rematch with this table'}
        </button>
      ) : (
        <span>Waiting for the host to start a rematch…</span>
      )}
    </div>
  );
}

/** "Valuation $700M (7 of 10): 3 Fundings, 1 Unicorn, PMF, 1 hidden Patent" */
function valuationBreakdown(G: G, pid: string, self: boolean): string {
  let f = 0;
  let u = 0;
  for (const b of Object.values(G.buildings)) if (b.owner === pid) b.kind === 'unicorn' ? u++ : f++;
  const parts: string[] = [];
  if (f) parts.push(`${f} Funding${f === 1 ? '' : 's'}`);
  if (u) parts.push(`${u} Unicorn${u === 1 ? '' : 's'} (2 each)`);
  if (G.pmf.holder === pid) parts.push('PMF (2)');
  if (G.boardControl.holder === pid) parts.push('Board Control (2)');
  const patents = self ? G.players[pid].rd.filter((c) => c.type === 'patent').length : 0;
  if (patents) parts.push(`${patents} hidden Patent${patents === 1 ? '' : 's'}`);
  const v = self ? valuation(G, pid) : publicValuation(G, pid);
  return `Valuation ${money(v)} (${v} of ${G.options.target} points to IPO)${parts.length ? `: ${parts.join(', ')}` : ''}`;
}

const classicRD: Partial<Record<RDType, string>> = { hacker: 'knight', patent: 'victory point', grant: 'year of plenty', hackathon: 'road building', takeover: 'monopoly' };

function ResourcePicker({ type, bank, onPick, onClose }: { type: RDType; bank: Hand; onPick: (r: Resource[]) => void; onClose: () => void }) {
  const [sel, setSel] = useState<Resource[]>([]);
  const n = type === 'grant' ? 2 : 1;
  return (
    <Modal title={RD_LABEL[type]} onClose={onClose}>
      <p>{type === 'grant' ? 'Pick 2 resources from the Open Market (the same one twice is fine).' : 'Name a resource. Every rival hands you all of it.'}</p>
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
// The trade panel reopens on the tab you used last (Open Market players do several trades in a row)
let lastTradeTab: 'b2b' | 'bank' = 'b2b';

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
  const [tab, setTabState] = useState<'b2b' | 'bank'>(() => (counter ? 'b2b' : lastTradeTab));
  const setTab = (t: 'b2b' | 'bank') => {
    lastTradeTab = t;
    setTabState(t);
  };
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
            <b>B2B Deal expired.</b> {G.players[counter!.from].name} moved on before your counter went out. You can send these terms as your own B2B Deal on your quarter.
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
            {handSize(g) < 1 ? 'Pick what you give' : handSize(want) < 1 ? 'Pick what you want' : counter ? 'Send counter' : 'Send B2B Deal'}
          </button>
        </>
      ) : (
        <BankTrade G={G} me={me} moves={moves} onDone={onClose} />
      )}
    </div>
  );
}

function BankTrade({ G, me, moves }: { G: G; me: string; moves: any; onDone?: () => void }) {
  const hand = G.players[me].hand;
  const [pick, setGive] = useState<Resource | null>(null);
  // The panel stays open so you can make several trades; the pick clears once you can't pay that rate any more
  const give = pick && hand[pick] >= bankRate(G, me, pick) ? pick : null;
  return (
    <div>
      <p className="muted tp-hint">Give, then get 1. Accelerators on the coast, marked 2:1 and 3:1, give better rates once you build next to them.</p>
      <h3>Give</h3>
      <div className="res-grid">
        {RESOURCES.map((r) => {
          const rate = bankRate(G, me, r);
          return (
            <button key={r} className={`res-pick ${give === r ? 'on' : ''}`} style={{ ['--c' as any]: SECTOR_COLOR[r] }} disabled={hand[r] < rate} onClick={() => setGive(r)} title={`${resourceQty(rate, r)} for 1`}>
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
            title={`${RESOURCE_LABEL[r]}: ${G.bank[r]} left in the Open Market`}
            onClick={() => {
              sfx.click();
              moves.bankTrade(give, r);
            }}
          >
            <span><ResIcon r={r} /></span>
            {RESOURCE_LABEL[r]}
            <small className="bank-left">{G.bank[r]} left</small>
          </button>
        ))}
      </div>
    </div>
  );
}

export { longestChain };
