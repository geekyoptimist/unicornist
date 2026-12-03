import { describe, expect, it } from 'vitest';
import { applyRouteCors, originAllowed } from './origins';

const pages = { allowedOrigins: 'https://unicornist.pages.dev,https://*.unicornist.pages.dev' };

describe('room server origins', () => {
  it('allows localhost, Render, and the configured Pages origins', () => {
    expect(originAllowed('http://localhost:5173')).toBe(true);
    expect(originAllowed('http://127.0.0.1:8000')).toBe(true);
    expect(originAllowed('https://unicornist.onrender.com')).toBe(true);
    expect(originAllowed('https://unicornist.pages.dev', pages)).toBe(true);
    expect(originAllowed('https://abc.unicornist.pages.dev', pages)).toBe(true);
  });

  it('rejects other sites and a bare wildcard', () => {
    expect(originAllowed('https://evil.example', pages)).toBe(false);
    expect(originAllowed('https://notunicornist.pages.dev', pages)).toBe(false);
    expect(originAllowed('https://evil.example', { allowedOrigins: '*' })).toBe(false);
    expect(originAllowed('')).toBe(false);
  });

  it('reflects an allowed origin and does not use a wildcard', () => {
    const headers: Record<string, string> = {};
    const ctx = {
      get: (h: string) => (h === 'Origin' ? 'https://unicornist.pages.dev' : ''),
      set: (h: string, v: string) => {
        headers[h] = v;
      },
      method: 'POST',
      status: 200,
      body: undefined as unknown,
    };
    expect(applyRouteCors(ctx, pages)).toBe('ok');
    expect(headers['Access-Control-Allow-Origin']).toBe('https://unicornist.pages.dev');
    expect(Object.values(headers).includes('*')).toBe(false);

    const denied = { ...ctx, status: 200 };
    expect(applyRouteCors({ ...denied, get: () => 'https://evil.example' }, pages)).toBe('reject');
  });
});
