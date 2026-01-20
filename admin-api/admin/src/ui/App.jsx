import { useEffect, useMemo, useRef, useState } from 'react';
import PromosTab from './PromosTab.jsx';

const DEFAULT_API_BASE = (import.meta.env?.VITE_API_URL || 'http://localhost:8787');

const EMPTY_PRODUCT_DRAFT = {
  id: '',
  title: '',
  price: '0',
  oldPrice: '',
  categoryId: '',
  tags: [],
  badge: '',
  inStock: true,
  published: true,
  image: '',
  imagesText: '',
  description: ''
};

function cls(...xs){ return xs.filter(Boolean).join(' '); }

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

function cleanTitle(input){
  let s = decodeEntities(input)
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(/[|•·]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s;
}


function useLocal(key, initial){
  const [v,setV] = useState(()=>{
    try{
      const raw = localStorage.getItem(key);
      if(raw == null) return initial;
      return JSON.parse(raw);
    }catch{ return initial; }
  });
  useEffect(()=>{
    try{ localStorage.setItem(key, JSON.stringify(v)); }catch{}
  },[key,v]);
  return [v,setV];
}

async function httpJSON(url, opts){
  const res = await fetch(url, {
    ...opts,
    headers: { 'Content-Type':'application/json', ...(opts?.headers||{}) }
  });
  const txt = await res.text();
  let data = null;
  try{ data = txt ? JSON.parse(txt) : null; }catch{ data = { raw: txt }; }
  if(!res.ok){
    const msg = (data && (data.error || data.message)) ? (data.error || data.message) : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

function fileToDataURL(file){
  return new Promise((resolve, reject)=>{
    const r = new FileReader();
    r.onload = ()=>resolve(String(r.result||''));
    r.onerror = ()=>reject(new Error('file_read_failed'));
    r.readAsDataURL(file);
  });
}

function normalizeHome4(ui){
  const cfg = ui && typeof ui === 'object' ? ui : {};
  let blocks = Array.isArray(cfg.homeBlocks) ? cfg.homeBlocks.slice() : [];

  // fallback compat
  if(!blocks.length){
    const intro = Array.isArray(cfg.homeIntro) ? cfg.homeIntro : [];
    const introTexts = intro.map(x => (typeof x === 'string' ? x : x?.text)).filter(Boolean);
    blocks = introTexts.map(t => ({ kind:'text', text: String(t) }));
    if(cfg.promo) blocks.push({ kind:'promo', ...cfg.promo });
  }

  // build exactly 4 blocks: 3 text + 1 promo
  const out = [
    { kind:'text', enabled:true, text:'Вітаємо у зоомагазині 🐾' },
    { kind:'text', enabled:true, text:'Товари тільки для котів і собак' },
    { kind:'text', enabled:true, text:'Оберіть магазин нижче, щоб відкрити каталог' },
    { kind:'promo', enabled:true, text:'', image:'', buttonText:'Відкрити акцію', storeId:'cats', productId:'' }
  ];

  let ti = 0;
  let promo = null;
  for(const b of blocks){
    const kind = (b?.kind === 'promo') ? 'promo' : 'text';
    if(kind === 'promo' && !promo) promo = b;
    if(kind === 'text' && ti < 3){
      out[ti] = {
        kind:'text',
        enabled: Object.prototype.hasOwnProperty.call(b,'enabled') ? !!b.enabled : true,
        text: String(b?.text || '')
      };
      ti++;
    }
  }
  if(promo){
    out[3] = {
      kind:'promo',
      enabled: Object.prototype.hasOwnProperty.call(promo,'enabled') ? !!promo.enabled : true,
      text: String(promo?.text || ''),
      image: String(promo?.image || ''),
      buttonText: String(promo?.buttonText || 'Відкрити акцію'),
      storeId: String(promo?.storeId || 'cats'),
      productId: String(promo?.productId || '')
    };
  }
  return out;
}


function flattenCats(tree = [], parentId = null, depth = 0, trail = []) {
  const out = [];
  for (const c of (tree || [])) {
    const id = String(c?.id || '').trim();
    if (!id) continue;
    const title = String(c?.title || '').trim() || id;
    const nextTrail = [...trail, title];
    out.push({ id, title, parentId, depth, trail: nextTrail, raw: c });
    if (Array.isArray(c.children) && c.children.length) {
      out.push(...flattenCats(c.children, id, depth + 1, nextTrail));
    }
  }
  return out;
}

function addCat(tree = [], parentId, newCat) {
  const cat = { id: String(newCat.id).trim(), title: String(newCat.title || '').trim() || String(newCat.id).trim(), children: [] };
  if (!parentId || parentId === 'root') return [...(tree || []), cat];
  return (tree || []).map(c => {
    if (String(c.id) === String(parentId)) {
      const kids = Array.isArray(c.children) ? c.children.slice() : [];
      return { ...c, children: [...kids, cat] };
    }
    if (Array.isArray(c.children) && c.children.length) return { ...c, children: addCat(c.children, parentId, cat) };
    return c;
  });
}

function renameCat(tree = [], id, title) {
  return (tree || []).map(c => {
    if (String(c.id) === String(id)) return { ...c, title: String(title || '').trim() || c.title };
    if (Array.isArray(c.children) && c.children.length) return { ...c, children: renameCat(c.children, id, title) };
    return c;
  });
}

function deleteCat(tree = [], id) {
  return (tree || []).filter(c => String(c.id) !== String(id)).map(c => {
    if (Array.isArray(c.children) && c.children.length) return { ...c, children: deleteCat(c.children, id) };
    return c;
  });
}

function collectCatIds(tree = [], id) {
  const out = new Set();
  function addAll(node) {
    out.add(String(node.id));
    for (const ch of (node.children || [])) addAll(ch);
  }
  function walk(nodes) {
    for (const c of (nodes || [])) {
      if (String(c.id) === String(id)) { addAll(c); return true; }
      if (Array.isArray(c.children) && c.children.length) {
        const found = walk(c.children);
        if (found) return true;
      }
    }
    return false;
  }
  walk(tree);
  return out;
}

function isSale(p){ const op = Number(p?.oldPrice); const pr = Number(p?.price); return Number.isFinite(op) && Number.isFinite(pr) && op > pr; }
function isNew(p){ const b = String(p?.badge || '').toLowerCase(); return b === 'new'; }
function isHit(p){ const b = String(p?.badge || '').toLowerCase(); return b === 'popular' || b === 'hit'; }
function normTags(p){
  const arr = Array.isArray(p?.tags) ? p.tags : (Array.isArray(p?.chips) ? p.chips : []);
  return arr.map(x=>String(x).trim()).filter(Boolean);
}

function formatMoney(v){
  const n = Number(v);
  if(!Number.isFinite(n)) return '';
  return String(n);
}

export default function App(){
  const [apiBase,setApiBase] = useLocal('zoo_admin_api_base', DEFAULT_API_BASE);
  const [tab,setTab] = useState('home'); // home | products | categories | chips | promos | orders | interactive
  const [stores,setStores] = useState([{ id:'cats', name:'Для котів' }, { id:'dogs', name:'Для собак' }]);
  const [storeId,setStoreId] = useLocal('zoo_admin_store', 'cats');

  const [rawUi,setRawUi] = useState(null);
  const [home,setHome] = useState(()=>{
    const blocks = normalizeHome4({});
    return {
      brandName: 'ЛапаМаркет',
      brandAvatar: '',
      managerLink: '@your_manager_username',
      aboutText: '',
      blocks
    };
  });

  const [products,setProducts] = useState([]);
  const [orders,setOrders] = useState([]);
  const [interactivePosts,setInteractivePosts] = useState([]);

  const [categories,setCategories] = useState([]);
  const [chipsCfg,setChipsCfg] = useState([]);
  const [promos,setPromos] = useState([]);
  const [promoProducts,setPromoProducts] = useState([]);

  // Products filters (admin)
  const [prodCatFilter,setProdCatFilter] = useState('all');
  const [prodChipFilter,setProdChipFilter] = useState('all');
  const [prodSearch,setProdSearch] = useState('');

  const [prodModalOpen,setProdModalOpen] = useState(false);
  const [prodEditingId,setProdEditingId] = useState(null);
  const [prodDraft,setProdDraft] = useState(EMPTY_PRODUCT_DRAFT);

  const chipsRenameRef = useRef({});

  const [busy,setBusy] = useState(false);
  const [toast,setToast] = useState(null);

  const toastTimer = useRef(null);
  function notify(msg, kind='ok'){
    setToast({ msg, kind, t: Date.now() });
    if(toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(()=>setToast(null), 2600);
  }

  const api = useMemo(()=>{
    const base = String(apiBase || DEFAULT_API_BASE).replace(/\/+$/,'');
    return {
      base,
      getStores: ()=>httpJSON(`${base}/admin/stores`),
      getUi: ()=>httpJSON(`${base}/admin/ui-config`),
      putUi: (uiConfig)=>httpJSON(`${base}/admin/ui-config`, { method:'PUT', body: JSON.stringify({ uiConfig }) }),
      getPromos: (sid)=>httpJSON(`${base}/admin/promos/${encodeURIComponent(sid)}`),
      savePromos: (sid, promos)=>httpJSON(`${base}/admin/promos/${encodeURIComponent(sid)}`, { method:'PUT', body: JSON.stringify(promos||[]) }),
      getProducts: (sid)=>httpJSON(`${base}/admin/products/${encodeURIComponent(sid)}`),
      createProduct: (sid, item)=>httpJSON(`${base}/admin/products/${encodeURIComponent(sid)}`, { method:'POST', body: JSON.stringify(item) }),
      patchProduct: (sid, id, patch)=>httpJSON(`${base}/admin/products/${encodeURIComponent(sid)}/${encodeURIComponent(id)}`, { method:'PATCH', body: JSON.stringify(patch) }),
      deleteProduct: (sid, id)=>httpJSON(`${base}/admin/products/${encodeURIComponent(sid)}/${encodeURIComponent(id)}`, { method:'DELETE' }),
      getOrders: ()=>httpJSON(`${base}/admin/orders`),
      patchOrder: (id, patch)=>httpJSON(`${base}/admin/orders/${encodeURIComponent(id)}`, { method:'PATCH', body: JSON.stringify(patch) }),
      getInteractivePosts: (status)=>httpJSON(`${base}/admin/interactive/posts?status=${encodeURIComponent(status||'pending')}`),
      patchInteractivePost: (id, patch)=>httpJSON(`${base}/admin/interactive/posts/${encodeURIComponent(id)}`, { method:'PATCH', body: JSON.stringify(patch) }),
      getCategories: (sid)=>httpJSON(`${base}/admin/categories/${encodeURIComponent(sid)}`),
      putCategories: (sid, categories)=>httpJSON(`${base}/admin/categories/${encodeURIComponent(sid)}`, { method:'PUT', body: JSON.stringify({ categories }) }),
      getChips: (sid)=>httpJSON(`${base}/admin/chips/${encodeURIComponent(sid)}`),
      putChips: (sid, chips, renameMap)=>httpJSON(`${base}/admin/chips/${encodeURIComponent(sid)}`, { method:'PUT', body: JSON.stringify({ chips, renameMap: renameMap || {} }) })
    };
  },[apiBase]);

  // initial load
  useEffect(()=>{
    let alive = true;
    (async ()=>{
      try{
        setBusy(true);
        const [st, ui] = await Promise.all([api.getStores().catch(()=>null), api.getUi().catch(()=>null)]);
        if(!alive) return;

        if(st && Array.isArray(st.stores) && st.stores.length){
          setStores(st.stores.map(s=>({ id:s.id, name:s.name || s.title || s.id })));
          if(!st.stores.some(x=>x.id===storeId)){
            setStoreId(st.stores[0].id);
          }
        }

        const cfg = (ui && ui.uiConfig) ? ui.uiConfig : (ui || {});
        setRawUi(cfg);

        const blocks = normalizeHome4(cfg);
        setHome({
          brandName: cfg.brandName || 'ЛапаМаркет',
          brandAvatar: cfg.brandAvatar || '',
          managerLink: cfg.managerLink || '@your_manager_username',
          aboutText: String(cfg.aboutText || '').trim(),
          blocks
        });

        notify('Дані завантажено');
      }catch(e){
        notify(`Не вдалося завантажити: ${e.message}`, 'err');
      }finally{
        if(alive) setBusy(false);
      }
    })();
    return ()=>{ alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);

  // load tab data
  useEffect(()=>{
    let alive = true;
    (async ()=>{
      if(tab === 'products'){
        try{
          setBusy(true);
          const [r, cRes, chRes] = await Promise.all([
            api.getProducts(storeId),
            api.getCategories(storeId),
            api.getChips(storeId)
          ]);
          if(!alive) return;
          setProducts(Array.isArray(r.products) ? r.products : []);
          setCategories(Array.isArray(cRes?.categories) ? cRes.categories : []);
          setChipsCfg(Array.isArray(chRes?.chips) ? chRes.chips : []);
        }catch(e){
          notify(`Товари: ${e.message}`, 'err');
        }finally{
          if(alive) setBusy(false);
        }
      }
      if(tab === 'categories'){
        try{
          setBusy(true);
          const r = await api.getCategories(storeId);
          if(!alive) return;
          setCategories(Array.isArray(r?.categories) ? r.categories : []);
        }catch(e){
          notify(`Категорії: ${e.message}`, 'err');
        }finally{
          if(alive) setBusy(false);
        }
      }
      if(tab === 'chips'){
        try{
          setBusy(true);
          const r = await api.getChips(storeId);
          if(!alive) return;
          setChipsCfg(Array.isArray(r?.chips) ? r.chips : []);
        }catch(e){
          notify(`Чипси: ${e.message}`, 'err');
        }finally{
          if(alive) setBusy(false);
        }
      }
if(tab === 'promos'){
  try{
    setBusy(true);
    const [r, cRes, pRes] = await Promise.all([
      api.getPromos(storeId),
      api.getCategories(storeId),
      api.getProducts(storeId)
    ]);
    if(!alive) return;
    setPromos(Array.isArray(r?.promos)?r.promos:[]);
    setCategories(Array.isArray(cRes?.categories)?cRes.categories:[]);
    const items = Array.isArray(pRes) ? pRes : (pRes?.items || pRes?.products || []);
    setPromoProducts(Array.isArray(items)?items:[]);
  }catch(e){
    notify(`Акції: ${e.message}`, 'err');
  }finally{
    if(alive) setBusy(false);
  }
}

if(tab === 'orders'){

        try{
          setBusy(true);
          const r = await api.getOrders();
          if(!alive) return;
          setOrders(Array.isArray(r.orders) ? r.orders : []);
        }catch(e){
          notify(`Замовлення: ${e.message}`, 'err');
        }finally{
          if(alive) setBusy(false);
        }
      }

      if(tab === 'interactive'){
        try{
          setBusy(true);
          const r = await api.getInteractivePosts('pending');
          if(!alive) return;
          setInteractivePosts(Array.isArray(r.posts) ? r.posts : []);
        }catch(e){
          notify(`Інтерактив: ${e.message}`, 'err');
        }finally{
          if(alive) setBusy(false);
        }
      }
    })();
    return ()=>{ alive = false; };
  },[tab, storeId, api]);

  async function saveHome(){
    try{
      setBusy(true);
      const blocks = home.blocks.map(b=>{
        if(b.kind === 'promo'){
          return {
            kind:'promo',
            enabled: !!b.enabled,
            text: String(b.text || ''),
            image: String(b.image || ''),
            buttonText: String(b.buttonText || ''),
            storeId: String(b.storeId || ''),
            productId: String(b.productId || '')
          };
        }
        return {
          kind:'text',
          enabled: !!b.enabled,
          text: String(b.text || '')
        };
      });

      const uiNext = {
        ...(rawUi || {}),
        brandName: String(home.brandName || 'ЛапаМаркет'),
        brandAvatar: String(home.brandAvatar || ''),
        managerLink: String(home.managerLink || ''),
        aboutText: String(home.aboutText || ''),
        homeBlocks: blocks,
        // backward-compat fields (safe)
        homeIntro: blocks.filter(x=>x.kind==='text').map(x=>x.text),
        promo: blocks.find(x=>x.kind==='promo') || null
      };

      await api.putUi(uiNext);
      setRawUi(uiNext);
      notify('Збережено');
    }catch(e){
      notify(`Збереження: ${e.message}`, 'err');
    }finally{
      setBusy(false);
    }
  }

  async function uploadTo(setter){
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async ()=>{
      const file = input.files && input.files[0];
      if(!file) return;
      try{
        setBusy(true);
        const url = await fileToDataURL(file);
        setter(url);
        notify('Фото додано');
      }catch(e){
        notify('Не вдалося прочитати файл', 'err');
      }finally{
        setBusy(false);
      }
    };
    input.click();
  }

  async function toggleProductPublished(id, next){
    try{
      setProducts(prev=>prev.map(p=>p.id===id ? { ...p, published: next } : p));
      await api.patchProduct(storeId, id, { published: next });
      notify(next ? 'Товар опубліковано' : 'Товар приховано');
    }catch(e){
      notify(`Помилка: ${e.message}`, 'err');
      // revert
      setProducts(prev=>prev.map(p=>p.id===id ? { ...p, published: !next } : p));
    }
  }

  function openProductModal(p){
    const isEdit = !!p;
    const tags = normTags(p);
    const imagesArr = Array.isArray(p?.images) ? p.images : [];
    const imagesText = imagesArr.map(x=>String(x||'')).filter(Boolean).join('\n');

    setProdEditingId(isEdit ? String(p.id) : null);
    setProdDraft({
      ...EMPTY_PRODUCT_DRAFT,
      id: isEdit ? String(p.id||'') : '',
      title: isEdit ? String(p.title||'') : '',
      price: isEdit ? String(Number(p.price)||0) : '0',
      oldPrice: (isEdit && (p.oldPrice || p.oldPrice === 0)) ? String(p.oldPrice||0) : '',
      categoryId: isEdit ? String(p.categoryId||'') : '',
      tags: tags,
      badge: isEdit ? String(p.badge||'') : '',
      inStock: isEdit ? (p.inStock !== false) : true,
      published: isEdit ? (p.published !== false) : true,
      image: isEdit ? String(p.image||'') : '',
      imagesText: imagesText,
      description: isEdit ? String(p.description||'') : ''
    });
    setProdModalOpen(true);
  }

  function closeProductModal(){
    setProdModalOpen(false);
    setProdEditingId(null);
    setProdDraft(EMPTY_PRODUCT_DRAFT);
  }

  function toggleDraftTag(id, on){
    const key = String(id||'').trim();
    if(!key) return;
    setProdDraft(prev=>{
      const cur = Array.isArray(prev.tags) ? prev.tags : [];
      const has = cur.includes(key);
      let next = cur.slice();
      if(on && !has) next.push(key);
      if(!on && has) next = next.filter(x=>x!==key);
      return { ...prev, tags: next };
    });
  }

  async function saveProductModal(){
    const d = prodDraft || EMPTY_PRODUCT_DRAFT;
    const title = String(d.title||'').trim();
    if(!title){ notify('Вкажи назву товару', 'err'); return; }

    const price = Number(String(d.price||'0').replace(',','.'));
    if(!Number.isFinite(price)){ notify('Ціна має бути числом', 'err'); return; }

    let oldPrice = 0;
    const opRaw = String(d.oldPrice||'').trim();
    if(opRaw !== ''){
      const op = Number(opRaw.replace(',','.'));
      oldPrice = Number.isFinite(op) ? op : 0;
    }

    const payload = {
      id: String(d.id||'').trim(),
      title,
      price: Number.isFinite(price) ? price : 0,
      oldPrice,
      categoryId: String(d.categoryId||'').trim(),
      badge: String(d.badge||'').trim(),
      inStock: !!d.inStock,
      published: !!d.published,
      image: String(d.image||'').trim(),
      images: String(d.imagesText||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean),
      description: String(d.description||'')
    };

    // custom tags: only those chips that are "tag"
    const allowedTagIds = new Set((chipsCfg||[]).filter(c=>String(c?.mode||'tag')==='tag').map(c=>String(c?.id||'').trim()).filter(Boolean));
    payload.tags = (Array.isArray(d.tags) ? d.tags : []).map(x=>String(x).trim()).filter(x=>allowedTagIds.has(x));

    try{
      setBusy(true);
      if(prodEditingId){
        const r = await api.patchProduct(storeId, prodEditingId, payload);
        const item = r?.item || null;
        if(item){
          setProducts(prev=>{
            const a = (prev||[]).slice();
            const idx = a.findIndex(x=>String(x.id)===String(prodEditingId));
            if(idx>=0) a[idx] = item;
            else a.unshift(item);
            return a;
          });
          notify('Збережено');
          closeProductModal();
        }
      }else{
        // for create: don't send empty id to let server generate numeric id
        const createPayload = { ...payload };
        if(!createPayload.id) delete createPayload.id;
        const r = await api.createProduct(storeId, createPayload);
        const item = r?.item || null;
        if(item){
          setProducts(prev=>[item, ...(prev||[])]);
          notify(`Створено: ${item.id}`);
          closeProductModal();
        }else{
          notify('Створено');
          closeProductModal();
          const rr = await api.getProducts(storeId);
          setProducts(Array.isArray(rr.products)?rr.products:[]);
        }
      }
    }catch(e){
      notify(`Помилка: ${e.message}`, 'err');
    }finally{
      setBusy(false);
    }
  }


  async function deleteProduct(id){
    if(!confirm(`Видалити товар ${id}?`)) return;
    try{
      setBusy(true);
      await api.deleteProduct(storeId, id);
      setProducts(prev=>prev.filter(p=>p.id!==id));
      notify('Видалено');
    }catch(e){
      notify(`Помилка: ${e.message}`, 'err');
    }finally{
      setBusy(false);
    }
  }

  function quickCreateProduct(){
    openProductModal(null);
  }


  async function refreshProductsTab(){
    try{
      setBusy(true);
      const [r, cRes, chRes] = await Promise.all([
        api.getProducts(storeId),
        api.getCategories(storeId),
        api.getChips(storeId)
      ]);
      setProducts(Array.isArray(r?.products) ? r.products : []);
      setCategories(Array.isArray(cRes?.categories) ? cRes.categories : []);
      setChipsCfg(Array.isArray(chRes?.chips) ? chRes.chips : []);
      notify('Оновлено');
    }catch(e){
      notify(`Помилка: ${e.message}`, 'err');
    }finally{
      setBusy(false);
    }
  }


  const flatCats = useMemo(()=>flattenCats(categories), [categories]);

  const chipOptions = useMemo(()=>{
    const base = [{ id:'all', label:'Усі', mode:'all' }];
    const cfg = (chipsCfg || []).map(c=>({
      id: String(c?.id||'').trim(),
      label: String(c?.label||'').trim() || String(c?.title||'').trim() || String(c?.id||''),
      mode: String(c?.mode || 'tag')
    })).filter(x=>x.id && x.id!=='all');
    return [...base, ...cfg];
  }, [chipsCfg]);

  const filteredProducts = useMemo(()=>{
    let list = (products || []).slice();
    const q = String(prodSearch||'').trim().toLowerCase();
    if(q) list = list.filter(p=>cleanTitle(p.title || '').toLowerCase().includes(q) || String(p.id||'').toLowerCase().includes(q));

    if(prodCatFilter && prodCatFilter !== 'all'){
      const ids = collectCatIds(categories, prodCatFilter);
      if(ids && ids.size) list = list.filter(p=>ids.has(String(p.categoryId||'')));
      else list = list.filter(p=>String(p.categoryId||'') === String(prodCatFilter));
    }

    const chipId = String(prodChipFilter||'all');
    if(chipId !== 'all'){
      const def = chipOptions.find(c=>c.id===chipId);
      if(def){
        if(def.mode==='sale') list = list.filter(isSale);
        else if(def.mode==='new') list = list.filter(isNew);
        else if(def.mode==='hit') list = list.filter(isHit);
        else if(def.mode==='stock') list = list.filter(p=>p?.inStock !== false);
        else list = list.filter(p=>normTags(p).includes(String(def.id)));
      }
    }

    list.sort((a,b)=>{
      const aa = cleanTitle(a.title || '');
      const bb = cleanTitle(b.title || '');
      const c = aa.localeCompare(bb, 'uk');
      if(c!==0) return c;
      return (Number(a.price)||0) - (Number(b.price)||0);
    });
    return list;
  }, [products, prodSearch, prodCatFilter, prodChipFilter, categories, chipOptions]);

  const productChoices = useMemo(()=>{
    return (products||[]).slice().sort((a,b)=>{
      const aa = cleanTitle(a.title || '');
      const bb = cleanTitle(b.title || '');
      if(aa.localeCompare(bb) !== 0) return aa.localeCompare(bb);
      return Number(a.price||0) - Number(b.price||0);
    });
  },[products]);

  async function saveCategories(){
    try{
      setBusy(true);
      await api.putCategories(storeId, categories);
      notify('Категорії збережено');
    }catch(e){
      notify(`Категорії: ${e.message}`, 'err');
    }finally{
      setBusy(false);
    }
  }

  async function saveChips(){
    try{
      setBusy(true);
      const renameMap = chipsRenameRef.current || {};
      await api.putChips(storeId, chipsCfg, renameMap);
      chipsRenameRef.current = {};
      notify('Чипси збережено');
    }catch(e){
      notify(`Чипси: ${e.message}`, 'err');
    }finally{
      setBusy(false);
    }
  }

  function addRootCategory(){
    const id = prompt('ID категорії (латиниця/цифри/_, без пробілів):');
    if(!id) return;
    const title = prompt('Назва категорії:', id) || id;
    const exists = flattenCats(categories).some(c=>String(c.id)===String(id).trim());
    if(exists) return notify('Такий ID вже існує', 'err');
    setCategories(prev=>addCat(prev, 'root', { id, title }));
  }

  function addSubCategory(parentId){
    const id = prompt('ID підкатегорії (латиниця/цифри/_, без пробілів):');
    if(!id) return;
    const title = prompt('Назва підкатегорії:', id) || id;
    const exists = flattenCats(categories).some(c=>String(c.id)===String(id).trim());
    if(exists) return notify('Такий ID вже існує', 'err');
    setCategories(prev=>addCat(prev, parentId, { id, title }));
  }

  function renameCategory(id){
    const cur = flattenCats(categories).find(c=>c.id===id);
    const title = prompt('Нова назва:', cur?.title || id);
    if(title==null) return;
    setCategories(prev=>renameCat(prev, id, title));
  }

  function deleteCategory(id){
    const ids = collectCatIds(categories, id);
    const count = ids?.size || 1;
    if(!confirm(`Видалити категорію і всі підкатегорії? (буде видалено: ${count})`)) return;
    setCategories(prev=>deleteCat(prev, id));
    // clear categoryId for products that referenced deleted ids (local)
    setProducts(prev=>prev.map(p=>ids.has(String(p.categoryId||'')) ? { ...p, categoryId: '' } : p));
    notify('Категорію видалено (локально). Натисни “Зберегти” щоб застосувати в базі.');
  }

  function addChip(){
    const id = prompt('ID чипса (латиниця/цифри/_, без пробілів):');
    if(!id) return;
    const exists = (chipsCfg||[]).some(c=>String(c.id)===String(id).trim());
    if(exists) return notify('Такий ID вже існує', 'err');
    const label = prompt('Назва чипса:', id) || id;
    const mode = (prompt('Тип (tag/sale/new/hit/stock):', 'tag') || 'tag').trim();
    const okModes = new Set(['tag','sale','new','hit','stock']);
    const m = okModes.has(mode) ? mode : 'tag';
    setChipsCfg(prev=>[...(prev||[]), { id: String(id).trim(), label: String(label).trim(), mode: m }]);
  }

  function editChip(oldId){
    const cur = (chipsCfg||[]).find(c=>String(c.id)===String(oldId));
    if(!cur) return;
    const nextId = prompt('ID (зміна ID перенесе теги в товарах):', String(cur.id||''));
    if(nextId==null) return;
    const id = String(nextId).trim();
    if(!id) return notify('ID не може бути порожнім', 'err');
    if(id !== String(oldId) && (chipsCfg||[]).some(c=>String(c.id)===id)) return notify('Такий ID вже існує', 'err');
    const label = prompt('Назва:', String(cur.label||cur.title||cur.id||'')) || id;
    const mode = (prompt('Тип (tag/sale/new/hit/stock):', String(cur.mode||'tag')) || 'tag').trim();
    const okModes = new Set(['tag','sale','new','hit','stock']);
    const m = okModes.has(mode) ? mode : 'tag';

    // Track rename to apply on save (server will rewrite product tags).
    if(id !== String(oldId)){
      chipsRenameRef.current = { ...(chipsRenameRef.current||{}), [String(oldId)]: id };
      // update local products for immediate consistency
      setProducts(prev=>prev.map(p=>{
        const tags = Array.isArray(p?.tags) ? p.tags : (Array.isArray(p?.chips) ? p.chips : []);
        if(!Array.isArray(tags) || !tags.length) return p;
        const next = Array.from(new Set(tags.map(t=>String(t)===String(oldId) ? id : String(t)).filter(Boolean)));
        return { ...p, tags: next };
      }));
    }

    setChipsCfg(prev=>(prev||[]).map(c=>String(c.id)===String(oldId) ? { ...c, id, label: String(label).trim(), mode: m } : c));
  }

  function deleteChip(id){
    if(!confirm('Видалити чипс?')) return;
    setChipsCfg(prev=>(prev||[]).filter(c=>String(c.id)!==String(id)));
    // also remove from local products tags for clarity
    setProducts(prev=>prev.map(p=>{
      const tags = Array.isArray(p?.tags) ? p.tags : (Array.isArray(p?.chips) ? p.chips : []);
      if(!Array.isArray(tags) || !tags.length) return p;
      const next = tags.map(String).filter(t=>String(t)!==String(id));
      return { ...p, tags: next };
    }));
    notify('Чипс видалено (локально). Натисни “Зберегти” щоб застосувати в базі.');
  }

  const styles = {
    app: { height:'100vh', display:'flex' },
    nav: { width: 220, borderRight:'1px solid rgba(255,255,255,.08)', padding: 14, background:'#0b1220' },
    navTitle: { fontWeight: 900, letterSpacing:.2, marginBottom: 10 },
    navItem: (active)=>({
      width:'100%', textAlign:'left', padding:'10px 12px', borderRadius:12,
      border:'1px solid rgba(255,255,255,.10)',
      background: active ? 'rgba(99,102,241,.18)' : 'rgba(255,255,255,.03)',
      color:'#e5e7eb', cursor:'pointer', marginTop:8
    }),
    main: { flex:1, padding: 18, background:'linear-gradient(180deg,#0b1220,#0a1020 40%, #070b14)' },
    card: { border:'1px solid rgba(255,255,255,.10)', background:'rgba(255,255,255,.03)', borderRadius:18, padding: 14 },
    row: { display:'flex', gap: 12, flexWrap:'wrap', alignItems:'center' },
    label: { fontSize:12, opacity:.75, marginBottom:6 },
    input: { width:'100%', padding:'10px 12px', borderRadius:12, border:'1px solid rgba(255,255,255,.12)', background:'rgba(255,255,255,.04)', color:'#e5e7eb', outline:'none' },
    select: { padding:'10px 12px', borderRadius:12, border:'1px solid rgba(255,255,255,.12)', background:'rgba(255,255,255,.04)', color:'#e5e7eb', outline:'none' },
    btn: { padding:'10px 12px', borderRadius:12, border:'1px solid rgba(255,255,255,.12)', background:'rgba(99,102,241,.18)', color:'#e5e7eb', cursor:'pointer', fontWeight:800 },
    btn2: { padding:'10px 12px', borderRadius:12, border:'1px solid rgba(255,255,255,.12)', background:'rgba(255,255,255,.05)', color:'#e5e7eb', cursor:'pointer', fontWeight:800 },
    btnPrimary: { padding:'10px 12px', borderRadius:12, border:'1px solid rgba(99,102,241,.40)', background:'rgba(99,102,241,.28)', color:'#e5e7eb', cursor:'pointer', fontWeight:900 },
    btnDanger: { padding:'10px 12px', borderRadius:12, border:'1px solid rgba(239,68,68,.40)', background:'rgba(239,68,68,.22)', color:'#fee2e2', cursor:'pointer', fontWeight:900 },
    table: { width:'100%', borderCollapse:'separate', borderSpacing:'0 10px' },
    td: { padding:'10px 12px', verticalAlign:'top', border:'1px solid rgba(255,255,255,.08)', background:'rgba(255,255,255,.02)', borderRadius:12 },
    small: { fontSize:12, opacity:.72 }
  };

  const promo = home.blocks[3] && home.blocks[3].kind === 'promo' ? home.blocks[3] : { kind:'promo' };

  return (
    <div style={styles.app}>
      <div style={styles.nav}>
        <div style={styles.navTitle}>Адмінка</div>

        <div style={{ ...styles.card, padding: 12, marginBottom: 10 }}>
          <div style={styles.label}>API</div>
          <input
            style={styles.input}
            value={apiBase}
            onChange={(e)=>setApiBase(e.target.value)}
            placeholder={DEFAULT_API_BASE}
          />
          <div style={{ display:'flex', gap: 8, marginTop: 10 }}>
            <button
              style={styles.btn2}
              onClick={()=>{ location.reload(); }}
              title="Перезапустити адмінку"
            >
              Reload
            </button>
          </div>
          <div style={{ ...styles.small, marginTop: 10 }}>
            Admin: <b>4242</b> · API: <b>8787</b>
          </div>
        </div>

        <button style={styles.navItem(tab==='home')} onClick={()=>setTab('home')}>🏠 Головна (1–4)</button>
        <button style={styles.navItem(tab==='products')} onClick={()=>setTab('products')}>📦 Товари</button>
        <button style={styles.navItem(tab==='categories')} onClick={()=>setTab('categories')}>🗂️ Категорії</button>
        <button style={styles.navItem(tab==='chips')} onClick={()=>setTab('chips')}>🏷️ Чипси</button>
        <button style={styles.navItem(tab==='promos')} onClick={()=>setTab('promos')}>🔥 Акції</button>
        <button style={styles.navItem(tab==='orders')} onClick={()=>setTab('orders')}>🧾 Замовлення</button>
        <button style={styles.navItem(tab==='interactive')} onClick={()=>setTab('interactive')}>🖼️ Інтерактив (модерація)</button>

        {toast ? (
          <div style={{ marginTop: 12, padding:'10px 12px', borderRadius:14, border:'1px solid rgba(255,255,255,.10)',
            background: toast.kind==='err' ? 'rgba(239,68,68,.12)' : 'rgba(34,197,94,.10)' }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>{toast.msg}</div>
          </div>
        ) : null}

        {busy ? (
          <div style={{ marginTop: 12, fontSize: 12, opacity: .75 }}>⏳ Працюю…</div>
        ) : null}
      </div>

      <div style={styles.main}>
        {tab === 'home' ? (
          <div style={{ display:'grid', gridTemplateColumns:'1fr', gap: 14, maxWidth: 980 }}>
            <div style={styles.card}>
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, marginBottom: 10 }}>
                <div style={{ fontSize: 18, fontWeight: 900 }}>Головна сторінка</div>
                <div style={{ display:'flex', gap:8 }}>
                  <button style={styles.btn2} onClick={()=>notify('Застосовано')}>Застосувати</button>
                  <button style={styles.btn} onClick={saveHome}>Зберегти</button>
                </div>
              </div>

              <div style={styles.row}>
                <div style={{ flex: 1, minWidth: 260 }}>
                  <div style={styles.label}>Назва</div>
                  <input style={styles.input} value={home.brandName} onChange={(e)=>setHome(h=>({ ...h, brandName: e.target.value }))} />
                </div>

                <div style={{ flex: 1, minWidth: 260 }}>
                  <div style={styles.label}>Менеджер (username або посилання)</div>
                  <input style={styles.input} value={home.managerLink} onChange={(e)=>setHome(h=>({ ...h, managerLink: e.target.value }))} placeholder="@manager" />
                </div>
              </div>

              <div style={{ marginTop: 12 }}>
                <div style={styles.label}>Аватарка (URL або Upload)</div>
                <div style={{ display:'flex', gap: 10, flexWrap:'wrap' }}>
                  <input style={{ ...styles.input, flex: 1, minWidth: 360 }} value={home.brandAvatar} onChange={(e)=>setHome(h=>({ ...h, brandAvatar: e.target.value }))} placeholder="https://..." />
                  <button style={styles.btn2} onClick={()=>uploadTo((url)=>setHome(h=>({ ...h, brandAvatar: url })))}>Upload</button>
                  {home.brandAvatar ? (
                    <button style={styles.btn2} onClick={()=>setHome(h=>({ ...h, brandAvatar:'' }))}>Clear</button>
                  ) : null}
                </div>

                <div style={{ marginTop: 10, display:'flex', gap: 12, alignItems:'center' }}>
                  <div style={{ width: 54, height: 54, borderRadius: 999, overflow:'hidden', border:'1px solid rgba(255,255,255,.12)', background:'rgba(255,255,255,.06)' }}>
                    {home.brandAvatar ? (
                      <img alt="avatar" src={home.brandAvatar} style={{ width:'100%', height:'100%', objectFit:'cover' }} />
                    ) : null}
                  </div>
                  <div style={styles.small}>Порада: краще квадрат 512×512, PNG/JPG.</div>
                </div>
              </div>
            </div>

            <div style={styles.card}>
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, marginBottom: 10 }}>
                <div style={{ fontSize: 16, fontWeight: 900 }}>Про магазин (текст)</div>
                <div style={{ display:'flex', gap:8 }}>
                  <button style={styles.btn2} onClick={()=>notify('Застосовано')}>Застосувати</button>
                  <button style={styles.btn} onClick={saveHome}>Зберегти</button>
                </div>
              </div>
              <textarea
                style={{ ...styles.textarea, minHeight: 160 }}
                value={home.aboutText}
                onChange={(e)=>setHome(h=>({ ...h, aboutText: e.target.value }))}
                placeholder="Коротко: доставка, оплата, адреса, графік, гарантія, контакти…"
              />
              <div style={styles.small}>Показується в кнопці “Про магазин” у правому верхньому куті каталогу.</div>
            </div>

            <div style={styles.card}>
              <div style={{ fontSize: 16, fontWeight: 900, marginBottom: 10 }}>Повідомлення 1–3 (текст)</div>

              {[0,1,2].map((i)=>(
                <div key={i} style={{ marginTop: i?12:0, paddingTop: i?12:0, borderTop: i?'1px dashed rgba(255,255,255,.10)':'none' }}>
                  <div style={styles.row}>
                    <div style={{ flex: 1, minWidth: 420 }}>
                      <div style={styles.label}>Повідомлення {i+1}</div>
                      <input
                        style={styles.input}
                        value={home.blocks[i]?.text || ''}
                        onChange={(e)=>{
                          const v = e.target.value;
                          setHome(h=>{
                            const blocks = h.blocks.slice();
                            blocks[i] = { ...blocks[i], kind:'text', text: v };
                            return { ...h, blocks };
                          });
                        }}
                      />
                    </div>

                    <label style={{ display:'flex', gap: 8, alignItems:'center', userSelect:'none' }}>
                      <input
                        type="checkbox"
                        checked={home.blocks[i]?.enabled !== false}
                        onChange={(e)=>{
                          const v = e.target.checked;
                          setHome(h=>{
                            const blocks = h.blocks.slice();
                            blocks[i] = { ...blocks[i], kind:'text', enabled: v };
                            return { ...h, blocks };
                          });
                        }}
                      />
                      <span style={styles.small}>Показувати</span>
                    </label>
                  </div>
                </div>
              ))}
            </div>

            <div style={styles.card}>
              <div style={{ fontSize: 16, fontWeight: 900, marginBottom: 10 }}>Повідомлення 4 (акція + кнопка)</div>

              <div style={styles.row}>
                <div style={{ flex: 1, minWidth: 420 }}>
                  <div style={styles.label}>Текст повідомлення 4</div>
                  <input
                    style={styles.input}
                    value={promo.text || ''}
                    onChange={(e)=>{
                      const v = e.target.value;
                      setHome(h=>{
                        const blocks = h.blocks.slice();
                        blocks[3] = { ...(blocks[3]||{}), kind:'promo', text: v };
                        return { ...h, blocks };
                      });
                    }}
                    placeholder="Напр.: Суперзнижка на корм 🔥"
                  />
                </div>

                <label style={{ display:'flex', gap: 8, alignItems:'center', userSelect:'none' }}>
                  <input
                    type="checkbox"
                    checked={promo.enabled !== false}
                    onChange={(e)=>{
                      const v = e.target.checked;
                      setHome(h=>{
                        const blocks = h.blocks.slice();
                        blocks[3] = { ...(blocks[3]||{}), kind:'promo', enabled: v };
                        return { ...h, blocks };
                      });
                    }}
                  />
                  <span style={styles.small}>Показувати</span>
                </label>
              </div>

              <div style={{ marginTop: 12 }}>
                <div style={styles.label}>Фото для повідомлення 4 (URL або Upload)</div>
                <div style={{ display:'flex', gap: 10, flexWrap:'wrap' }}>
                  <input
                    style={{ ...styles.input, flex: 1, minWidth: 360 }}
                    value={promo.image || ''}
                    onChange={(e)=>{
                      const v = e.target.value;
                      setHome(h=>{
                        const blocks = h.blocks.slice();
                        blocks[3] = { ...(blocks[3]||{}), kind:'promo', image: v };
                        return { ...h, blocks };
                      });
                    }}
                    placeholder="https://..."
                  />
                  <button style={styles.btn2} onClick={()=>uploadTo((url)=>setHome(h=>{
                    const blocks = h.blocks.slice();
                    blocks[3] = { ...(blocks[3]||{}), kind:'promo', image: url };
                    return { ...h, blocks };
                  }))}>Upload</button>
                  {promo.image ? (
                    <button style={styles.btn2} onClick={()=>setHome(h=>{
                      const blocks = h.blocks.slice();
                      blocks[3] = { ...(blocks[3]||{}), kind:'promo', image:'' };
                      return { ...h, blocks };
                    })}>Clear</button>
                  ) : null}
                </div>
              </div>

              <div style={{ marginTop: 12, display:'grid', gridTemplateColumns:'1fr 1fr', gap: 12 }}>
                <div>
                  <div style={styles.label}>Текст кнопки</div>
                  <input
                    style={styles.input}
                    value={promo.buttonText || ''}
                    onChange={(e)=>{
                      const v = e.target.value;
                      setHome(h=>{
                        const blocks = h.blocks.slice();
                        blocks[3] = { ...(blocks[3]||{}), kind:'promo', buttonText: v };
                        return { ...h, blocks };
                      });
                    }}
                    placeholder="Відкрити акцію"
                  />
                </div>

                <div>
                  <div style={styles.label}>Магазин (де відкривати модалку)</div>
                  <select
                    style={styles.select}
                    value={promo.storeId || 'cats'}
                    onChange={(e)=>{
                      const v = e.target.value;
                      setHome(h=>{
                        const blocks = h.blocks.slice();
                        blocks[3] = { ...(blocks[3]||{}), kind:'promo', storeId: v };
                        return { ...h, blocks };
                      });
                    }}
                  >
                    {stores.map(s=>(
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>

                <div style={{ gridColumn:'1 / span 2' }}>
                  <div style={styles.label}>Товар для відкриття (ID)</div>
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 320px', gap: 10, alignItems:'center' }}>
                    <input
                      style={{ ...styles.input, width:'100%' }}
                      value={promo.productId || ''}
                      onChange={(e)=>{
                        const v = e.target.value;
                        setHome(h=>{
                          const blocks = h.blocks.slice();
                          blocks[3] = { ...(blocks[3]||{}), kind:'promo', productId: v };
                          return { ...h, blocks };
                        });
                      }}
                      placeholder="Напр.: 1"
                    />
                    <select
                      style={styles.select}
                      value={promo.productId || ''}
                      onChange={(e)=>{
                        const v = e.target.value;
                        setHome(h=>{
                          const blocks = h.blocks.slice();
                          blocks[3] = { ...(blocks[3]||{}), kind:'promo', productId: v };
                          return { ...h, blocks };
                        });
                      }}
                    >
                      <option value="">— Обрати зі списку —</option>
                      {products.map(p=>(<option key={p.id} value={p.id}>{String(p.id)} — {p.title}</option>))}
                    </select>
                  </div>
                  <div style={{ marginTop: 10, display:'flex', gap: 10, flexWrap:'wrap' }}>
                    <button style={styles.btn2} onClick={()=>openProductModal(null)}>＋ Додати товар</button>
                    <button
                      style={styles.btn2}
                      disabled={!promo.productId}
                      onClick={()=>{
                        const p = products.find(x=>String(x.id)===String(promo.productId));
                        if(p) openProductModal(p);
                      }}
                    >
                      ✏️ Редагувати вибраний
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ marginTop: 12, ...styles.small }}>
                Порада: якщо хочеш прості ID 1,2,3… — при створенні можна залишати ID порожнім (API сам згенерує), а потім використовуй цей ID у повідомленні 4.
              </div>
            </div>
          </div>
        ) : null}

        {tab === 'products' ? (
          <div style={{ maxWidth: 1180, display:'grid', gap: 14 }}>
            <div style={styles.card}>
              <div style={{ display:'flex', justifyContent:'space-between', gap: 12, flexWrap:'wrap', alignItems:'center' }}>
                <div>
                  <div style={{ fontSize: 18, fontWeight: 900 }}>Товари</div>
                  <div style={styles.small}>Фільтри по категорії враховують підкатегорії. Чипси беруться з вкладки “Чипси” (mode=tag) + системні (sale/new/hit/stock).</div>
                </div>
                <div style={{ display:'flex', gap: 10, flexWrap:'wrap', alignItems:'center' }}>
                  <select style={styles.select} value={storeId} onChange={(e)=>setStoreId(e.target.value)}>
                    {stores.map(s=>(<option key={s.id} value={s.id}>{s.name || s.title || s.id}</option>))}
                  </select>
                  <button style={styles.btn2} onClick={()=>refreshProductsTab()} title="Оновити дані">Refresh</button>
                  <button style={styles.btn2} onClick={()=>openProductModal(null)}>＋ Додати товар</button>
                </div>
              </div>

              <div style={{ marginTop: 12, display:'flex', gap: 10, flexWrap:'wrap', alignItems:'center' }}>
                <input
                  style={{ ...styles.input, flex:'1 1 260px', minWidth: 220 }}
                  value={prodSearch}
                  onChange={(e)=>setProdSearch(e.target.value)}
                  placeholder="Пошук (назва / id)"
                />
                <select style={{ ...styles.select, minWidth: 240 }} value={prodCatFilter} onChange={(e)=>setProdCatFilter(e.target.value)}>
                  <option value="all">Усі категорії</option>
                  {flatCats.map(c=>(
                    <option key={c.id} value={c.id}>{`${'— '.repeat(c.depth)}${c.title}`}</option>
                  ))}
                </select>
                <select style={{ ...styles.select, minWidth: 220 }} value={prodChipFilter} onChange={(e)=>setProdChipFilter(e.target.value)}>
                  {chipOptions.map(c=>(<option key={c.id} value={c.id}>{c.label}</option>))}
                </select>
              </div>

              <div style={{ marginTop: 12, overflowX:'auto' }}>
                <table style={{ width:'100%', borderCollapse:'separate', borderSpacing:'0 10px' }}>
                  <thead>
                    <tr style={{ opacity: .7, fontSize: 12 }}>
                      <th align="left" style={{ padding:'0 10px' }}>Товар</th>
                      <th align="left" style={{ padding:'0 10px' }}>Категорія</th>
                      <th align="left" style={{ padding:'0 10px' }}>Ціна</th>
                      <th align="left" style={{ padding:'0 10px' }}>Чипси</th>
                      <th align="left" style={{ padding:'0 10px' }}>Статус</th>
                      <th align="right" style={{ padding:'0 10px' }}>Дії</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredProducts.map(p=>{
                      const catTitle = (flatCats.find(c=>String(c.id)===String(p.categoryId||''))?.title) || '';
                      const tags = normTags(p);
                      const tagLabel = (id)=>{
                        const x = (chipsCfg||[]).find(c=>String(c?.id||'')===String(id));
                        return String(x?.label||x?.title||id);
                      };
                      const pill = { padding:'4px 10px', borderRadius:999, border:'1px solid rgba(255,255,255,.10)', background:'rgba(255,255,255,.06)', fontSize:12, fontWeight:800, whiteSpace:'nowrap' };
                      return (
                        <tr key={p.id}>
                          <td style={{ padding:'10px 12px', border:'1px solid rgba(255,255,255,.08)', background:'rgba(255,255,255,.02)', borderRadius:14 }}>
                            <div style={{ display:'flex', gap: 12, alignItems:'center' }}>
                              <div style={{ width: 52, height: 52, borderRadius: 14, overflow:'hidden', border:'1px solid rgba(255,255,255,.10)', background:'rgba(255,255,255,.04)', flex:'0 0 auto' }}>
                                {p.image ? (<img src={p.image} alt="" style={{ width:'100%', height:'100%', objectFit:'cover', display:'block' }} />) : null}
                              </div>
                              <div style={{ minWidth: 220 }}>
                                <div style={{ fontWeight: 900 }}>{cleanTitle(p.title || '')}</div>
                                <div style={styles.small}>ID: <code style={{ fontWeight: 900 }}>{String(p.id)}</code></div>
                              </div>
                            </div>
                          </td>

                          <td style={{ padding:'10px 12px', border:'1px solid rgba(255,255,255,.08)', background:'rgba(255,255,255,.02)', borderRadius:14 }}>
                            <div style={{ fontWeight: 900 }}>{catTitle || '—'}</div>
                            {p.categoryId ? (<div style={styles.small}>#{String(p.categoryId)}</div>) : (<div style={styles.small}>Без категорії</div>)}
                          </td>

                          <td style={{ padding:'10px 12px', border:'1px solid rgba(255,255,255,.08)', background:'rgba(255,255,255,.02)', borderRadius:14 }}>
                            <div style={{ fontWeight: 900 }}>{Number(p.price)||0} ₴</div>
                            {isSale(p) ? (<div style={styles.small}>Було: <span style={{ textDecoration:'line-through' }}>{Number(p.oldPrice)||0} ₴</span></div>) : (<div style={styles.small}> </div>)}
                          </td>

                          <td style={{ padding:'10px 12px', border:'1px solid rgba(255,255,255,.08)', background:'rgba(255,255,255,.02)', borderRadius:14 }}>
                            <div style={{ display:'flex', flexWrap:'wrap', gap: 6 }}>
                              {isSale(p) ? (<span style={pill}>Акція</span>) : null}
                              {isNew(p) ? (<span style={pill}>Новинка</span>) : null}
                              {isHit(p) ? (<span style={pill}>Хіт</span>) : null}
                              {(p?.inStock !== false) ? (<span style={pill}>В наявності</span>) : null}
                              {tags.map(id=>(<span key={id} style={pill}>{tagLabel(id)}</span>))}
                              {(!isSale(p) && !isNew(p) && !isHit(p) && (p?.inStock === false) && tags.length===0) ? (<span style={styles.small}>—</span>) : null}
                            </div>
                          </td>

                          <td style={{ padding:'10px 12px', border:'1px solid rgba(255,255,255,.08)', background:'rgba(255,255,255,.02)', borderRadius:14 }}>
                            <div style={{ display:'flex', gap: 10, flexWrap:'wrap' }}>
                              <span style={pill}>{p.published !== false ? 'published' : 'hidden'}</span>
                              <span style={pill}>{p.inStock !== false ? 'inStock' : 'out'}</span>
                            </div>
                          </td>

                          <td style={{ padding:'10px 12px', border:'1px solid rgba(255,255,255,.08)', background:'rgba(255,255,255,.02)', borderRadius:14, textAlign:'right' }}>
                            <div style={{ display:'flex', justifyContent:'flex-end', gap: 10, flexWrap:'wrap' }}>
                              <button style={styles.btn2} onClick={()=>openProductModal(p)}>Edit</button>
                              <button style={styles.btnDanger} onClick={()=>deleteProduct(p.id)}>Delete</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {filteredProducts.length === 0 ? (
                  <div style={{ marginTop: 10, ...styles.small }}>Немає товарів за поточними фільтрами.</div>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}



        {tab === 'categories' ? (
          <div style={{ maxWidth: 1100, display:'grid', gap: 14 }}>
            <div style={styles.card}>
              <div style={{ display:'flex', justifyContent:'space-between', gap: 12, flexWrap:'wrap', alignItems:'center' }}>
                <div>
                  <div style={{ fontSize: 18, fontWeight: 900 }}>Категорії</div>
                  <div style={styles.small}>ID категорії використовується в товарах як <code>categoryId</code>. Підкатегорії — в середині батьківської.</div>
                </div>
                <div style={{ display:'flex', gap: 10, flexWrap:'wrap', alignItems:'center' }}>
                  <select style={styles.select} value={storeId} onChange={(e)=>setStoreId(e.target.value)}>
                    {stores.map(s=>(<option key={s.id} value={s.id}>{s.name || s.title || s.id}</option>))}
                  </select>
                  <button style={styles.btn} onClick={addRootCategory}>＋ Додати</button>
                  <button style={styles.btn} onClick={() => notify('Застосовано')}>✓ Застосувати</button>
                  <button style={styles.btnPrimary} onClick={saveCategories}>💾 Зберегти</button>
                </div>
              </div>
            </div>

            <div style={styles.card}>
              <div style={{ overflowX:'auto' }}>
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>ID</th>
                      <th style={styles.th}>Назва</th>
                      <th style={styles.th}>Шлях</th>
                      <th style={styles.th}>Дії</th>
                    </tr>
                  </thead>
                  <tbody>
                    {flatCats.length ? flatCats.map(c=>(
                      <tr key={c.id}>
                        <td style={styles.td}><code>{c.id}</code></td>
                        <td style={styles.td}><div style={{ paddingLeft: 8 + c.depth * 16, fontWeight: 800 }}>{c.title}</div></td>
                        <td style={styles.td}><div style={styles.small}>{c.trail.join(' / ')}</div></td>
                        <td style={styles.td}>
                          <div style={{ display:'flex', gap: 8, flexWrap:'wrap' }}>
                            <button style={styles.btn} onClick={()=>addSubCategory(c.id)}>＋ Підкат.</button>
                            <button style={styles.btn} onClick={()=>renameCategory(c.id)}>✏️ Назва</button>
                            <button style={styles.btnDanger} onClick={()=>deleteCategory(c.id)}>🗑️</button>
                          </div>
                        </td>
                      </tr>
                    )) : (
                      <tr><td style={styles.td} colSpan={4}><div style={styles.small}>Категорій ще нема. Натисни “Додати”.</div></td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}

        {tab === 'chips' ? (
          <div style={{ maxWidth: 1100, display:'grid', gap: 14 }}>
            <div style={styles.card}>
              <div style={{ display:'flex', justifyContent:'space-between', gap: 12, flexWrap:'wrap', alignItems:'center' }}>
                <div>
                  <div style={{ fontSize: 18, fontWeight: 900 }}>Чипси</div>
                  <div style={styles.small}>Можна створювати, редагувати, видаляти. Типи: <code>sale/new/hit/stock</code> або <code>tag</code> (кастомний).</div>
                </div>
                <div style={{ display:'flex', gap: 10, flexWrap:'wrap', alignItems:'center' }}>
                  <select style={styles.select} value={storeId} onChange={(e)=>setStoreId(e.target.value)}>
                    {stores.map(s=>(<option key={s.id} value={s.id}>{s.name || s.title || s.id}</option>))}
                  </select>
                  <button style={styles.btn} onClick={addChip}>＋ Додати</button>
                  <button style={styles.btnPrimary} onClick={saveChips}>💾 Зберегти</button>
                </div>
              </div>
            </div>

            <div style={styles.card}>
              <div style={{ overflowX:'auto' }}>
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>ID</th>
                      <th style={styles.th}>Назва</th>
                      <th style={styles.th}>Тип</th>
                      <th style={styles.th}>Дії</th>
                    </tr>
                  </thead>
                  <tbody>
                    {chipOptions.filter(x=>x.id!=='all').length ? chipOptions.filter(x=>x.id!=='all').map(c=>(
                      <tr key={c.id}>
                        <td style={styles.td}><code>{c.id}</code></td>
                        <td style={styles.td}><div style={{ fontWeight: 900 }}>{c.label}</div></td>
                        <td style={styles.td}><div style={styles.small}>{c.mode}</div></td>
                        <td style={styles.td}>
                          <div style={{ display:'flex', gap: 8, flexWrap:'wrap' }}>
                            <button style={styles.btn} onClick={()=>editChip(c.id)}>✏️ Редаг.</button>
                            <button style={styles.btnDanger} onClick={()=>deleteChip(c.id)}>🗑️</button>
                          </div>
                        </td>
                      </tr>
                    )) : (
                      <tr><td style={styles.td} colSpan={4}><div style={styles.small}>Нема чипсів. Натисни “Додати”.</div></td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}

        
{tab === 'promos' ? (
  <PromosTab
    storeId={storeId}
    stores={stores}
    promos={promos}
    setPromos={setPromos}
    categories={categories}
    products={promoProducts}
    api={api}
    styles={styles}
    notify={notify}
    busy={busy}
    setBusy={setBusy}
  />
) : null}

{tab === 'orders' ? (
          <div style={{ maxWidth: 1100, display:'grid', gap: 14 }}>
            <div style={styles.card}>
              <div style={{ display:'flex', gap: 10, flexWrap:'wrap', justifyContent:'space-between', alignItems:'center' }}>
                <div>
                  <div style={{ fontSize: 18, fontWeight: 900 }}>Замовлення</div>
                  <div style={styles.small}>Статус можна міняти прямо тут.</div>
                </div>
                <button
                  style={styles.btn2}
                  onClick={async ()=>{
                    try{
                      setBusy(true);
                      const r = await api.getOrders();
                      setOrders(Array.isArray(r.orders)?r.orders:[]);
                      notify('Оновлено');
                    }catch(e){
                      notify(e.message,'err');
                    }finally{
                      setBusy(false);
                    }
                  }}
                >
                  Refresh
                </button>
              </div>
            </div>

            <div style={styles.card}>
              <div style={{ overflowX:'auto' }}>
                <table style={{ width:'100%', borderCollapse:'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign:'left', opacity:.85 }}>
                      <th style={{ padding:'10px 8px', borderBottom:'1px solid rgba(255,255,255,.10)' }}>ID</th>
                      <th style={{ padding:'10px 8px', borderBottom:'1px solid rgba(255,255,255,.10)' }}>Дата</th>
                      <th style={{ padding:'10px 8px', borderBottom:'1px solid rgba(255,255,255,.10)' }}>Сума</th>
                      <th style={{ padding:'10px 8px', borderBottom:'1px solid rgba(255,255,255,.10)' }}>Статус</th>
                      <th style={{ padding:'10px 8px', borderBottom:'1px solid rgba(255,255,255,.10)' }}>Контакт</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.length ? orders.map(o=>(
                      <tr key={o.id}>
                        <td style={{ padding:'10px 8px', borderBottom:'1px solid rgba(255,255,255,.06)', fontFamily:'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace' }}>
                          {o.id}
                        </td>
                        <td style={{ padding:'10px 8px', borderBottom:'1px solid rgba(255,255,255,.06)' }}>
                          {o.createdAt ? new Date(o.createdAt).toLocaleString() : '-'}
                        </td>
                        <td style={{ padding:'10px 8px', borderBottom:'1px solid rgba(255,255,255,.06)' }}>
                          {o.total ?? '-'}
                        </td>
                        <td style={{ padding:'10px 8px', borderBottom:'1px solid rgba(255,255,255,.06)' }}>
                          <select
                            style={styles.select}
                            value={o.status || 'pending'}
                            onChange={async (e)=>{
                              const next = e.target.value;
                              setOrders(prev=>prev.map(x=>x.id===o.id ? { ...x, status: next } : x));
                              try{
                                await api.patchOrder(o.id, { status: next });
                                notify('Статус оновлено');
                              }catch(err){
                                notify(err.message,'err');
                                setOrders(prev=>prev.map(x=>x.id===o.id ? { ...x, status: o.status } : x));
                              }
                            }}
                          >
                            <option value="pending">pending</option>
                            <option value="confirmed">confirmed</option>
                            <option value="rejected">rejected</option>
                            <option value="done">done</option>
                          </select>
                        </td>
                        <td style={{ padding:'10px 8px', borderBottom:'1px solid rgba(255,255,255,.06)' }}>
                          <div>{o.phone || '-'}</div>
                          <div style={styles.small}>{o.name || ''}</div>
                        </td>
                      </tr>
                    )) : (
                      <tr>
                        <td colSpan={5} style={{ padding:'14px 8px', opacity:.75 }}>Немає замовлень або не завантажено.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}

{tab === 'interactive' ? (
          <div style={{ maxWidth: 1100, display:'grid', gap: 14 }}>
            <div style={styles.card}>
              <div style={{ display:'flex', gap: 10, flexWrap:'wrap', justifyContent:'space-between', alignItems:'center' }}>
                <div>
                  <div style={{ fontSize: 18, fontWeight: 900 }}>Інтерактив · модерація фото</div>
                  <div style={styles.small}>Тут ви підтверджуєте фото перед тим, як воно з’явиться у стрічці.</div>
                </div>
                <button
                  style={styles.btn2}
                  onClick={async ()=>{
                    try{
                      setBusy(true);
                      const r = await api.getInteractivePosts('pending');
                      setInteractivePosts(Array.isArray(r.posts)?r.posts:[]);
                      notify('Оновлено');
                    }catch(e){
                      notify(e.message,'err');
                    }finally{
                      setBusy(false);
                    }
                  }}
                >
                  Refresh
                </button>
              </div>
            </div>

            <div style={styles.card}>
              {interactivePosts.length ? (
                <div style={{ display:'grid', gridTemplateColumns:'repeat(2, minmax(0, 1fr))', gap: 12 }}>
                  {interactivePosts.map(p => (
                    <div key={p.id} style={{ border:'1px solid rgba(255,255,255,.10)', borderRadius: 16, overflow:'hidden', background:'rgba(0,0,0,.10)' }}>
                      <div style={{ width:'100%', aspectRatio:'1 / 1', background:'rgba(255,255,255,.06)' }}>
                        {p.image ? <img alt="" src={p.image} style={{ width:'100%', height:'100%', objectFit:'cover', display:'block' }} /> : null}
                      </div>
                      <div style={{ padding: 12, display:'grid', gap: 8 }}>
                        <div style={{ display:'flex', justifyContent:'space-between', gap: 10 }}>
                          <div style={{ minWidth:0 }}>
                            <div style={{ fontWeight: 900, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{p.userName || 'Гість'}</div>
                            <div style={styles.small}>{p.createdAt ? new Date(p.createdAt).toLocaleString() : ''}</div>
                          </div>
                          <div style={{ fontWeight: 900 }}>{Array.isArray(p.likes)?p.likes.length:0} ❤️</div>
                        </div>

                        {p.productTitle ? (
                          <div style={{ fontSize: 13, opacity: .85 }}><b>Товар:</b> {p.productTitle}</div>
                        ) : null}
                        {p.caption ? (
                          <div style={{ fontSize: 13, opacity: .85, lineHeight:'18px' }}>{p.caption}</div>
                        ) : null}

                        <div style={{ display:'flex', gap: 8, marginTop: 4 }}>
                          <button
                            style={styles.btn}
                            onClick={async ()=>{
                              const prev = interactivePosts;
                              setInteractivePosts(prev.filter(x=>x.id!==p.id));
                              try{
                                await api.patchInteractivePost(p.id, { status:'approved' });
                                notify('Підтверджено');
                              }catch(e){
                                notify(e.message,'err');
                                setInteractivePosts(prev);
                              }
                            }}
                          >
                            ✅ Підтвердити
                          </button>
                          <button
                            style={styles.btn2}
                            onClick={async ()=>{
                              const prev = interactivePosts;
                              setInteractivePosts(prev.filter(x=>x.id!==p.id));
                              try{
                                await api.patchInteractivePost(p.id, { status:'rejected' });
                                notify('Відхилено');
                              }catch(e){
                                notify(e.message,'err');
                                setInteractivePosts(prev);
                              }
                            }}
                          >
                            🗑️ Відхилити
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ opacity: .75, fontSize: 13 }}>Немає фото на модерації.</div>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {prodModalOpen ? (
        <div
          style={{
            position:'fixed',
            inset:0,
            zIndex: 200,
            background:'rgba(0,0,0,.55)',
            display:'flex',
            alignItems:'center',
            justifyContent:'center',
            padding: 14
          }}
          onMouseDown={(e)=>{ if(e.target===e.currentTarget) closeProductModal(); }}
        >
          <div style={{
            width:'min(980px, 100%)',
            maxHeight:'90vh',
            overflow:'auto',
            borderRadius: 22,
            background:'rgba(11,18,32,.98)',
            border:'1px solid rgba(255,255,255,.12)',
            padding: 14
          }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap: 12 }}>
              <div>
                <div style={{ fontSize: 18, fontWeight: 900 }}>{prodEditingId ? 'Редагування товару' : 'Новий товар'}</div>
                <div style={styles.small}>Дизайн “як у моно”: мінімум полів, максимум зрозумілості.</div>
              </div>
              <button style={styles.btn2} onClick={closeProductModal}>✕</button>
            </div>

            <div style={{ marginTop: 12, display:'grid', gridTemplateColumns:'1fr 1fr', gap: 12 }}>
              <div>
                <div style={styles.label}>ID (опц.)</div>
                <input style={styles.input} value={prodDraft.id} onChange={(e)=>setProdDraft(prev=>({ ...prev, id: e.target.value }))} placeholder="dogs-treats-1" />
              </div>
              <div>
                <div style={styles.label}>Назва</div>
                <input style={styles.input} value={prodDraft.title} onChange={(e)=>setProdDraft(prev=>({ ...prev, title: e.target.value }))} placeholder="Ласощі для собак — мікс" />
              </div>

              <div>
                <div style={styles.label}>Ціна</div>
                <input style={styles.input} value={prodDraft.price} onChange={(e)=>setProdDraft(prev=>({ ...prev, price: e.target.value }))} inputMode="decimal" />
              </div>
              <div>
                <div style={styles.label}>Стара ціна (для “Акції”)</div>
                <input style={styles.input} value={prodDraft.oldPrice} onChange={(e)=>setProdDraft(prev=>({ ...prev, oldPrice: e.target.value }))} inputMode="decimal" placeholder="порожньо = без акції" />
              </div>

              <div>
                <div style={styles.label}>Категорія</div>
                <select style={styles.select} value={prodDraft.categoryId} onChange={(e)=>setProdDraft(prev=>({ ...prev, categoryId: e.target.value }))}>
                  <option value="">— Без категорії —</option>
                  {flattenCats(categories).map(c=>(
                    <option key={c.id} value={c.id}>{`${'— '.repeat(c.depth)}${c.title}`}</option>
                  ))}
                </select>
              </div>

              <div>
                <div style={styles.label}>Бейдж (для “Новинки/Хіти”)</div>
                <select style={styles.select} value={prodDraft.badge} onChange={(e)=>setProdDraft(prev=>({ ...prev, badge: e.target.value }))}>
                  <option value="">—</option>
                  <option value="new">new (Новинка)</option>
                  <option value="popular">popular (Хіт)</option>
                </select>
              </div>
            </div>

            <div style={{ marginTop: 12, display:'flex', gap: 10, flexWrap:'wrap', alignItems:'center' }}>
              <label style={{ display:'flex', gap: 8, alignItems:'center', cursor:'pointer' }}>
                <input type="checkbox" checked={!!prodDraft.published} onChange={(e)=>setProdDraft(prev=>({ ...prev, published: e.target.checked }))} />
                <span>Published</span>
              </label>
              <label style={{ display:'flex', gap: 8, alignItems:'center', cursor:'pointer' }}>
                <input type="checkbox" checked={!!prodDraft.inStock} onChange={(e)=>setProdDraft(prev=>({ ...prev, inStock: e.target.checked }))} />
                <span>В наявності</span>
              </label>

              <button
                style={styles.btn}
                onClick={()=>{
                  const p = Number(String(prodDraft.price||'0').replace(',','.'));
                  const op = Number(String(prodDraft.oldPrice||'').replace(',','.'));
                  const is = Number.isFinite(p) && Number.isFinite(op) && op>p;
                  if(is) setProdDraft(prev=>({ ...prev, oldPrice: '' }));
                  else if(Number.isFinite(p)) setProdDraft(prev=>({ ...prev, oldPrice: String(Math.max(p+1, Math.round(p*1.2))) }));
                }}
              >
                {(()=>{ const p=Number(String(prodDraft.price||'0').replace(',','.')); const op=Number(String(prodDraft.oldPrice||'').replace(',','.')); return (Number.isFinite(p)&&Number.isFinite(op)&&op>p) ? 'Зняти “Акція”' : 'Зробити “Акція”'; })()}
              </button>

              <button
                style={styles.btn}
                onClick={()=>{
                  setProdDraft(prev=>({ ...prev, badge: prev.badge==='new' ? '' : 'new' }));
                }}
              >
                {prodDraft.badge==='new' ? 'Зняти “Новинка”' : 'Позначити “Новинка”'}
              </button>

              <button
                style={styles.btn}
                onClick={()=>{
                  setProdDraft(prev=>({ ...prev, badge: prev.badge==='popular' ? '' : 'popular' }));
                }}
              >
                {prodDraft.badge==='popular' ? 'Зняти “Хіт”' : 'Позначити “Хіт”'}
              </button>
            </div>

            <div style={{ marginTop: 12 }}>
              <div style={styles.label}>Кастомні теги (чипси з mode=tag)</div>
              <div style={{ display:'flex', gap: 8, flexWrap:'wrap' }}>
                {(chipsCfg||[]).filter(c=>String(c?.mode||'tag')==='tag').map(c=>{
                  const id = String(c?.id||'').trim();
                  const label = String(c?.label||c?.title||id).trim()||id;
                  const on = Array.isArray(prodDraft.tags) && prodDraft.tags.includes(id);
                  return (
                    <label key={id} style={{ display:'flex', gap: 8, alignItems:'center', padding:'8px 10px', borderRadius: 14, border:'1px solid rgba(255,255,255,.10)', background: on ? 'rgba(99,102,241,.18)' : 'rgba(255,255,255,.03)', cursor:'pointer', fontWeight: 800 }}>
                      <input type="checkbox" checked={on} onChange={(e)=>toggleDraftTag(id, e.target.checked)} />
                      <span>{label}</span>
                    </label>
                  );
                })}
                {(!(chipsCfg||[]).some(c=>String(c?.mode||'tag')==='tag')) ? (
                  <div style={styles.small}>Немає tag-чипсів. Створи їх у вкладці “Чипси”, mode=tag.</div>
                ) : null}
              </div>
            </div>

            <div style={{ marginTop: 12, display:'grid', gridTemplateColumns:'1fr 1fr', gap: 12 }}>
              <div>
                <div style={styles.label}>Фото (URL)</div>
                <input style={styles.input} value={prodDraft.image} onChange={(e)=>setProdDraft(prev=>({ ...prev, image: e.target.value }))} placeholder="https://..." />
              </div>
              <div>
                <div style={styles.label}>Інші фото (1 URL на рядок)</div>
                <textarea style={{ ...styles.input, height: 90, resize:'vertical' }} value={prodDraft.imagesText} onChange={(e)=>setProdDraft(prev=>({ ...prev, imagesText: e.target.value }))} placeholder="https://...\nhttps://..." />
              </div>
            </div>

            <div style={{ marginTop: 12 }}>
              <div style={styles.label}>Опис</div>
              <textarea style={{ ...styles.input, height: 120, resize:'vertical' }} value={prodDraft.description} onChange={(e)=>setProdDraft(prev=>({ ...prev, description: e.target.value }))} placeholder="Коротко і по суті..." />
            </div>

            <div style={{ marginTop: 14, display:'flex', justifyContent:'flex-end', gap: 10, flexWrap:'wrap' }}>
              <button style={styles.btn2} onClick={closeProductModal}>Скасувати</button>
              <button style={styles.btnPrimary} onClick={saveProductModal}>{prodEditingId ? '💾 Зберегти' : '＋ Створити'}</button>
            </div>
          </div>
        </div>
      ) : null}

    </div>
  );
}