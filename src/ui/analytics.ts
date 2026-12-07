// Cookieless analytics. Off unless VITE_ANALYTICS is set at build time.
//
//   VITE_ANALYTICS=umami:<website-id>
//   VITE_ANALYTICS=plausible:<domain>
//   VITE_ANALYTICS=cloudflare:<beacon-token>
//
// Optional VITE_ANALYTICS_SRC overrides the script URL (self-hosted Umami or Plausible).
// Cloudflare Web Analytics records page views only. Custom events need Umami or Plausible.
// Nothing here sets a cookie or sends a player name, startup name, or room id.

export const ANALYTICS_EVENTS = {
  gameStarted: 'game_started',
  gameFinished: 'game_finished',
  dailyPlayed: 'daily_played',
  shareCardOpened: 'share_card_opened',
  shareTextCopied: 'share_text_copied',
  shareXClicked: 'share_x_clicked',
  shareLinkedInClicked: 'share_linkedin_clicked',
  challengeOpened: 'challenge_opened',
} as const;

export type AnalyticsProvider = 'umami' | 'plausible' | 'cloudflare';

export interface AnalyticsConfig {
  provider: AnalyticsProvider;
  id: string;
  src: string;
}

export interface AnalyticsEnv {
  VITE_ANALYTICS?: string;
  VITE_ANALYTICS_SRC?: string;
}

const DEFAULT_SRC: Record<AnalyticsProvider, string> = {
  umami: 'https://cloud.umami.is/script.js',
  plausible: 'https://plausible.io/js/script.manual.js',
  cloudflare: 'https://static.cloudflareinsights.com/beacon.min.js',
};

export function parseAnalytics(raw?: string, src?: string): AnalyticsConfig | null {
  const value = (raw || '').trim();
  if (!value) return null;
  const split = value.indexOf(':');
  if (split < 1) return null;
  const kind = value.slice(0, split).trim().toLowerCase();
  const id = value.slice(split + 1).trim();
  if (!id) return null;
  const provider: AnalyticsProvider | null = kind === 'umami' ? 'umami' : kind === 'plausible' ? 'plausible' : kind === 'cloudflare' || kind === 'cf' ? 'cloudflare' : null;
  if (!provider) return null;
  return { provider, id, src: (src || '').trim() || DEFAULT_SRC[provider] };
}

export function readAnalyticsEnv(env?: AnalyticsEnv): AnalyticsEnv {
  if (env) return env;
  const e = ((import.meta as { env?: AnalyticsEnv }).env || {}) as AnalyticsEnv;
  return { VITE_ANALYTICS: e.VITE_ANALYTICS, VITE_ANALYTICS_SRC: e.VITE_ANALYTICS_SRC };
}

type Props = Record<string, string | number | boolean | undefined>;
type Target = {
  plausible?: ((name: string, opts?: { props?: Record<string, string> }) => void) & { q?: unknown[] };
  umami?: { track?: (name: string, props?: Record<string, string>) => void };
};

let current: AnalyticsConfig | null = null;
let source = '';
const umamiQueue: { name: string; props: Record<string, string> }[] = [];

export function analyticsEnabled(env?: AnalyticsEnv) {
  const e = readAnalyticsEnv(env);
  return parseAnalytics(e.VITE_ANALYTICS, e.VITE_ANALYTICS_SRC) !== null;
}

function ensurePlausible(target: Target) {
  if (!target.plausible) {
    const stub = function plausibleStub(...args: unknown[]) {
      (stub.q = stub.q || []).push(args);
    } as Target['plausible'] & { q?: unknown[][] };
    target.plausible = stub;
  }
  return target.plausible;
}

function cleanProps(props: Props, extraSource?: string) {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === '') continue;
    out[key] = String(value).slice(0, 120);
  }
  if (extraSource) out.source = extraSource.slice(0, 64);
  return out;
}

/** Sends one event to the configured provider. Cloudflare ignores custom events. */
export function sendEvent(config: AnalyticsConfig, name: string, props: Props, target: Target, extraSource = '') {
  if (config.provider === 'cloudflare') return 'skip' as const;
  const body = cleanProps(props, extraSource);
  if (config.provider === 'plausible') {
    ensurePlausible(target)(name, { props: body });
    return 'plausible' as const;
  }
  if (target.umami?.track) {
    flushUmami(target);
    target.umami.track(name, body);
    return 'umami' as const;
  }
  umamiQueue.push({ name, props: body });
  return 'queued' as const;
}

export function flushUmami(target: Target) {
  if (!target.umami?.track) return;
  while (umamiQueue.length) {
    const item = umamiQueue.shift()!;
    target.umami.track(item.name, item.props);
  }
}

interface ScriptEl {
  defer: boolean;
  src: string;
  dataset: Record<string, string>;
  onload: (() => void) | null;
}

interface AnalyticsDom {
  document: { createElement: (tag: string) => ScriptEl; head: { appendChild: (el: ScriptEl) => void } };
  window: Target & { sessionStorage?: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void } };
  location?: { search: string };
}

function browserDom(): AnalyticsDom | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  return { document: document as unknown as AnalyticsDom['document'], window: window as unknown as AnalyticsDom['window'], location };
}

function captureSource(dom: AnalyticsDom) {
  try {
    const store = dom.window.sessionStorage;
    const utm = new URLSearchParams(dom.location?.search || '').get('utm_source');
    if (utm && store) store.setItem('uni-src', utm.slice(0, 64));
    source = (store?.getItem('uni-src') || utm || '').slice(0, 64);
  } catch {
    source = '';
  }
}

let installed = false;

export function resetAnalyticsForTests() {
  installed = false;
  current = null;
  source = '';
  umamiQueue.length = 0;
}

export function installAnalytics(env?: AnalyticsEnv, dom?: AnalyticsDom | null) {
  const cfg = parseAnalytics(readAnalyticsEnv(env).VITE_ANALYTICS, readAnalyticsEnv(env).VITE_ANALYTICS_SRC);
  current = cfg;
  if (!cfg || installed) return cfg;
  const host = dom === undefined ? browserDom() : dom;
  if (!host) return cfg;
  installed = true;
  captureSource(host);
  const script = host.document.createElement('script');
  script.defer = true;
  script.src = cfg.src;
  script.onload = null;
  if (cfg.provider === 'plausible') {
    ensurePlausible(host.window);
    sendEvent(cfg, 'pageview', {}, host.window);
    script.dataset.domain = cfg.id;
  } else if (cfg.provider === 'umami') {
    script.dataset.websiteId = cfg.id;
    script.onload = () => flushUmami(host.window);
  } else {
    script.dataset.cfBeacon = JSON.stringify({ token: cfg.id });
  }
  host.document.head.appendChild(script);
  return cfg;
}

export function track(name: string, props: Props = {}) {
  if (!current || current.provider === 'cloudflare') return;
  if (typeof window === 'undefined') return;
  sendEvent(current, name, props, window as unknown as Target, source);
}
