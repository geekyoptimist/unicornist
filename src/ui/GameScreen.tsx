import type { BoardProps } from 'boardgame.io/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Board3D, Pick } from './Board3D';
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
import {
  COSTS,
  G,
  Hand,
  OFFER_WINDOW_MS,
  Offer,
  RDType,
  RD_LABEL,
  RD_TEXT,
  RESOURCES,
  RESOURCE_LABEL,
  Resource,
  emptyHand,
  handSize,
} from '../game/types';
import { CLASSIC_LABEL } from '../game/types';
import { PLAYER_COLORS, SECTOR_COLOR, SECTOR_LIGHT, money } from './theme';
import { ResIcon } from './icons';
import { classicHints, countGamePlayed, getSpeed, setSpeed, SPEEDS, usePrefs } from './prefs';
import { sfx, isMuted, setMuted } from './sound';
import { LineKey, PERSONA_BY_ID, pickLine } from '../bots/founders';
import { RulesModal } from './Rules';
import { GameOver } from './GameOver';
import { botStep, newMemory } from '../bots/bot';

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

function ResChip({ r, n, size = 'm' }: { r: Resource; n?: number; size?: 's' | 'm' }) {
  return (
    <span className={`chip chip-${size}`} style={{ ['--c' as any]: SECTOR_COLOR[r] }} title={RESOURCE_LABEL[r]}>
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

export function GameScreen(props: BoardProps<G> & ExtraProps) {
  const { G, ctx, moves, playerID, onExit } = props;
  usePrefs();
  const hints = classicHints();
  const spectator = playerID == null;
  const me = playerID ?? G.order[0] ?? '0';
  const my = G.players[me];
  const isMyTurn = !spectator && ctx.currentPlayer === me && !ctx.gameover;
  const [mode, setMode] = useState<Mode>(null);
  const [pivotSel, setPivotSel] = useState<number[]>([]);
  const [tradeOpen, setTradeOpen] = useState(false);
  const [counterFor, setCounterFor] = useState<Offer | null>(null);
  const [chatText, setChatText] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [rdPick, setRdPick] = useState<RDType | null>(null);
  const [muted, setMutedState] = useState(isMuted());
  const [rolling, setRolling] = useState(false);
  const [bubbles, setBubbles] = useState<Record<string, { text: string; key: number }>>({});
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const [banner, setBanner] = useState<{ text: string; key: number; kind: string } | null>(null);
  const [logOpen, setLogOpen] = useState(!isTouch);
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

  useEffect(() => {
    if (G.startedAt == null && !spectator && me === '0' && G.stage !== 'lobby') moves.markStart?.(Date.now());
  }, [G.stage]); // eslint-disable-line react-hooks/exhaustive-deps

  // Clear build mode when it stops making sense
  useEffect(() => {
    if (!isMyTurn || G.stage !== 'main') {
      setMode(null);
      setPivotSel([]);
    }
  }, [isMyTurn, G.stage]);

  // Turn start chime
  const prevCur = useRef(ctx.currentPlayer);
  useEffect(() => {
    if (prevCur.current !== ctx.currentPlayer) {
      prevCur.current = ctx.currentPlayer;
      if (ctx.currentPlayer === me && !ctx.gameover && !spectator) {
        sfx.turn();
        setBanner({ text: G.stage.startsWith('setup') ? 'Your Seed Round pick' : 'Your Quarter', key: Date.now(), kind: 'turn' });
      }
    }
  }, [ctx.currentPlayer]); // eslint-disable-line react-hooks/exhaustive-deps

  // FX: sounds, bot lines, toasts
  useEffect(() => {
    const fresh = G.fx.filter((e) => e.seq > seen.current);
    seen.current = G.fxSeq;
    for (const e of fresh) {
      const p = e.pid ? G.players[e.pid] : null;
      const say = (pid: string, key: LineKey) => {
        const pl = G.players[pid];
        if (!pl?.isBot) return;
        const line = pickLine(pl.persona, key, e.seq);
        if (line) setBubbles((b) => ({ ...b, [pid]: { text: line, key: e.seq } }));
      };
      switch (e.type) {
        case 'roll':
          sfx.roll();
          setRolling(true);
          setTimeout(() => setRolling(false), 600);
          if (e.data.total === 7) {
            setTimeout(() => setBanner({ text: '7: Burn Rate and the Hack', key: e.seq, kind: 'hack' }), 500);
            if (e.pid) say(e.pid, 'roll7');
          }
          break;
        case 'revenue': {
          const mine = e.data?.gains?.[me];
          if (mine && handSize(mine) > 0) setTimeout(() => sfx.coin(0), 350);
          break;
        }
        case 'build':
          if (e.data.kind === 'unicorn') sfx.unicorn();
          else sfx.build();
          if (e.pid && G.stage !== 'setupFeature' && G.stage !== 'setupFunding' && LINE_FOR[e.data.kind] && (e.data.kind !== 'feature' || e.seq % 3 === 0)) say(e.pid, LINE_FOR[e.data.kind]);
          break;
        case 'hack':
          sfx.hack();
          if (e.pid) say(e.pid, 'hack');
          break;
        case 'steal':
          sfx.steal();
          if (!spectator && e.data.victim === me) setToast({ text: `${p?.name} stole 1 ${RESOURCE_LABEL[e.data.res as Resource]} from you`, key: e.seq });
          else if (!spectator && e.pid === me) setToast({ text: `You stole 1 ${RESOURCE_LABEL[e.data.res as Resource]}`, key: e.seq });
          say(e.data.victim, 'hacked');
          break;
        case 'trade':
          sfx.trade();
          if (e.data?.a) {
            say(e.data.a, 'tradeYes');
            say(e.data.b, 'tradeYes');
          }
          break;
        case 'rd':
          sfx.rd();
          if (e.pid && e.data?.bought && e.pid !== me && e.seq % 2 === 0) say(e.pid, 'rd');
          break;
        case 'bonus':
          sfx.unicorn();
          setBanner({ text: `${p?.name} ${e.data.bonus === 'pmf' ? 'hits PMF' : 'takes Board Control'} (+$200M)`, key: e.seq, kind: 'bonus' });
          if (e.pid && e.data.bonus === 'pmf') say(e.pid, 'pmf');
          break;
        case 'ipo':
          sfx.ipo();
          if (e.pid) say(e.pid, 'win');
          break;
      }
    }
  }, [G.fxSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bubble and toast timers
  useEffect(() => {
    const ks = Object.keys(bubbles);
    if (!ks.length) return;
    const t = setTimeout(() => setBubbles({}), 3800);
    return () => clearTimeout(t);
  }, [bubbles]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 1800);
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

  // Keyboard: R/Space roll, E end Quarter, T trade, 1-4 build, M mute, Esc cancel
  const keyRef = useRef<((e: KeyboardEvent) => void) | null>(null);
  keyRef.current = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (k === 'm') {
      setMuted(!muted);
      setMutedState(!muted);
      return;
    }
    if (!isMyTurn || document.querySelector('.modal')) return;
    if ((k === 'r' || k === ' ') && G.stage === 'preroll' && G.freeFeatures === 0) {
      e.preventDefault();
      moves.roll();
    } else if (G.stage !== 'main' || G.freeFeatures > 0) return;
    else if (k === 'e') moves.endTurn();
    else if (k === 't') setTradeOpen(true);
    else if (k === '1' && canBuild('feature')) setMode(mode === 'feature' ? null : 'feature');
    else if (k === '2' && canBuild('funding')) setMode(mode === 'funding' ? null : 'funding');
    else if (k === '3' && canBuild('unicorn')) setMode(mode === 'unicorn' ? null : 'unicorn');
    else if (k === '4' && canBuild('rd') && G.deck.length) moves.buyRD();
  };
  // Escape cancels build mode
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMode(null);
        setPivotSel([]);
      }
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA') return;
      keyRef.current?.(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
            else setToast({ text: "Can't swap those: two 6s or 8s would touch", key: Date.now() });
            setPivotSel([]);
            setMode(null);
          } else setPivotSel(sel);
        },
      };
    }
    return null;
  }, [G, isMyTurn, mode, pivotSel, me]); // eslint-disable-line react-hooks/exhaustive-deps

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
        return G.freeFeatures > 0 ? `Place ${G.freeFeatures} free Feature${G.freeFeatures > 1 ? 's' : ''}` : 'Roll the market';
      case 'discard':
        return G.discardPending[me] ? `Burn Rate: discard ${G.discardPending[me]} cards` : 'Waiting for others to discard…';
      case 'moveHack':
        return 'Move the Hack: pick a rival tile';
      case 'steal':
        return 'Pick who to breach';
      case 'main':
        if (G.freeFeatures > 0) return `Hackathon: place ${G.freeFeatures} free Feature${G.freeFeatures > 1 ? 's' : ''}`;
        if (mode === 'feature') return 'Tap a glowing edge to ship a Feature';
        if (mode === 'funding') return 'Tap a glowing spot to close a Funding round';
        if (mode === 'unicorn') return 'Tap one of your Fundings to make it a Unicorn';
        if (mode === 'pivot') return `Pivot: pick ${2 - pivotSel.length} of your tiles to swap numbers`;
        return 'Build, trade, then end your Quarter';
    }
    return '';
  })();

  const order = G.order.length ? G.order : Object.keys(G.players);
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

  const incoming = G.offers.filter((o) => o.from !== me && (o.to === 'all' || o.to === me) && !(o.to === 'all' && o.responses[me]));
  const myOffers = G.offers.filter((o) => o.from === me);
  const counterLive = counterFor && G.stage === 'main' && G.offers.some((o) => o.id === counterFor.id) ? counterFor : null;
  const counters = G.offers.filter((o) => o.to === me && o.counterTo != null);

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
  const elapsedMin = Math.max(1, Math.round(((G.endedAt ?? endRef.current ?? Date.now()) - (G.startedAt ?? startRef.current)) / 60000));

  if (!my) return null;

  return (
    <div className={`game ${isMyTurn ? 'my-turn' : ''}`}>
      <div className="board-wrap">
        <Board3D G={G} pick={pick} fx={G.fx} />
      </div>

      <header className="topbar">
        <button className="logo" onClick={() => (spectator || ctx.gameover ? onExit() : setLeaveOpen(true))} title="Leave game">
          <span className="logo-mark">◆</span> Unicornist
        </button>
        <div className="quarter">{G.stage.startsWith('setup') ? 'Seed Round' : `Quarter ${G.turn}`}</div>
        {!ctx.gameover && cur && (
          <div className={`turn-pill ${isMyTurn ? 'mine' : ''}`} style={{ ['--pc' as any]: PLAYER_COLORS[cur.color].hex, ['--pt' as any]: PLAYER_COLORS[cur.color].text }}>
            {isMyTurn ? (G.stage.startsWith('setup') ? 'Your pick' : 'Your Quarter') : `${cur.name}'s ${G.stage.startsWith('setup') ? 'pick' : 'Quarter'}`}
          </div>
        )}
        {timeLeft != null && (isMyTurn || (!spectator && G.stage === 'discard' && G.discardPending[me] > 0)) && <div className={`timer ${timeLeft <= 10 ? 'low' : ''}`}>{timeLeft}s</div>}
        <div className="top-actions">
          {props.inviteUrl && (
            <button className="btn ghost" onClick={() => navigator.clipboard?.writeText(props.inviteUrl!).then(() => setToast({ text: 'Invite link copied', key: Date.now() }))}>
              Invite
            </button>
          )}
          {props.solo && (
            <button className="btn ghost" title="Bot speed" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(getSpeed() as any) + 1) % SPEEDS.length])}>
              Bots {getSpeed()}x
            </button>
          )}
          <button className="btn ghost" onClick={() => setRulesOpen(true)}>
            Rules
          </button>
          <button
            className="btn ghost icon"
            aria-label={muted ? 'Unmute' : 'Mute'}
            onClick={() => {
              setMuted(!muted);
              setMutedState(!muted);
            }}
          >
            {muted ? '🔇' : '🔊'}
          </button>
        </div>
      </header>

      <aside className="players">
        {order.map((pid) => {
          const p = G.players[pid];
          const col = PLAYER_COLORS[p.color];
          const val = pid === me ? valuation(G, pid) : publicValuation(G, pid);
          const cards = p.handCount ?? handSize(p.hand);
          const persona = p.persona ? PERSONA_BY_ID[p.persona] : null;
          return (
            <div key={pid} className={`player ${ctx.currentPlayer === pid ? 'active' : ''} ${pid === me ? 'me' : ''}`} style={{ ['--pc' as any]: col.hex, ['--pt' as any]: col.text }}>
              <div className="avatar">{persona ? persona.emoji : p.name.slice(0, 1).toUpperCase()}</div>
              <div className="pinfo">
                <div className="pname">
                  {p.name}
                  {pid === me && !spectator && <span className="you">you</span>}
                </div>
                <div className="pstats">
                  <span title="Cards in hand">🂠 {cards}</span>
                  <span title="R&D cards">🧪 {p.rdCount}</span>
                  <span title={`Longest Feature chain (PMF at 5+)`}>🔗 {longestChain(G, pid)}</span>
                  <span title={`Hackers played (Board Control at 3+)`}>👾 {p.hackersPlayed}</span>
                  {G.pmf.holder === pid && <span className="badge" title="PMF: longest Feature chain">PMF</span>}
                  {G.boardControl.holder === pid && <span className="badge" title="Board Control: most Hackers">BC</span>}
                </div>
              </div>
              <div className="pval" title={`Valuation: ${val} of ${G.options.target} points to IPO`}>
                {money(val)}
                <span className="pvp">
                  {val}/{G.options.target}
                </span>
                <div className="pbar">
                  <i style={{ width: `${Math.min(100, (val / G.options.target) * 100)}%` }} />
                </div>
              </div>
              {bubbles[pid] && (
                <div className="bubble" key={bubbles[pid].key}>
                  {bubbles[pid].text}
                </div>
              )}
            </div>
          );
        })}
      </aside>

      <section className={`log ${logOpen ? 'open' : ''}`}>
        <button className="log-toggle" onClick={() => setLogOpen(!logOpen)}>
          {logOpen ? 'Hide log' : 'Log'}
        </button>
        {logOpen && props.online && !spectator && (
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
        )}
        {logOpen && (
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
        )}
      </section>

      {/* Offers and trade status */}
      <div className="offers">
        {!isMyTurn &&
          !spectator &&
          G.stage === 'main' &&
          incoming.map((o) => {
            const canPay = canAfford(my.hand, o.want);
            return (
              <div key={o.id} className="offer" style={{ ['--pc' as any]: PLAYER_COLORS[G.players[o.from].color].hex }}>
                <div className="offer-head">{G.players[o.from].name} sends a term sheet</div>
                {G.players[o.from].isBot && <div className="offer-clock" title="Answer before the offer expires" style={{ animationDuration: `${OFFER_WINDOW_MS}ms` }} />}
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
            const acc = Object.entries(o.responses).filter(([, r]) => r === 'accept');
            const pending = G.order.filter((p) => p !== me && !o.responses[p]);
            return (
              <div key={o.id} className="offer mine">
                <div className="offer-head">Your term sheet</div>
                <div className="offer-body">
                  <span>You give</span> <CostRow cost={o.give} />
                  <span>You get</span> <CostRow cost={o.want} />
                </div>
                <div className="offer-resp">
                  {acc.map(([pid]) => (
                    <button key={pid} className="btn primary" onClick={() => moves.acceptOffer(o.id, pid)}>
                      Deal with {G.players[pid].name}
                    </button>
                  ))}
                  {!acc.length && pending.length > 0 && <span className="muted">Waiting for answers…</span>}
                  {!acc.length && pending.length === 0 && <span className="muted">Nobody accepted.</span>}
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
              <div className="offer-head">{G.players[o.from].name} counters</div>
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
      </div>

      <footer className="dock">
        <div className="prompt-row">
          {G.dice && (
            <div className="dice" title={`Rolled ${G.dice[0] + G.dice[1]}`}>
              <Die v={G.dice[0]} rolling={rolling} />
              <Die v={G.dice[1]} rolling={rolling} />
            </div>
          )}
          <div className="prompt">{prompt}</div>
          {mode && (
            <button className="btn ghost" onClick={() => (setMode(null), setPivotSel([]))}>
              Cancel
            </button>
          )}
          {isMyTurn && G.stage === 'preroll' && G.freeFeatures === 0 && (
            <button className="btn primary big" onClick={() => moves.roll()}>
              🎲 Roll
            </button>
          )}
          {isMyTurn && G.stage === 'main' && G.freeFeatures === 0 && (
            <button className="btn primary big" onClick={() => (sfx.click(), moves.endTurn())}>
              End Quarter
            </button>
          )}
        </div>

        <div className="dock-main">
          <div className="hand" aria-label="Your cards">
            {RESOURCES.map((r) => (
              <div key={r} className={`card ${my.hand[r] ? '' : 'zero'}`} style={{ ['--c' as any]: SECTOR_COLOR[r] }}>
                <span className="card-ico"><ResIcon r={r} size={30} /></span>
                <span className="card-n">{my.hand[r]}</span>
                <span className="card-l">{RESOURCE_LABEL[r]}</span>
                {hints && <span className="card-classic">{CLASSIC_LABEL[r]}</span>}
              </div>
            ))}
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

          <div className="builds">
            <BuildBtn label="Feature" cost={COSTS.feature} active={mode === 'feature'} enabled={canBuild('feature') && my.piecesLeft.feature > 0 && legalFeatures(G, me).length > 0} left={my.piecesLeft.feature} hint={need('feature')} onClick={() => setMode(mode === 'feature' ? null : 'feature')} />
            <BuildBtn label="Funding" cost={COSTS.funding} active={mode === 'funding'} enabled={canBuild('funding') && my.piecesLeft.funding > 0 && fundingSpots > 0} left={my.piecesLeft.funding} hint={need('funding') ?? (canBuild('funding') && fundingSpots === 0 ? 'No spot: extend with Features' : undefined)} onClick={() => setMode(mode === 'funding' ? null : 'funding')} />
            <BuildBtn label="Unicorn" cost={COSTS.unicorn} active={mode === 'unicorn'} enabled={canBuild('unicorn') && my.piecesLeft.unicorn > 0 && legalUnicorns(G, me).length > 0} left={my.piecesLeft.unicorn} hint={need('unicorn')} onClick={() => setMode(mode === 'unicorn' ? null : 'unicorn')} />
            <BuildBtn label="R&D card" cost={COSTS.rd} enabled={canBuild('rd') && G.deck.length > 0} left={G.deck.length} hint={need('rd')} onClick={() => (sfx.click(), moves.buyRD())} />
            <button className="btn trade-btn" disabled={!(isMyTurn && G.stage === 'main')} onClick={() => setTradeOpen(true)}>
              Trade
            </button>
          </div>
        </div>
      </footer>

      {banner && (
        <div className={`banner b-${banner.kind}`} key={banner.key}>
          {banner.text}
        </div>
      )}
      {toast && (
        <div className="toast" key={toast.key}>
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
      {tradeOpen && <TradeModal G={G} me={me} onClose={() => setTradeOpen(false)} moves={moves} />}
      {counterLive && <TradeModal G={G} me={me} onClose={() => setCounterFor(null)} moves={moves} counter={counterLive} />}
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

function BuildBtn({ label, cost, enabled, active, onClick, left, hint }: { label: string; cost: Hand; enabled: boolean; active?: boolean; onClick: () => void; left: number; hint?: string }) {
  return (
    <button className={`build ${enabled ? 'can' : ''} ${active ? 'active' : ''}`} disabled={!enabled && !active} onClick={onClick} title={hint}>
      <span className="build-l">{label}</span>
      <CostRow cost={cost} />
      {hint && !enabled ? <span className="build-need">{hint}</span> : <span className="build-left">{left} left</span>}
    </button>
  );
}

export function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose?: () => void; wide?: boolean }) {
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
      <span className="step-v">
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

function TradeModal({ G, me, onClose, moves, counter }: { G: G; me: string; onClose: () => void; moves: any; counter?: Offer }) {
  const hand = G.players[me].hand;
  // A counter starts from the mirror of their offer: you give what they asked for, you want what they offered
  const [give, setGive] = useState<Hand>(() => (counter ? clampHand(counter.want, hand) : emptyHand()));
  const [want, setWant] = useState<Hand>(() => (counter ? { ...counter.give } : emptyHand()));
  const [tab, setTab] = useState<'b2b' | 'bank'>('b2b');
  const valid = handSize(give) > 0 && handSize(want) > 0 && RESOURCES.every((r) => !(give[r] > 0 && want[r] > 0));
  return (
    <Modal title={counter ? `Counter ${G.players[counter.from].name}` : 'Trade'} onClose={onClose} wide>
      <div className="tabs" hidden={!!counter}>
        <button className={`tab ${tab === 'b2b' ? 'on' : ''}`} onClick={() => setTab('b2b')}>
          B2B Deal
        </button>
        <button className={`tab ${tab === 'bank' ? 'on' : ''}`} onClick={() => setTab('bank')}>
          Open Market
        </button>
      </div>
      {tab === 'b2b' ? (
        <>
          <p className="muted">{counter ? 'Change the terms and send them back. They decide whether to take it.' : 'Send a term sheet to every founder. You pick who to close with.'}</p>
          <div className="trade-cols">
            <div>
              <h3>You give</h3>
              <div className="steppers">
                {RESOURCES.map((r) => (
                  <Stepper key={r} r={r} value={give[r]} max={hand[r]} onChange={(v) => setGive({ ...give, [r]: v })} />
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
              if (counter) moves.counterOffer(counter.id, give, want);
              else moves.offerTrade(give, want);
              onClose();
            }}
          >
            {counter ? 'Send counter' : 'Send term sheet'}
          </button>
        </>
      ) : (
        <BankTrade G={G} me={me} moves={moves} onDone={onClose} />
      )}
    </Modal>
  );
}

function BankTrade({ G, me, moves, onDone }: { G: G; me: string; moves: any; onDone: () => void }) {
  const hand = G.players[me].hand;
  const [give, setGive] = useState<Resource | null>(null);
  return (
    <div>
      <p className="muted">Pick what to give, then what you get. Accelerators on the coast give better rates.</p>
      <h3>Give</h3>
      <div className="res-grid">
        {RESOURCES.map((r) => {
          const rate = bankRate(G, me, r);
          return (
            <button key={r} className={`res-pick ${give === r ? 'on' : ''}`} style={{ ['--c' as any]: SECTOR_COLOR[r] }} disabled={hand[r] < rate} onClick={() => setGive(r)}>
              <span><ResIcon r={r} /></span>
              {rate} {RESOURCE_LABEL[r]}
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
