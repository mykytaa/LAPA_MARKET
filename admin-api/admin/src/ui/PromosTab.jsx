import { useMemo, useState } from 'react';

function flattenCats(tree=[], depth=0, out=[]){
  for(const c of (tree||[])){
    out.push({ id: String(c.id), title: String(c.title||c.name||c.id), depth });
    if(Array.isArray(c.children) && c.children.length){
      flattenCats(c.children, depth+1, out);
    }
  }
  return out;
}

export default function PromosTab({
  storeId,
  stores,
  promos,
  setPromos,
  categories,
  products,
  api,
  styles,
  notify,
  busy,
  setBusy
}){
  const flatCats = useMemo(()=>flattenCats(categories||[]), [categories]);

  const [q, setQ] = useState('');

  const prodResults = useMemo(()=>{
    const query = String(q||'').trim().toLowerCase();
    const arr = Array.isArray(products) ? products : [];
    if(!query) return arr.slice(0, 30);
    return arr.filter(p=>{
      const t = String(p.title||p.name||'').toLowerCase();
      const id = String(p.id||'').toLowerCase();
      return t.includes(query) || id.includes(query);
    }).slice(0, 30);
  }, [q, products]);

  function addPromo(){
    const id = (crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()));
    setPromos(prev=>[...(prev||[]),{
      id,
      title:'Нова акція',
      active:true,
      priority: 10,
      mode:'all',         // all | category | products
      type:'percent',     // percent | fixed | setPrice
      value: 10,
      categoryIds:[],
      includeSubcategories:true,
      includeUncategorized:true,
      productIds:[]
    }]);
  }

  async function refresh(){
    try{
      setBusy(true);
      const [r, cRes, pRes] = await Promise.all([
        api.getPromos(storeId),
        api.getCategories(storeId),
        api.getProducts(storeId)
      ]);
      setPromos(Array.isArray(r?.promos)?r.promos:[]);
      const cats = Array.isArray(cRes?.categories)?cRes.categories:[];
      const items = Array.isArray(pRes) ? pRes : (pRes?.items || pRes?.products || []);
      // categories/products are lifted in parent, parent will set them
      notify('Оновлено');
      return { cats, items };
    }catch(e){
      notify(e.message,'err');
      return null;
    }finally{
      setBusy(false);
    }
  }

  async function save(){
    try{
      setBusy(true);
      await api.savePromos(storeId, promos);
      notify('Збережено');
    }catch(e){
      notify(e.message,'err');
    }finally{
      setBusy(false);
    }
  }

  function upd(id, patch){
    setPromos(prev=>prev.map(p=>p.id===id?({ ...p, ...patch }):p));
  }

  function del(id){
    setPromos(prev=>prev.filter(p=>p.id!==id));
  }

  function addCat(id, cid){
    const p = (promos||[]).find(x=>x.id===id);
    const arr = Array.isArray(p?.categoryIds) ? p.categoryIds : [];
    if(arr.includes(cid)) return;
    upd(id, { categoryIds: [...arr, cid] });
  }

  function removeCat(id, cid){
    const p = (promos||[]).find(x=>x.id===id);
    const arr = Array.isArray(p?.categoryIds) ? p.categoryIds : [];
    upd(id, { categoryIds: arr.filter(x=>x!==cid) });
  }

  function addProd(id, pid){
    const p = (promos||[]).find(x=>x.id===id);
    const arr = Array.isArray(p?.productIds) ? p.productIds : [];
    const s = String(pid);
    if(arr.includes(s)) return;
    upd(id, { productIds: [...arr, s] });
  }

  function removeProd(id, pid){
    const p = (promos||[]).find(x=>x.id===id);
    const arr = Array.isArray(p?.productIds) ? p.productIds : [];
    upd(id, { productIds: arr.filter(x=>x!==String(pid)) });
  }

  return (
    <div style={{ maxWidth: 1120, display:'grid', gap: 14 }}>
      <div style={styles.card}>
        <div style={{ display:'flex', justifyContent:'space-between', gap: 12, flexWrap:'wrap', alignItems:'center' }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 900 }}>🔥 Акції (manual)</div>
            <div style={styles.small}>
              Створи акцію → обери: <b>На все</b> / <b>Категорії</b> / <b>Товари</b> → тип: <b>%</b> / <b>-₴</b> / <b>Ціна</b> → <b>Зберегти</b>.
              <br/>Якщо накладаються — перемагає більший <b>Пріоритет</b>.
            </div>
          </div>

          <div style={{ display:'flex', gap: 10, flexWrap:'wrap', alignItems:'center' }}>
            <select style={styles.select} value={storeId} disabled>
              {stores.map(s=>(<option key={s.id} value={s.id}>{s.name || s.title || s.id}</option>))}
            </select>

            <button style={styles.btn2} disabled={busy} onClick={refresh}>Refresh</button>
            <button style={styles.btn2} disabled={busy} onClick={addPromo}>＋ Додати</button>
            <button style={styles.btnPrimary} disabled={busy} onClick={save}>💾 Зберегти</button>
          </div>
        </div>

        <div style={{ marginTop: 12, display:'grid', gap: 10 }}>
          {(promos||[]).slice().sort((a,b)=>(Number(b.priority)||0)-(Number(a.priority)||0)).map(p=>(
            <div key={p.id} style={{ padding: 12, borderRadius: 12, background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.06)' }}>
              <div style={{ display:'flex', gap: 10, flexWrap:'wrap', alignItems:'center', justifyContent:'space-between' }}>
                <div style={{ display:'flex', gap: 10, flexWrap:'wrap', alignItems:'center' }}>
                  <input
                    style={{...styles.input, minWidth: 260}}
                    value={p.title||''}
                    placeholder="Назва акції"
                    onChange={e=>upd(p.id,{title:e.target.value})}
                  />

                  <label style={{ display:'flex', gap:6, alignItems:'center' }}>
                    <input type="checkbox" checked={p.active!==false} onChange={e=>upd(p.id,{active:e.target.checked})} />
                    <span style={styles.small}>Активна</span>
                  </label>

                  <select style={styles.select} value={p.mode||'all'} onChange={e=>upd(p.id,{mode:e.target.value})}>
                    <option value="all">На все</option>
                    <option value="category">На категорії</option>
                    <option value="products">На товари</option>
                  </select>

                  <select style={styles.select} value={p.type||'percent'} onChange={e=>upd(p.id,{type:e.target.value})}>
                    <option value="percent">%</option>
                    <option value="fixed">-₴</option>
                    <option value="setPrice">Ціна</option>
                  </select>

                  {(p.type||'percent')==='percent' ? (
                    <div style={{ display:'flex', gap: 8, alignItems:'center' }}>
                      <input type="range" min="0" max="90" step="1"
                        value={Number(p.value)||0}
                        onChange={e=>upd(p.id,{value:Number(e.target.value)})}
                        style={{ width: 220 }}
                      />
                      <input style={{...styles.input, width: 90}} type="number" min="0" max="90"
                        value={Number(p.value)||0}
                        onChange={e=>upd(p.id,{value:Number(e.target.value)})}
                      />
                      <span style={styles.small}>%</span>
                    </div>
                  ) : (
                    <div style={{ display:'flex', gap: 8, alignItems:'center' }}>
                      <input style={{...styles.input, width: 140}} type="number" min="0"
                        value={Number(p.value)||0}
                        onChange={e=>upd(p.id,{value:Number(e.target.value)})}
                      />
                      <span style={styles.small}>{p.type==='fixed' ? '₴ знижка' : '₴ ціна'}</span>
                    </div>
                  )}

                  <div style={{ display:'flex', gap: 8, alignItems:'center' }}>
                    <span style={styles.small}>Пріоритет</span>
                    <input style={{...styles.input, width: 110}} type="number"
                      value={Number(p.priority)||0}
                      onChange={e=>upd(p.id,{priority:Number(e.target.value)})}
                    />
                  </div>
                </div>

                <button style={styles.btn} onClick={()=>del(p.id)}>🗑️</button>
              </div>

              {p.mode==='all' ? (
                <div style={{ marginTop: 10, ...styles.small }}>Діє на <b>всі</b> товари цього магазину.</div>
              ) : null}

              {p.mode==='category' ? (
                <div style={{ marginTop: 10, display:'grid', gap: 8 }}>
                  <div style={styles.small}>Категорії (можна кілька):</div>
                  <div style={{ display:'flex', gap: 10, flexWrap:'wrap', alignItems:'center' }}>
                    <select style={{...styles.select, minWidth: 360}} defaultValue=""
                      onChange={(e)=>{ const v=e.target.value; e.target.value=''; if(v) addCat(p.id, v); }}>
                      <option value="">— Додати категорію —</option>
                      {flatCats.map(c=>(
                        <option key={c.id} value={c.id}>{`${'— '.repeat(c.depth)}${c.title}`}</option>
                      ))}
                    </select>

                    <label style={{ display:'flex', gap:6, alignItems:'center' }}>
                      <input type="checkbox" checked={p.includeSubcategories!==false}
                        onChange={e=>upd(p.id,{includeSubcategories:e.target.checked})} />
                      <span style={styles.small}>+ підкатегорії</span>
                    </label>

                    <label style={{ display:'flex', gap:6, alignItems:'center' }}>
                      <input type="checkbox" checked={p.includeUncategorized!==false}
                        onChange={e=>upd(p.id,{includeUncategorized:e.target.checked})} />
                      <span style={styles.small}>Без категорії</span>
                    </label>
                  </div>

                  {Array.isArray(p.categoryIds) && p.categoryIds.length ? (
                    <div style={{ display:'flex', gap: 8, flexWrap:'wrap' }}>
                      {p.categoryIds.map(cid=>(
                        <span key={cid} style={{ padding:'6px 10px', borderRadius:999, background:'rgba(255,255,255,0.06)', border:'1px solid rgba(255,255,255,0.10)', display:'inline-flex', gap:8, alignItems:'center' }}>
                          <span style={styles.small}>{cid}</span>
                          <button style={{ border:'none', background:'transparent', cursor:'pointer' }} onClick={()=>removeCat(p.id,cid)}>✕</button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div style={styles.small}>Не вибрано жодної категорії → акція не застосовується.</div>
                  )}
                </div>
              ) : null}

              {p.mode==='products' ? (
                <div style={{ marginTop: 10, display:'grid', gap: 8 }}>
                  <div style={styles.small}>Товари: пошук → клік щоб додати.</div>
                  <div style={{ display:'flex', gap: 10, flexWrap:'wrap', alignItems:'center' }}>
                    <input style={{...styles.input, minWidth: 360}} value={q} placeholder="Пошук по назві або ID…" onChange={e=>setQ(e.target.value)} />
                    <button style={styles.btn2} onClick={()=>setQ('')}>Очистити</button>
                  </div>

                  <div style={{ display:'grid', gap: 10, gridTemplateColumns:'1fr 1fr' }}>
                    <div style={{ padding:10, borderRadius:12, border:'1px solid rgba(255,255,255,0.08)' }}>
                      <div style={{ fontWeight: 900, marginBottom: 8 }}>Результати</div>
                      <div style={{ display:'grid', gap: 6, maxHeight: 240, overflow:'auto' }}>
                        {prodResults.map(it=>(
                          <button key={it.id} style={{...styles.btn2, textAlign:'left', justifyContent:'flex-start'}}
                            onClick={()=>addProd(p.id, it.id)}>
                            <span style={{ fontWeight: 900 }}>{it.title || it.name}</span>
                            <span style={{ marginLeft: 8, opacity: .7 }}>({String(it.id)})</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ padding:10, borderRadius:12, border:'1px solid rgba(255,255,255,0.08)' }}>
                      <div style={{ fontWeight: 900, marginBottom: 8 }}>Вибрані</div>
                      {Array.isArray(p.productIds) && p.productIds.length ? (
                        <div style={{ display:'grid', gap: 6 }}>
                          {p.productIds.map(pid=>(
                            <div key={pid} style={{ display:'flex', justifyContent:'space-between', gap: 8, alignItems:'center', padding:'8px 10px', borderRadius:10, background:'rgba(255,255,255,0.04)', border:'1px solid rgba(255,255,255,0.06)' }}>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 900, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                                  {(products||[]).find(x=>String(x.id)===String(pid))?.title || pid}
                                </div>
                                <div style={styles.small}>{pid}</div>
                              </div>
                              <button style={styles.btn} onClick={()=>removeProd(p.id, pid)}>✕</button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div style={styles.small}>Порожньо — додай товари зліва.</div>
                      )}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
