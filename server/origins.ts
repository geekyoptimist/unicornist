// Origins allowed to call the room server from a browser.
// Localhost is always allowed (dev). The Render host is always allowed (single-origin mode).
// Cloudflare Pages origins come from ALLOWED_ORIGINS, comma-separated.
// A single * in a host label is one label (https://*.project.pages.dev), never every site.

export interface OriginInput {
  allowedOrigins?: string;
  renderExternalUrl?: string;
}

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
export const RENDER_ORIGIN = 'https://unicornist.onrender.com';

function wildcardToRegExp(pattern: string) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]+');
  return new RegExp(`^${escaped}$`);
}

export function originList(input: OriginInput = {}): (string | RegExp)[] {
  const list: (string | RegExp)[] = [LOCAL, RENDER_ORIGIN];
  const external = (input.renderExternalUrl || '').trim().replace(/\/+$/, '');
  if (external && external !== RENDER_ORIGIN) list.push(external);
  for (const part of (input.allowedOrigins || '').split(',')) {
    const item = part.trim().replace(/\/+$/, '');
    if (!item || item === '*') continue;
    list.push(item.includes('*') ? wildcardToRegExp(item) : item);
  }
  return list;
}

export function originAllowed(origin: string, input?: OriginInput) {
  if (!origin) return false;
  return originList(input).some((entry) => (typeof entry === 'string' ? entry === origin : entry.test(origin)));
}

export function envOriginInput(): OriginInput {
  return {
    allowedOrigins: process.env.ALLOWED_ORIGINS,
    renderExternalUrl: process.env.RENDER_EXTERNAL_URL,
  };
}

interface CorsCtx {
  get(header: string): string;
  set(header: string, value: string): void;
  method: string;
  status: number;
  body: unknown;
}

/** Reflect an allowed Origin on our own routes (/bots, /rematch). No wildcard. */
export function applyRouteCors(ctx: CorsCtx, input: OriginInput = envOriginInput()): 'ok' | 'preflight' | 'reject' {
  const origin = ctx.get('Origin');
  if (origin) {
    if (!originAllowed(origin, input)) return 'reject';
    ctx.set('Access-Control-Allow-Origin', origin);
    ctx.set('Vary', 'Origin');
    ctx.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    ctx.set('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (ctx.method === 'OPTIONS') {
    ctx.status = 204;
    ctx.body = '';
    return 'preflight';
  }
  return 'ok';
}
