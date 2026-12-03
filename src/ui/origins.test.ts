import { describe, expect, it } from 'vitest';
import { RENDER_ORIGIN, resolveServerUrl, resolveSiteUrl } from './origins';

describe('server and site URLs', () => {
  it('uses the env var when it is set', () => {
    expect(resolveServerUrl('https://rooms.example/', 'https://app.pages.dev')).toBe('https://rooms.example');
    expect(resolveSiteUrl('https://app.pages.dev', null)).toBe('https://app.pages.dev/');
  });

  it('stays on the same origin for local play and for Render', () => {
    expect(resolveServerUrl(undefined, 'http://localhost:8000')).toBe('http://localhost:8000');
    expect(resolveServerUrl('', 'http://127.0.0.1:8000')).toBe('http://127.0.0.1:8000');
    expect(resolveServerUrl(undefined, 'https://unicornist.onrender.com')).toBe('https://unicornist.onrender.com');
  });

  it('defaults a static host to the Render room server', () => {
    expect(resolveServerUrl(undefined, 'https://unicornist.pages.dev')).toBe(RENDER_ORIGIN);
    expect(resolveServerUrl(undefined, undefined)).toBe(RENDER_ORIGIN);
  });

  it('builds share links from the page when no public URL is configured', () => {
    expect(resolveSiteUrl(undefined, { origin: 'https://unicornist.pages.dev', pathname: '/' })).toBe('https://unicornist.pages.dev/');
    expect(resolveSiteUrl(undefined, { origin: 'https://unicornist.onrender.com', pathname: '/index.html' })).toBe('https://unicornist.onrender.com/');
    expect(resolveSiteUrl(undefined, null)).toBe(`${RENDER_ORIGIN}/`);
  });
});
