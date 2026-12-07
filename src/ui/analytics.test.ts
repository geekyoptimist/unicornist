import { beforeEach, describe, expect, it } from 'vitest';
import { ANALYTICS_EVENTS, analyticsEnabled, installAnalytics, parseAnalytics, resetAnalyticsForTests, sendEvent } from './analytics';

beforeEach(() => resetAnalyticsForTests());

describe('analytics', () => {
  it('stays off when the env var is unset', () => {
    expect(parseAnalytics(undefined)).toBeNull();
    expect(parseAnalytics('')).toBeNull();
    expect(parseAnalytics('umami:')).toBeNull();
    expect(analyticsEnabled({ VITE_ANALYTICS: '' })).toBe(false);
  });

  it('parses umami, plausible and the cloudflare beacon', () => {
    expect(parseAnalytics('umami:abc-123')?.provider).toBe('umami');
    expect(parseAnalytics('plausible:unicornist.pages.dev', 'https://plausible.example/js/script.manual.js')?.src).toBe('https://plausible.example/js/script.manual.js');
    expect(parseAnalytics('cloudflare:token')?.src).toContain('cloudflareinsights.com');
    expect(parseAnalytics('nope:value')).toBeNull();
  });

  it('sends custom events to umami and plausible, and skips them for cloudflare', () => {
    const umamiCalls: unknown[] = [];
    expect(sendEvent(parseAnalytics('umami:site')!, ANALYTICS_EVENTS.gameStarted, { mode: 'daily', rivals: 'Jeff Bezos' }, { umami: { track: (...args) => umamiCalls.push(args) } })).toBe('umami');
    expect(umamiCalls[0]).toEqual(['game_started', { mode: 'daily', rivals: 'Jeff Bezos' }]);

    const target: { plausible?: ((name: string, opts?: { props?: Record<string, string> }) => void) & { q?: unknown[] } } = {};
    expect(sendEvent(parseAnalytics('plausible:unicornist.pages.dev')!, ANALYTICS_EVENTS.shareXClicked, { result: 'win', source: '' }, target, 'hn')).toBe('plausible');
    expect(target.plausible!.q?.[0]).toEqual(['share_x_clicked', { props: { result: 'win', source: 'hn' } }]);

    expect(sendEvent(parseAnalytics('cloudflare:token')!, ANALYTICS_EVENTS.gameFinished, { result: 'loss' }, {})).toBe('skip');
  });

  it('injects one script and does not set a cookie', () => {
    const scripts: { src: string; dataset: Record<string, string> }[] = [];
    const win = { document: { cookie: '' } };
    installAnalytics({ VITE_ANALYTICS: 'umami:site-id' }, {
      document: {
        createElement: () => ({ defer: false, src: '', dataset: {}, onload: null }),
        head: { appendChild: (el) => scripts.push(el) },
      },
      window: win,
      location: { search: '?utm_source=show-hn' },
    } as Parameters<typeof installAnalytics>[1]);
    expect(scripts).toHaveLength(1);
    expect(scripts[0].dataset.websiteId).toBe('site-id');
    expect(scripts[0].src).toContain('umami');
    expect(win.document.cookie).toBe('');
    expect(Object.keys(ANALYTICS_EVENTS)).toEqual(['gameStarted', 'gameFinished', 'dailyPlayed', 'shareCardOpened', 'shareTextCopied', 'shareXClicked', 'shareLinkedInClicked', 'challengeOpened']);
  });
});
