
// DEV MODE: allow admin without auth
// - local:   DEV_MODE=true
// - hosting: DEV_MODE=false (default)
const DEV_MODE = String(process.env.DEV_MODE || '').toLowerCase() === 'true';
import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
import jwt from 'jsonwebtoken'
import { v4 as uuidv4 } from 'uuid'
import fs from 'fs'
import path from 'path'
import fetch from 'node-fetch'
import { applyPromoToProduct } from './promos.js';

dotenv.config()

const app = express()


/* --- CORS for local dev (mini-app/admin) --- */
app.use((req, res, next) => {
  const origin = req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});
/* --- /CORS --- */

app.use(cors())
app.use(express.json({ limit: '25mb' }))


/**
 * Image proxy to avoid hotlink/CORS issues.
 * Usage: /img?url=https%3A%2F%2F...
 * Allowed host: b2b.collar.com
 */
app.get('/img', async (req, res) => {
  try {
    const raw = String(req.query.url || '');
    if (!raw) return res.status(400).send('missing url');
    const u = new URL(raw);
    if (u.hostname !== 'b2b.collar.com') return res.status(403).send('forbidden');
    const r = await fetch(u.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        'Referer': 'https://b2b.collar.com/'
      }
    });
    if (!r.ok) return res.status(502).send('upstream ' + r.status);
    const ct = r.headers.get('content-type') || 'image/jpeg';
    res.setHeader('Content-Type', ct);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    const buf = Buffer.from(await r.arrayBuffer());
    return res.status(200).send(buf);
  } catch (e) {
    return res.status(500).send('proxy error');
  }
});

const DEFAULT_CHIPS = [
  { id:'sale', label:'Акції', mode:'sale' },
  { id:'new', label:'Новинки', mode:'new' },
  { id:'hit', label:'Хіти', mode:'hit' },
  { id:'stock', label:'В наявності', mode:'stock' },
];

const PORT = process.env.PORT || 8787
const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123'

// db.json storage
// By default uses repo file: ../data/db.json
// For hosting, set DB_PATH to a persistent volume path (e.g. /var/data/db.json)
const DEFAULT_DB_PATH = path.resolve(process.cwd(), '..', 'data', 'db.json');
const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : DEFAULT_DB_PATH;

function ensureDBFile(){
  try{
    if(fs.existsSync(DB_PATH)) return;
    // Ensure parent dir exists
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    // If default exists, copy it. Otherwise create minimal.
    if(DB_PATH !== DEFAULT_DB_PATH && fs.existsSync(DEFAULT_DB_PATH)){
      fs.copyFileSync(DEFAULT_DB_PATH, DB_PATH);
      return;
    }
    const minimal = {
      stores: [{ id: 'all', title: 'Лапа Маркет', description: '' }],
      categories: [],
      products: [],
      ui: {},
      promos: [],
      orders: [],
      interactive: { posts: [], pending: [] },
      roles: { admin: { all: true } },
    };
    fs.writeFileSync(DB_PATH, JSON.stringify(minimal, null, 2), 'utf-8');
  }catch(e){
    // If we can't create db file, the app will error later; that's fine.
  }
}

// Ensure DB exists on startup (important for first deploy)
ensureDBFile();

function readDB(){
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf-8'))
}

function decodeEntities(s){
  const str = String(s || '');
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;/g, '\'')
    .replace(/&#39;/g, '\'')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function cleanText(s){
  return decodeEntities(s)
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Keep line breaks + bullets for product long descriptions.
function cleanRichText(s){
  const t = decodeEntities(s)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/ /g, ' ');

  // Remove any HTML tags but keep their spacing.
  const noHtml = t.replace(/<[^>]*>/g, ' ');

  // Normalize line by line: trim and collapse inner spaces, but keep \n.
  const lines = noHtml
    .split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(l => l.length);

  return lines.join('\n').trim();
}

function sanitizeProduct(p){
  const x = (p && typeof p === 'object') ? { ...p } : {};
  if('title' in x) x.title = cleanText(x.title);
  if('description' in x) x.description = cleanRichText(x.description);
  if('desc' in x) x.desc = cleanRichText(x.desc);
  return x;
}

// --- Categories helpers ---
function isProbablyFlatCategories(list){
  const a = Array.isArray(list) ? list : [];
  if(!a.length) return false;
  const hasParent = a.some(x => x && typeof x === 'object' && String(x.parentId || '').trim());
  const hasChildren = a.some(x => x && typeof x === 'object' && Array.isArray(x.children) && x.children.length);
  return hasParent && !hasChildren;
}

function treeFromFlatCategories(flat){
  const list = Array.isArray(flat) ? flat : [];
  const byId = new Map();
  const nodes = [];

  for(const raw of list){
    if(!raw || typeof raw !== 'object') continue;
    const id = String(raw.id || '').trim();
    if(!id) continue;
    const node = { ...raw, id, title: String(raw.title || raw.name || id), children: [] };
    // normalize parentId
    const pid = String(raw.parentId || '').trim();
    if(pid) node.parentId = pid;
    else delete node.parentId;
    byId.set(id, node);
    nodes.push(node);
  }

  const roots = [];
  for(const n of nodes){
    const pid = String(n.parentId || '').trim();
    if(pid && byId.has(pid)) byId.get(pid).children.push(n);
    else roots.push(n);
  }

  // stable ordering: keep original order as much as possible
  return roots;
}

function flatFromTreeCategories(tree){
  const out = [];
  const walk = (node, parentId) => {
    if(!node || typeof node !== 'object') return;
    const id = String(node.id || '').trim();
    if(!id) return;
    const item = { ...node };
    delete item.children;
    if(parentId) item.parentId = parentId;
    else delete item.parentId;
    // keep only known fields to avoid bloating db.json
    const cleaned = {
      id: String(item.id),
      title: String(item.title || item.name || ''),
    };
    if(item.parentId) cleaned.parentId = String(item.parentId);
    out.push(cleaned);
    const kids = Array.isArray(node.children) ? node.children : [];
    for(const ch of kids) walk(ch, id);
  };
  const roots = Array.isArray(tree) ? tree : [];
  for(const r of roots) walk(r, '');
  return out;
}

function normalizeCategoriesForResponse(list){
  if(isProbablyFlatCategories(list)) return treeFromFlatCategories(list);
  return Array.isArray(list) ? list : [];
}
function writeDB(db){
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8')
}

function auth(req,res,next){
  if(DEV_MODE) return next()

  const h = req.headers.authorization || ''
  const token = h.startsWith('Bearer ') ? h.slice(7) : ''
  if(!token) return res.status(401).json({ error:'no_token' })
  try{
    const payload = jwt.verify(token, JWT_SECRET)
    req.user = payload
    next()
  }catch(e){
    return res.status(401).json({ error:'bad_token' })
  }
}
function requirePerm(perm){
  return (req,res,next)=>{
    if(DEV_MODE) return next()

    const db = readDB()
    const role = db.roles?.[req.user.role]
    if(!role?.[perm]) return res.status(403).json({ error:'forbidden' })
    next()
  }
}

async function tgSend(text, buttons){
  const token = process.env.BOT_TOKEN
  const chatId = process.env.CHAT_ID
  if(!token || !chatId) return { ok:false, skipped:true }
  const url = `https://api.telegram.org/bot${token}/sendMessage`
  const payload = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: buttons ? { inline_keyboard: buttons } : undefined
  }
  const r = await fetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(payload) })
  return r.json()
}

app.get('/health', (req,res)=>res.json({ ok:true }))

// --- Public (for Mini App) ---
app.get('/api/catalog/:storeId', (req,res)=>{
  const db = readDB()
  const storeId = req.params.storeId
  const promos = (db.promos?.[storeId] || [])
  const catsTree = normalizeCategoriesForResponse(db.categories?.[storeId] || [])
  res.json({
    banner: db.banners?.[storeId] || null,
    uiConfig: db.uiConfig?.catalog || {},
    categories: catsTree,
    products: (db.products?.[storeId] || []).filter(p=>p.published !== false).map(p=>applyPromoToProduct(sanitizeProduct(p), promos, catsTree))
  })
})

app.post('/api/orders', async (req,res)=>{
  const db = readDB()
  const order = {
    id: uuidv4(),
    createdAt: new Date().toISOString(),
    status: 'pending',
    ...req.body
  }
  db.orders.unshift(order)
  writeDB(db)

  // telegram notify
  try{
    const text = `<b>🧾 Нове замовлення</b>\nМагазин: <b>${order.storeId}</b>\nСума: <b>${order.total}</b>\nТел: <b>${order.phone || '-'}</b>`
    const buttons = [[
      { text:'✅ Confirm', callback_data:`confirm:${order.id}` },
      { text:'❌ Reject', callback_data:`reject:${order.id}` }
    ]]
    await tgSend(text, buttons)
  }catch(e){}

  res.json({ ok:true, order })
})

// --- Admin Auth ---
app.post('/admin/login', (req,res)=>{
  const { username, password } = req.body || {}
  if(username !== 'admin') return res.status(401).json({ error:'bad_credentials' })
  if(password !== ADMIN_PASSWORD) return res.status(401).json({ error:'bad_credentials' })
  const token = jwt.sign({ username:'admin', role:'admin' }, JWT_SECRET, { expiresIn:'7d' })
  res.json({ token })
})

// DEV: stores list for admin + shop linkage
const STORES = [
  { id: 'cats', name: 'Для котів' },
  { id: 'dogs', name: 'Для собак' }
]
app.get('/admin/stores', (req,res)=> res.json(STORES))

// --- Admin: Promos ---
app.get('/admin/promos/:storeId', auth, requirePerm('ui'), (req,res)=>{
  const db = readDB();
  res.json({ promos: db.promos?.[req.params.storeId] || [] });
});

app.put('/admin/promos/:storeId', auth, requirePerm('ui'), (req,res)=>{
  const db = readDB();
  db.promos = db.promos || {};
  db.promos[req.params.storeId] = Array.isArray(req.body) ? req.body : [];
  writeDB(db);
  res.json({ ok:true });
});
// --- /Admin: Promos ---

// --- Admin: Products ---

app.get('/admin/products/:storeId', auth, requirePerm('products'), (req,res)=>{
  const db = readDB()
  res.json({ products: (db.products?.[req.params.storeId] || []).map(sanitizeProduct) })
})
app.post('/admin/products/:storeId', auth, requirePerm('products'), (req,res)=>{
  const db = readDB()
  const storeId = req.params.storeId
  const body = (req.body && typeof req.body === 'object') ? req.body : {}

  db.products[storeId] = db.products[storeId] || []

  // Allow manual ID (SKU). If not provided, generate simple numeric: 1,2,3...
  let id = String(body.id || '').trim()
  if(!id){
    const nums = (db.products[storeId] || [])
      .map(p => parseInt(String(p?.id || ''), 10))
      .filter(n => Number.isFinite(n))
    const next = (nums.length ? Math.max(...nums) : 0) + 1
    id = String(next)
  }

  if((db.products[storeId] || []).some(p => String(p?.id || '') === id)){
    return res.status(400).json({ error:'id_exists' })
  }

  const item = sanitizeProduct({
    ...body,
    id,
    published: (typeof body.published === 'boolean') ? body.published : true,
    inStock: (typeof body.inStock === 'boolean') ? body.inStock : true,
    isActive: (typeof body.isActive === 'boolean') ? body.isActive : true,
  });

  db.products[storeId].unshift(item)
  writeDB(db)
  res.json({ ok:true, item })
})

app.patch('/admin/products/:storeId/:id', auth, requirePerm('products'), (req,res)=>{
  const db = readDB()
  const { storeId, id } = req.params
  const arr = db.products?.[storeId] || []
  const idx = arr.findIndex(x=>String(x.id)===String(id))
  if(idx<0) return res.status(404).json({ error:'not_found' })

  const body = (req.body && typeof req.body === 'object') ? req.body : {}

  // Optional: allow changing id (use carefully). Prevent duplicates.
  if(Object.prototype.hasOwnProperty.call(body, 'id')){
    const newId = String(body.id || '').trim()
    if(newId && newId !== String(id)){
      if(arr.some(x => String(x.id) === newId)) return res.status(400).json({ error:'id_exists' })
      arr[idx] = sanitizeProduct({ ...arr[idx], ...body, id: newId })
      writeDB(db)
      return res.json({ ok:true, item: arr[idx] })
    }
    // if empty or same -> ignore id field
    const { id: _ignore, ...rest } = body
    arr[idx] = sanitizeProduct({ ...arr[idx], ...rest })
    writeDB(db)
    return res.json({ ok:true, item: arr[idx] })
  }

  arr[idx] = sanitizeProduct({ ...arr[idx], ...body })
  writeDB(db)
  res.json({ ok:true, item: arr[idx] })
})

app.delete('/admin/products/:storeId/:id', auth, requirePerm('products'), (req,res)=>{
  const db = readDB()
  const { storeId, id } = req.params
  db.products[storeId] = (db.products?.[storeId] || []).filter(x=>x.id!==id)
  writeDB(db)
  res.json({ ok:true })
})

// --- Admin: Categories ---
app.get('/admin/categories/:storeId', auth, requirePerm('categories'), (req,res)=>{
  const db = readDB()
  const storeId = req.params.storeId
  const cats = normalizeCategoriesForResponse(db.categories?.[storeId] || [])
  res.json({ categories: cats })
})
app.put('/admin/categories/:storeId', auth, requirePerm('categories'), (req,res)=>{
  const db = readDB()
  const storeId = req.params.storeId
  const incoming = req.body?.categories || []
  // store as flat list with parentId (stable for import/export)
  const tree = normalizeCategoriesForResponse(incoming)
  db.categories[storeId] = flatFromTreeCategories(tree)

  // Prune product categoryId if category removed
  try{
    const all = [];
    (function walk(nodes){
      for(const n of (nodes||[])){
        const id = String(n?.id||'').trim();
        if(id) all.push(id);
        if(Array.isArray(n.children) && n.children.length) walk(n.children);
      }
    })(normalizeCategoriesForResponse(db.categories && db.categories[storeId] ? db.categories[storeId] : []));
    const allowed = new Set(all);
    const prods = (db.products && db.products[storeId]) ? db.products[storeId] : [];
    for(const p of prods){
      const cid = String(p.categoryId||'').trim();
      if(cid && !allowed.has(cid)) p.categoryId = '';
    }
    if(db.products && db.products[storeId]) db.products[storeId] = prods;
  }catch(e){}

  writeDB(db)
  res.json({ ok:true })
})

// --- Admin: Orders ---
app.get('/admin/orders', auth, requirePerm('orders'), (req,res)=>{
  const db = readDB()
  res.json({ orders: db.orders })
})
app.patch('/admin/orders/:id', auth, requirePerm('orders'), async (req,res)=>{
  const db = readDB()
  const idx = db.orders.findIndex(o=>o.id===req.params.id)
  if(idx<0) return res.status(404).json({ error:'not_found' })
  db.orders[idx] = { ...db.orders[idx], storeId,
    items,
    total,
    totalBase,
    discount,
    ...payload }
  writeDB(db)

  try{
    await tgSend(`<b>🔔 Статус замовлення</b>\nID: <code>${db.orders[idx].id}</code>\nСтатус: <b>${db.orders[idx].status}</b>`)
  }catch(e){}

  res.json({ ok:true, order: db.orders[idx] })
})

// --- Admin: Banners ---
app.get('/admin/banners', auth, requirePerm('banners'), (req,res)=>{
  const db = readDB()
  res.json({ banners: db.banners })
})
app.put('/admin/banners', auth, requirePerm('banners'), (req,res)=>{
  const db = readDB()
  db.banners = req.body?.banners || db.banners
  writeDB(db)
  res.json({ ok:true })
})

// --- Admin: UI Config ---
app.get('/admin/ui-config', auth, requirePerm('ui'), (req,res)=>{
  const db = readDB()
  res.json({ uiConfig: db.uiConfig || {} })
})
app.put('/admin/ui-config', auth, requirePerm('ui'), (req,res)=>{
  const db = readDB()
  db.uiConfig = req.body?.uiConfig || db.uiConfig || {}
  writeDB(db)
  res.json({ ok:true })
})

// --- Admin: Roles ---
app.get('/admin/roles', auth, requirePerm('users'), (req,res)=>{
  const db = readDB()
  res.json({ roles: db.roles })
})
app.put('/admin/roles', auth, requirePerm('users'), (req,res)=>{
  const db = readDB()
  db.roles = req.body?.roles || db.roles
  writeDB(db)
  res.json({ ok:true })
})


/* --- ZOO CLEAN API --- */
app.get('/api/ui', (req, res) => {
  const db = readDB();
  // Backward compat: if homeBlocks not set, build from homeIntro + promo
  const ui = db.uiConfig || {};
  const intro = Array.isArray(ui.homeIntro) ? ui.homeIntro : [];
  const introTexts = intro.map(x => (typeof x === 'string' ? x : x?.text)).filter(Boolean);
  let homeBlocks = Array.isArray(ui.homeBlocks) ? ui.homeBlocks : [];
  if (!homeBlocks.length) {
    homeBlocks = introTexts.map((t) => ({ kind: 'text', text: t }));
    if (ui.promo) homeBlocks.push({ kind: 'promo', ...ui.promo });
  }
  res.json({ ok: true, uiConfig: { ...ui, homeBlocks }, stores: (db.stores || []).filter(s => s.isActive !== false) });
});

// --- Admin: Chips (editable) ---
app.get('/admin/chips/:storeId', auth, requirePerm('chips'), (req,res)=>{
  const db = readDB();
  const storeId = req.params.storeId;
  const has = !!(db.chips && Object.prototype.hasOwnProperty.call(db.chips, storeId));
  const chips = has ? db.chips[storeId] : DEFAULT_CHIPS;
  res.json({ chips });
});

app.put('/admin/chips/:storeId', auth, requirePerm('chips'), (req,res)=>{
  const db = readDB();
  if(!db.chips) db.chips = {};
  const storeId = req.params.storeId;
  const chips = Array.isArray(req.body?.chips) ? req.body.chips : [];
  const renameMap = (req.body && typeof req.body.renameMap === 'object' && req.body.renameMap) ? req.body.renameMap : {};
  db.chips[storeId] = chips;

  // Apply chip ID renames to product tags (optional)
  if(renameMap && Object.keys(renameMap).length){
    const prods = (db.products && db.products[storeId]) ? db.products[storeId] : [];
    for(const p of prods){
      const tags = Array.isArray(p.tags) ? p.tags : (Array.isArray(p.chips) ? p.chips : []);
      if(Array.isArray(tags) && tags.length){
        const next = tags.map(t => {
          const k = String(t);
          return renameMap[k] ? String(renameMap[k]) : k;
        });
        // keep unique
        p.tags = Array.from(new Set(next)).filter(Boolean);
      }
    }
    if(db.products && db.products[storeId]) db.products[storeId] = prods;
  }

  // Prune tags to existing chip IDs (clean data)
  const allowed = new Set((chips||[]).map(c=>String(c?.id||'').trim()).filter(Boolean));
  const prods2 = (db.products && db.products[storeId]) ? db.products[storeId] : [];
  for(const p of prods2){
    if(Array.isArray(p.tags)){
      p.tags = p.tags.map(x=>String(x).trim()).filter(x=>allowed.has(x));
    }
  }
  if(db.products && db.products[storeId]) db.products[storeId] = prods2;

  writeDB(db);
  res.json({ ok:true });
});


app.get('/api/stores', (req, res) => {
  const db = readDB();
  res.json({ ok: true, stores: (db.stores || []).filter(s => s.isActive !== false) });
});

app.get('/api/categories', (req, res) => {
  const db = readDB();
  const storeId = req.query.storeId;
  if (!storeId) return res.json({ ok: true, categories: [] });
  const raw = (db.categories && db.categories[storeId]) ? db.categories[storeId] : [];
  const categories = normalizeCategoriesForResponse(raw);
  res.json({ ok: true, categories });
});

app.get('/api/chips', (req, res) => {
  const db = readDB();
  const storeId = req.query.storeId;
  if (!storeId) return res.json({ ok: true, chips: [] });
  const has = !!(db.chips && Object.prototype.hasOwnProperty.call(db.chips, storeId));
  const chips = has ? db.chips[storeId] : DEFAULT_CHIPS;
  res.json({ ok: true, chips });
});


app.get('/api/products', (req, res) => {
  const db = readDB();
  const { storeId, categoryId, q, id } = req.query;

  let products = [];
  if (storeId && db.products && Array.isArray(db.products[storeId])) {
    products = db.products[storeId];
  } else if (db.products && typeof db.products === 'object') {
    products = Object.values(db.products).filter(Array.isArray).flat();
  }

  products = (products || []).filter(p => p && p.isActive !== false && p.published !== false);

  if (id) {
    const found = products.find(p => String(p.id) === String(id));
    return res.json({ ok: true, products: found ? [found] : [] });
  }

  if (categoryId) products = products.filter(p => p.categoryId === categoryId);
  if (q) {
    const s = String(q).toLowerCase();
    products = products.filter(p => String(p.title || '').toLowerCase().includes(s));
  }

  // apply promos only when storeId is known
  if (storeId) {
    const promos = (db.promos?.[storeId] || []);
    const catsTree = normalizeCategoriesForResponse(db.categories?.[storeId] || []);
    products = products.map(p => sanitizeProduct(applyPromoToProduct(p, promos, catsTree)));
  } else {
    products = products.map(sanitizeProduct);
  }

  res.json({ ok: true, products });
});

// --- Interactive (pets photos) ---
function ensureInteractive(db){
  if(!db.interactive) db.interactive = { posts: [] };
  if(!Array.isArray(db.interactive.posts)) db.interactive.posts = [];
  return db.interactive;
}

const BAD_WORDS = [
  // RU
  'хуй','хуе','пизд','пизде','пизda','бля','сука','еб','еба','ёб','пидор','пида','гандон','мудак','шлюх',
  // UA
  'хуй','пиз','бля','суч','йоб','єб','підор','гандон','мудак','шлюх'
];

function antiMat(text){
  const raw = String(text || '').trim();
  if(!raw) return '';
  let t = raw;
  for(const w of BAD_WORDS){
    if(!w) continue;
    const re = new RegExp(w, 'gi');
    t = t.replace(re, '***');
  }
  // collapse excessive symbols/spaces
  t = t.replace(/\s+/g,' ').trim();
  return t;
}

function markLiked(obj, userId){
  const likes = Array.isArray(obj.likes) ? obj.likes : [];
  const uid = String(userId||'').trim();
  const likedByMe = uid ? likes.includes(uid) : false;
  return { ...obj, likeCount: likes.length, likedByMe };
}

function shapePost(post, userId){
  const p = markLiked(post, userId);
  const comments = Array.isArray(p.comments) ? p.comments : [];
  const shapedComments = comments.map(c => {
    const cc = markLiked(c, userId);
    if(cc.parentId){
      const parent = comments.find(x => String(x.id)===String(cc.parentId));
      if(parent) cc.replyToUserName = parent.userName || '';
    }
    return cc;
  });
  return { ...p, comments: shapedComments };
}

// list posts
app.get('/api/interactive/posts', (req,res)=>{
  const db = readDB();
  ensureInteractive(db);
  const status = String(req.query.status || 'approved');
  const offset = Math.max(0, parseInt(String(req.query.offset||'0'),10) || 0);
  const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit||'12'),10) || 12));
  const userId = String(req.query.userId || '').trim();
  const all = (db.interactive.posts || []).filter(p => (status ? String(p.status||'pending')===status : true));
  // newest first
  all.sort((a,b)=> new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const slice = all.slice(offset, offset+limit).map(p => shapePost(p, userId));
  res.json({ ok:true, posts: slice, hasMore: offset + limit < all.length });
});

app.get('/api/interactive/post', (req,res)=>{
  const db = readDB();
  ensureInteractive(db);
  const id = String(req.query.id||'').trim();
  const userId = String(req.query.userId || '').trim();
  const post = (db.interactive.posts || []).find(p => String(p.id)===id && String(p.status||'pending')==='approved');
  res.json({ ok:true, post: post ? shapePost(post, userId) : null });
});

app.get('/api/interactive/top', (req,res)=>{
  const db = readDB();
  ensureInteractive(db);
  const userId = String(req.query.userId || '').trim();
  const approved = (db.interactive.posts || []).filter(p => String(p.status||'pending')==='approved');
  const byLikes = approved
    .slice()
    .sort((a,b)=>{
      const la = Array.isArray(a.likes)?a.likes.length:0;
      const lb = Array.isArray(b.likes)?b.likes.length:0;
      if(lb!==la) return lb-la;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    })
    .slice(0,3)
    .map(p => shapePost(p, userId));
  res.json({ ok:true, top: byLikes });
});

// create post (pending)
app.post('/api/interactive/create', (req,res)=>{
  const db = readDB();
  const inter = ensureInteractive(db);
  const userId = String(req.body?.userId||'').trim() || `guest_${uuidv4()}`;
  const userName = cleanText(String(req.body?.userName||'Гість'));
  const image = String(req.body?.image||'');
  const caption = cleanText(String(req.body?.caption||''));
  const productId = req.body?.productId ? String(req.body.productId) : null;
  const productTitle = req.body?.productTitle ? cleanText(String(req.body.productTitle)) : null;
  const storeId = req.body?.storeId ? String(req.body.storeId) : null;
  if(!image || !image.startsWith('data:image')) return res.status(400).json({ ok:false, error:'bad_image' });
  const post = {
    id: uuidv4(),
    status: 'pending',
    createdAt: new Date().toISOString(),
    userId, userName,
    image,
    caption,
    storeId,
    productId,
    productTitle,
    likes: [],
    comments: []
  };
  inter.posts.push(post);
  writeDB(db);
  res.json({ ok:true, id: post.id });
});

app.post('/api/interactive/like', (req,res)=>{
  const db = readDB();
  ensureInteractive(db);
  const id = String(req.body?.id||'').trim();
  const userId = String(req.body?.userId||'').trim();
  if(!id || !userId) return res.status(400).json({ ok:false });
  const post = (db.interactive.posts || []).find(p => String(p.id)===id && String(p.status||'pending')==='approved');
  if(!post) return res.status(404).json({ ok:false });
  if(!Array.isArray(post.likes)) post.likes = [];
  const idx = post.likes.indexOf(userId);
  if(idx>=0) post.likes.splice(idx,1);
  else post.likes.push(userId);
  writeDB(db);
  res.json({ ok:true, likeCount: post.likes.length });
});

app.post('/api/interactive/comment', (req,res)=>{
  const db = readDB();
  ensureInteractive(db);
  const postId = String(req.body?.postId||'').trim();
  const userId = String(req.body?.userId||'').trim();
  const userName = cleanText(String(req.body?.userName||'Гість'));
  const parentId = req.body?.parentId ? String(req.body.parentId) : null;
  const textRaw = String(req.body?.text||'');
  const text = antiMat(textRaw);
  if(!postId || !userId || !text) return res.status(400).json({ ok:false });
  const post = (db.interactive.posts || []).find(p => String(p.id)===postId && String(p.status||'pending')==='approved');
  if(!post) return res.status(404).json({ ok:false });
  if(!Array.isArray(post.comments)) post.comments = [];
  const comment = {
    id: uuidv4(),
    createdAt: new Date().toISOString(),
    userId,
    userName,
    parentId,
    text,
    likes: []
  };
  post.comments.push(comment);
  writeDB(db);
  res.json({ ok:true, id: comment.id });
});

app.post('/api/interactive/comment-like', (req,res)=>{
  const db = readDB();
  ensureInteractive(db);
  const postId = String(req.body?.postId||'').trim();
  const commentId = String(req.body?.commentId||'').trim();
  const userId = String(req.body?.userId||'').trim();
  if(!postId || !commentId || !userId) return res.status(400).json({ ok:false });
  const post = (db.interactive.posts || []).find(p => String(p.id)===postId && String(p.status||'pending')==='approved');
  if(!post) return res.status(404).json({ ok:false });
  const c = (post.comments || []).find(x => String(x.id)===commentId);
  if(!c) return res.status(404).json({ ok:false });
  if(!Array.isArray(c.likes)) c.likes = [];
  const idx = c.likes.indexOf(userId);
  if(idx>=0) c.likes.splice(idx,1);
  else c.likes.push(userId);
  writeDB(db);
  res.json({ ok:true, likeCount: c.likes.length });
});

// --- Admin moderation ---
app.get('/admin/interactive/posts', auth, requirePerm('orders'), (req,res)=>{
  const db = readDB();
  ensureInteractive(db);
  const status = String(req.query.status || 'pending');
  const all = (db.interactive.posts || []).filter(p => String(p.status||'pending')===status);
  all.sort((a,b)=> new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  res.json({ ok:true, posts: all });
});

app.patch('/admin/interactive/posts/:id', auth, requirePerm('orders'), (req,res)=>{
  const db = readDB();
  ensureInteractive(db);
  const id = String(req.params.id||'');
  const next = String(req.body?.status||'').trim();
  const allowed = new Set(['approved','rejected','pending']);
  if(!allowed.has(next)) return res.status(400).json({ ok:false });
  const post = (db.interactive.posts || []).find(p => String(p.id)===id);
  if(!post) return res.status(404).json({ ok:false });
  post.status = next;
  post.moderatedAt = new Date().toISOString();
  writeDB(db);
  res.json({ ok:true });
});
/* --- /ZOO CLEAN API --- */
app.listen(PORT, ()=>{
  console.log('API running on http://localhost:'+PORT)
})
// --- Nova Poshta proxy ---
const NP_URL = 'https://api.novaposhta.ua/v2.0/json/';

function getNpKey(db){
  const envKey = (process.env.NP_API_KEY || '').trim();
  if(envKey) return envKey;
  return (db?.uiConfig?.npApiKey || '').trim();
}

async function npCall(apiKey, modelName, calledMethod, methodProperties){
  const body = { apiKey, modelName, calledMethod, methodProperties: methodProperties || {} };
  const r = await fetch(NP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const j = await r.json();
  if(!j?.success){
    const msg = (j?.errors && j.errors.length) ? j.errors.join('; ') : 'NP error';
    throw new Error(msg);
  }
  return j.data || [];
}

// GET /api/np/cities?query=...
app.get('/api/np/cities', async (req, res) => {
  try{
    const db = readDB();
    const apiKey = getNpKey(db);
    if(!apiKey) return res.json({ ok:false, items:[], error:'NP_KEY_NOT_SET' });

    const q = String(req.query.query||'').trim();
    if(!q) return res.json({ ok:true, items:[] });

    const data = await npCall(apiKey, 'AddressGeneral', 'getCities', { FindByString: q, Limit: 20 });
    const items = data.map(c => ({
      ref: c.Ref,
      title: c.Description,
      sub: [c.AreaDescription, c.SettlementTypeDescription].filter(Boolean).join(' • ')
    }));
    res.json({ ok:true, items });
  }catch(e){
    res.json({ ok:false, items:[], error: String(e?.message||e) });
  }
});

// GET /api/np/warehouses?cityRef=...&query=...&kind=branch|postomat
app.get('/api/np/warehouses', async (req, res) => {
  try{
    const db = readDB();
    const apiKey = getNpKey(db);
    if(!apiKey) return res.json({ ok:false, items:[], error:'NP_KEY_NOT_SET' });

    const cityRef = String(req.query.cityRef||'').trim();
    const q = String(req.query.query||'').trim();
    const kind = String(req.query.kind||'branch');
    if(!cityRef || !q) return res.json({ ok:true, items:[] });

    const props = { CityRef: cityRef, FindByString: q, Limit: 30 };
    // Postomats: filter by TypeOfWarehouseRef if possible (NP uses 'TypeOfWarehouseRef'). We'll do fuzzy by TypeOfWarehouse.
    const data = await npCall(apiKey, 'AddressGeneral', 'getWarehouses', props);

    const norm = (s)=>String(s||'').toLowerCase();
    const filtered = data.filter(w => {
      if(kind==='postomat') return norm(w.TypeOfWarehouse).includes('поштомат') || norm(w.Description).includes('поштомат');
      return !norm(w.TypeOfWarehouse).includes('поштомат');
    });

    const items = filtered.slice(0, 25).map(w => ({
      ref: w.Ref,
      title: w.Description,
      sub: w.ShortAddress || w.Description
    }));

    res.json({ ok:true, items });
  }catch(e){
    res.json({ ok:false, items:[], error: String(e?.message||e) });
  }
});

// GET /api/np/streets?cityRef=...&query=...
app.get('/api/np/streets', async (req, res) => {
  try{
    const db = readDB();
    const apiKey = getNpKey(db);
    if(!apiKey) return res.json({ ok:false, items:[], error:'NP_KEY_NOT_SET' });

    const cityRef = String(req.query.cityRef||'').trim();
    const q = String(req.query.query||'').trim();
    if(!cityRef || !q) return res.json({ ok:true, items:[] });

    const data = await npCall(apiKey, 'AddressGeneral', 'getStreet', { CityRef: cityRef, FindByString: q, Limit: 30 });
    const items = data.slice(0, 25).map(s => ({
      ref: s.Ref,
      title: s.Description,
      sub: s.StreetsType || ''
    }));

    res.json({ ok:true, items });
  }catch(e){
    res.json({ ok:false, items:[], error: String(e?.message||e) });
  }
});