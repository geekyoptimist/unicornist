import { describe, expect, it } from 'vitest';
import { applyLinkPreview } from './og-html';

const html = `<!doctype html><html><head>
    <meta property="og:title" content="Unicornist: Catan for startups" />
    <meta property="og:description" content="Catan for startups." />
    <meta property="og:url" content="{{SITE_ORIGIN}}/" />
    <meta property="og:image" content="{{SITE_ORIGIN}}/og.png" />
    <meta property="og:image:alt" content="board" />
    <meta name="twitter:image" content="{{SITE_ORIGIN}}/og.png" />
  </head><body></body></html>`;

describe('link preview HTML', () => {
  it('makes the home preview absolute', () => {
    const out = applyLinkPreview(html, 'https://unicornist.pages.dev', new URLSearchParams());
    expect(out).toContain('content="https://unicornist.pages.dev/"');
    expect(out).toContain('content="https://unicornist.pages.dev/og.png"');
    expect(out).not.toContain('{{SITE_ORIGIN}}');
  });

  it('points a daily link at the score card on the same origin', () => {
    const out = applyLinkPreview(html, 'https://unicornist.onrender.com/', new URLSearchParams('daily'));
    expect(out).toContain('content="https://unicornist.onrender.com/og/run.png?daily"');
    expect(out).toContain('Daily Board #');
    expect(out).toContain('content="https://unicornist.onrender.com/?daily"');
  });
});
