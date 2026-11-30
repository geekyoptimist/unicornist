import { useEffect, useMemo, useRef, useState } from 'react';
import type { G } from '../game/types';
import { valuation } from '../game/rules';
import { PLAYER_COLORS, money, INK } from './theme';
import { PERSONA_BY_ID } from '../bots/founders';

/** "A", "A and B", "A, B and C" */
export function listNames(names: string[]) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export const SITE_URL = (import.meta as any).env?.VITE_SITE_URL || (typeof location !== 'undefined' && location.protocol.startsWith('http') ? location.origin + location.pathname : 'https://unicornist.app');

function drawCard(canvas: HTMLCanvasElement, G: G, me: string, minutes: number) {
  const W = 1200;
  const H = 630;
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#E9DEFF');
  grad.addColorStop(1, '#FFE3D3');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  // hex pattern
  g.globalAlpha = 0.18;
  const cols = ['#C8553D', '#2E7D32', '#9CCC4A', '#F2B830', '#8A9BA8'];
  for (let i = 0; i < 9; i++) {
    const x = 860 + (i % 3) * 110 + (Math.floor(i / 3) % 2) * 55;
    const y = 90 + Math.floor(i / 3) * 95;
    g.fillStyle = cols[i % 5];
    g.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k - Math.PI / 6;
      g.lineTo(x + Math.cos(a) * 62, y + Math.sin(a) * 62);
    }
    g.closePath();
    g.fill();
  }
  g.globalAlpha = 1;
  const winner = G.players[G.winner!];
  const iWon = G.winner === me;
  g.fillStyle = INK;
  g.font = '800 40px "Bricolage Grotesque", system-ui, sans-serif';
  g.fillText('◆ Unicornist', 64, 92);
  g.font = '800 104px "Bricolage Grotesque", system-ui, sans-serif';
  g.fillText(iWon ? "IPO'd at" : `${winner.name}`, 64, 250);
  g.fillStyle = iWon ? '#E8363F' : INK;
  g.fillText(iWon ? `${money(valuation(G, me))}` : 'IPO’d first', 64, 360);
  g.fillStyle = INK;
  g.font = '600 40px "Bricolage Grotesque", system-ui, sans-serif';
  const rivals = G.order.filter((p) => p !== me).map((p) => G.players[p].name);
  g.fillText(iWon ? `in ${minutes} min, beating ${listNames(rivals)}` : `I reached ${money(valuation(G, me))} in ${minutes} min`, 64, 432, 1080);
  // standings
  const order = G.order.slice().sort((a, b) => valuation(G, b) - valuation(G, a));
  order.forEach((pid, i) => {
    const p = G.players[pid];
    const x = 64 + i * 270;
    g.fillStyle = PLAYER_COLORS[p.color].hex;
    g.strokeStyle = INK;
    g.lineWidth = 5;
    g.beginPath();
    g.roundRect(x, 490, 250, 86, 18);
    g.fill();
    g.stroke();
    g.fillStyle = PLAYER_COLORS[p.color].text;
    g.font = '800 34px "Bricolage Grotesque", system-ui, sans-serif';
    g.fillText(money(valuation(G, pid)), x + 18, 530);
    g.font = '600 22px "Bricolage Grotesque", system-ui, sans-serif';
    g.fillText(p.name.slice(0, 20), x + 18, 562);
  });
}

export function GameOver({ G, me, minutes, onExit }: { G: G; me: string; minutes: number; onExit: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const iWon = G.winner === me;
  const winner = G.players[G.winner!];
  useEffect(() => {
    const t = setTimeout(() => setShow(true), 1400); // let the IPO moment breathe
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!show || !ref.current) return;
    drawCard(ref.current, G, me, minutes);
    try {
      setImg(ref.current.toDataURL('image/png'));
    } catch {
      setImg(null);
    }
  }, [show]); // eslint-disable-line react-hooks/exhaustive-deps

  const beaten = G.order.filter((p) => p !== me).map((p) => G.players[p]);
  const rivalNames = beaten.map((p) => p.name);
  const text = useMemo(() => {
    if (iWon) return `I IPO'd at ${money(valuation(G, me))} in ${minutes} min on Unicornist${rivalNames.length ? `, beating ${listNames(rivalNames)}` : ''}. Think you can build a unicorn faster?`;
    return `${winner.name} beat me to IPO on Unicornist. I got to ${money(valuation(G, me))}. Rematch?`;
  }, [iWon]); // eslint-disable-line react-hooks/exhaustive-deps
  const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(SITE_URL)}`;
  const winnerPersona = winner.persona ? PERSONA_BY_ID[winner.persona] : null;

  return (
    <>
      <div className="confetti" aria-hidden>
        {Array.from({ length: 40 }).map((_, i) => (
          <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 10) * 0.12}s`, background: ['#C8553D', '#2E7D32', '#9CCC4A', '#F2B830', '#8A9BA8'][i % 5] }} />
        ))}
      </div>
      {show && (
        <div className="modal-bg">
          <div className="modal wide gameover" role="dialog" aria-label="Game over">
            <h2 className="go-title">{iWon ? 'You IPO! 🦄' : `${winner.name} IPOs`}</h2>
            <p className="go-sub">
              {iWon ? `${money(valuation(G, me))} valuation in ${minutes} minute${minutes === 1 ? "" : "s"}.` : winnerPersona ? `"${winnerPersona.lines.win[0]}"` : `They reached ${money(valuation(G, G.winner!))} first.`}
            </p>
            <canvas ref={ref} className="share-canvas" />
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
                        <i className="dot" style={{ background: PLAYER_COLORS[G.players[pid].color].hex }} />
                        {G.players[pid].name}
                        {pid === me ? ' (you)' : ''}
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
              <a className="btn primary big" href={intent} target="_blank" rel="noreferrer">
                Post on X
              </a>
              {img && (
                <a className="btn big" href={img} download="unicornist-ipo.png">
                  Save image
                </a>
              )}
              <button className="btn big" onClick={onExit}>
                Play again
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
