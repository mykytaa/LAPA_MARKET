// Robust image helpers (works with calls primaryImage(p) and primaryImage(storeId,p))
const API_BASE = (import.meta.env?.VITE_API_URL || (
  (typeof window !== 'undefined' && window.location)
    ? `${window.location.protocol}//${window.location.hostname}:8787`
    : 'http://localhost:8787'
)).replace(/\/$/, '');

function maybeProxy(u){
  if(!u || typeof u !== 'string') return u;
  // If it's already proxied as a relative URL, make it absolute to the API origin.
  // Otherwise the Parcel dev server (1234) will return index.html (text/html) and images will be broken.
  if(u.startsWith('/img?url=')) return `${API_BASE}${u}`;
  if(!/^https?:\/\//i.test(u)) return u;
  try{
    const url = new URL(u);
    if(url.hostname === 'b2b.collar.com'){
      return `${API_BASE}/img?url=${encodeURIComponent(u)}`;
    }
  }catch(e){}
  return u;
}

// Exported so other components (e.g. ProductModal variants) can normalize
// imported image strings like "/img?url=..." to the API origin.
export function absImage(u){
  return maybeProxy(u);
}


export function primaryImages(a, b){
  let storeId = 'cats';
  let p = null;

  if (a && typeof a === 'object' && !Array.isArray(a)){
    p = a;
    storeId = p?.__storeId || p?.storeId || 'cats';
  } else {
    storeId = a || 'cats';
    p = b;
  }

  const raw = p?.images;
  const list = Array.isArray(raw)
    ? raw.map(x => (typeof x === 'string' ? x : (x?.url || x?.src || ''))).filter(Boolean).map(maybeProxy)
    : (p?.image ? [maybeProxy(p.image)] : []);

  // Fallback as inline SVG (avoids missing local files => Parcel returning HTML)
  const fallbackSvg = storeId === 'dogs'
    ? `data:image/svg+xml,${encodeURIComponent(`
      <svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
        <rect width="100%" height="100%" fill="#f4f4f5"/>
        <circle cx="320" cy="220" r="86" fill="#111827" opacity="0.10"/>
        <path d="M260 325c0-45 35-82 60-82s60 37 60 82" fill="#111827" opacity="0.18"/>
        <text x="50%" y="78%" text-anchor="middle" font-family="ui-sans-serif,system-ui" font-size="18" fill="#111827" opacity="0.65">DOG IMAGE</text>
      </svg>
    `)}`
    : `data:image/svg+xml,${encodeURIComponent(`
      <svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
        <rect width="100%" height="100%" fill="#f4f4f5"/>
        <circle cx="320" cy="220" r="86" fill="#111827" opacity="0.10"/>
        <path d="M280 200l-18-30 22-18 18 30zm80 0l18-30-22-18-18 30z" fill="#111827" opacity="0.18"/>
        <text x="50%" y="78%" text-anchor="middle" font-family="ui-sans-serif,system-ui" font-size="18" fill="#111827" opacity="0.65">CAT IMAGE</text>
      </svg>
    `)}`;

  return list.length ? list : [fallbackSvg];
}

export function primaryImage(a, b){
  return primaryImages(a, b)[0];
}
