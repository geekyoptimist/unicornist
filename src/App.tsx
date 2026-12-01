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
import { getSpeed } from './ui/prefs';
import { RulesModal } from './ui/Rules';
import { PLAYER_COLORS, money } from './ui/theme';
import { sfx } from './ui/sound';

const SERVER = (import.meta as any).env?.VITE_SERVER_URL || (location.protocol.startsWith('http') ? location.origin : '');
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
    if (solo) clearSolo(solo.key);
    setSolo(null);
    if (location.hash) location.hash = '';
    setRoute({ name: 'home' });
  };

  if (solo) return <SoloGame key={solo.key} save={solo} onExit={goHome} />;
  if (DEMO) return <SoloGame save={{ seats: PERSONAS.slice(0, 4).map((p) => ({ name: p.name, isBot: true, persona: p.id })), options: {}, key: 0 }} onExit={() => (location.href = location.pathname)} demo />;
  if (route.name === 'room') return <OnlineRoom matchID={route.matchID} onExit={goHome} />;
  return (
    <Home
      onSolo={(seats, options) => {
        const save = { seats, options, key: Date.now() };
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

function Home({ onSolo, onRoom, onResume }: { onSolo: (s: SeatConfig[], o: Partial<GameOptions>) => void; onRoom: (id: string) => void; onResume: (s: SoloSave) => void }) {
  const [options, setOptions] = useState<Partial<GameOptions>>(store<Partial<GameOptions>>('uni-options') || {});
  const saved = useMemo(() => store<SoloSave>('uni-solo'), []);
  const changeOptions = (o: Partial<GameOptions>) => {
    setOptions(o);
    store('uni-options', o);
  };
  const [wake, setWake] = useState('');
  const [name, setName] = useState<string>(store<string>('uni-name') || '');
  const [picked, setPicked] = useState<string[]>(['jobs', 'zuckerberg', 'bezos']);
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [friendsSize, setFriendsSize] = useState(4);

  const toggle = (id: string) => {
    sfx.click();
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 3 ? [...p.slice(1), id] : [...p, id]));
  };
  const myName = name.trim() || 'You';

  const startSolo = () => {
    store('uni-name', name.trim());
    const bots = picked.length >= 2 ? picked : ['jobs', 'zuckerberg'];
    const seats: SeatConfig[] = [{ name: myName, isBot: false, persona: null }, ...bots.map((id) => ({ name: PERSONA_BY_ID[id].name, isBot: true, persona: id }))];
    if (saved) clearSolo(saved.key);
    onSolo(seats, options);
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
          setWake(`Waking up the game server… ${Math.round((Date.now() - t0) / 1000)}s (free hosting naps when idle)`);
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
      <main className="home-panel">
        <h1 className="title">
          Unicornist<span className="title-horn">🦄</span>
        </h1>
        <p className="tagline">Build startups. Dodge Hacks. Race to a $1B IPO.</p>
        <label className="field">
          <span>Your founder name</span>
          <input value={name} maxLength={18} placeholder="e.g. Ada" onChange={(e) => setName(e.target.value)} />
        </label>

        {saved && (
          <button className="btn primary big wide resume" onClick={() => onResume(saved)}>
            Resume your game vs {saved.seats.filter((x) => x.isBot).length} bots
          </button>
        )}
        <section className="mode">
          <h2>Play vs founder bots</h2>
          <FounderPicker
            picked={picked}
            onToggle={toggle}
            onRandom={() => {
              sfx.click();
              setPicked(randomLineup(3));
            }}
            hint="Pick 2 or 3 rivals."
          />
          <OptionsPicker value={options} onChange={changeOptions} />
          <button className="btn primary big wide" onClick={startSolo} disabled={picked.length < 2}>
            {picked.length < 2 ? 'Pick at least 2 rivals' : `Play vs ${picked.length} bots`}
          </button>
        </section>

        {ONLINE_ENABLED && (
          <section className="mode">
            <h2>Play with friends</h2>
            <p className="muted">Get a link to share. Empty seats are filled with bots when you start.</p>
            <div className="seg">
              {[3, 4].map((n) => (
                <button key={n} className={`seg-b ${friendsSize === n ? 'on' : ''}`} onClick={() => setFriendsSize(n)}>
                  {n} players
                </button>
              ))}
            </div>
            <button className="btn big wide" onClick={createRoom} disabled={busy}>
              {busy ? wake || 'Creating room…' : 'Create a room'}
            </button>
            {err && <p className="err">{err}</p>}
          </section>
        )}
        <button className="link" onClick={() => setRules(true)}>
          How to play
        </button>
      </main>
      {rules && <RulesModal onClose={() => setRules(false)} />}
    </div>
  );
}

/** Founder bot cards: monogram, name, company, archetype and a play-style hint. */
function FounderPicker({ picked, onToggle, onRandom, hint, compact }: { picked: string[]; onToggle: (id: string) => void; onRandom: () => void; hint: string; compact?: boolean }) {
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
            </button>
          );
        })}
      </div>
      <p className="disclaimer">{PARODY_DISCLAIMER}</p>
    </div>
  );
}

// ---------------- Solo ----------------

function UniBoard(props: BoardProps<G> & ExtraProps) {
  if (props.G.stage === 'lobby') return <RoomLobby {...props} />;
  return <GameScreen {...props} />;
}

function SoloGame({ save, onExit, demo }: { save: SoloSave; onExit: () => void; demo?: boolean }) {
  const { seats } = save;
  const { ClientC, stop } = useMemo(() => {
    const mp = demo ? Local() : Local({ persist: true, storageKey: `uni-solo-${save.key}` });
    const game = withSetup({ seats, options: save.options });
    const ClientC = Client({ game, board: UniBoard as any, multiplayer: mp, numPlayers: seats.length, debug: false, loading: Loading }) as any;
    const bots = seats.map((s, i) => ({ s, i })).filter((x) => x.s.isBot).map((x) => ({ playerID: String(x.i) }));
    const stop = startBots({ game, multiplayer: mp, numPlayers: seats.length, seats: bots, speed: demo ? () => DEMO_SPEED : getSpeed });
    return { ClientC, stop };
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
          else setErr('Waking up the game server (free hosting naps when idle). This page retries on its own…');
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
        <p className="muted">Send this link to friends. They join with one click, no sign-up.</p>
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
