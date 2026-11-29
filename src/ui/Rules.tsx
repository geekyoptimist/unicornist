import { Modal } from './GameScreen';
import { COSTS, RESOURCES, RESOURCE_LABEL, SECTOR_LABEL } from '../game/types';
import { RES_ICON, SECTOR_COLOR } from './theme';

const Cost = ({ k }: { k: keyof typeof COSTS }) => (
  <span className="cost">
    {RESOURCES.filter((r) => COSTS[k][r] > 0).map((r) => (
      <span key={r} className="chip chip-s" style={{ ['--c' as any]: SECTOR_COLOR[r] }}>
        <span className="chip-ico">{RES_ICON[r]}</span>
        <b>{COSTS[k][r]}</b>
      </span>
    ))}
  </span>
);

export function RulesModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="How to play" onClose={onClose} wide>
      <div className="rules">
        <p className="lead">
          Grow your startup to a <b>$1B valuation</b> (10 points, $100M each) on your own turn and you IPO and win.
        </p>
        <h3>Each Quarter</h3>
        <ol>
          <li>Roll the market. Every Sector showing that number pays Revenue: 1 card per Funding next to it, 2 per Unicorn.</li>
          <li>Trade and build in any order.</li>
          <li>End your Quarter.</li>
        </ol>
        <h3>Sectors</h3>
        <div className="rules-sectors">
          {RESOURCES.map((r) => (
            <div key={r} className="rs" style={{ ['--c' as any]: SECTOR_COLOR[r] }}>
              <span>{RES_ICON[r]}</span>
              <b>{SECTOR_LABEL[r]}</b> makes {RESOURCE_LABEL[r]}
            </div>
          ))}
          <div className="rs" style={{ ['--c' as any]: SECTOR_COLOR.saturated }}>
            <span>🏜️</span>
            <b>Saturated Market</b> makes nothing
          </div>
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
        <p>Nobody gets Revenue. Anyone holding more than 7 cards discards half (Burn Rate). The roller moves the Hack to a Sector, which stops paying, and steals a card from someone there (Data Breach). New founders at $200M or less can't be hacked.</p>
        <h3>Trading</h3>
        <p>
          <b>B2B Deal:</b> on your turn, send a term sheet to everyone and close with whoever accepts. <b>Open Market:</b> 4 of one kind for 1. <b>Accelerators</b> on the coast give 3:1 or 2:1 if you build next to them.
        </p>
        <h3>Bonuses (+$200M each)</h3>
        <p>
          <b>PMF:</b> first to a chain of 5 Features, taken by anyone with a longer one. <b>Board Control:</b> first to play 3 Hackers, taken by anyone who plays more.
        </p>
      </div>
    </Modal>
  );
}
