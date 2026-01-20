function flatCats(tree = [], parent = null, out = []) {
  for (const c of (tree || [])) {
    const id = String(c?.id || '').trim();
    if (!id) continue;
    const kids = Array.isArray(c.children) ? c.children : [];
    out.push({ id, parent, children: kids.map(x => String(x?.id || '').trim()).filter(Boolean) });
    if (kids.length) flatCats(kids, id, out);
  }
  return out;
}

function descendants(tree, rootId) {
  const nodes = flatCats(tree);
  const childrenMap = new Map();
  for (const n of nodes) {
    const key = n.parent || '__root__';
    if (!childrenMap.has(key)) childrenMap.set(key, []);
    childrenMap.get(key).push(n.id);
  }
  const out = new Set();
  const stack = [rootId];
  while (stack.length) {
    const cur = stack.pop();
    const kids = childrenMap.get(cur) || [];
    for (const k of kids) {
      if (out.has(k)) continue;
      out.add(k);
      stack.push(k);
    }
  }
  return out;
}

export function bestPromo(promos) {
  return (promos || [])
    .filter(p => p && p.active !== false)
    .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0))[0] || null;
}

export function matchPromoToProduct(promo, product, catsTree) {
  if (!promo || promo.active === false) return false;
  const mode = promo.mode || 'all';
  if (mode === 'all') return true;

  if (mode === 'products') {
    const ids = Array.isArray(promo.productIds) ? promo.productIds.map(String) : [];
    return ids.includes(String(product.id));
  }

  if (mode === 'category') {
    const catId = String(product.categoryId || '').trim();
    if (!catId) return promo.includeUncategorized !== false;

    const cids = Array.isArray(promo.categoryIds) ? promo.categoryIds.map(String) : [];
    if (cids.includes(catId)) return true;

    if (promo.includeSubcategories) {
      for (const root of cids) {
        const ds = descendants(catsTree || [], root);
        if (ds.has(catId)) return true;
      }
    }
  }
  return false;
}

export function applyPromoToProduct(product, promos, catsTree) {
  const p = { ...product };
  const matched = (promos || []).filter(pr => matchPromoToProduct(pr, p, catsTree));
  const promo = bestPromo(matched);
  if (!promo) return p;

  const base = Number(p.price) || 0;
  let final = base;

  const type = promo.type || 'percent';
  const val = Number(promo.value) || 0;

  if (type === 'percent') final = Math.round(base * (1 - val / 100));
  if (type === 'fixed') final = Math.max(0, base - val);
  if (type === 'setPrice') final = Math.max(0, val);

  return {
    ...p,
    priceBase: base,
    oldPrice: base,
    price: final,
    promo: {
      id: promo.id,
      title: promo.title,
      type,
      value: val,
      priority: Number(promo.priority) || 0,
      mode: promo.mode || 'all'
    }
  };
}
