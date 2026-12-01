import { Modal } from './GameScreen';
import { CLASSIC_LABEL, COSTS, RESOURCES, RESOURCE_LABEL } from '../game/types';
import { SECTOR_COLOR } from './theme';
import { ResIcon } from './icons';
import { PARODY_DISCLAIMER } from '../bots/founders';
import { HintMode, getHintMode, setHintMode, usePrefs } from './prefs';

const Cost = ({ k }: { k: keyof typeof COSTS }) => (
  <span className="cost">
    {RESOURCES.filter((r) => COSTS[k][r] > 0).map((r) => (
      <span key={r} className="chip chip-s" style={{ ['--c' as any]: SECTOR_COLOR[r] }}>
        <span className="chip-ico"><ResIcon r={r} /></span>
        <b>{COSTS[k][r]}</b>
      </span>
    ))}
  </span>
);

export function RulesModal({ onClose }: { onClose: () => void }) {
  usePrefs();
  const mode = getHintMode();
  return (
    <Modal title="How to play" onClose={onClose} wide>
      <div className="rules">
        <p className="lead">
          Grow your startup to a <b>$1B valuation</b> (10 points, $100M each) on your own turn and you IPO and win.
        </p>
        <h3>Each Quarter</h3>
        <ol>
          <li>Roll the market. Every tile showing that number pays Revenue: 1 card per Funding next to it, 2 per Unicorn.</li>
          <li>Trade and build in any order.</li>
          <li>End your Quarter.</li>
        </ol>
        <h3>Tiles</h3>
        <div className="rules-sectors">
          {RESOURCES.map((r) => (
            <div key={r} className="rs" style={{ ['--c' as any]: SECTOR_COLOR[r] }}>
              <span>
                <ResIcon r={r} size={24} />
              </span>
              <b>{RESOURCE_LABEL[r]}</b> tiles make {RESOURCE_LABEL[r]}
            </div>
          ))}
          <div className="rs" style={{ ['--c' as any]: SECTOR_COLOR.saturated }}>
            <span>
              <ResIcon r="saturated" size={24} />
            </span>
            <b>Empty</b> makes nothing
          </div>
        </div>
        <h3>Know the classic hex trading game?</h3>
        <p className="muted">Same economy, startup names. Each resource keeps its classic colour.</p>
        <table className="rules-table classic">
          <tbody>
            {RESOURCES.map((r) => (
              <tr key={r}>
                <td>
                  <ResIcon r={r} size={22} /> <b>{RESOURCE_LABEL[r]}</b>
                </td>
                <td>= {CLASSIC_LABEL[r]}</td>
              </tr>
            ))}
            <tr>
              <td>
                <b>Feature / Funding / Unicorn</b>
              </td>
              <td>= road / settlement / city</td>
            </tr>
            <tr>
              <td>
                <b>The Hack / R&amp;D card</b>
              </td>
              <td>= robber / development card</td>
            </tr>
          </tbody>
        </table>
        <div className="hint-toggle">
          Show classic names under resources:
          {(['auto', 'on', 'off'] as HintMode[]).map((m) => (
            <button key={m} className={`tab ${mode === m ? 'on' : ''}`} onClick={() => setHintMode(m)}>
              {m === 'auto' ? 'First 3 games' : m === 'on' ? 'Always' : 'Off'}
            </button>
          ))}
        </div>
        <h3>Build</h3>
        <table className="rules-table">
          <tbody>
            <tr>
              <td>Feature</td>
              <td><Cost k="feature" /></td>
              <td>Connects your network. Needed to reach new spots.</td>
            </tr>
            <tr>
              <td>Funding</td>
              <td><Cost k="funding" /></td>
              <td>+$100M. Must touch your Feature, never next to another building.</td>
            </tr>
            <tr>
              <td>Unicorn</td>
              <td><Cost k="unicorn" /></td>
              <td>Upgrade a Funding. +$200M total, double Revenue.</td>
            </tr>
            <tr>
              <td>R&amp;D card</td>
              <td><Cost k="rd" /></td>
              <td>Hacker, Patent (+$100M, hidden), Grant, Hackathon, Hostile Takeover, Pivot, Demo Day. One per turn, not the turn you buy it.</td>
            </tr>
          </tbody>
        </table>
        <h3>Rolling a 7</h3>
        <p>Nobody gets Revenue. Anyone holding more than 7 cards discards half (Burn Rate). The roller moves the Hack to a tile, which stops paying, and steals a card from someone there (Data Breach). New founders at $200M or less can't be hacked.</p>
        <h3>Trading</h3>
        <p>
          <b>B2B Deal:</b> on your turn, send a term sheet to everyone and close with whoever accepts. <b>Open Market:</b> 4 of one kind for 1. <b>Accelerators</b> on the coast give 3:1 or 2:1 if you build next to them.
        </p>
        <h3>Bonuses (+$200M each)</h3>
        <p>
          <b>PMF:</b> first to a chain of 5 Features, taken by anyone with a longer one. <b>Board Control:</b> first to play 3 Hackers, taken by anyone who plays more.
        </p>
        <h3>Founder bots</h3>
        <p>Each bot plays its own way: some trade a lot, some rush Unicorns, some love a Hacker. Their lines are jokes about startup culture, not real quotes.</p>
        <p className="disclaimer">{PARODY_DISCLAIMER}</p>
      </div>
    </Modal>
  );
}
