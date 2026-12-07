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
          Reach a <b>$1B valuation</b> (10 points, $100M each) during your own quarter to IPO and win.
        </p>
        <p className="tldr">Roll → collect → trade → build. First to $1B on your own quarter wins.</p>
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
        <p className="muted">Same economy, startup names. Each resource keeps its classic color.</p>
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
                <b>Valuation ($100M each, $1B to IPO)</b>
              </td>
              <td>= victory points (10 to win)</td>
            </tr>
            <tr>
              <td>
                <b>Quarter / Seed Round</b>
              </td>
              <td>= turn / setup round</td>
            </tr>
            <tr>
              <td>
                <b>Revenue</b>
              </td>
              <td>= production</td>
            </tr>
            <tr>
              <td>
                <b>Empty tile</b>
              </td>
              <td>= desert</td>
            </tr>
            <tr>
              <td>
                <b>The Hack</b>
              </td>
              <td>= robber / steal</td>
            </tr>
            <tr>
              <td>
                <b>Burn Rate</b>
              </td>
              <td>= discard half on a 7</td>
            </tr>
            <tr>
              <td>
                <b>Open Market / Accelerators</b>
              </td>
              <td>= bank / ports</td>
            </tr>
            <tr>
              <td>
                <b>B2B Deal</b>
              </td>
              <td>= trade with players</td>
            </tr>
            <tr>
              <td>
                <b>R&amp;D card</b>
              </td>
              <td>= development card</td>
            </tr>
            <tr>
              <td>
                <b>Hacker / Patent</b>
              </td>
              <td>= knight / victory point card</td>
            </tr>
            <tr>
              <td>
                <b>Grant / Hackathon / Hostile Takeover</b>
              </td>
              <td>= year of plenty / road building / monopoly</td>
            </tr>
            <tr>
              <td>
                <b>PMF / Board Control</b>
              </td>
              <td>= longest road / largest army</td>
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
        <h3>Differences from the classic game</h3>
        <ul className="rules-diff">
          <li>
            The R&amp;D deck has 25 cards: 13 Hackers, 5 Patents, 2 Grants, 2 Hackathons, 1 Hostile Takeover, plus two new cards, <b>Pivot</b> (swap the number tokens of two tiles you touch) and <b>Demo Day</b> (2:1 Open Market trades for one quarter).
          </li>
          <li>
            Optional house rule <b>Too small to hack</b> (off by default; turn it on in Game options, like a friendly robber): founders at $200M or less can't be stolen from, and tiles only they touch can't be hacked.
          </li>
          <li>Everything else plays like the classic game: costs, the 7, ports, bonuses and 10 points ($1B) to win on your own quarter.</li>
        </ul>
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
              <td>Unicorn: $200M total (+$100M over a Funding). Double Revenue.</td>
            </tr>
            <tr>
              <td>R&amp;D card</td>
              <td><Cost k="rd" /></td>
              <td>Hacker, Patent (+$100M, hidden), Grant, Hackathon, Hostile Takeover, Pivot, Demo Day. One per quarter, not the quarter you buy it. A Hacker can be played before you roll.</td>
            </tr>
          </tbody>
        </table>
        <h3>Seed Round</h3>
        <p>Place a Funding and a Feature touching it, in snake order (1-2-3-4, then 4-3-2-1). Your second Funding pays 1 card from each tile it touches. You have 15 Features, 5 Fundings and 4 Unicorns.</p>
        <h3>Rolling a 7</h3>
        <p>Nobody gets Revenue. Anyone holding more than 7 cards discards half, rounded down (Burn Rate). The roller moves the Hack to another tile, which stops paying, and steals a card from someone there. So holding more than 7 cards is a risk.</p>
        <h3>Trading</h3>
        <p>
          <b>B2B Deal:</b> after you roll, offer a deal to everyone and close with whoever accepts. Rivals can only trade with the founder whose quarter it is. <b>Open Market:</b> 4 of one kind for 1. <b>Accelerators</b> on the coast, marked 2:1 and 3:1, give better rates if you build next to them.
        </p>
        <h3>Bonuses (+$200M each)</h3>
        <p>
          <b>PMF</b> (product-market fit) is your longest chain of Features, the longest-road equivalent: first to 5 Features, worth $200M, taken by anyone with a longer chain. A rival's building cuts a chain. <b>Board Control</b> is the most Hackers you have played, the largest-army equivalent: first to 3 Hackers, worth $200M, taken by anyone who plays more. On a tie the holder keeps it.
        </p>
        <h3>Founder bots</h3>
        <p>Each bot plays its own way: some trade a lot, some rush Unicorns, some love a Hacker. Their lines are jokes about startup culture, not real quotes.</p>
        <p className="disclaimer">{PARODY_DISCLAIMER}</p>
      </div>
    </Modal>
  );
}
