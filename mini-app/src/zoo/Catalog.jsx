import { useEffect, useMemo, useState } from 'react';
import { primaryImage } from './utils/images';
import { api } from '../utils/api';
import { cleanTitle, buildShortDescription } from './utils/text';

function flattenCats(tree = [], parentId = null, depth = 0, trail = []) {
  const out = [];
  for (const c of (tree || [])) {
    const t = String(c?.title || '').trim();
    const id = String(c?.id || '').trim();
    if (!id) continue;
    const nextTrail = [...trail, t || id];
    out.push({ id, title: t || id, parentId, depth, trail: nextTrail, raw: c });
    if (Array.isArray(c.children) && c.children.length) {
      out.push(...flattenCats(c.children, id, depth + 1, nextTrail));
    }
  }
  return out;
}

function collectDescendants(tree = [], map = new Map(), parentTrail = []) {
  for (const c of (tree || [])) {
    const id = String(c?.id || '').trim();
    if (!id) continue;
    const kids = [];
    const stack = [...(c.children || [])];
    while (stack.length) {
      const x = stack.pop();
      const xid = String(x?.id || '').trim();
      if (xid) kids.push(xid);
      if (Array.isArray(x?.children)) stack.push(...x.children);
    }
    map.set(id, new Set([id, ...kids]));
    if (Array.isArray(c.children) && c.children.length) collectDescendants(c.children, map, [...parentTrail, id]);
  }
  return map;
}

function isSale(p) {
  const price = Number(p?.price || 0);
  const oldPrice = Number(p?.oldPrice || 0);
  const badge = String(p?.badge || '').toLowerCase();
  return (oldPrice > price && price > 0) || ['sale', 'promo', 'discount', 'акція'].includes(badge) || p?.isPromo === true;
}

function hasPriceRange(p) {
  const vs = Array.isArray(p?.variants) ? p.variants : [];
  const prices = vs.map(v => Number(v?.price)).filter(n => Number.isFinite(n));
  if (prices.length < 2) return false;
  // treat as range only if prices are truly different
  const rounded = prices.map(x => Math.round(x));
  return new Set(rounded).size > 1;
}
function isNew(p) {
  const badge = String(p?.badge || '').toLowerCase();
  return ['new', 'новинка'].includes(badge) || p?.isNew === true;
}
function isHit(p) {
  const badge = String(p?.badge || '').toLowerCase();
  return ['popular', 'hit', 'хіт', 'top'].includes(badge);
}

function SkeletonGrid({ count = 8 }) {
  const items = Array.from({ length: count });
  return (
    <div className="zoo-grid" style={{ marginTop: 14 }}>
      {items.map((_, i) => (
        <div key={i} className="zoo-skelCard">
          <div className="zoo-skel zoo-skelImg" />
          <div className="zoo-skelPad">
            <div className="zoo-skel zoo-skelLine lg" />
            <div className="zoo-skel zoo-skelLine md" />
            <div className="zoo-skelRow">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="zoo-skel zoo-skelLine sm" />
                <div className="zoo-skel zoo-skelLine sm" style={{ width: '56%' }} />
              </div>
              <div className="zoo-skel zoo-skelBtn" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function SkeletonCats({ count = 10 }) {
  const items = Array.from({ length: count });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
      {items.map((_, i) => (
        <div key={i} className="zoo-skel zoo-skelPill" style={{ width: `${70 + (i % 3) * 10}%` }} />
      ))}
    </div>
  );
}

export default function Catalog({ store, onBack, onOpenProduct, onAddToCart }) {
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [chipsCfg, setChipsCfg] = useState([]);

  const [activeCatId, setActiveCatId] = useState(null); // null = all
  const [chip, setChip] = useState('all'); // all | sale | new | hit | stock
  const [q, setQ] = useState('');
  const [showCats, setShowCats] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const catsFlat = useMemo(() => flattenCats(categories), [categories]);
  const catById = useMemo(() => {
    const m = new Map();
    for (const c of catsFlat) m.set(c.id, c);
    return m;
  }, [catsFlat]);

  const descendants = useMemo(() => collectDescendants(categories), [categories]);

  const activeCat = activeCatId ? (catById.get(activeCatId) || null) : null;
  const activeCatLabel = activeCat ? activeCat.trail.join(' › ') : 'Всі товари';

  const chips = useMemo(() => {
    const base = [{ id: 'all', label: 'Усі', mode: 'all' }];
    const cfg = (chipsCfg || []).map(c => ({
      id: String(c?.id || '').trim(),
      label: String(c?.label || '').trim() || String(c?.title || '').trim() || String(c?.id || ''),
      mode: String(c?.mode || 'tag')
    })).filter(x => x.id && x.id !== 'all');
    return [...base, ...cfg];
  }, [chipsCfg]);

  const reload = async () => {
    let mounted = true;
    try {
      setError('');
      setLoading(true);

      const [cRes, pRes, chRes] = await Promise.all([
        api.categories(store.id),
        api.products({ storeId: store.id }),
        api.chips(store.id)
      ]);

      const cats = Array.isArray(cRes?.categories) ? cRes.categories : [];
      const prods = Array.isArray(pRes?.products) ? pRes.products : [];

      if (!mounted) return () => {};
      setCategories(cats);
      setProducts(prods);
      const ch = Array.isArray(chRes?.chips) ? chRes.chips : [];
      setChipsCfg(ch);

      // reset filters when store changed / reloaded
      setActiveCatId(null);
      setChip('all');
      setQ('');
    } catch (e) {
      console.error(e);
      if (mounted) setError('Не вдалося завантажити каталог. Перевір інтернет і спробуй ще раз.');
    } finally {
      if (mounted) setLoading(false);
    }
    return () => { mounted = false; };
  };

  useEffect(() => {
    let disposed = false;
    (async () => {
      const disposer = await reload();
      if (disposed && typeof disposer === 'function') disposer();
    })();
    return () => { disposed = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.id]);

  const filtered = useMemo(() => {
    let list = (products || []).filter(p => p?.published !== false && p?.isActive !== false);

    // category filter (include descendants)
    if (activeCatId) {
      const set = descendants.get(activeCatId);
      if (set && set.size) list = list.filter(p => set.has(String(p?.categoryId || '')));
      else list = list.filter(p => String(p?.categoryId || '') === activeCatId);
    }    // chips
    const chipDef = chips.find(c => c.id === chip) || null;
    if (chipDef && chipDef.id !== 'all') {
      if (chipDef.mode === 'sale') list = list.filter(isSale);
      else if (chipDef.mode === 'new') list = list.filter(isNew);
      else if (chipDef.mode === 'hit') list = list.filter(isHit);
      else if (chipDef.mode === 'stock') list = list.filter(p => p?.inStock !== false);
      else {
        // tag mode: product.tags or product.chips
        list = list.filter(p => {
          const arr = Array.isArray(p?.tags) ? p.tags : (Array.isArray(p?.chips) ? p.chips : []);
          return arr.map(String).includes(String(chipDef.id));
        });
      }
    }
// search
    const qq = q.trim().toLowerCase();
    if (qq) {
      list = list.filter(p => cleanTitle(p.title || '').toLowerCase().includes(qq));
    }

    // sort: title then price
    list = [...list].sort((a, b) => {
      const at = String(a?.title || '').toLowerCase();
      const bt = String(b?.title || '').toLowerCase();
      if (at < bt) return -1;
      if (at > bt) return 1;
      return Number(a?.price || 0) - Number(b?.price || 0);
    });

    return list;
  }, [products, activeCatId, descendants, chip, q]);

  const resetFilters = () => {
    setActiveCatId(null);
    setChip('all');
    setQ('');
  };

  return (
    <div style={{ padding: 16, paddingBottom: 22 }}>
      <div className="zoo-stickyHeader">
        {/* Top bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button onClick={onBack} className="zoo-btn" style={{ width: 46, height: 46 }} aria-label="Назад" title="Назад">
            ←
          </button>

          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Пошук товарів…"
            style={{
              flex: 1,
              height: 46,
              borderRadius: 14,
              border: '1px solid rgba(15, 23, 42, .12)',
              padding: '0 12px',
              fontWeight: 800,
              background: 'rgba(255,255,255,.92)',
              outline: 'none'
            }}
          />
        </div>

        {/* Category selector + store */}
        <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={{ fontSize: 12, opacity: .65 }}>Категорія</div>
            <button
              type="button"
              onClick={() => setShowCats(true)}
              className="zoo-input"
              style={{
                height: 44,
                borderRadius: 14,
                border: '1px solid rgba(0,0,0,.08)',
                padding: '0 12px',
                fontWeight: 800,
                background: 'rgba(255,255,255,.92)',
                outline: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                minWidth: 240
              }}
            >
              <span style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{activeCatLabel}</span>
              <span style={{ opacity: .65 }}>▾</span>
            </button>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 12, opacity: .65 }}>Магазин</div>
            <div style={{ fontWeight: 900 }}>
              {store?.emoji ? `${store.emoji} ` : ''}{store?.name || store?.title || store?.id}
            </div>
          </div>
        </div>

        {/* Chips */}
        <div className="zoo-chips" style={{ marginTop: 12 }}>

          {chips.map(c => (
            <button
              key={c.id}
              className={'zoo-chip' + (chip === c.id ? ' zoo-chip--active' : '')}
              onClick={() => setChip(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {/* Products */}
      {error ? (
        <div className="zoo-banner">
          <div style={{ fontWeight: 900 }}>Помилка завантаження</div>
          <div style={{ marginTop: 4, fontSize: 13, lineHeight: '18px' }}>{error}</div>
          <div style={{ marginTop: 10, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="zoo-btn zoo-btn--primary" style={{ padding: '10px 12px', borderRadius: 12 }} onClick={() => reload()}>Спробувати ще</button>
            <button className="zoo-btn" style={{ padding: '10px 12px', borderRadius: 12 }} onClick={resetFilters}>Скинути фільтри</button>
          </div>
        </div>
      ) : loading ? (
        <SkeletonGrid count={8} />
      ) : filtered.length ? (
        <div className="zoo-grid" style={{ marginTop: 14 }}>
          {filtered.map(p => (
            <div key={p.id} className="zoo-card" onClick={() => onOpenProduct(p)}>
              <div style={{ position: 'relative' }}>
                <img
                  src={primaryImage(p)}
                  alt=""
                  style={{ width: '100%', height: 130, objectFit: 'cover', background: '#f2f2f2' }}
                  loading="lazy"
                />

                <div style={{ position: 'absolute', left: 10, top: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {isSale(p) ? <span className="zoo-badge">Акція</span> : null}
                  {isNew(p) ? <span className="zoo-badge">Новинка</span> : null}
                  {isHit(p) ? <span className="zoo-badge">Хіт</span> : null}
                </div>
              </div>

              <div className="zoo-cardBody">
                <div className="zoo-prodTitle">{cleanTitle(p.title || '')}</div>
                {buildShortDescription(p) ? (
                  <div className="zoo-prodDesc">{buildShortDescription(p)}</div>
                ) : null}

                <div className="zoo-cardBottom">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {Number(p.oldPrice || 0) > Number(p.price || 0) ? (
                      <div style={{ fontSize: 12, opacity: .55, textDecoration: 'line-through' }}>
                        {hasPriceRange(p) ? 'від ' : ''}{Number(p.oldPrice || 0)} ₴
                      </div>
                    ) : null}
                    <div className="zoo-cardPrice">{hasPriceRange(p) ? 'від ' : ''}{Number(p.price || 0)} ₴</div>
                  </div>

                  <button
                    className="zoo-btn zoo-btn--primary"
                    onClick={(e) => { e.stopPropagation(); onAddToCart(p); }}
                    style={{ padding: '10px 12px', borderRadius: 12 }}
                  >
                    Додати
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="zoo-empty">
          <h4>Нічого не знайдено</h4>
          <p>Спробуй змінити категорію, чипи або пошук.</p>
          <div style={{ marginTop: 12, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="zoo-btn zoo-btn--primary" style={{ padding: '10px 12px', borderRadius: 12 }} onClick={resetFilters}>Скинути фільтри</button>
            <button className="zoo-btn" style={{ padding: '10px 12px', borderRadius: 12 }} onClick={() => reload()}>Оновити</button>
          </div>
        </div>
      )}

      {/* Categories modal */}
      {showCats ? (
        <div className="pm-overlay" onClick={() => setShowCats(false)}>
          <div className="pm-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="pm-header">
              <div className="pm-title">Категорії</div>
              <button className="pm-close" onClick={() => setShowCats(false)} aria-label="Закрити">×</button>
            </div>
            <div className="pm-body" style={{ paddingTop: 10 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button
                  className="zoo-btn"
                  style={{ justifyContent: 'flex-start', borderRadius: 14, border: '1px solid rgba(15,23,42,.10)', background: 'rgba(255,255,255,.95)' }}
                  onClick={() => { setActiveCatId(null); setShowCats(false); }}
                >
                  Всі товари
                </button>
                {renderCategoryButtons(categories, (id) => { setActiveCatId(id); setShowCats(false); })}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function renderCategoryButtons(tree, onPick, depth = 0) {
  const list = Array.isArray(tree) ? tree : [];
  if (!list.length) return null;
  return list.map((c) => (
    <div key={c.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <button
        className="zoo-btn"
        style={{
          justifyContent: 'flex-start',
          borderRadius: 14,
          border: '1px solid rgba(15,23,42,.10)',
          background: 'rgba(255,255,255,.95)',
          paddingLeft: 12 + depth * 14
        }}
        onClick={() => onPick(c.id)}
      >
        {c.title}
      </button>
      {Array.isArray(c.children) && c.children.length ? renderCategoryButtons(c.children, onPick, depth + 1) : null}
    </div>
  ));
}