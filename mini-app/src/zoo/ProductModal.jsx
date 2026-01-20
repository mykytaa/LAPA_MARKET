import { useEffect, useMemo, useState } from 'react';
import { api } from '../utils/api';
import { openManager } from '../utils/openManager';
import { primaryImages, absImage } from './utils/images';
import { cleanTitle, buildShortDescription, cleanText, cleanMultilineText, displayTitle } from './utils/text';
import ImageViewer from './ImageViewer';

function normalizeVariants(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  if (!arr.length) return [];

  const parseNum = (val) => {
    if (val == null) return NaN;
    const s = String(val).replace(/\s/g, '').replace(',', '.');
    const m = s.match(/-?[0-9]+(\.[0-9]+)?/);
    if (!m) return NaN;
    const n = Number(m[0]);
    return Number.isFinite(n) ? n : NaN;
  };
  // If variants are strings (legacy), treat as labels.
  if (typeof arr[0] === 'string') {
    return arr.map((s, idx) => ({
      id: String(s || idx),
      label: String(s || `Варіант ${idx + 1}`),
      price: NaN,
      oldPrice: null,
      stock: null,
      images: [],
      raw: s,
    }));
  }
  return arr.map((v, idx) => {
    const size = v?.size ? String(v.size).trim() : '';
    const color = v?.color ? String(v.color).trim() : '';
    const label = [size, color].filter(Boolean).join(' / ') || 'Стандарт';
    const imgs = Array.isArray(v?.images) ? v.images.map(x => (typeof x === 'string' ? x : (x?.url || x?.src || ''))).filter(Boolean) : [];
    return {
      id: String(v?.sku || v?.id || idx),
      sku: v?.sku != null ? String(v.sku) : null,
      size: size || null,
      color: color || null,
      label,
      price: (() => {
        const p = parseNum(v?.price ?? v?.special_price ?? v?.sale_price ?? v?.promoPrice);
        return Number.isFinite(p) ? p : NaN;
      })(),
      oldPrice: (() => {
        const op = parseNum(v?.oldPrice ?? v?.oldprice ?? v?.old_price ?? v?.regular_price ?? v?.regularPrice ?? v?.price_old);
        return Number.isFinite(op) && op > 0 ? op : null;
      })(),
      stock: v?.stock != null && Number.isFinite(Number(v.stock)) ? Number(v.stock) : null,
      images: imgs,
      raw: v,
    };
  });
}

function fmtMoney(n) {
  const x = Number(n || 0);
  return Number.isFinite(x) ? Math.round(x) : 0;
}

export default function ProductModal({ product, managerLink, onClose, onAddToCart, onOpenProduct }) {
  const open = !!product;
  const storeId = product?.__storeId || product?.storeId || 'cats';

  const variants = useMemo(() => normalizeVariants(product?.variants), [product?.variants]);
  const [variantId, setVariantId] = useState(null);
  const [sizeSel, setSizeSel] = useState(null);
  const [colorSel, setColorSel] = useState(null);

  const sizeOrder = (s) => {
    if (!s) return 9999;
    const u = String(s).trim().toUpperCase();
    const map = { XXXS: 0, XXS: 1, XS: 2, S: 3, M: 4, L: 5, XL: 6, XXL: 7, XXXL: 8, '4XL': 9, '5XL': 10 };
    const m = u.match(/^(XXXS|XXS|XS|S|M|L|XL|XXL|XXXL|4XL|5XL)\s*(\d{1,3})$/);
    if (m) return (map[m[1]] ?? 50) * 1000 + Number(m[2] || 0);
    if (/^\d+$/.test(u)) return 450 * 1000 + Number(u);
    return (map[u] ?? 500) * 1000;
  };

  useEffect(() => {
    if (!open) return;
    // Default = cheapest variant (so modal price matches card "від ..." / мін. ціна)
    let bestId = variants[0]?.id ?? null;
    let bestPrice = Number.isFinite(variants[0]?.price) ? Number(variants[0].price) : Infinity;
    for (const v of variants) {
      const p = Number(v?.price);
      if (Number.isFinite(p) && p < bestPrice) {
        bestPrice = p;
        bestId = v?.id ?? bestId;
      }
    }
    setVariantId(bestId);
    const v0 = variants.find(v => String(v.id) === String(bestId)) || variants[0] || null;
    setSizeSel(v0?.size || null);
    setColorSel(v0?.color || null);
  }, [open, product?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const variant = useMemo(() => {
    if (!variants.length) return null;
    const found = variants.find(v => String(v.id) === String(variantId));
    return found || variants[0] || null;
  }, [variants, variantId]);

  const sizes = useMemo(() => {
    const set = new Set();
    for (const v of variants) if (v?.size) set.add(String(v.size));
    return Array.from(set).sort((a, b) => sizeOrder(a) - sizeOrder(b));
  }, [variants]);

  const colors = useMemo(() => {
    const set = new Set();
    for (const v of variants) if (v?.color) set.add(String(v.color));
    return Array.from(set).sort((a, b) => String(a).localeCompare(String(b), 'uk', { sensitivity: 'base' }));
  }, [variants]);

  const pickVariant = (nextSize, nextColor) => {
    const s = nextSize ?? null;
    const c = nextColor ?? null;
    // 1) Exact match
    let found = variants.find(v => (s ? v?.size === s : !v?.size) && (c ? v?.color === c : !v?.color));
    // 2) Match by size + any color
    if (!found && s) found = variants.find(v => v?.size === s && (!c || v?.color === c)) || variants.find(v => v?.size === s);
    // 3) Match by color + any size
    if (!found && c) found = variants.find(v => v?.color === c && (!s || v?.size === s)) || variants.find(v => v?.color === c);
    // 4) Fallback: cheapest
    if (!found) {
      let best = variants[0] || null;
      let bestPrice = Number.isFinite(variants?.[0]?.price) ? Number(variants[0].price) : Infinity;
      for (const v of variants) {
        const p = Number(v?.price);
        if (Number.isFinite(p) && p < bestPrice) { bestPrice = p; best = v; }
      }
      found = best;
    }
    if (found) {
      setVariantId(found.id);
      setSizeSel(found.size || s || null);
      setColorSel(found.color || c || null);
    }
  };

  const baseImages = useMemo(() => primaryImages(storeId, product), [storeId, product]);
  const images = ((variant?.images && variant.images.length) ? variant.images : baseImages).map(absImage);

  const [imgIdx, setImgIdx] = useState(0);
  useEffect(() => { setImgIdx(0); }, [product?.id, variantId]);

  const [viewerOpen, setViewerOpen] = useState(false);

  const [similar, setSimilar] = useState([]);

  useEffect(() => {
    if (!open || !product?.id) return;
    let alive = true;

    (async () => {
      try {
        // Similar = same category within same store
        const res = await api.products({ storeId, categoryId: product?.categoryId });
        const list = Array.isArray(res) ? res : (res?.products || res?.items || []);
        const out = [];
        const seen = new Set();
        for (const x of (list || [])) {
          if (!x || !x.id || String(x.id) === String(product.id)) continue;
          const key = String(x?.title || x?.fullTitle || '').toLowerCase().replace(/\s+/g, ' ').trim();
          if (!key || seen.has(key)) continue;
          seen.add(key);
          out.push({ ...x, __storeId: storeId });
          if (out.length >= 4) break;
        }

        if (alive) setSimilar(out);
      } catch (e) {
        if (alive) setSimilar([]);
      }
    })();

    return () => { alive = false; };
  }, [open, product?.id, storeId, product?.categoryId]);

  if (!open) return null;

  // Display title: clean + remove duplicate brand tokens (brand is shown in meta/description instead)
  const title = displayTitle(product);

  // Description: preserve line breaks and bullet points from XLSX/XML.
  const rawDesc = (product?.description || product?.desc || '').toString();
  const cleanedDesc = cleanMultilineText(rawDesc);
  const fallbackDesc = buildShortDescription(product);
  const description = cleanedDesc || fallbackDesc;

  // Small meta line inside the description section
  const descMeta = (() => {
    const parts = [];
    if (product?.brand) parts.push(`Бренд: ${product.brand}`);
    if (product?.kind) parts.push(`Вид: ${product.kind}`);
    if (product?.material) parts.push(`Матеріал: ${product.material}`);
    if (product?.series) parts.push(`Серія: ${product.series}`);
    return parts.join(' • ');
  })();
  const priceNum = Number.isFinite(variant?.price) ? Number(variant.price) : Number(product?.price || 0);
  const price = fmtMoney(priceNum);

  // Promo/discount logic (simple and reliable):
  // Use variant.oldPrice when present, otherwise product.oldPrice.
  const vOldNum = Number(variant?.oldPrice || 0);
  const pOldNum = Number(product?.oldPrice || 0);
  const oldNum = (Number.isFinite(vOldNum) && vOldNum > 0) ? vOldNum : ((Number.isFinite(pOldNum) && pOldNum > 0) ? pOldNum : 0);
  const oldPrice = fmtMoney(oldNum);
  const hasDiscount = oldNum > 0 && oldNum > priceNum;

  const addToCart = () => {
    const selected = variant ? {
      id: variant.id,
      label: variant.label,
      sku: variant.sku,
      size: variant.size,
      color: variant.color
    } : null;

    onAddToCart?.({
      ...product,
      __storeId: storeId,
      storeId,
      price,
      oldPrice: hasDiscount ? oldPrice : null,
      // For UI consistency
      toastTitle: product?.title,
      selectedVariant: selected,
      selectedVariantId: selected?.id || null,
      selectedVariantLabel: selected?.label || null,
      // Keep images array for cart preview
      images: images,
      image: images?.[0] || product?.image
    });

    // Close modal after adding (so the toast is visible and UX matches catalog)
    onClose?.();
  };

  const askManager = () => {
    const vLabel = variant?.label ? ` (${variant.label})` : '';
    const msg = `Хочу замовити: ${title}${vLabel} — ${price} ₴`;
    openManager(managerLink, msg);
  };

  return (
    <div className="pm-overlay" onMouseDown={(e) => {
      if (e.target === e.currentTarget) onClose?.();
    }}>
      <div className="pm-sheet" style={{ display: 'flex', flexDirection: 'column' }}>
        <div className="pm-header">
          <div className="pm-title">{title}</div>
          <button className="pm-close" onClick={() => onClose?.()}>✕</button>
        </div>

        <div className="pm-body" style={{ overflow: 'auto' }}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div className="pm-gallery">
              <img
                src={images?.[imgIdx] || images?.[0]}
                alt=""
                className="pm-mainImg"
                onClick={() => setViewerOpen(true)}
                onError={(e) => {
                  e.currentTarget.src = (storeId === 'dogs') ? '/img/zoo/dog.jpg' : '/img/zoo/cat.jpg';
                }}
              />
              {images && images.length > 1 ? (
                <div className="pm-thumbs">
                  {images.slice(0, 8).map((u, idx) => (
                    <button
                      key={u + idx}
                      onClick={() => setImgIdx(idx)}
                      className={"pm-thumb" + (idx === imgIdx ? " is-active" : "")}
                    >
                      <img src={u} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <ImageViewer
              open={viewerOpen}
              images={images}
              index={imgIdx}
              onClose={() => setViewerOpen(false)}
              onIndex={(i) => setImgIdx(i)}
            />

            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
              <div style={{ fontWeight: 900, fontSize: 18 }}>{price} ₴</div>
              {hasDiscount ? (
                <div style={{ opacity: .6, textDecoration: 'line-through' }}>{oldPrice} ₴</div>
              ) : null}
            </div>

            <div style={{ fontSize: 12, opacity: .65 }}>
              Артикул: <span style={{ fontWeight: 800 }}>{variant?.sku || product?.sku || '—'}</span>
            </div>

            {variants.length ? (
              <div className="pm-variants">
                {sizes.length > 1 ? (
                  <label className="zoo-selectRow">
                    <div className="zoo-selectLabel">Розмір</div>
                    <div className="zoo-selectWrap">
                      <select
                        className="zoo-select"
                        value={String(sizeSel || '')}
                        onChange={(e) => pickVariant(e.target.value || null, colorSel)}
                      >
                        <option value="">Оберіть розмір</option>
                        {sizes.map(s => (<option key={s} value={s}>{s}</option>))}
                      </select>
                      <span className="zoo-selectArrow">▾</span>
                    </div>
                  </label>
                ) : null}

                {colors.length > 1 ? (
                  <label className="zoo-selectRow">
                    <div className="zoo-selectLabel">Колір</div>
                    <div className="zoo-selectWrap">
                      <select
                        className="zoo-select"
                        value={String(colorSel || '')}
                        onChange={(e) => pickVariant(sizeSel, e.target.value || null)}
                      >
                        <option value="">Оберіть колір</option>
                        {colors.map(c => (<option key={c} value={c}>{c}</option>))}
                      </select>
                      <span className="zoo-selectArrow">▾</span>
                    </div>
                  </label>
                ) : null}
              </div>
            ) : null}

            {(description || descMeta) ? (
              <div className="pm-descBox">
                <div className="pm-descTitle">Опис</div>
                {descMeta ? <div className="pm-descMeta">{descMeta}</div> : null}
                {description ? <div className="pm-descText">{description}</div> : null}
              </div>
            ) : null}

            {similar && similar.length ? (
              <div style={{ marginTop: 6 }}>
                <div style={{ fontWeight: 900, marginBottom: 10 }}>Схожі товари</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                  {similar.slice(0, 2).map(p => (
                    <button
                      key={p.id}
                      onClick={() => onOpenProduct?.(p)}
                      style={{
                        textAlign: 'left',
                        border: '1px solid var(--line)',
                        borderRadius: 16,
                        background: '#fff',
                        overflow: 'hidden',
                        cursor: 'pointer',
                        padding: 0
                      }}
                    >
                      <div style={{ display: 'flex', gap: 10, padding: 10 }}>
                        <img
                          src={primaryImages(storeId, p)[0]}
                          alt=""
                          style={{ width: 48, height: 48, borderRadius: 14, objectFit: 'cover', background: 'var(--bg)', border: '1px solid var(--line)' }}
                          onError={(e) => { e.currentTarget.src = (storeId === 'dogs') ? '/img/zoo/dog.jpg' : '/img/zoo/cat.jpg'; }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{
                            fontWeight: 900,
                            fontSize: 13,
                            lineHeight: '16px',
                            display: '-webkit-box',
                            WebkitBoxOrient: 'vertical',
                            WebkitLineClamp: 2,
                            overflow: 'hidden'
                          }}>
                            {displayTitle(p)}
                          </div>
                          <div style={{ marginTop: 6, fontWeight: 900 }}>{fmtMoney(p.price)} ₴</div>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="pm-footer">
          <div className="pm-actions">
            <button className="zoo-btn zoo-btn--primary" onClick={addToCart}>Додати в кошик</button>
            <button className="zoo-btn" onClick={askManager}>Написати менеджеру</button>
          </div>
        </div>
      </div>
    </div>
  );
}
