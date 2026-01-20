const DEFAULT_XML_URL = 'https://b2b.collar.com/data/b4bd3031bea436b0723f5fd0c10fa897.xml';
/**
 * Collar B2B XML importer -> admin-api/data/db.json
 *
 * Usage:
 *   node scripts/import_from_xml.cjs <xmlPathOrUrl> <dbJsonPath> <storeId|all>
 *
 * Examples:
 *   node scripts/import_from_xml.cjs "imports/collar.xml" "admin-api/data/db.json" all
 *   node scripts/import_from_xml.cjs "https://b2b.collar.com/data/b4bd3031bea436b0723f5fd0c10fa897.xml" "admin-api/data/db.json" cats
 *
 * What it does:
 * - Parses YML-like XML
 * - Builds categories
 * - Groups offers into products, creates variants (size/color)
 * - Saves image URLs directly (hotlink) into product.images / variant.images
 *
 * Notes:
 * - Store routing (when storeId=all): uses param "Улюбленці" / "Pets" and keywords (cats/dogs).
 */
const fs = require('fs');
const path = require('path');


async function readXmlSource(source){
  if(String(source||'').startsWith('http')){
    const res = await fetch(source, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/xml,text/xml,*/*' }});
    if(!res.ok) throw new Error('XML fetch failed: ' + res.status);
    return await res.text();
  }
  return fs.readFileSync(source, 'utf8');
}

const { XMLParser } = require('fast-xml-parser');

const DEFAULT_URL = 'https://b2b.collar.com/data/b4bd3031bea436b0723f5fd0c10fa897.xml';

async function fetchText(maybeUrl) {
  if (!maybeUrl) maybeUrl = DEFAULT_URL;
  if (/^https?:\/\//i.test(maybeUrl)) {
    const r = await fetch(maybeUrl, { headers: { 'user-agent': 'Mozilla/5.0' } });
    if (!r.ok) throw new Error(`Failed to fetch XML: HTTP ${r.status}`);
    return await r.text();
  }
  const p = path.resolve(process.cwd(), maybeUrl);
  return fs.readFileSync(p, 'utf8');
}

function arr(x) {
  if (!x) return [];
  return Array.isArray(x) ? x : [x];
}
function uniq(list) {
  const out = [];
  const s = new Set();
  for (const v of list || []) {
    const k = String(v || '').trim();
    if (!k) continue;
    if (s.has(k)) continue;
    s.add(k);
    out.push(k);
  }
  return out;
}
function toNumber(v, def = 0) {
  const n = Number(String(v ?? '').replace(',', '.').replace(/[^\d.\-]/g, ''));
  return Number.isFinite(n) ? n : def;
}
function normBaseName(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .trim();
}
function normGroupName(name) {
  let s = String(name || '').replace(/\u00A0/g, ' ');
  // drop bracketed dimensions like (ширина 9 мм)
  s = s.replace(/\([^)]*(?:мм|см|\bм\b|\bл\b|\bг\b|\bкг\b|\bml\b|\bl\b)[^)]*\)/ig, '');
  const parts = s.split(',').map(x => x.trim()).filter(Boolean);
  const drop = /(?:\b(?:д|ш|в|г)\b\s*\d+\s*мм)|(?:\d+\s*(?:мм|см|\bм\b|\bл\b|\bг\b|\bкг\b|\bml\b|\bl\b))|(?:\b(?:xs|s|m|l|xl|xxl)\b)/i;
  const kept = parts.filter(seg => !drop.test(seg));
  const base = (kept.length ? kept.join(', ') : s).trim();
  return normBaseName(base);
}
function pickParam(params, key) {
  const list = arr(params);
  const k = String(key || '').toLowerCase().trim();
  for (const p of list) {
    const name = String(p?.['@_name'] ?? p?.name ?? '').toLowerCase().trim();
    if (!name) continue;
    if (name === k) return String(p?.['#text'] ?? p?.value ?? p ?? '').trim();
  }
  // fallback: substring match
  for (const p of list) {
    const name = String(p?.['@_name'] ?? p?.name ?? '').toLowerCase().trim();
    if (name && name.includes(k)) return String(p?.['#text'] ?? p?.value ?? p ?? '').trim();
  }
  return '';
}

function cleanText(input) {
  let s = String(input || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // remove very odd symbols but keep common punctuation
  s = s.replace(/[\u0000-\u001F\u007F]/g, '');
  s = s.replace(/\s*[•·]+\s*/g, ' · ');
  s = s.replace(/\s*-\s*/g, ' - ');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

function cleanTitle(input) {
  let s = cleanText(input);
  // strip noisy codes at the end: "... (12345)" or "... [12345]"
  s = s.replace(/\s*[\[(]?#?\d{4,}[\])]?\s*$/g, '').trim();
  s = s.replace(/\s*[-–—]\s*$/g, '').trim();
  // keep letters/digits/space + a small punctuation set
  s = s.replace(/[^\p{L}\p{N}\s\.,\-\+%\/()'"’:&]/gu, ' ').replace(/\s+/g, ' ').trim();
  return s;
}

function buildDescriptionFromParams(paramsObj, variants) {
  const params = paramsObj && typeof paramsObj === 'object' ? paramsObj : {};
  const order = [
    'Бренд', 'Виробник', 'Країна',
    'Тип', 'Вид', 'Призначення', 'Матеріал', 'Склад',
    'Розмір', 'Вага', "Об\'єм", 'Колір'
  ];
  const lines = [];
  const seen = new Set();
  for (const k of order) {
    const v = params[k] || params[k.toLowerCase()] || '';
    const val = cleanText(v);
    if (!val) continue;
    const key = cleanText(k);
    const row = `${key}: ${val}`;
    if (seen.has(row)) continue;
    seen.add(row);
    lines.push(row);
    if (lines.length >= 6) break;
  }
  // fallback from variants
  if (lines.length < 2 && Array.isArray(variants) && variants.length) {
    const sizes = uniq(variants.map(v => v.size).filter(Boolean));
    const colors = uniq(variants.map(v => v.color).filter(Boolean));
    if (sizes.length) lines.push(`Розміри: ${sizes.slice(0, 8).join(', ')}`);
    if (colors.length) lines.push(`Кольори: ${colors.slice(0, 8).join(', ')}`);
  }
  return lines.join('\n');
}

function detectStoresFromPets(petsRaw) {
  const pets = String(petsRaw || '').toLowerCase();
  const targets = new Set();
  if (!pets) return [];
  if (pets.includes('кіт') || pets.includes('кот') || pets.includes('cat')) targets.add('cats');
  if (pets.includes('соб') || pets.includes('пес') || pets.includes('dog')) targets.add('dogs');
  return Array.from(targets);
}

function ensureStoresInDb(db) {
  db.stores = Array.isArray(db.stores) ? db.stores : [];
  const hasCats = db.stores.some(s => s?.id === 'cats');
  const hasDogs = db.stores.some(s => s?.id === 'dogs');
  if (!hasCats) db.stores.push({ id: 'cats', title: 'Коти' });
  if (!hasDogs) db.stores.push({ id: 'dogs', title: 'Собаки' });
}

(async function main(){
  const [,, xmlInArg, dbPathInArg, storeArg] = process.argv;
  const xmlIn = xmlInArg || DEFAULT_URL;
  const dbPathIn = dbPathInArg || 'admin-api/data/db.json';
  const storeId = storeArg || 'all';

  const dbPath = path.resolve(process.cwd(), dbPathIn);
  const xmlText = await fetchText(xmlIn);

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    textNodeName: '#text',
    allowBooleanAttributes: true,
  });
  const root = parser.parse(xmlText);

  const shop = root?.yml_catalog?.shop || root?.shop || root;
  const offers = arr(shop?.offers?.offer);
  const cats = arr(shop?.categories?.category);

  const catOut = cats
    .map(c => ({
      id: String(c?.['@_id'] ?? c?.id ?? ''),
      parentId: c?.['@_parentId'] ? String(c['@_parentId']) : (c?.parentId ? String(c.parentId) : ''),
      title: String(c?.['#text'] ?? c?.name ?? c?.title ?? '').trim() || String(c?.['@_name'] ?? '').trim(),
    }))
    .filter(c => c.id && c.title);

  function pushToGroup(map, offer, storeIdForThis) {
    const o = offer;
    const id = String(o?.['@_id'] ?? o?.id ?? '').trim();
    if (!id) return;

    const name = String(o?.name ?? o?.title ?? '').trim();
    if (!name) return;

    const vendorCode = String(o?.vendorCode ?? o?.vendor_code ?? '').trim();
    const baseKey = normGroupName(name) || normBaseName(name);
    const groupKey = baseKey || vendorCode || id;

    const price = toNumber(o?.price, 0);
    const oldPrice = toNumber(o?.oldprice ?? o?.oldPrice ?? '', 0);
    const categoryId = String(o?.categoryId ?? o?.category_id ?? '').trim();

    // Proxy remote images through our API endpoint to avoid CORS/CSP issues in Telegram WebView.
    // Image URLs from COLLAR are usually absolute; we wrap them into /img?url=...
    const proxify = (u) => {
      const s = String(u || '').trim();
      if (!s) return null;
      if (/^https?:\/\//i.test(s)) return `/img?url=${encodeURIComponent(s)}`;
      return s;
    };
    const pictures = uniq(arr(o?.picture).map(proxify).filter(Boolean));
    const url = String(o?.url ?? '').trim();

    const params = o?.param;
    const size = pickParam(params, 'size') || pickParam(params, 'розмір') || pickParam(params, 'размер');
    const color = pickParam(params, 'color') || pickParam(params, 'колір') || pickParam(params, 'цвет');

    const stock = (String(o?.available ?? o?.['@_available'] ?? 'true').toLowerCase() !== 'false')
      ? (toNumber(o?.quantity, 1) || 1)
      : 0;

    const variant = {
      sku: id,
      url,
      price,
      oldPrice: oldPrice > 0 ? oldPrice : undefined,
      stock,
      size: size || undefined,
      color: color || undefined,
      images: pictures.length ? pictures : undefined
    };

    const key = groupKey;
    const g = map.get(key) || {
      key,
      title: name,
      categoryId: categoryId || '',
      url: url || '',
      images: [],
      variants: [],
      params: {}
    };

    if (!g.title) g.title = name;
    if (!g.categoryId && categoryId) g.categoryId = categoryId;
    if (!g.url && url) g.url = url;
    g.variants.push(variant);
    g.images.push(...pictures);

    // collect params for short description
    for (const prm of arr(o?.param)) {
      const pn = cleanText(prm?.['@_name'] ?? prm?.name ?? '');
      const pv = cleanText(prm?.['#text'] ?? prm?.value ?? prm ?? '');
      if (!pn || !pv) continue;
      if (!g.params[pn]) g.params[pn] = pv;
    }

    map.set(key, g);
  }

  const targets = (storeId === 'all') ? ['cats','dogs'] : [storeId];
  const groupsByStore = {};
  for (const t of targets) groupsByStore[t] = new Map();

  for (const o of offers) {
    // Decide store targets
    let storesForOffer = [];
    if (storeId === 'all') {
      const pets = pickParam(o?.param, 'улюбленці') || pickParam(o?.param, 'улюбленці (cats/dogs)') || pickParam(o?.param, 'pets') || pickParam(o?.param, 'улюбленці');
      storesForOffer = detectStoresFromPets(pets);
      if (!storesForOffer.length) {
        // no hint -> keep in both, safer for full catalog
        storesForOffer = ['cats','dogs'];
      }
    } else {
      storesForOffer = [storeId];
    }

    for (const st of storesForOffer) {
      if (!groupsByStore[st]) groupsByStore[st] = new Map();
      pushToGroup(groupsByStore[st], o, st);
    }
  }

  function buildProducts(groups) {
    const products = [];
    for (const [k,g] of groups.entries()) {
      const images = uniq(g.images);
      const prices = g.variants.map(v => toNumber(v.price, 0)).filter(n=>n>0);
      const minPrice = prices.length ? Math.min(...prices) : 0;

      const stockSum = g.variants.reduce((acc, v) => acc + Math.max(0, toNumber(v.stock, 0)), 0);

      const variants = g.variants.map((v, idx) => {
        const out = { ...v };
        out.id = out.sku || String(idx);
        out.label = [out.size, out.color].filter(Boolean).join(' / ') || (out.sku ? `SKU: ${out.sku}` : `Варіант ${idx+1}`);
        if (out.oldPrice == null) delete out.oldPrice;
        if (!out.size) delete out.size;
        if (!out.color) delete out.color;
        if (!Array.isArray(out.images) || out.images.length===0) delete out.images;
        return out;
      });

      products.push({
        id: String(g.key),
        title: cleanTitle(g.title),
        description: buildDescriptionFromParams(g.params, variants),
        price: minPrice,
        oldPrice: undefined,
        inStock: stockSum > 0,
        categoryId: g.categoryId || '',
        url: g.url || '',
        image: images[0] || '',
        images: images,
        variants: variants
      });
    }
    return products;
  }

  const db = JSON.parse(fs.readFileSync(dbPath,'utf8'));
  ensureStoresInDb(db);

  db.categories = db.categories || {};
  db.products = db.products || {};
  db.promos = db.promos || {};
  db.chips = db.chips || {};

  for (const st of Object.keys(groupsByStore)) {
    const products = buildProducts(groupsByStore[st]);
    db.categories[st] = catOut;
    db.products[st] = products;
    db.promos[st] = db.promos[st] || [];
    db.chips[st] = db.chips[st] || [];
    console.log(`Imported store="${st}": categories=${catOut.length}, products=${products.length}`);
  }

  fs.writeFileSync(dbPath, JSON.stringify(db, null, 2), 'utf8');
  console.log(`DONE. Updated: ${dbPath}`);
})().catch(err => {
  console.error(err);
  process.exit(1);
});

// NOTE: do not call `main()` here; the importer runs via the IIFE above.
