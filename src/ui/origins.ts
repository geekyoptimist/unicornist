// Where the static client finds the room server, and which URL share links use.
// Build-time env wins. On the game server itself (local or Render) the page origin is used,
// so one process can still serve the site and the rooms. Anywhere else (Cloudflare Pages)
// the default is the public Render server.

export const RENDER_ORIGIN = 'https://unicornist.onrender.com';

function stripSlash(s: string) {
  return s.trim().replace(/\/+$/, '');
}

export function resolveServerUrl(envValue: string | undefined, pageOrigin: string | undefined) {
  const fromEnv = (envValue || '').trim();
  if (fromEnv) return stripSlash(fromEnv);
  if (pageOrigin) {
    try {
      const u = new URL(pageOrigin);
      const host = u.hostname;
      if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.onrender.com')) return stripSlash(u.origin);
    } catch {
      /* ignore a bad origin and use the default */
    }
  }
  return RENDER_ORIGIN;
}

/** Public URL for share text, challenge links and the score card. Always has a trailing slash. */
export function resolveSiteUrl(envValue: string | undefined, page?: { origin: string; pathname: string } | null) {
  const fromEnv = (envValue || '').trim();
  if (fromEnv) return fromEnv.endsWith('/') ? fromEnv : `${fromEnv}/`;
  if (page?.origin) {
    const path = page.pathname || '/';
    const clean = path.endsWith('index.html') ? path.slice(0, -'index.html'.length) : path;
    return `${page.origin}${clean.endsWith('/') ? clean : `${clean}/`}`;
  }
  return `${RENDER_ORIGIN}/`;
}
