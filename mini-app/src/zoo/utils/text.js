// Text helpers: make product titles clean/readable.

function decodeEntities(s){
  const str = String(s || '');
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

export function cleanTitle(input){
  let s = decodeEntities(input)
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Remove junk sequences (double separators, etc.)
  s = s
    .replace(/[|•·]+/g, ' ')
    .replace(/\s*[-–—]{2,}\s*/g, ' — ')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/\s*\(\s*\)\s*/g, ' ')
    .trim();

  // Keep readable punctuation, drop weird symbols.
  s = s.replace(/[^\p{L}\p{N}\s.,:;()\[\]"'\/\-+%№&]/gu, '');
  s = s.replace(/\s+/g, ' ').trim();

  // Capitalize first letter (safe for UA/RU/EN)
  if (s.length) s = s[0].toUpperCase() + s.slice(1);
  return s;
}

export function cleanText(input){
  return decodeEntities(input)
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Keep line breaks and bullet lists readable (for product descriptions).
export function cleanMultilineText(input){
  const raw = decodeEntities(input)
    .replace(/\u00A0/g, ' ')
    .replace(/\r\n?/g, '\n');

  // Normalize per-line spacing but preserve new lines.
  const lines = String(raw || '').split('\n')
    .map(l => l.replace(/\s+/g, ' ').trimEnd());

  // Rebuild, keeping intentional blank lines.
  let out = lines.join('\n').trim();

  // Unify bullet markers.
  out = out
    .replace(/^\s*[-–—]\s+/gm, '• ')
    .replace(/^\s*[•·]\s*/gm, '• ');

  // Remove excessive empty lines (keep максимум 2 подряд).
  out = out.replace(/\n{3,}/g, '\n\n');
  return out.trim();
}

export function stripBrandFromTitle(title, brand){
  let s = String(title || '');
  const b = String(brand || '').trim();
  if (!s || !b) return s;
  const esc = b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Remove brand as a standalone word, keep series words.
  s = s.replace(new RegExp(`\\b${esc}\\b`, 'gi'), ' ');
  s = s
    .replace(/\s*,\s*/g, ', ')
    .replace(/,\s*,+/g, ', ')
    .replace(/[\s,]+$/g, '')
    .replace(/^[\s,]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  // Clean up dangling commas.
  s = s.replace(/^,\s*/g, '').replace(/\s*,\s*$/g, '').trim();
  return s;
}

// A display-oriented title: clean + remove obvious brand duplication.
export function displayTitle(p){
  const base = String(p?.fullTitle || p?.title || '');
  const noBrand = stripBrandFromTitle(base, p?.brand);
  return cleanTitle(noBrand || base);
}

export function buildShortDescription(p){
  const d = cleanText(p?.description || '');
  if (d) return d;

  // Fallback: build from variants info.
  const vars = Array.isArray(p?.variants) ? p.variants : [];
  const sizes = Array.from(new Set(vars.map(v => (v?.size || '').trim()).filter(Boolean)));
  const colors = Array.from(new Set(vars.map(v => (v?.color || '').trim()).filter(Boolean)));
  const parts = [];
  if (sizes.length) parts.push(`Розміри: ${sizes.slice(0, 6).join(', ')}${sizes.length > 6 ? '…' : ''}`);
  if (colors.length) parts.push(`Кольори: ${colors.slice(0, 6).join(', ')}${colors.length > 6 ? '…' : ''}`);
  return parts.join(' · ');
}
