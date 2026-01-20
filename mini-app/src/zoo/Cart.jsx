import { useEffect, useMemo, useState } from 'react';
import { openManager } from '../utils/openManager';
import { primaryImage } from './utils/images';
import { np } from '../utils/api';

function fmt(n){ return `${n} ₴`; }
function digitsOnly(s){ return String(s||'').replace(/\D/g, ''); }

function normalizeUAPhone(raw){
  const d = digitsOnly(raw);
  if(!d) return raw || '';
  let num = d;
  if(num.startsWith('380')) num = num.slice(3);
  if(num.startsWith('0')) num = num.slice(1);
  if(num.length < 9) return raw; // не ламаємо ввід, поки коротко
  num = num.slice(0, 9);
  const a = num.slice(0,2);
  const b = num.slice(2,5);
  const c = num.slice(5,7);
  const e = num.slice(7,9);
  return `+380 ${a} ${b} ${c} ${e}`;
}

function loadCheckout(){
  try { return JSON.parse(localStorage.getItem('zoo_checkout') || '{}'); } catch { return {}; }
}
function saveCheckout(v){
  try { localStorage.setItem('zoo_checkout', JSON.stringify(v || {})); } catch {}
}

const fieldBase = {
  width: '100%',
  boxSizing: 'border-box',
  border: '1px solid #e5e7eb',
  background: '#fff',
  borderRadius: 16,
  padding: '14px 14px',
  fontSize: 16,
  lineHeight: '22px',
  outline: 'none',
  color: '#111827',
  WebkitAppearance: 'none',
  appearance: 'none',
  WebkitUserSelect: 'text',
  userSelect: 'text',
  };

function Label({ children, required }){
  return (
    <div style={{ fontSize: 12, opacity: .75, marginBottom: 6 }}>
      {children}{required ? <span style={{ color:'#ef4444' }}> *</span> : null}
    </div>
  );
}

function TextInput({ value, onChange, placeholder, inputMode='text', type='text', onBlur }){
  return (
    <input
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      onPointerDownCapture={(e)=>{ try{ e.currentTarget.focus(); }catch(_e){} }}
      placeholder={placeholder}
      inputMode={inputMode}
      type={type}
      autoComplete="off"
      style={fieldBase}
    />
  );
}

function TextArea({ value, onChange, placeholder }){
  return (
    <textarea
      value={value}
      onChange={onChange}
      onPointerDownCapture={(e)=>{ try{ e.currentTarget.focus(); }catch(_e){} }}
      placeholder={placeholder}
      rows={4}
      style={{ ...fieldBase, resize: 'vertical', minHeight: 110 }}
    />
  );
}

function Chip({ active, children, onClick }){
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: '8px 12px',
        borderRadius: 999,
        border: '1px solid #e5e7eb',
        background: active ? '#111' : '#fff',
        color: active ? '#fff' : '#111',
        fontWeight: 900,
        cursor: 'pointer',
      }}
    >
      {children}
    </button>
  );
}

function SuggestList({ items, onPick }){
  if(!items || items.length === 0) return null;
  return (
    <div style={{
      border:'1px solid #e5e7eb',
      borderRadius: 14,
      background:'#fff',
      overflow:'hidden',
      marginTop: 8
    }}>
      {items.slice(0, 8).map((it, idx) => (
        <button
          key={it.ref || idx}
          type="button"
          onMouseDown={(e)=>e.preventDefault()} // щоб не губився фокус інпута
          onClick={()=>onPick(it)}
          style={{
            width:'100%',
            textAlign:'left',
            padding:'10px 12px',
            border:'none',
            background:'#fff',
            cursor:'pointer',
            borderBottom: idx === Math.min(items.length, 8) - 1 ? 'none' : '1px solid #f1f5f9'
          }}
        >
          <div style={{ fontWeight: 900 }}>{it.title}</div>
          {it.sub ? <div style={{ fontSize: 12, opacity:.7, marginTop:2 }}>{it.sub}</div> : null}
        </button>
      ))}
    </div>
  );
}

function SuggestSkeleton({ rows = 6 }){
  const items = Array.from({ length: rows });
  return (
    <div style={{
      position:'absolute', left:0, right:0, top:'100%',
      background:'#fff', border:'1px solid rgba(15,23,42,.10)',
      borderRadius: 14, marginTop: 6, overflow:'hidden', zIndex: 40,
      boxShadow:'0 14px 40px rgba(15,23,42,.12)'
    }}>
      <div style={{ padding: 10, display:'flex', flexDirection:'column', gap: 10 }}>
        {items.map((_,i)=>(<div key={i} className="zoo-skel" style={{ height: 18, borderRadius: 10, width: `${70 + (i%3)*10}%` }} />))}
      </div>
    </div>
  );
}


function useDebounced(value, delayMs){
  const [v, setV] = useState(value);
  useEffect(()=>{
    const t = setTimeout(()=>setV(value), delayMs);
    return ()=>clearTimeout(t);
  }, [value, delayMs]);
  return v;
}

export default function Cart({ items = [], managerLink, onDec, onInc, onRemove, onBack }) {
  const total = useMemo(() => items.reduce((s, it) => s + (Number(it.product.price||0) * it.qty), 0), [items]);
  const storeId = items?.[0]?.product?.storeId || items?.[0]?.product?.__storeId || 'cats';

  const init = loadCheckout();

  const [name, setName] = useState(init.name || '');
  const [phone, setPhone] = useState(init.phone || '');
  const [comment, setComment] = useState(init.comment || '');

  const [shipType, setShipType] = useState(init.shipType || 'branch'); // branch | postomat | courier

  const [cityText, setCityText] = useState(init.cityText || '');
  const [cityRef, setCityRef] = useState(init.cityRef || '');
  const [cityItems, setCityItems] = useState([]);

  const [warehouseText, setWarehouseText] = useState(init.warehouseText || '');
  const [warehouseRef, setWarehouseRef] = useState(init.warehouseRef || '');
  const [warehouseItems, setWarehouseItems] = useState([]);

  const [streetText, setStreetText] = useState(init.streetText || '');
  const [streetRef, setStreetRef] = useState(init.streetRef || '');
  const [streetItems, setStreetItems] = useState([]);

  const [cityLoading, setCityLoading] = useState(false);
  const [warehouseLoading, setWarehouseLoading] = useState(false);
  const [streetLoading, setStreetLoading] = useState(false);

  const [house, setHouse] = useState(init.house || '');
  const [flat, setFlat] = useState(init.flat || '');

  const [npKeyError, setNpKeyError] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    saveCheckout({
      name, phone, comment, shipType,
      cityText, cityRef,
      warehouseText, warehouseRef,
      streetText, streetRef,
      house, flat
    });
  }, [name, phone, comment, shipType, cityText, cityRef, warehouseText, warehouseRef, streetText, streetRef, house, flat]);

  // Скидаємо залежні поля при зміні міста/типу доставки
  useEffect(()=>{
    setWarehouseText(''); setWarehouseRef(''); setWarehouseItems([]);
    setStreetText(''); setStreetRef(''); setStreetItems([]);
    setHouse(''); setFlat('');
  }, [shipType]);

  useEffect(()=>{
    setWarehouseText(''); setWarehouseRef(''); setWarehouseItems([]);
    setStreetText(''); setStreetRef(''); setStreetItems([]);
    setHouse(''); setFlat('');
  }, [cityRef]);

  const cityQ = useDebounced(cityText, 250);
  const whQ = useDebounced(warehouseText, 250);
  const streetQ = useDebounced(streetText, 250);

  // Cities autocomplete
  useEffect(()=>{
    let cancelled = false;
    (async ()=>{
      try{
        setCityLoading(true);
        setNpKeyError(false);
        if(!cityQ || cityQ.trim().length < 2){ setCityItems([]); return; }
        const r = await np.cities(cityQ.trim());
        if(r?.error === 'NP_KEY_NOT_SET'){ setNpKeyError(true); setCityItems([]); return; }
        if(cancelled) return;
        setCityItems(r?.items || []);
      }catch{
        if(!cancelled) setCityItems([]);
      }finally{
        if(!cancelled) setCityLoading(false);
      }
    })()
    ;
    return ()=>{ cancelled = true; };
  }, [cityQ]);

  // Warehouses / Postomats autocomplete
  useEffect(()=>{
    let cancelled = false;
    (async ()=>{
      try{
        setWarehouseLoading(true);
        if(!cityRef){ setWarehouseItems([]); return; }
        if(!whQ || whQ.trim().length < 1){ setWarehouseItems([]); return; }
        const kind = shipType === 'postomat' ? 'postomat' : 'branch';
        const r = await np.warehouses({ cityRef, query: whQ.trim(), kind });
        if(r?.error === 'NP_KEY_NOT_SET'){ setNpKeyError(true); setWarehouseItems([]); return; }
        if(cancelled) return;
        setWarehouseItems(r?.items || []);
      }catch{
        if(!cancelled) setWarehouseItems([]);
      }finally{
        if(!cancelled) setWarehouseLoading(false);
      }
    })()
    ;
    return ()=>{ cancelled = true; };
  }, [cityRef, whQ, shipType]);

  // Streets autocomplete (courier)
  useEffect(()=>{
    let cancelled = false;
    (async ()=>{
      try{
        setStreetLoading(true);
        if(shipType !== 'courier'){ setStreetItems([]); return; }
        if(!cityRef){ setStreetItems([]); return; }
        if(!streetQ || streetQ.trim().length < 2){ setStreetItems([]); return; }
        const r = await np.streets({ cityRef, query: streetQ.trim() });
        if(r?.error === 'NP_KEY_NOT_SET'){ setNpKeyError(true); setStreetItems([]); return; }
        if(cancelled) return;
        setStreetItems(r?.items || []);
      }catch{
        if(!cancelled) setStreetItems([]);
      }finally{
        if(!cancelled) setStreetLoading(false);
      }
    })()
    ;
    return ()=>{ cancelled = true; };
  }, [shipType, cityRef, streetQ]);

  const phoneDigits = digitsOnly(phone);
  const validName = name.trim().length >= 2;
  const validPhone = phoneDigits.length >= 10;

  const deliveryValid = useMemo(()=>{
    if(!cityRef) return false;
    if(shipType === 'courier'){
      return streetText.trim().length >= 2 && house.trim().length >= 1;
    }
    // branch/postomat
    return warehouseRef ? true : warehouseText.trim().length >= 1; // allow if user typed exact номер
  }, [shipType, cityRef, warehouseRef, warehouseText, streetText, house]);

  const canSubmit = items.length > 0 && validName && validPhone && deliveryValid && !npKeyError;

  const checkout = () => {
    setTouched(true);
    if(!canSubmit) return;

    const lines = items.map(it => `• ${it.product.title} × ${it.qty} = ${Number(it.product.price||0) * it.qty} ₴`);

    let deliveryLine = '';
    if(shipType === 'courier'){
      deliveryLine = `Кур'єр: ${cityText.trim()}, ${streetText.trim()} ${house.trim()}${flat.trim()?`, кв. ${flat.trim()}`:''}`;
    } else if(shipType === 'postomat'){
      deliveryLine = `Поштомат: ${cityText.trim()}, ${warehouseText.trim()}`;
    } else {
      deliveryLine = `Відділення: ${cityText.trim()}, ${warehouseText.trim()}`;
    }

    const info = [
      `Ім'я: ${name.trim()}`,
      `Телефон: ${phone.trim()}`,
      `Доставка: ${deliveryLine}`,
      comment.trim() ? `Коментар: ${comment.trim()}` : null
    ].filter(Boolean).join('\n');

    const msg = `${info}\n\nЗамовлення:\n${lines.join('\n')}\n\nСума: ${total} ₴`;
    openManager(managerLink, msg);
  };

  return (
    <div style={{ padding: 16, paddingBottom: 92 }}>
      <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom: 12 }}>
        <button
          onClick={onBack}
          style={{ width: 36, height: 36, borderRadius: 12, border: '1px solid #e5e7eb', background:'#fff', fontWeight: 900 }}
        >
          ←
        </button>
        <div style={{ fontWeight: 900, fontSize: 18 }}>Кошик</div>
      </div>

      {items.length === 0 ? (
        <div style={{ padding: 18, background:'#fff', border:'1px solid #eee', borderRadius: 16 }}>
          <div style={{ fontWeight: 900, marginBottom: 8 }}>Порожньо</div>
          <div style={{ opacity:.7 }}>Додай товари в кошик, щоб оформити замовлення.</div>
        </div>
      ) : (
        <div style={{ display:'grid', gap: 12 }}>
          {items.map((it) => {
            const imgSrc = primaryImage(storeId, it.product);
            return (
              <div
                key={it.product.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '72px 1fr auto',
                  gap: 12,
                  alignItems: 'center',
                  padding: 12,
                  borderRadius: 16,
                  border: '1px solid #eee',
                  background: '#fff',
                }}
              >
                <div style={{
                  width:72, height:72, borderRadius: 16, background:'#f3f4f6',
                  display:'grid', placeItems:'center', overflow:'hidden'
                }}>
                  {imgSrc ? (
                    <img
                      src={imgSrc}
                      alt=""
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      onError={(e)=>{ e.currentTarget.style.display='none'; }}
                    />
                  ) : null}
                  <div style={{ fontWeight: 900, opacity:.45, fontSize: 18 }}>🐾</div>
                </div>

                <div>
                  <div style={{ fontWeight: 900, lineHeight: 1.2 }}>{it.product.title}</div>
                  <div style={{ marginTop: 6, fontWeight: 900 }}>{fmt(Number(it.product.price||0))}</div>
                  <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
                    <button onClick={() => onDec(it.product)} style={{ width: 34, height: 34, borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontWeight: 900 }}>−</button>
                    <div style={{ minWidth: 26, textAlign: 'center', fontWeight: 900 }}>{it.qty}</div>
                    <button onClick={() => onInc(it.product)} style={{ width: 34, height: 34, borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontWeight: 900 }}>+</button>
                    <button onClick={() => onRemove(it.product)} style={{ width: 34, height: 34, borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontWeight: 900, opacity:.9 }}>✕</button>
                  </div>
                </div>

                <div style={{ fontWeight: 900, whiteSpace:'nowrap' }}>{fmt(Number(it.product.price||0) * it.qty)}</div>
              </div>
            );
          })}

          <div style={{ border: '1px solid #eee', borderRadius: 16, padding: 12, background: '#fff' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900 }}>
              <div>Разом</div>
              <div>{fmt(total)}</div>
            </div>

            <div style={{ display:'grid', gap:12, marginTop: 12 }}>
              <div>
                <Label required>Ім'я</Label>
                <TextInput value={name} onChange={(e)=>setName(e.target.value)} placeholder="Ваше ім'я" />
                {touched && !validName ? <div style={{ marginTop:6, fontSize:12, color:'#ef4444' }}>Вкажи ім'я (мін. 2 символи)</div> : null}
              </div>

              <div>
                <Label required>Телефон</Label>
                <TextInput
                  value={phone}
                  onChange={(e)=>setPhone(e.target.value)}
                  onBlur={()=>setPhone(p=>normalizeUAPhone(p))}
                  placeholder="+380…"
                  inputMode="tel"
                />
                <div style={{ marginTop:6, fontSize:12, opacity:.7 }}>Формат: +380 XX XXX XX XX</div>
                {touched && !validPhone ? <div style={{ marginTop:6, fontSize:12, color:'#ef4444' }}>Вкажи номер телефону</div> : null}
              </div>

              <div>
                <Label required>Доставка (Нова Пошта)</Label>
                <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                  <Chip active={shipType==='branch'} onClick={()=>setShipType('branch')}>Відділення</Chip>
                  <Chip active={shipType==='postomat'} onClick={()=>setShipType('postomat')}>Поштомат</Chip>
                  <Chip active={shipType==='courier'} onClick={()=>setShipType('courier')}>Кур'єр</Chip>
                </div>

                {npKeyError ? (
                  <div style={{ marginTop:10, padding:10, border:'1px solid #fecaca', background:'#fff1f2', borderRadius:14, color:'#9f1239', fontSize: 13 }}>
                    Немає ключа Нової Пошти. Відкрий <b>admin-api\api\.env</b> і встав <b>NP_API_KEY</b>, потім перезапусти RUN_WINDOWS.cmd
                  </div>
                ) : null}

                <div style={{ marginTop: 12 }}>
                  <Label required>Місто</Label>
                  <TextInput
                    value={cityText}
                    onChange={(e)=>{
                      setCityText(e.target.value);
                      setCityRef(''); // поки не вибрано зі списку
                    }}
                    placeholder="Напр.: Полтава"
                  />
                  {(cityLoading && (!cityRef && cityQ.trim().length>=2)) ? <SuggestSkeleton /> : null}
                  {(!cityLoading) ? (
                  <SuggestList
                    items={cityRef ? [] : cityItems}
                    onPick={(it)=>{
                      setCityText(it.title);
                      setCityRef(it.ref);
                      setCityItems([]);
                    }}
                  />
                  ) : null}
                  {touched && !cityRef ? <div style={{ marginTop:6, fontSize:12, color:'#ef4444' }}>Обери місто зі списку</div> : null}
                </div>

                {shipType !== 'courier' ? (
                  <div style={{ marginTop: 12 }}>
                    <Label required>{shipType === 'postomat' ? 'Поштомат' : 'Відділення'}</Label>
                    <TextInput
                      value={warehouseText}
                      onChange={(e)=>{
                        setWarehouseText(e.target.value);
                        setWarehouseRef('');
                      }}
                      placeholder={shipType === 'postomat' ? 'Почни вводити номер/назву поштомату' : 'Почни вводити номер/назву відділення'}
                    />
                    {(warehouseLoading && (whQ.trim().length>=1 && !!cityRef && !warehouseRef)) ? <SuggestSkeleton /> : null}
                    {(!warehouseLoading) ? (
                    <SuggestList
                      items={warehouseItems}
                      onPick={(it)=>{
                        setWarehouseText(it.title);
                        setWarehouseRef(it.ref);
                        setWarehouseItems([]);
                      }}
                    />
                    ) : null}
                    {touched && !deliveryValid ? <div style={{ marginTop:6, fontSize:12, color:'#ef4444' }}>Вкажи {shipType === 'postomat' ? 'поштомат' : 'відділення'}</div> : null}
                  </div>
                ) : (
                  <div style={{ marginTop: 12, display:'grid', gap:12 }}>
                    <div>
                      <Label required>Вулиця</Label>
                      <TextInput
                        value={streetText}
                        onChange={(e)=>{
                          setStreetText(e.target.value);
                          setStreetRef('');
                        }}
                        placeholder="Почни вводити назву вулиці"
                      />
                      {(streetLoading && (shipType==='courier' && !!cityRef && streetQ.trim().length>=2 && !streetRef)) ? <SuggestSkeleton /> : null}
                      {(!streetLoading) ? (
                      <SuggestList
                        items={streetItems}
                        onPick={(it)=>{
                          setStreetText(it.title);
                          setStreetRef(it.ref);
                          setStreetItems([]);
                        }}
                      />
                      ) : null}
                      {touched && streetText.trim().length < 2 ? <div style={{ marginTop:6, fontSize:12, color:'#ef4444' }}>Вкажи вулицю</div> : null}
                    </div>
                    <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10 }}>
                      <div>
                        <Label required>Будинок</Label>
                        <TextInput value={house} onChange={(e)=>setHouse(e.target.value)} placeholder="Напр.: 12" />
                        {touched && house.trim().length < 1 ? <div style={{ marginTop:6, fontSize:12, color:'#ef4444' }}>Вкажи будинок</div> : null}
                      </div>
                      <div>
                        <Label>Квартира</Label>
                        <TextInput value={flat} onChange={(e)=>setFlat(e.target.value)} placeholder="(необовʼязково)" />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <Label>Коментар</Label>
                <TextArea value={comment} onChange={(e)=>setComment(e.target.value)} placeholder="Напишіть коментар до замовлення (необовʼязково)" />
              </div>
            </div>

            <button
              onClick={checkout}
              disabled={!canSubmit}
              style={{
                width: '100%',
                marginTop: 12,
                padding: 14,
                borderRadius: 16,
                background: '#000',
                color: '#fff',
                fontWeight: 900,
                border: 'none',
                opacity: canSubmit ? 1 : .35,
                cursor: canSubmit ? 'pointer' : 'not-allowed',
              }}
            >
              Оформити
            </button>
          </div>
        </div>
      )}
    </div>
  );
}