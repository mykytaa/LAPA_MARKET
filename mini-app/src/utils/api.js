const guessApiBase = () => {
  try {
    const host = window.location.hostname || 'localhost';
    return `http://${host}:8787`;
  } catch (e) {
    return 'http://localhost:8787';
  }
};

const API_BASE = guessApiBase();

async function getJson(path) {
  const url = path.startsWith('http') ? path : (API_BASE + path);
  const r = await fetch(url, { credentials: 'omit' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return await r.json();
}

async function postJson(path, body) {
  const url = path.startsWith('http') ? path : (API_BASE + path);
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
    credentials: 'omit'
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return await r.json();
}

export const api = {
  ui: () => getJson('/api/ui'),
  stores: () => getJson('/api/stores'),
  categories: (storeId) => getJson('/api/categories?storeId=' + encodeURIComponent(storeId || '')),
  chips: (storeId) => getJson('/api/chips?storeId=' + encodeURIComponent(storeId || '')),
  products: ({ storeId, categoryId, q, id } = {}) => {
    const p = new URLSearchParams();
    if (storeId) p.set('storeId', storeId);
    if (categoryId) p.set('categoryId', categoryId);
    if (q) p.set('q', q);
    if (id) p.set('id', id);
    const qs = p.toString();
    return getJson('/api/products' + (qs ? `?${qs}` : ''));
  },
  product: (storeId, id) => getJson('/api/products?storeId=' + encodeURIComponent(storeId || '') + '&id=' + encodeURIComponent(id || '')),
  similar: (storeId, id) => getJson('/api/similar?storeId=' + encodeURIComponent(storeId || '') + '&id=' + encodeURIComponent(id || '')),
  catalog: (storeId) => getJson('/api/catalog/' + encodeURIComponent(storeId || 'cats')),

  // --- Interactive ---
  interactivePosts: ({ status='approved', offset=0, limit=12, userId } = {}) => {
    const p = new URLSearchParams();
    if (status) p.set('status', status);
    p.set('offset', String(offset || 0));
    p.set('limit', String(limit || 12));
    if (userId) p.set('userId', String(userId));
    return getJson('/api/interactive/posts?' + p.toString());
  },
  interactivePost: ({ id, userId } = {}) => {
    const p = new URLSearchParams();
    if (id) p.set('id', String(id));
    if (userId) p.set('userId', String(userId));
    return getJson('/api/interactive/post?' + p.toString());
  },
  interactiveTop: ({ userId } = {}) => {
    const p = new URLSearchParams();
    if (userId) p.set('userId', String(userId));
    return getJson('/api/interactive/top?' + p.toString());
  },
  interactiveCreatePost: (payload) => postJson('/api/interactive/create', payload),
  interactiveLikePost: (payload) => postJson('/api/interactive/like', payload),
  interactiveAddComment: (payload) => postJson('/api/interactive/comment', payload),
  interactiveLikeComment: (payload) => postJson('/api/interactive/comment-like', payload),
};

export const API_BASE_URL = API_BASE;

// Nova Poshta helpers (used by Cart.jsx)
export const np = {
  cities: (query) => getJson('/api/np/cities?query=' + encodeURIComponent(query || '')),
  warehouses: ({ cityRef, query, kind } = {}) => {
    const p = new URLSearchParams();
    if (cityRef) p.set('cityRef', cityRef);
    if (query) p.set('query', query);
    if (kind) p.set('kind', kind);
    const qs = p.toString();
    return getJson('/api/np/warehouses' + (qs ? `?${qs}` : ''));
  },
  streets: ({ cityRef, query } = {}) => {
    const p = new URLSearchParams();
    if (cityRef) p.set('cityRef', cityRef);
    if (query) p.set('query', query);
    const qs = p.toString();
    return getJson('/api/np/streets' + (qs ? `?${qs}` : ''));
  },
};
