// Link-preview images for challenge and Daily Board links, drawn on the server from the link itself.
// A posted "beat my run" link unfurls on X as the score card, with no storage needed.
import path from 'node:path';
import fs from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { decodeChallenge, dailySetup, dayNumber, ordinal, Challenge } from '../src/ui/run';
import { PERSONA_BY_ID, PARODY_DISCLAIMER } from '../src/bots/founders';

const INK = '#1D1640';
const HEX = ['#C8553D', '#2E7D32', '#9CCC4A', '#F2B830', '#8A9BA8'];
const W = 1200;
const H = 630;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Rough width-based shrink so long names fit (the font is fairly wide: ~0.6em per glyph). */
const fitSize = (text: string, max: number, min: number, width: number) => Math.max(min, Math.min(max, Math.floor(width / (Math.max(1, text.length) * 0.6))));

function frame(body: string, pill: string) {
  let hexes = '';
  for (let row = 0; row < 8; row++)
    for (let col = 0; col < 14; col++) {
      const x = col * 96 + (row % 2) * 48 - 20;
      const y = row * 84 - 10;
      const pts = Array.from({ length: 6 }, (_, k) => {
        const a = (Math.PI / 3) * k - Math.PI / 6;
        return `${(x + Math.cos(a) * 46).toFixed(1)},${(y + Math.sin(a) * 46).toFixed(1)}`;
      }).join(' ');
      hexes += `<polygon points="${pts}" fill="${HEX[(row * 3 + col * 2) % 5]}"/>`;
    }
  const pw = pill.length * 13 + 40;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs><linearGradient id="sky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E4DAFF"/><stop offset="1" stop-color="#FFE3D3"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  <g opacity="0.12">${hexes}</g>
  <g font-family="Bricolage Grotesque" fill="${INK}">
    <text x="64" y="78" font-size="36">Unicornist</text>
    <polygon points="240,74 258,74 262,44" fill="#F2B830" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
    <rect x="${W - 64 - pw + 3}" y="49" width="${pw}" height="44" rx="22" fill="${INK}"/>
    <rect x="${W - 64 - pw}" y="46" width="${pw}" height="44" rx="22" fill="#FFFFFF" stroke="${INK}" stroke-width="3"/>
    <text x="${W - 64 - pw / 2}" y="76" font-size="22" text-anchor="middle">${esc(pill)}</text>
    ${body}
  </g>
</svg>`;
}

function sticker(x: number, y: number, w: number, h: number, fill: string) {
  return `<rect x="${x + 4}" y="${y + 4}" width="${w}" height="${h}" rx="18" fill="${INK}"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="${fill}" stroke="${INK}" stroke-width="3"/>`;
}

function rivals(bots: string[], x: number, y0: number) {
  return bots
    .map((id, i) => {
      const p = PERSONA_BY_ID[id];
      if (!p) return '';
      const y = y0 + i * 96;
      return `${sticker(x, y, 400, 78, '#FFFFFF')}
      <circle cx="${x + 42}" cy="${y + 39}" r="26" fill="${p.badge}" stroke="${INK}" stroke-width="3"/>
      <text x="${x + 42}" y="${y + 47}" font-size="22" text-anchor="middle" fill="${p.badgeText}">${esc(p.initials)}</text>
      <text x="${x + 84}" y="${y + 37}" font-size="${fitSize(p.name, 28, 18, 300)}">${esc(p.name)}</text>
      <text x="${x + 84}" y="${y + 63}" font-size="17" opacity="0.7">${esc(p.archetype)}</text>`;
    })
    .join('');
}

function challengeSvg(c: Challenge, host: string) {
  const s = c.score;
  const who = c.startup || c.by;
  const big = s.won ? `${s.quarters}` : `$${s.val * 100}M`;
  const bigLabel = s.won ? 'quarters to IPO' : `valuation, finished ${ordinal(s.rank)}`;
  const kicker = `${c.by.toUpperCase()} ${c.startup ? `(${c.startup.toUpperCase()}) ` : ''}CHALLENGES YOU`;
  const bigSize = s.won ? 190 : 150;
  const body = `
    <text x="64" y="168" font-size="${fitSize(kicker, 26, 16, 600)}">${esc(kicker)}</text>
    <text x="64" y="226" font-size="${fitSize(who, 54, 30, 600)}">${esc(who)}</text>
    <text x="70" y="${246 + bigSize * 0.8}" font-size="${bigSize}">${esc(big)}</text>
    <text x="64" y="${240 + bigSize * 0.8}" font-size="${bigSize}" fill="#E8363F">${esc(big)}</text>
    <text x="64" y="${290 + bigSize * 0.8}" font-size="32">${esc(bigLabel)}</text>
    ${sticker(64, 512, 560, 62, '#FFF27A')}
    <text x="344" y="553" font-size="26" text-anchor="middle">Same board. Same rivals. Beat it?</text>
    <text x="736" y="168" font-size="24">VS THE SAME FOUNDERS</text>
    ${rivals(c.bots, 736, 192)}
    <text x="${W - 64}" y="588" font-size="20" text-anchor="end">${esc(host)}</text>
    <text x="64" y="612" font-size="13" opacity="0.65">${esc(PARODY_DISCLAIMER)}</text>`;
  return frame(body, c.day ? `Daily Board #${c.day}` : 'Challenge');
}

function dailySvg(host: string) {
  const d = dailySetup(dayNumber());
  const body = `
    <text x="64" y="168" font-size="26">TODAY’S BOARD, SAME FOR EVERYONE</text>
    <text x="70" y="336" font-size="150">Daily</text>
    <text x="64" y="330" font-size="150" fill="#E8363F">Daily</text>
    <text x="64" y="420" font-size="56">Board #${d.day}</text>
    ${sticker(64, 512, 560, 62, '#FFF27A')}
    <text x="344" y="553" font-size="26" text-anchor="middle">Only your first game counts. Go!</text>
    <text x="736" y="168" font-size="24">TODAY’S RIVALS</text>
    ${rivals(d.bots, 736, 192)}
    <text x="${W - 64}" y="588" font-size="20" text-anchor="end">${esc(host)}</text>
    <text x="64" y="612" font-size="13" opacity="0.65">${esc(PARODY_DISCLAIMER)}</text>`;
  return frame(body, `Daily Board #${d.day}`);
}

let fontFile: string | null | undefined;
function font() {
  if (fontFile !== undefined) return fontFile;
  const candidates = [path.join(process.cwd(), 'server', 'fonts', 'BricolageGrotesque.ttf'), path.join(__dirname, '..', 'server', 'fonts', 'BricolageGrotesque.ttf')];
  fontFile = candidates.find((f) => fs.existsSync(f)) || null;
  return fontFile;
}

const cache = new Map<string, Buffer>();

/** PNG for `?c=<challenge>` or `?daily`, or null when the query isn't a run link. */
export function ogImage(query: URLSearchParams, host: string): Buffer | null {
  const c = query.get('c');
  const ch = c ? decodeChallenge(c) : null;
  const daily = !ch && query.has('daily');
  if (!ch && !daily) return null;
  const key = ch ? `c:${c}` : `d:${dayNumber()}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const svg = ch ? challengeSvg(ch, host) : dailySvg(host);
  const f = font();
  const png = new Resvg(svg, { font: { fontFiles: f ? [f] : [], loadSystemFonts: !f, defaultFontFamily: 'Bricolage Grotesque' }, fitTo: { mode: 'width', value: W } }).render().asPng();
  if (cache.size > 500) cache.clear();
  cache.set(key, png);
  return png;
}

/** Title and description for the link preview. */
export function ogMeta(query: URLSearchParams): { title: string; description: string } | null {
  const c = query.get('c');
  const ch = c ? decodeChallenge(c) : null;
  if (ch) {
    const s = ch.score;
    const what = s.won ? `IPO'd in ${s.quarters} quarters` : `reached $${s.val * 100}M`;
    return { title: `${ch.by} challenges you on Unicornist`, description: `${ch.startup || ch.by} ${what}. Same board, same rivals. Can you beat it?` };
  }
  if (query.has('daily')) return { title: `Unicornist Daily Board #${dayNumber()}`, description: 'Same board for everyone today. Race the founder bots to a $1B IPO.' };
  return null;
}
