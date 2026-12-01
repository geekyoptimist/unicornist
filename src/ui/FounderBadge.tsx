import { PERSONA_BY_ID } from '../bots/founders';

/** A founder bot's monogram badge (initials on the founder's colour). No faces or likenesses, by design. */
export function FounderBadge({ id, size = 40, ring, emoji }: { id: string; size?: number; ring?: string; emoji?: boolean }) {
  const p = PERSONA_BY_ID[id];
  if (!p) return null;
  return (
    <span
      className="fbadge"
      aria-hidden
      style={{ width: size, height: size, fontSize: size * 0.4, background: p.badge, color: p.badgeText, ...(ring ? { boxShadow: `inset 0 0 0 ${Math.max(2, size / 14)}px ${ring}` } : {}) }}
    >
      {p.initials}
      {emoji && <span className="fbadge-e">{p.emoji}</span>}
    </span>
  );
}
