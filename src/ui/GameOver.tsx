import { useEffect, useMemo, useRef, useState } from 'react';
import type { G } from '../game/types';
import { valuation } from '../game/rules';
import { PLAYER_COLORS, money, INK, SECTOR_COLOR } from './theme';
import { PARODY_DISCLAIMER, PERSONA_BY_ID } from '../bots/founders';
import { Insight, pickInsights } from './insights';
import { FounderBadge } from './FounderBadge';
import { Challenge, challengeUrl, dailyShareText, getRun, getStartup, recordDaily, recordRivals, runMode, scoreOf, SITE, trophyCount, versus } from './run';
import { PERSONAS } from '../bots/founders';
import { track } from './analytics';

/** Extra labels for the share card: which run it was, and the player's startup name. */
export interface CardExtra {
  tag?: string; // e.g. "Daily Board #14"
  startup?: string;
}

// Results already recorded this session (guards against double renders)
const recorded = new Set<string>();

/** "A", "A and B", "A, B and C" */
export function listNames(names: string[]) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const FONT = '"Bricolage Grotesque", system-ui, sans-serif';
const INSIGHT_COLORS = [SECTOR_COLOR.cash, SECTOR_COLOR.code, SECTOR_COLOR.users];

/** Splits text into at most `maxLines` lines that fit `width`, adding an ellipsis if it had to cut. */
function wrap(g: CanvasRenderingContext2D, text: string, width: number, maxLines: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (g.measureText(t).width <= width || !cur) cur = t;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && g.measureText(`${last}…`).width > width) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last}…`;
    return kept;
  }
  return lines;
}

/** Font size that makes `text` fit `width`, between min and max. */
function fit(g: CanvasRenderingContext2D, text: string, weight: number, max: number, min: number, width: number) {
  let s = max;
  for (; s > min; s -= 2) {
    g.font = `${weight} ${s}px ${FONT}`;
    if (g.measureText(text).width <= width) break;
  }
  g.font = `${weight} ${s}px ${FONT}`;
  return s;
}

/** A player's badge on the canvas: founder monogram for bots, first letter for humans. */
function drawBadge(g: CanvasRenderingContext2D, G: G, pid: string, cx: number, cy: number, r: number) {
  const p = G.players[pid];
  const persona = p.persona ? PERSONA_BY_ID[p.persona] : null;
  const seat = PLAYER_COLORS[p.color];
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = persona ? persona.badge : seat.hex;
  g.fill();
  g.lineWidth = Math.max(3, r / 12);
  g.strokeStyle = INK;
  g.stroke();
  // Seat-colour ring so the badge still says who sat where
  if (persona) {
    g.beginPath();
    g.arc(cx, cy, r - g.lineWidth * 1.6, 0, Math.PI * 2);
    g.strokeStyle = seat.hex;
    g.lineWidth = Math.max(3, r / 10);
    g.stroke();
  }
  const label = persona ? persona.initials : (p.name.trim()[0] || '?').toUpperCase();
  g.fillStyle = persona ? persona.badgeText : seat.text;
  g.font = `800 ${Math.round(r * (label.length > 1 ? 0.8 : 1))}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, cx, cy + r * 0.04);
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
}

function sticker(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, shadow = 6, line = 4) {
  g.fillStyle = INK;
  g.beginPath();
  g.roundRect(x + shadow, y + shadow, w, h, r);
  g.fill();
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
  g.lineWidth = line;
  g.strokeStyle = INK;
  g.stroke();
}

export function drawCard(canvas: HTMLCanvasElement, G: G, me: string, minutes: number, insights: Insight[], extra: CardExtra = {}) {
  const W = 1200;
  const H = 630;
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  const winnerId = G.winner!;
  const winner = G.players[winnerId];
  const iWon = winnerId === me;
  const meIsPlayer = !!G.players[me];

  // Sky
  const grad = g.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#E4DAFF');
  grad.addColorStop(1, '#FFE3D3');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  // A faint hex field in the classic tile colours
  const cols = [SECTOR_COLOR.code, SECTOR_COLOR.talent, SECTOR_COLOR.users, SECTOR_COLOR.cash, SECTOR_COLOR.ip];
  g.globalAlpha = 0.12;
  for (let row = 0; row < 8; row++)
    for (let col = 0; col < 14; col++) {
      const x = col * 96 + (row % 2) * 48 - 20;
      const y = row * 84 - 10;
      g.fillStyle = cols[(row * 3 + col * 2) % 5];
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k - Math.PI / 6;
        g.lineTo(x + Math.cos(a) * 46, y + Math.sin(a) * 46);
      }
      g.closePath();
      g.fill();
    }
  g.globalAlpha = 1;

  // Wordmark
  g.fillStyle = INK;
  g.font = `800 36px ${FONT}`;
  g.fillText('Unicornist', 64, 78);
  const wmW = g.measureText('Unicornist').width;
  g.fillStyle = '#F2B830';
  g.beginPath();
  g.moveTo(64 + wmW + 12, 74);
  g.lineTo(64 + wmW + 30, 74);
  g.lineTo(64 + wmW + 34, 44);
  g.closePath();
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.stroke();

  // Meta pill
  const meta = `${extra.tag ? `${extra.tag} · ` : ''}${money(G.options.target)} IPO · ${minutes} min · ${G.turn} quarters`;
  g.font = `600 22px ${FONT}`;
  const mw = g.measureText(meta).width + 36;
  sticker(g, W - 64 - mw, 46, mw, 44, 22, '#FFFFFF', 3, 3);
  g.fillStyle = INK;
  g.fillText(meta, W - 64 - mw + 18, 76);

  // Winner block
  const L = 64;
  const colW = 560;
  drawBadge(g, G, winnerId, L + 54, 176, 54);
  g.fillStyle = INK;
  g.font = `800 22px ${FONT}`;
  const showStartup = iWon && !!extra.startup;
  const kicker = showStartup ? `${winner.name.toUpperCase()}’S STARTUP IPO’D FIRST` : iWon ? 'IPO’D FIRST' : meIsPlayer ? 'BEAT ME TO IPO' : 'IPO’D FIRST';
  fit(g, kicker, 800, 22, 14, colW - 128);
  g.fillText(kicker, L + 128, 158);
  const headline = showStartup ? extra.startup! : winner.name;
  fit(g, headline, 800, 52, 30, colW - 128);
  g.fillText(headline, L + 128, 210);

  g.font = `800 132px ${FONT}`;
  const big = money(valuation(G, winnerId));
  g.fillStyle = INK;
  g.fillText(big, L + 2, 374);
  g.fillStyle = '#E8363F';
  g.fillText(big, L - 4, 368);
  const bigW = g.measureText(big).width;
  g.fillStyle = INK;
  g.font = `800 30px ${FONT}`;
  g.fillText('valuation', L + bigW + 14, 366);

  g.font = `600 30px ${FONT}`;
  const rivals = G.order.filter((p) => p !== winnerId).map((p) => (p === me ? 'me' : G.players[p].name));
  const sub = iWon || !meIsPlayer ? `in ${minutes} min, beating ${listNames(rivals)}` : `${extra.startup || 'I'} got to ${money(valuation(G, me))} in ${minutes} min. Rematch?`;
  wrap(g, sub, colW, 2).forEach((ln, i) => g.fillText(ln, L, 420 + i * 38));

  // Standings
  const order = G.order.slice().sort((a, b) => valuation(G, b) - valuation(G, a));
  const chipW = order.length > 3 ? 136 : 172;
  order.forEach((pid, i) => {
    const p = G.players[pid];
    const x = L + i * (chipW + 12);
    const y = 494;
    sticker(g, x, y, chipW, 66, 16, pid === winnerId ? '#FFF27A' : '#FFFFFF', 4, 3);
    drawBadge(g, G, pid, x + 26, y + 33, 17);
    g.fillStyle = INK;
    fit(g, money(valuation(G, pid)), 800, 24, 16, chipW - 60);
    g.fillText(money(valuation(G, pid)), x + 50, y + 32);
    g.font = `600 16px ${FONT}`;
    const nm = pid === me ? 'Me' : p.name.split(' ')[0];
    g.fillText(wrap(g, nm, chipW - 58, 1)[0], x + 50, y + 54);
  });

  // Insights
  const R = 660;
  const rw = W - 64 - R;
  g.fillStyle = INK;
  g.font = `800 24px ${FONT}`;
  g.fillText(iWon || !meIsPlayer ? 'FUN INSIGHTS' : 'HOW IT WENT', R, 140);
  const ih = 118;
  insights.slice(0, 3).forEach((ins, i) => {
    const y = 160 + i * (ih + 18);
    sticker(g, R, y, rw, ih, 20, '#FFFFFF');
    // Number badge
    g.beginPath();
    g.arc(R + 50, y + ih / 2, 30, 0, Math.PI * 2);
    g.fillStyle = INSIGHT_COLORS[i % 3];
    g.fill();
    g.lineWidth = 3.5;
    g.strokeStyle = INK;
    g.stroke();
    g.fillStyle = INK;
    g.font = `800 30px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(ins.icon.length <= 2 ? ins.icon : String(i + 1), R + 50, y + ih / 2 + 1);
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.font = `800 29px ${FONT}`;
    const lines = wrap(g, ins.title, rw - 120, 2);
    const top = y + ih / 2 - ((lines.length - 1) * 36) / 2 + 10;
    lines.forEach((ln, k) => g.fillText(ln, R + 98, top + k * 36));
  });

  // Footer
  g.fillStyle = INK;
  g.font = `600 20px ${FONT}`;
  const url = SITE().replace(/^https?:\/\//, '').replace(/\/$/, '');
  const uw = g.measureText(url).width;
  g.fillText(url, W - 64 - uw, 588);
  if (G.order.some((p) => G.players[p].isBot && G.players[p].persona)) {
    g.globalAlpha = 0.7;
    g.font = `600 14px ${FONT}`;
    g.fillText(PARODY_DISCLAIMER, 64, 612);
    g.globalAlpha = 1;
  }
}

/** The founder bot on the other side of the result. Human names stay out of the payload. */
function finishRival(G: G, me: string, playerWon: boolean) {
  const botName = (pid: string) => {
    const id = G.players[pid]?.persona;
    return id && PERSONA_BY_ID[id] ? PERSONA_BY_ID[id].name : '';
  };
  if (!playerWon && G.winner) return botName(G.winner) || 'a friend';
  const bots = G.order.filter((p) => p !== me && G.players[p]?.persona);
  bots.sort((a, b) => valuation(G, b) - valuation(G, a));
  return (bots[0] && botName(bots[0])) || 'a friend';
}

export function GameOver({ G, me, minutes, onExit, spectator }: { G: G; me: string; minutes: number; onExit: () => void; spectator?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const [peek, setPeek] = useState(false); // results hidden to look at the final board
  const [copied, setCopied] = useState<'' | 'ok' | 'fail'>('');
  const pov = spectator ? G.winner! : me;
  const iWon = G.winner === pov;
  const winner = G.players[G.winner!];
  const cardInsights = useMemo(() => pickInsights(G, pov, spectator ? 'them' : 'me'), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Viral loops for solo games: record the result, build the challenge link and the daily share text
  const viral = useMemo(() => {
    const run = getRun();
    if (!run.solo || spectator || !G.players[me]) return null;
    const startup = getStartup();
    const score = scoreOf(G, me);
    const beat = G.order.filter((p) => p !== me && G.players[p].persona && (score.won || (G.winner !== p && valuation(G, me) > valuation(G, p)))).map((p) => G.players[p].name);
    const key = `${run.seed}:${G.turn}:${G.winner}`;
    let fresh: string[] = [];
    let streak = 0;
    if (!recorded.has(key)) {
      recorded.add(key);
      fresh = recordRivals(G, me);
    }
    if (run.kind === 'daily' && run.day) streak = recordDaily(run.day, score, beat).streak;
    const bots = Object.keys(G.players)
      .filter((p) => p !== me)
      .sort((a, b) => Number(a) - Number(b))
      .map((p) => G.players[p].persona!)
      .filter(Boolean);
    const link = run.seed ? challengeUrl({ seed: run.seed, bots, options: G.options, by: G.players[me].name, startup: startup || undefined, score, day: run.day } as Challenge) : null;
    const counted = run.kind === 'daily' && run.day ? recordDaily(run.day, score, beat).results[run.day] : null;
    const dailyText = counted && run.day ? dailyShareText(run.day, counted, counted.beat, streak, startup || undefined) : null;
    const vs = run.kind === 'challenge' && run.challenge ? { ...versus(score, run.challenge.score, run.challenge.by), by: run.challenge.by } : null;
    const tag = run.kind === 'daily' && run.day ? `Daily Board #${run.day}` : run.kind === 'challenge' ? `Challenge vs ${run.challenge?.by || 'a friend'}` : undefined;
    return { run, startup, score, link, dailyText, vs, fresh, trophies: trophyCount(), tag };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [linkCopied, setLinkCopied] = useState<'' | 'link' | 'daily'>('');
  const copyText = async (t: string, which: 'link' | 'daily') => {
    try {
      await navigator.clipboard.writeText(t);
      setLinkCopied(which);
      if (which === 'daily') track('share_text_copied', { mode: runMode(getRun()) });
      setTimeout(() => setLinkCopied(''), 1800);
    } catch {
      /* clipboard blocked: the text stays visible to copy by hand */
    }
  };
  const modalInsights = useMemo(() => pickInsights(G, pov, spectator ? 'them' : 'you'), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setTimeout(() => setShow(true), 1400); // let the IPO moment breathe
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!show || spectator) return;
    const mode = runMode(getRun());
    const playerWon = G.winner === me;
    const result = playerWon ? 'win' : 'loss';
    track('game_finished', { result, rival: finishRival(G, me, playerWon), mode });
    track('share_card_opened', { mode, result });
  }, [show]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!show || !ref.current) return;
    let live = true;
    const draw = () => {
      if (!live || !ref.current) return;
      drawCard(ref.current, G, pov, minutes, cardInsights, { tag: viral?.tag, startup: viral?.startup || undefined });
      try {
        setImg(ref.current.toDataURL('image/png'));
      } catch {
        setImg(null);
      }
    };
    // Make sure the brand font is in before painting the card (falls back after a moment)
    const fonts = (document as any).fonts;
    if (fonts?.load) Promise.race([Promise.all([fonts.load(`800 40px ${FONT}`), fonts.load(`600 20px ${FONT}`)]), new Promise((r) => setTimeout(r, 1200))]).then(draw, draw);
    else draw();
    return () => {
      live = false;
    };
  }, [show]); // eslint-disable-line react-hooks/exhaustive-deps

  const rivalNames = G.order.filter((p) => p !== pov).map((p) => G.players[p].name);
  const text = useMemo(() => {
    const top = cardInsights[0]?.title;
    const stat = top ? ` Highlight: ${top}.` : '';
    if (viral?.dailyText) return `${viral.dailyText}\n\nSame board for everyone today. Beat me:`;
    const who = viral?.startup ? `${viral.startup} IPO'd` : "I IPO'd";
    const dare = viral?.link ? ' Same board, same rivals. Beat my run:' : ' Think you can build a unicorn faster?';
    if (viral?.vs) return viral.vs.iWin ? `I just beat ${viral.vs.by}'s Unicornist run. ${viral.vs.postLine}.${dare}` : `${viral.vs.by}'s Unicornist run still stands. ${viral.vs.postLine}.${dare}`;
    if (iWon) return `${who} at ${money(valuation(G, pov))} in ${minutes} min on Unicornist${rivalNames.length ? `, beating ${listNames(rivalNames)}` : ''}.${stat}${dare}`;
    return `${winner.name} beat me to IPO on Unicornist. I got to ${money(valuation(G, pov))}.${stat}${viral?.link ? ' Can you do better? Same board:' : ' Rematch?'}`;
  }, [iWon]); // eslint-disable-line react-hooks/exhaustive-deps
  const shareUrl = viral?.link || SITE();
  const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl)}`;
  const linkedIn = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`;
  const winnerPersona = winner.persona ? PERSONA_BY_ID[winner.persona] : null;
  const canCopy = typeof window !== 'undefined' && 'ClipboardItem' in window && !!navigator.clipboard?.write;

  const copyImage = async () => {
    if (!ref.current) return;
    try {
      const blob = new Promise<Blob>((res, rej) => ref.current!.toBlob((b) => (b ? res(b) : rej(new Error('no blob'))), 'image/png'));
      await navigator.clipboard.write([new (window as any).ClipboardItem({ 'image/png': blob })]);
      setCopied('ok');
    } catch {
      setCopied('fail');
    }
    setTimeout(() => setCopied(''), 1800);
  };

  return (
    <>
      <div className="confetti" aria-hidden>
        {Array.from({ length: 40 }).map((_, i) => (
          <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 10) * 0.12}s`, background: ['#C8553D', '#2E7D32', '#9CCC4A', '#F2B830', '#8A9BA8'][i % 5] }} />
        ))}
      </div>
      {show && peek && (
        <button className="btn primary go-show" onClick={() => setPeek(false)}>
          Show results
        </button>
      )}
      {show && !peek && (
        <div className="modal-bg go-bg">
          <div className="modal wide gameover" role="dialog" aria-label="Game over">
            <h2 className="go-title">{iWon && !spectator ? (viral?.startup ? `${viral.startup} IPOs! 🦄` : 'You IPO! 🦄') : `${winner.name} IPOs`}</h2>
            <p className="go-sub">
              {iWon && !spectator ? `${money(valuation(G, pov))} valuation in ${minutes} minute${minutes === 1 ? '' : 's'}.` : winnerPersona ? `"${winnerPersona.lines.win[0]}"` : `They reached ${money(valuation(G, G.winner!))} first.`}
            </p>
            {modalInsights.length > 0 && (
              <section className="go-insights" aria-label="Fun insights">
                <h3>{iWon || spectator ? 'Fun insights' : 'How your game went'}</h3>
                <ol>
                  {modalInsights.map((ins, i) => (
                    <li key={ins.id} style={{ ['--ic' as any]: INSIGHT_COLORS[i % 3] }}>
                      <span className="go-ic" aria-hidden>
                        {ins.icon}
                      </span>
                      <span>{ins.title}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {viral?.vs && (
              <p className={`go-vs ${viral.vs.iWin ? 'win' : ''}`}>
                <b>{viral.vs.iWin ? `You beat ${viral.vs.by}’s run! 🏆` : viral.vs.tie ? `Dead heat with ${viral.vs.by}.` : `${viral.vs.by}’s run still stands.`}</b> {viral.vs.line}
              </p>
            )}
            {viral && viral.fresh.length > 0 && (
              <p className="go-trophy">
                🏆 New {viral.fresh.length > 1 ? 'trophies' : 'trophy'}: first win over {listNames(viral.fresh.map((id) => PERSONAS.find((x) => x.id === id)?.name || id))}. {viral.trophies}/8 founders beaten
                {viral.trophies === 8 ? '. You beat them all!' : '.'}
              </p>
            )}
            {viral?.dailyText && (
              <div className="go-daily">
                <pre>{viral.dailyText}</pre>
                <button className="btn small" onClick={() => copyText(`${viral.dailyText}\n${viral.link || SITE()}`, 'daily')}>
                  {linkCopied === 'daily' ? 'Copied' : 'Copy result'}
                </button>
              </div>
            )}
            <canvas ref={ref} className="share-canvas" aria-label="Share card" />
            <table className="go-stats">
              <thead>
                <tr>
                  <th>Founder</th>
                  <th>Valuation</th>
                  <th>Built</th>
                  <th>B2B deals</th>
                  <th>Got hacked</th>
                </tr>
              </thead>
              <tbody>
                {G.order
                  .slice()
                  .sort((a, b) => valuation(G, b) - valuation(G, a))
                  .map((pid) => (
                    <tr key={pid} className={pid === G.winner ? 'win' : ''}>
                      <td>
                        {G.players[pid].persona ? <FounderBadge id={G.players[pid].persona!} size={20} /> : <i className="dot" style={{ background: PLAYER_COLORS[G.players[pid].color].hex }} />}
                        {G.players[pid].name}
                        {pid === me && !spectator && G.players[pid].name !== 'You' ? ' (you)' : ''}
                      </td>
                      <td>{money(valuation(G, pid))}</td>
                      <td>{G.stats[pid]?.built ?? 0}</td>
                      <td>{G.stats[pid]?.trades ?? 0}</td>
                      <td>{G.stats[pid]?.hacked ?? 0}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <div className="go-actions">
              {getRun().rematch && (
                <button className="btn primary big" onClick={getRun().rematch}>
                  {viral?.run.kind === 'challenge' ? 'Try again' : 'Rematch'}
                </button>
              )}
              <a
                className={`btn ${getRun().rematch ? '' : 'primary'} big`}
                href={intent}
                target="_blank"
                rel="noreferrer"
                onClick={() => track('share_x_clicked', { result: iWon && !spectator ? 'win' : 'loss', mode: runMode(getRun()) })}
              >
                Post on X
              </a>
              <a className="btn big" href={linkedIn} target="_blank" rel="noreferrer" onClick={() => track('share_linkedin_clicked', { result: iWon && !spectator ? 'win' : 'loss', mode: runMode(getRun()) })}>
                Share on LinkedIn
              </a>
              {img && (
                <a className="btn big" href={img} download="unicornist-ipo.png">
                  Save image
                </a>
              )}
              {img && canCopy && (
                <button className="btn big" onClick={copyImage}>
                  {copied === 'ok' ? 'Copied' : copied === 'fail' ? 'Copy not allowed' : 'Copy image'}
                </button>
              )}
              {viral?.link && (
                <button className="btn big" onClick={() => copyText(viral.link!, 'link')}>
                  {linkCopied === 'link' ? 'Link copied' : viral.vs ? 'Challenge back' : 'Challenge a friend'}
                </button>
              )}
              <button className="btn big" onClick={() => setPeek(true)}>
                View board
              </button>
              <button className="btn big" onClick={onExit}>
                {getRun().rematch ? 'Home' : 'Play again'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
