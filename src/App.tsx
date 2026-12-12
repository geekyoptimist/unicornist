import { useEffect, useMemo, useState, useRef } from 'react';
import { Client } from 'boardgame.io/react';
import { Local, SocketIO } from 'boardgame.io/multiplayer';
import { LobbyClient } from 'boardgame.io/client';
import type { BoardProps } from 'boardgame.io/react';
import { GAME_NAME, SeatConfig, Unicornist, withSetup } from './game/game';
import { generateBoard } from './game/board';
import type { G, GameOptions } from './game/types';
import { GameScreen, ExtraProps } from './ui/GameScreen';
import { Board3D } from './ui/Board3D';
import { PARODY_DISCLAIMER, PERSONAS, PERSONA_BY_ID, randomLineup } from './bots/founders';
import { FounderBadge } from './ui/FounderBadge';
import { startBots } from './bots/runner';
import { botStep, newMemory } from './bots/bot';

// Dev-only: lets a playtest script drive your seat with the bot brain
if ((import.meta as any).env?.DEV) (window as any).__uniBot = { botStep, newMemory };
import { getSpeed } from './ui/prefs';
import { RulesModal } from './ui/Rules';
import { PLAYER_COLORS, money } from './ui/theme';
import { sfx } from './ui/sound';
import { Run, Challenge, setRun, runFromLocation, clearLocationRun, dailySetup, dailyState, liveStreak, getStartup, setStartup, randomStartup, rivalState, nemesis, trophyCount, getRun, runMode, formatDailyCountdown, msUntilNextDaily, ordinal } from './ui/run';
import { resolveServerUrl } from './ui/origins';
import { analyticsEnabled, track } from './ui/analytics';

const SERVER = resolveServerUrl((import.meta as any).env?.VITE_SERVER_URL, typeof location !== 'undefined' && location.protocol.startsWith('http') ? location.origin : undefined);
const DEMO = new URLSearchParams(location.search).has('demo');
// Shared turn clock for rooms with friends (`?turn=N` on the page that creates the room shortens it for testing).
const ROOM_TURN_SECONDS = Math.max(10, Number(new URLSearchParams(location.search).get('turn')) || 90);
const DEMO_SPEED = Number(new URLSearchParams(location.search).get('speed') || 1);
const ONLINE_ENABLED = !!SERVER && (import.meta as any).env?.VITE_OFFLINE !== '1';

function store<T>(key: string, val?: T): T | null {
  try {
    if (val === undefined) {
      const s = localStorage.getItem(key);
      return s ? (JSON.parse(s) as T) : null;
    }
    localStorage.setItem(key, JSON.stringify(val));
    return val;
  } catch {
    return null;
  }
}

type Route = { name: 'home' } | { name: 'solo'; id: number } | { name: 'room'; matchID: string };

function parseRoute(): Route {
  const h = location.hash.replace(/^#\/?/, '');
  const [a, b] = h.split('/');
  if (a === 'room' && b) return { name: 'room', matchID: b };
  return { name: 'home' };
}

export default function App() {
  const [route, setRoute] = useState<Route>(parseRoute());
  const [solo, setSolo] = useState<SoloSave | null>(null);
  useEffect(() => {
    const on = () => setRoute(parseRoute());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const goHome = () => {
    clearLocationRun();
    setRun(undefined);
    if (solo) clearSolo(solo.key);
    setSolo(null);
    if (location.hash) location.hash = '';
    setRoute({ name: 'home' });
  };

  if (solo) {
    const rematch = () => {
      clearSolo(solo.key);
      // Free games get a fresh board; a Daily or challenge rematch replays the same board
      const run: Run = solo.run?.kind === 'free' || !solo.run ? { kind: 'free', seed: `f-${Math.random().toString(36).slice(2, 10)}` } : solo.run;
      const next = { ...solo, key: Date.now(), run };
      store('uni-solo', next);
      setSolo(next);
    };
    return <SoloGame key={solo.key} save={solo} onExit={goHome} onRematch={rematch} />;
  }
  if (DEMO) return <SoloGame save={{ seats: PERSONAS.slice(0, 4).map((p) => ({ name: p.name, isBot: true, persona: p.id })), options: {}, key: 0 }} onExit={() => (location.href = location.pathname)} demo />;
  // Keyed on the match so a fresh room (a rematch, or an invite opened in the same tab) remounts:
  // without it the old room's creds and client survive the hash change and the new match never joins.
  if (route.name === 'room') return <OnlineRoom key={route.matchID} matchID={route.matchID} onExit={goHome} />;
  return (
    <Home
      onSolo={(seats, options, run) => {
        // Every solo game gets a seed, so any finished game can be sent as a "beat my run" challenge
        const r: Run = run || { kind: 'free', seed: `f-${Math.random().toString(36).slice(2, 10)}` };
        clearLocationRun();
        const save = { seats, options, key: Date.now(), run: r };
        store('uni-solo', save);
        setSolo(save);
      }}
      onResume={(save) => setSolo(save)}
      onRoom={(id) => {
        location.hash = `#/room/${id}`;
      }}
    />
  );
}

// ---------------- Home ----------------

function HeroBoard() {
  const g = useMemo(() => {
    let s = Math.floor(Math.random() * 1e9);
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const board = generateBoard(rand);
    const hack = board.hexes.find((h) => h.sector === 'saturated')!.id;
    return { board, hack, buildings: {}, features: {}, players: {}, fx: [], fxSeq: 0 } as unknown as G;
  }, []);
  return <Board3D G={g} pick={null} fx={[]} autoRotate />;
}

// A solo game in progress is kept in this browser so a refresh doesn't lose it
interface SoloSave {
  seats: SeatConfig[];
  options: Partial<GameOptions>;
  key: number;
  run?: Run;
}
function clearSolo(key: number) {
  try {
    localStorage.removeItem('uni-solo');
    localStorage.removeItem(`uni-solo-${key}`);
  } catch {
    /* ignore */
  }
}

function OptionsPicker({ value, onChange }: { value: Partial<GameOptions>; onChange: (o: Partial<GameOptions>) => void }) {
  const target = value.target ?? 10;
  return (
    <details className="options">
      <summary>Game options</summary>
      <div className="seg">
        {[
          [8, '$800M quick'],
          [10, '$1B standard'],
          [12, '$1.2B long'],
        ].map(([t, label]) => (
          <button key={t} className={`seg-b ${target === t ? 'on' : ''}`} onClick={() => onChange({ ...value, target: t as number })}>
            {label}
          </button>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={!!value.balancedDice} onChange={(e) => onChange({ ...value, balancedDice: e.target.checked })} />
        Balanced dice (every total comes up as often as the odds say)
      </label>
      <label className="check">
        <input type="checkbox" checked={value.friendlyHack ?? false} onChange={(e) => onChange({ ...value, friendlyHack: e.target.checked })} />
        Too small to hack (founders at $200M or less are safe)
      </label>
    </details>
  );
}

function Home({ onSolo, onRoom, onResume }: { onSolo: (s: SeatConfig[], o: Partial<GameOptions>, run?: Run) => void; onRoom: (id: string) => void; onResume: (s: SoloSave) => void }) {
  const [options, setOptions] = useState<Partial<GameOptions>>(store<Partial<GameOptions>>('uni-options') || {});
  const saved = useMemo(() => store<SoloSave>('uni-solo'), []);
  const changeOptions = (o: Partial<GameOptions>) => {
    setOptions(o);
    store('uni-options', o);
  };
  const [wake, setWake] = useState('');
  const [name, setName] = useState<string>(store<string>('uni-name') || '');
  const [picked, setPicked] = useState<string[]>(() => (store<string[]>('uni-picked') || ['jobs', 'zuckerberg', 'bezos']).filter((id) => PERSONA_BY_ID[id]));
  const [pickOpen, setPickOpen] = useState(false);
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [friendsSize, setFriendsSize] = useState(4);
  const [startup, setStartupName] = useState<string>(getStartup());
  const linked = useMemo(() => runFromLocation(), []);
  const daily = useMemo(() => dailySetup(), []);
  const dailyDone = useMemo(() => dailyState().results[daily.day], [daily.day]);
  const streak = useMemo(() => liveStreak(), []);
  useEffect(() => {
    if (linked.challenge) track('challenge_opened', { kind: linked.challenge.day ? 'daily' : 'free' });
  }, [linked.challenge]);

  const toggle = (id: string) => {
    sfx.click();
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 3 ? [...p.slice(1), id] : [...p, id]));
  };
  const myName = name.trim() || 'You';

  const seatsFor = (bots: string[]): SeatConfig[] => [{ name: myName, isBot: false, persona: null }, ...bots.map((id) => ({ name: PERSONA_BY_ID[id].name, isBot: true, persona: id }))];
  const begin = () => {
    store('uni-name', name.trim());
    setStartup(startup);
    if (saved) clearSolo(saved.key);
  };
  const startSolo = () => {
    begin();
    store('uni-picked', picked);
    onSolo(seatsFor(picked.length >= 2 ? picked : ['jobs', 'zuckerberg']), options);
  };
  const startDaily = () => {
    begin();
    onSolo(seatsFor(daily.bots), daily.options, { kind: 'daily', seed: daily.seed, day: daily.day });
  };
  const startChallenge = () => {
    const ch = linked.challenge!;
    begin();
    onSolo(seatsFor(ch.bots), ch.options, { kind: 'challenge', seed: ch.seed, day: ch.day, challenge: ch });
  };

  const createRoom = async () => {
    store('uni-name', name.trim());
    setBusy(true);
    setErr('');
    try {
      const lobby = new LobbyClient({ server: SERVER });
      // The free server naps when idle: keep retrying for about a minute while it wakes up
      const t0 = Date.now();
      let created: { matchID: string } | null = null;
      while (!created) {
        try {
          created = await lobby.createMatch(GAME_NAME, { numPlayers: friendsSize, unlisted: true, setupData: { options: { ...options, turnSeconds: ROOM_TURN_SECONDS } } });
        } catch (e) {
          if (Date.now() - t0 > 75000) throw e;
          setWake(`Waking the room server, about a minute (${Math.round((Date.now() - t0) / 1000)}s)`);
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
      const { matchID } = created;
      // Online, "You" would read as second person to everyone else ("You roll 8"), so a blank name becomes Host
      const hostName = name.trim() || 'Host';
      const j = await lobby.joinMatch(GAME_NAME, matchID, { playerID: '0', playerName: hostName });
      store(`uni-room-${matchID}`, { playerID: '0', credentials: j.playerCredentials, name: hostName });
      store(`uni-opts-${matchID}`, { options: { ...options, turnSeconds: ROOM_TURN_SECONDS } });
      onRoom(matchID);
    } catch (e: any) {
      setErr("Couldn't reach the game server. Try again in a moment, or play solo.");
    } finally {
      setBusy(false);
      setWake('');
    }
  };

  return (
    <div className="home">
      <div className="hero-board" aria-hidden>
        <HeroBoard />
      </div>
      <main className={`home-panel ${pickOpen ? 'picking' : ''}`}>
        <h1 className="title">
          Unicornist<span className="title-horn">🦄</span>
        </h1>
        <p className="tagline">Build startups. Dodge Hacks. Race to a $1B IPO.</p>
        <div className="field-row">
          <label className="field">
            <span>Your founder name</span>
            <input value={name} maxLength={18} placeholder="e.g. Ada" onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label-row">
              Your startup
              <span className="field-meta">
                <span className={`field-count ${startup.length >= 24 ? 'at-limit' : ''}`} id="startup-count">
                  {startup.length}/24
                </span>
                <button type="button" className="link tiny" onClick={() => setStartupName(randomStartup())} title="Suggest a name" aria-label="Suggest a startup name">
                  🎲 suggest
                </button>
              </span>
            </span>
            <input value={startup} maxLength={24} aria-describedby="startup-count" placeholder="e.g. Rocketly" title="24 characters max" onChange={(e) => setStartupName(e.target.value)} />
          </label>
        </div>

        {saved && (
          <button className="btn primary big wide resume" onClick={() => onResume(saved)}>
            Resume your game vs {saved.seats.filter((x) => x.isBot).length} bots
          </button>
        )}
        <div className="home-actions">
          <button className="btn primary big" onClick={startSolo} disabled={picked.length < 2}>
            {picked.length < 2 ? 'Pick at least 2 rivals' : `Play vs ${listFirst(picked)}`}
          </button>
          {ONLINE_ENABLED && (
            <>
              <div className="seg home-size">
                {[3, 4].map((n) => (
                  <button key={n} className={`seg-b ${friendsSize === n ? 'on' : ''}`} onClick={() => setFriendsSize(n)}>
                    {n} players
                  </button>
                ))}
              </div>
              <button className="btn big" onClick={createRoom} disabled={busy}>
                {busy ? wake || 'Creating room…' : 'Create a room'}
              </button>
            </>
          )}
          <button className="link" onClick={() => setRules(true)}>
            How to play
          </button>
        </div>
        {linked.badChallenge && (
          <p className="err" role="status">
            This challenge link is not valid. You can still play a normal game.
          </p>
        )}
        {linked.challenge && <ChallengeBanner ch={linked.challenge} onAccept={startChallenge} />}
        {!linked.challenge?.day && !pickOpen && (
        <section className={`mode daily ${linked.daily ? 'glow' : ''}`}>
          <div className="daily-head">
            <h2>
              Daily Board <span className="daily-no">#{daily.day}</span>
            </h2>
            {streak > 0 && (
              <span className="streak" title="Daily streak">
                🔥 {streak}
              </span>
            )}
          </div>
          <p className="muted">Same board, same dice and same rivals for everyone today. Only your first game counts.</p>
          <DailyCountdown />
          <div className="daily-rivals">
            {daily.bots.map((id) => (
              <span key={id} className="daily-rival">
                <FounderBadge id={id} size={26} />
                {PERSONA_BY_ID[id].name}
              </span>
            ))}
          </div>
          {dailyDone && (
            <p className="daily-done">
              Today: {dailyDone.won ? `IPO in ${dailyDone.quarters} quarters 🦄` : `$${dailyDone.val * 100}M, finished ${ordinal(dailyDone.rank)}`}. Replays are just for fun.
            </p>
          )}
          <button className={`btn ${dailyDone ? '' : 'primary'} big wide`} onClick={startDaily}>
            {dailyDone ? 'Replay today’s board' : 'Play today’s board'}
          </button>
        </section>
        )}
        <section className="mode">
          <h2>Play vs founder bots</h2>
          <button type="button" className="btn wide change-rivals" onClick={() => setPickOpen((o) => !o)} aria-expanded={pickOpen}>
            {pickOpen ? 'Done choosing rivals' : 'Change rivals and options'}
          </button>
          {pickOpen && (
            <>
              <FounderPicker
                picked={picked}
                onToggle={toggle}
                onRandom={() => {
                  sfx.click();
                  setPicked(randomLineup(3));
                }}
                hint="Pick 2 or 3 rivals."
                trophies
              />
              <OptionsPicker value={options} onChange={changeOptions} />
            </>
          )}
          {!pickOpen && <TrophyLine />}
        </section>

        {ONLINE_ENABLED && (
          <section className="mode">
            <h2>Play with friends</h2>
            <p className="muted">Get a link to share. Empty seats are filled with bots when you start. Rooms can disappear after a server restart.</p>
            {err && <p className="err">{err}</p>}
          </section>
        )}
        <p className="disclaimer home-legal">{PARODY_DISCLAIMER}</p>
        {analyticsEnabled() && <p className="disclaimer">Cookieless analytics counts games, not people. No account and no cookies.</p>}
      </main>
      {rules && <RulesModal onClose={() => setRules(false)} />}
    </div>
  );
}

/** Founder bot cards: monogram, name, company, archetype and a play-style hint. */
function FounderPicker({ picked, onToggle, onRandom, hint, compact, trophies }: { picked: string[]; onToggle: (id: string) => void; onRandom: () => void; hint: string; compact?: boolean; trophies?: boolean }) {
  const rivals = useMemo(() => (trophies ? rivalState() : null), [trophies]);
  const nem = useMemo(() => (trophies ? nemesis() : null), [trophies]);
  const count = useMemo(() => (trophies ? trophyCount() : 0), [trophies]);
  return (
    <div className={`fpick ${compact ? 'compact' : ''}`}>
      <div className="fpick-head">
        <p className="muted">{hint}</p>
        <button type="button" className="btn small fpick-rand" onClick={onRandom}>
          🎲 Random lineup
        </button>
      </div>
      <div className="founders">
        {PERSONAS.map((p) => {
          const on = picked.includes(p.id);
          return (
            <button key={p.id} type="button" className={`founder ${on ? 'on' : ''}`} onClick={() => onToggle(p.id)} aria-pressed={on} title={p.tagline}>
              <FounderBadge id={p.id} size={compact ? 34 : 42} emoji />
              <span className="f-body">
                <span className="f-name">{p.name}</span>
                <span className="f-co">
                  {p.company} · <b className="f-arch">{p.archetype}</b>
                </span>
                <span className="f-style">{p.style}</span>
                {!compact && <span className="f-tag">{p.tagline}</span>}
              </span>
              {on && (
                <span className="f-check" aria-hidden>
                  ✓
                </span>
              )}
              {rivals && rivals.beat[p.id] > 0 && (
                <span className="f-trophy" title={`You've beaten ${p.name} ${rivals.beat[p.id]} time${rivals.beat[p.id] === 1 ? '' : 's'}`}>
                  🏆{rivals.beat[p.id] > 1 ? ` ${rivals.beat[p.id]}` : ''}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {trophies && (
        <p className="trophy-line">
          <b>🏆 {count}/8 founders beaten</b>
          {count === 8 ? ' · You beat them all. Legend.' : count === 0 ? ' · Finish ahead of a founder to win their trophy.' : ''}
          {nem && (
            <>
              {' · '}
              <span className="nemesis">
                Nemesis: {PERSONA_BY_ID[nem.id].name} ({nem.times} wins over you)
              </span>
            </>
          )}
        </p>
      )}
      <p className="disclaimer">{PARODY_DISCLAIMER}</p>
    </div>
  );
}

/** "Jobs, Bezos and Zuckerberg" from persona ids (surnames keep the button short). */
function listFirst(ids: string[]) {
  const n = ids.map((id) => PERSONA_BY_ID[id].name.split(' ').slice(-1)[0]);
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
}

/** Compact trophy summary for the home screen when the picker is closed. */
function TrophyLine() {
  const count = useMemo(() => trophyCount(), []);
  const nem = useMemo(() => nemesis(), []);
  if (!count && !nem) return null;
  return (
    <p className="trophy-line">
      <b>🏆 {count}/8 founders beaten</b>
      {nem && (
        <>
          {' · '}
          <span className="nemesis">Nemesis: {PERSONA_BY_ID[nem.id].name}</span>
        </>
      )}
    </p>
  );
}

/** Shown when someone opens a "beat my run" link. */
function ChallengeBanner({ ch, onAccept }: { ch: Challenge; onAccept: () => void }) {
  const s = ch.score;
  return (
    <section className="challenge-banner" aria-label="Challenge">
      <p className="cb-kicker">{ch.day ? `Daily Board #${ch.day}` : 'You’ve been challenged'}</p>
      <p className="cb-title">
        <b>{ch.by}</b>
        {ch.startup ? ` (${ch.startup})` : ''} {s.won ? `IPO’d in ${s.quarters} quarters.` : `reached $${s.val * 100}M.`} Can you beat it?
      </p>
      <div className="daily-rivals">
        {ch.bots.map((id) => (
          <span key={id} className="daily-rival">
            <FounderBadge id={id} size={26} />
            {PERSONA_BY_ID[id].name}
          </span>
        ))}
      </div>
      <p className="muted">Same board, same rivals, same dice to start.</p>
      <button className="btn primary big wide" onClick={onAccept}>
        Accept the challenge
      </button>
    </section>
  );
}

// ---------------- Solo ----------------

function DailyCountdown() {
  const [label, setLabel] = useState(() => formatDailyCountdown(msUntilNextDaily()));
  useEffect(() => {
    const tick = () => setLabel(formatDailyCountdown(msUntilNextDaily()));
    const id = setInterval(tick, 15000);
    return () => clearInterval(id);
  }, []);
  return <p className="daily-countdown">New board in {label}</p>;
}

function UniBoard(props: BoardProps<G> & ExtraProps) {
  if (props.G.stage === 'lobby') return <RoomLobby {...props} />;
  return <GameScreen {...props} />;
}

function SoloGame({ save, onExit, demo, onRematch }: { save: SoloSave; onExit: () => void; demo?: boolean; onRematch?: () => void }) {
  const { seats } = save;
  const { ClientC, stop } = useMemo(() => {
    const mp = demo ? Local() : Local({ persist: true, storageKey: `uni-solo-${save.key}` });
    setRun(demo ? { kind: 'free', solo: true, demo: true } : { kind: 'free', ...save.run, solo: true, rematch: onRematch });
    const game = withSetup({ seats, options: save.options }, save.run?.seed);
    const ClientC = Client({ game, board: UniBoard as any, multiplayer: mp, numPlayers: seats.length, debug: false, loading: Loading }) as any;
    const bots = seats.map((s, i) => ({ s, i })).filter((x) => x.s.isBot).map((x) => ({ playerID: String(x.i) }));
    const stop = startBots({ game, multiplayer: mp, numPlayers: seats.length, seats: bots, speed: demo ? () => DEMO_SPEED : getSpeed });
    return { ClientC, stop };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const mode = runMode(getRun());
    const rivals = seats
      .filter((s) => s.isBot && s.persona)
      .map((s) => PERSONA_BY_ID[s.persona!]?.name)
      .filter(Boolean)
      .join(', ');
    track('game_started', { mode, rivals });
    if (mode === 'daily' && save.run?.day) track('daily_played', { day: save.run.day });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stop(), [stop]);
  return demo ? <ClientC onExit={onExit} /> : <ClientC playerID="0" onExit={onExit} solo onGameOver={() => clearSolo(save.key)} />;
}

function Loading() {
  return <div className="loading">Setting up the market…</div>;
}

// ---------------- Online ----------------

interface RoomCreds {
  playerID: string;
  credentials: string;
  name: string;
}

function OnlineRoom({ matchID, onExit }: { matchID: string; onExit: () => void }) {
  const [creds, setCreds] = useState<RoomCreds | null>(store<RoomCreds>(`uni-room-${matchID}`));
  const [match, setMatch] = useState<any>(null);
  const [name, setName] = useState<string>(store<string>('uni-name') || '');
  const [err, setErr] = useState('');
  const [gone, setGone] = useState(false);
  const [watch, setWatch] = useState(false);
  const lobby = useMemo(() => new LobbyClient({ server: SERVER }), []);

  useEffect(() => {
    if (creds || gone) return;
    let live = true;
    const load = () =>
      lobby
        .getMatch(GAME_NAME, matchID)
        .then((m) => {
          if (!live) return;
          setMatch(m);
          setErr('');
        })
        .catch((e: any) => {
          if (!live) return;
          if (/404/.test(String(e?.message))) setGone(true);
          else setErr('Waking the room server, about a minute. This page keeps trying.');
        });
    load();
    const iv = setInterval(load, 3000);
    return () => {
      live = false;
      clearInterval(iv);
    };
  }, [creds, matchID, lobby, gone]);

  const join = async () => {
    const free = match?.players?.find((p: any) => !p.name);
    if (!free) return setErr('This room is full.');
    try {
      const nm = name.trim() || `Founder ${Number(free.id) + 1}`;
      store('uni-name', name.trim());
      const j = await lobby.joinMatch(GAME_NAME, matchID, { playerID: String(free.id), playerName: nm });
      const c = { playerID: String(free.id), credentials: j.playerCredentials, name: nm };
      store(`uni-room-${matchID}`, c);
      setCreds(c);
    } catch {
      setErr("Couldn't join. The seat may have just been taken, try again.");
    }
  };

  // Following the host into a rematch: take a seat without another click
  const auto = useRef(false);
  useEffect(() => {
    if (creds || !match || auto.current || store<string>('uni-autojoin') !== matchID) return;
    auto.current = true;
    localStorage.removeItem('uni-autojoin');
    join();
  }, [match, creds]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!creds && watch) return <OnlineGame matchID={matchID} creds={null} onExit={onExit} />;
  const full = !!match && match.players.every((p: any) => p.name);
  if (!creds && gone) {
    return (
      <div className="home">
        <div className="hero-board" aria-hidden>
          <HeroBoard />
        </div>
        <main className="home-panel narrow">
          <h1 className="title small">This room has closed</h1>
          <p className="tagline">The link is old, or the game server restarted (rooms don't survive a restart yet). Start a new room and send your friends the new link.</p>
          <button className="btn primary big wide" onClick={onExit}>
            New game
          </button>
        </main>
      </div>
    );
  }
  if (!creds) {
    return (
      <div className="home">
        <div className="hero-board" aria-hidden>
          <HeroBoard />
        </div>
        <main className="home-panel narrow">
          <h1 className="title small">You're invited to Unicornist</h1>
          <p className="tagline">Build startups, dodge Hacks, race your friends to a $1B IPO.</p>
          {match && (
            <ul className="seat-list">
              {match.players.map((p: any) => (
                <li key={p.id}>{p.name ? `🟢 ${p.name}` : '⚪ Open seat'}</li>
              ))}
            </ul>
          )}
          {full ? (
            <>
              <p className="muted">Every seat is taken{match.players.some((p: any) => p.data?.bot) ? ' and the game has started' : ''}. You can still watch.</p>
              <button className="btn primary big wide" onClick={() => setWatch(true)}>
                Watch the game
              </button>
            </>
          ) : (
            <>
              <label className="field">
                <span>Your founder name</span>
                <input value={name} maxLength={18} placeholder="e.g. Ada" onChange={(e) => setName(e.target.value)} />
              </label>
              <button className="btn primary big wide" onClick={join} disabled={!match}>
                Join the room
              </button>
            </>
          )}
          {err && <p className="err">{err}</p>}
          <button className="link" onClick={onExit}>
            Back
          </button>
        </main>
      </div>
    );
  }
  return <OnlineGame matchID={matchID} creds={creds} onExit={onExit} />;
}

// One bot runner per room, owned by the host's tab: started from the lobby or after a refresh, stopped on leaving.
const roomBots: Record<string, () => void> = {};
function startRoomBots(matchID: string, seats: { playerID: string; credentials: string }[], numPlayers: number) {
  stopRoomBots(matchID);
  roomBots[matchID] = startBots({ game: Unicornist, multiplayer: SocketIO({ server: SERVER }), matchID, numPlayers, seats });
}
function stopRoomBots(matchID: string) {
  roomBots[matchID]?.();
  delete roomBots[matchID];
}

function OnlineGame({ matchID, creds, onExit }: { matchID: string; creds: RoomCreds | null; onExit: () => void }) {
  useEffect(() => {
    setRun({ kind: 'free' });
  }, []);
  const ClientC = useMemo(
    () =>
      Client({
        game: Unicornist,
        board: UniBoard as any,
        multiplayer: SocketIO({ server: SERVER }),
        debug: false,
        loading: Loading,
      }) as any,
    [],
  );
  // Host runs bots for bot seats (restored after a refresh), and stops them on leaving the room
  useEffect(() => {
    if (creds?.playerID === '0') {
      const bots = store<{ playerID: string; credentials: string }[]>(`uni-bots-${matchID}`);
      if (bots?.length) startRoomBots(matchID, bots, store<number>(`uni-size-${matchID}`) || 4);
    }
    return () => stopRoomBots(matchID);
  }, [matchID, creds?.playerID]);
  const invite = `${location.origin}${location.pathname}#/room/${matchID}`;
  const rematch = useMemo(
    () =>
      creds
        ? {
            host: creds.playerID === '0',
            find: async () => (await (await fetch(`${SERVER}/rematch/${matchID}`)).json()).matchID as string | null,
            start: async () => {
              const lobby = new LobbyClient({ server: SERVER });
              const old = await lobby.getMatch(GAME_NAME, matchID);
              const st = store<{ options?: any }>(`uni-opts-${matchID}`);
              const { matchID: id } = await lobby.createMatch(GAME_NAME, { numPlayers: old.players.length, unlisted: true, setupData: { options: st?.options || { turnSeconds: ROOM_TURN_SECONDS } } });
              const j = await lobby.joinMatch(GAME_NAME, id, { playerID: '0', playerName: creds.name });
              store(`uni-room-${id}`, { playerID: '0', credentials: j.playerCredentials, name: creds.name });
              store(`uni-opts-${id}`, st || { options: { turnSeconds: ROOM_TURN_SECONDS } });
              await fetch(`${SERVER}/rematch/${matchID}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ playerID: creds.playerID, credentials: creds.credentials, matchID: id }) });
              location.hash = `#/room/${id}`;
            },
            join: (id: string) => {
              store('uni-autojoin', id);
              location.hash = `#/room/${id}`;
            },
          }
        : undefined,
    [creds, matchID],
  );
  return <ClientC rematch={rematch} matchID={matchID} playerID={creds?.playerID} credentials={creds?.credentials} onExit={onExit} online inviteUrl={invite} />;
}

function RoomLobby(props: BoardProps<G> & ExtraProps) {
  const { matchData, playerID, moves, matchID, onExit, inviteUrl } = props;
  const [copied, setCopied] = useState(false);
  const [starting, setStarting] = useState(false);
  const [picked, setPicked] = useState<string[]>(['jobs', 'zuckerberg', 'musk']);
  const host = playerID === '0';
  const seats = matchData || [];
  // After a server restart the room comes back empty: our own seat has no name any more
  const mine = seats.find((s: any) => String(s.id) === playerID);
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (!playerID || mine?.name) return setLost(false);
    const t = setTimeout(() => setLost(true), 5000);
    return () => clearTimeout(t);
  }, [playerID, mine?.name]);
  const leave = async () => {
    // Free the seat (before the game starts), so the host doesn't start with a ghost player
    try {
      if (playerID && props.credentials && matchID) await new LobbyClient({ server: SERVER }).leaveMatch(GAME_NAME, matchID, { playerID, credentials: props.credentials });
    } catch {
      /* already gone */
    }
    try {
      localStorage.removeItem(`uni-room-${matchID}`);
    } catch {
      /* private mode */
    }
    onExit();
  };
  const o = props.G.options;
  const settings = [`${money(o.target)} to IPO`, o.turnSeconds ? `${o.turnSeconds}s quarter clock` : 'no clock', o.friendlyHack ? '"Too small to hack" on' : 'classic Hack', o.balancedDice ? 'balanced dice' : null].filter(Boolean).join(' · ');
  if (lost) {
    return (
      <div className="home">
        <main className="home-panel narrow">
          <h1 className="title small">This room has closed</h1>
          <p className="tagline">The game server restarted, and rooms don't survive a restart yet. Start a new room and send your friends the new link.</p>
          <button className="btn primary big wide" onClick={leave}>
            New game
          </button>
        </main>
      </div>
    );
  }

  const start = async () => {
    setStarting(true);
    const lobby = new LobbyClient({ server: SERVER });
    const config: SeatConfig[] = [];
    const botCreds: { playerID: string; credentials: string }[] = [];
    let k = 0;
    for (const s of seats) {
      if (s.name) config.push({ name: s.name, isBot: false, persona: null });
      else {
        const id = picked[k++ % picked.length] || PERSONAS[k % PERSONAS.length].id;
        const pname = PERSONA_BY_ID[id].name;
        try {
          const j = await lobby.joinMatch(GAME_NAME, matchID, { playerID: String(s.id), playerName: pname, data: { bot: true } });
          botCreds.push({ playerID: String(s.id), credentials: j.playerCredentials });
        } catch {
          /* seat got taken by a human just now */
        }
        config.push({ name: pname, isBot: true, persona: id });
      }
    }
    moves.startGame(config, Date.now());
    track('game_started', {
      mode: 'room',
      rivals: config
        .filter((s) => s.isBot)
        .map((s) => s.name)
        .join(', '),
    });
    if (!botCreds.length || !matchID) return;
    // Bots play from the server, so they keep going if this tab closes. Older servers: run them here instead.
    let onServer = false;
    try {
      const r = await fetch(`${SERVER}/bots/${matchID}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ seats: botCreds }) });
      onServer = r.ok;
    } catch {
      /* fall back below */
    }
    if (!onServer) {
      store(`uni-bots-${matchID}`, botCreds);
      store(`uni-size-${matchID}`, seats.length);
      startRoomBots(matchID, botCreds, seats.length);
    }
  };

  return (
    <div className="home">
      <div className="hero-board" aria-hidden>
        <Board3D G={props.G} pick={null} fx={[]} autoRotate />
      </div>
      <main className="home-panel narrow">
        <h1 className="title small">Room lobby</h1>
        <p className="muted">Send this link to friends. They join with one click, no sign-up. Rooms can disappear after a server restart.</p>
        <div className="invite">
          <input readOnly value={inviteUrl} onFocus={(e) => e.currentTarget.select()} />
          <button
            className="btn primary"
            onClick={() => {
              navigator.clipboard?.writeText(inviteUrl || '');
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
        <p className="muted room-settings">{settings}</p>
        <ul className="seat-list">
          {seats.map((s: any) => (
            <li key={s.id} style={{ ['--pc' as any]: PLAYER_COLORS[s.id % 4].hex }}>
              <i className="dot" /> {s.name ? `${s.name}${String(s.id) === playerID ? ' (you)' : ''}` : 'Open seat, a bot plays if empty'}
              {s.name && <span className="muted">{s.isConnected ? ' online' : ' away'}</span>}
            </li>
          ))}
        </ul>
        {host ? (
          <>
            <FounderPicker
              compact
              picked={picked}
              onToggle={(id) => setPicked((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]))}
              onRandom={() => setPicked(randomLineup(Math.max(1, seats.filter((x: any) => !x.name).length)))}
              hint="Bots for empty seats:"
            />
            <button className="btn primary big wide" onClick={start} disabled={starting}>
              {starting ? 'Starting…' : 'Start the game'}
            </button>
          </>
        ) : (
          <p className="waiting">Waiting for the host to start…</p>
        )}
        <button className="link" onClick={leave}>
          Leave room
        </button>
      </main>
    </div>
  );
}
