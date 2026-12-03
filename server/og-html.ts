// Fills link-preview tags with an absolute origin, and swaps in the score card for ?c= and ?daily.
import { ogMeta } from './og';

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function setMeta(html: string, attrName: 'property' | 'name', key: string, content: string) {
  const tag = `<meta ${attrName}="${key}" content="${attr(content)}" />`;
  const re = new RegExp(`<meta ${attrName}="${key}" content="[^"]*"\\s*/?>`);
  if (re.test(html)) return html.replace(re, tag);
  return html.replace('</head>', `    ${tag}\n  </head>`);
}

/** `base` is the absolute origin the crawler used, such as https://unicornist.onrender.com. */
export function applyLinkPreview(html: string, base: string, query: URLSearchParams) {
  const origin = base.replace(/\/$/, '');
  let out = html.split('{{SITE_ORIGIN}}').join(origin);
  const meta = ogMeta(query);
  if (!meta) return out;
  const keep = new URLSearchParams();
  if (query.get('c')) keep.set('c', query.get('c')!);
  else keep.set('daily', '');
  const qs = keep.toString().replace(/=$/, '');
  const image = `${origin}/og/run.png?${qs}`;
  const url = `${origin}/?${qs}`;
  out = setMeta(out, 'property', 'og:title', meta.title);
  out = setMeta(out, 'property', 'og:description', meta.description);
  out = setMeta(out, 'property', 'og:url', url);
  out = setMeta(out, 'property', 'og:image', image);
  out = setMeta(out, 'property', 'og:image:alt', meta.title);
  out = setMeta(out, 'name', 'twitter:title', meta.title);
  out = setMeta(out, 'name', 'twitter:description', meta.description);
  out = setMeta(out, 'name', 'twitter:image', image);
  return out;
}
