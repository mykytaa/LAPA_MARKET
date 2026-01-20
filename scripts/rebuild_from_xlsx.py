import re, json, hashlib
from pathlib import Path
import openpyxl

XLSX = '/mnt/data/рrice Collar 17.01.2026 (1).xlsx'
DB = '/mnt/data/zoo_work/admin-api/data/db.json'

wb = openpyxl.load_workbook(XLSX, data_only=True)
ws = wb.active
headers = [c.value for c in next(ws.iter_rows(min_row=1, max_row=1))]
idx = {h: i for i, h in enumerate(headers)}

REQ_COLS = ['Артикул','Назва товару','Категорія',' Вид','Бренд','Серія','Опис','Розмір','Колір','MРЦ','Ваша ціна','Залишки']
for c in REQ_COLS:
    if c not in idx:
        raise SystemExit(f'Missing column: {c}')

PHOTO_COLS = [c for c in headers if isinstance(c, str) and c.startswith('Фото')]

def s(val):
    if val is None:
        return ''
    return str(val).strip()

def norm(val):
    return re.sub(r'\s+', ' ', s(val))

def clean_entities(text: str) -> str:
    # minimal HTML entity decode for common ones
    text = text.replace('&quot;', '"').replace('&amp;', '&').replace('&apos;', "'").replace('&#39;', "'")
    text = text.replace('&lt;', '<').replace('&gt;', '>')
    return text

def base_name(full_name: str) -> str:
    n = clean_entities(norm(full_name))
    # strip size/dimensions tail segments that vary by variant
    n = re.sub(r',\s*(Д|Ш)\s*\d+[\d\s,\.]*мм.*$', '', n)  # trailing dims
    n = re.sub(r',\s*Д\s*\d+[\d\s,\.]*мм\s*$', '', n)
    n = re.sub(r',\s*\b\d+\s*мм\b.*$', '', n)
    return n.strip(' ,')

def short_title(full_name: str) -> str:
    n = clean_entities(norm(full_name))
    # take before first comma
    n = n.split(',')[0]
    # shorten phrases
    n = n.replace('для собак і котів', '').replace('для собак та котів', '').replace('для собак і котів', '')
    n = re.sub(r'\s{2,}', ' ', n)
    return n.strip(' -')

def store_from_name(name: str) -> str:
    l = norm(name).lower()
    has_cat = 'кот' in l or 'кішк' in l
    has_dog = 'собак' in l
    if has_cat and not has_dog:
        return 'cats'
    if has_dog and not has_cat:
        return 'dogs'
    return 'both'

TOP = ['Корм','Ласощі','Амуніція','Іграшки','Аксесуари','Догляд']

def map_top(cat: str, kind: str, name: str) -> str:
    txt = f"{cat} {kind} {name}".lower()
    if 'корм' in txt:
        return 'Корм'
    if 'ласощ' in txt or 'смакол' in txt:
        return 'Ласощі'
    if any(k in txt for k in ['нашийник','повідец','поводок','шлей','амуниц','наморд','адресник']):
        return 'Амуніція'
    if 'іграш' in txt or 'тренувальн' in txt:
        return 'Іграшки'
    if 'догляд' in txt or 'гігієн' in txt or 'ветеринар' in txt:
        return 'Догляд'
    # aquarium, houses, fillers etc -> accessories
    return 'Аксесуари'

def slug(text: str) -> str:
    t = norm(text).lower()
    t = re.sub(r'[^a-z0-9а-яіїєґ]+', '-', t)
    t = t.strip('-')
    if not t:
        t = 'x'
    return t[:48]

# Load existing DB to preserve uiConfig/promos/etc
with open(DB, 'r', encoding='utf-8') as f:
    db = json.load(f)

new_products = {'cats': [], 'dogs': []}
# Categories: top level + subcategories per top based on Series/Brand
cats_cats = []
dogs_cats = []

# ensure top categories
TOP_IDS = {
    'Корм': 'korm',
    'Ласощі': 'treats',
    'Амуніція': 'ammo',
    'Іграшки': 'toys',
    'Аксесуари': 'access',
    'Догляд': 'care',
}

def ensure_top(cat_list):
    for title, cid in TOP_IDS.items():
        cat_list.append({'id': cid, 'parentId': '', 'title': title})

ensure_top(cats_cats)
ensure_top(dogs_cats)

# internal maps for subcats
sub_id = {'cats': {}, 'dogs': {}}

def ensure_sub(store: str, top_title: str, sub_title: str):
    top_id = TOP_IDS[top_title]
    key = (top_id, sub_title)
    if key in sub_id[store]:
        return sub_id[store][key]
    sid = f"{top_id}-{slug(sub_title)}"
    sub_id[store][key] = sid
    (cats_cats if store=='cats' else dogs_cats).append({'id': sid, 'parentId': top_id, 'title': sub_title})
    return sid

# Group rows -> product groups
# group key: base name + brand + series + kind
from collections import defaultdict

groups = defaultdict(list)
for row in ws.iter_rows(min_row=2, values_only=True):
    sku = norm(row[idx['Артикул']])
    name = norm(row[idx['Назва товару']])
    if not sku or not name:
        continue
    brand = norm(row[idx['Бренд']])
    series = norm(row[idx['Серія']])
    kind = norm(row[idx[' Вид']])
    base = base_name(name)
    gk = (base.lower(), brand.lower(), series.lower(), kind.lower())
    groups[gk].append(row)

# Build products

def money(v):
    try:
        if v is None or v=='':
            return 0
        return float(v)
    except Exception:
        return 0

for (base, brand, series, kind), rows in groups.items():
    # representative row
    r0 = rows[0]
    full_name = norm(r0[idx['Назва товару']])
    title_full = clean_entities(full_name)
    title_short = short_title(full_name)

    desc = clean_entities(norm(r0[idx['Опис']]))
    if not desc:
        # build a minimal description
        parts = []
        if norm(r0[idx['Бренд']]): parts.append(f"Бренд: {norm(r0[idx['Бренд']])}")
        if norm(r0[idx['Серія']]): parts.append(f"Серія: {norm(r0[idx['Серія']])}")
        if norm(r0[idx['Матеріал']]): parts.append(f"Матеріал: {norm(r0[idx['Матеріал']])}")
        desc = ' • '.join(parts)

    cat_raw = norm(r0[idx['Категорія']])
    top_title = map_top(cat_raw, norm(r0[idx[' Вид']]), title_full)

    # subcategory = series if exists else brand else kind
    sub_title = norm(r0[idx['Серія']]) or norm(r0[idx['Бренд']]) or norm(r0[idx[' Вид']]) or top_title

    # variants
    variants = []
    for r in rows:
        sku = norm(r[idx["Артикул"]])
        size = norm(r[idx["Розмір"]])
        color = norm(r[idx["Колір"]])
        cost = money(r[idx["Ваша ціна"]])
        mrc = money(r[idx["MРЦ"]])
        price = mrc if mrc > 0 else cost
        old_price = 0

        stock_raw = r[idx["Залишки"]]
        if stock_raw is None:
            stock_n = 0
        elif isinstance(stock_raw, (int, float)):
            stock_n = int(stock_raw)
        else:
            st = str(stock_raw)
            m = re.search(r"(\d+)", st)
            stock_n = int(m.group(1)) if m else (1 if st.strip() else 0)

        url = norm(r[idx.get("Посилання на товар")]) if "Посилання на товар" in idx else ""
        images = []
        for c in PHOTO_COLS:
            v = norm(r[idx[c]])
            if v:
                images.append(v)

        label_parts = []
        if size: label_parts.append(size)
        if color: label_parts.append(color)
        label = " / ".join(label_parts) or sku

        variants.append({
            "id": sku,
            "sku": sku,
            "label": label,
            "size": size or None,
            "color": color or None,
            "price": round(price, 2),
            "cost": round(cost, 2) if cost else None,
            "oldPrice": round(old_price, 2) if old_price else None,
            "stock": stock_n,
            "url": url or None,
            "images": images,
        })


    # dedupe variant labels
    seen=set(); uniq=[]
    for v in variants:
        key=(v['sku'])
        if key in seen: continue
        seen.add(key)
        uniq.append(v)
    variants=uniq

    # base price = min variant price
    min_v = min(variants, key=lambda x: x['price'])
    base_price = min_v['price']
    base_old = min_v.get('oldPrice')

    all_imgs = []
    for v in variants:
        for im in v.get('images') or []:
            if im not in all_imgs:
                all_imgs.append(im)

    # stable product id
    pid_src = f"{base}|{brand}|{series}|{kind}".encode('utf-8')
    pid = hashlib.md5(pid_src).hexdigest()[:10]

    product = {
        'id': pid,
        'title': title_short or title_full,
        'fullTitle': title_full,
        'description': desc,
        'brand': norm(r0[idx['Бренд']]) or None,
        'series': norm(r0[idx['Серія']]) or None,
        'kind': norm(r0[idx[' Вид']]) or None,
        'material': norm(r0[idx['Матеріал']]) or None,
        'price': base_price,
        'oldPrice': base_old,
        'inStock': 1 if any(v['stock']>0 for v in variants) else 0,
        'image': all_imgs[0] if all_imgs else None,
        'images': all_imgs,
        'variants': variants,
        # categoryId set per store below
    }

    store = store_from_name(title_full)
    stores = ['cats','dogs'] if store=='both' else [store]
    for st in stores:
        cid = ensure_sub(st, top_title, sub_title)
        p = dict(product)
        p['categoryId'] = cid
        new_products[st].append(p)

# sort products by title
for st in ['cats','dogs']:
    new_products[st].sort(key=lambda p: (p.get('title') or '').lower())

# write back
# preserve other parts

db['products'] = new_products
db['categories'] = {'cats': cats_cats, 'dogs': dogs_cats}

with open(DB, 'w', encoding='utf-8') as f:
    json.dump(db, f, ensure_ascii=False, indent=2)

print('OK. products:', {k: len(v) for k,v in new_products.items()}, 'categories:', len(cats_cats), len(dogs_cats))
