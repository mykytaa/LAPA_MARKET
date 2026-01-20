#!/usr/bin/env python3
"""Rebuild admin-api/data/db.json from Collar B2B XML + XLSX.

Defaults:
  XML : imports/collar.xml
  XLSX: imports/price.xlsx
  DB  : admin-api/data/db.json

Usage:
  python3 scripts/rebuild_from_xml_and_xlsx.py [xml_path] [xlsx_path] [db_path]

Notes:
- Variant SKU comes from XML vendorCode / XLSX 'Артикул'
- Price policy:
  1) If SKU exists in XLSX: price = 'Ваша ціна', oldPrice = 'MРЦ' (only if > price)
  2) Else: price = XML <price>, oldPrice = XML <oldprice> (only if > price)
- Products are grouped to remove duplicates caused by sizes/colors:
  groupKey = (store + topCategory + series/brand + kind + design + material + normalized base name)
"""

import json
import re
import unicodedata
from collections import defaultdict
from html import unescape
from pathlib import Path

import openpyxl
import xml.etree.ElementTree as ET


def _slug(s: str) -> str:
    s = unescape(str(s or '')).strip().lower()
    s = unicodedata.normalize('NFKD', s)
    s = ''.join(ch for ch in s if ch.isalnum() or ch in ' _-')
    s = re.sub(r'\s+', '-', s)
    s = re.sub(r'-{2,}', '-', s)
    return s.strip('-') or 'x'


def _clean(s: str) -> str:
    return re.sub(r'\s+', ' ', unescape(str(s or '')).replace('\u00A0', ' ')).strip()


def _clean_desc(s: str) -> str:
    """Clean description but keep line breaks/bullets."""
    if s is None:
        return ''
    s = unescape(str(s)).replace('\u00A0', ' ')
    s = s.replace('\r\n', '\n').replace('\r', '\n')
    # trim lines and collapse excessive blank lines
    lines = [re.sub(r'[ \t]+', ' ', ln).strip() for ln in s.split('\n')]
    # drop leading/trailing empty lines
    while lines and lines[0] == '':
        lines.pop(0)
    while lines and lines[-1] == '':
        lines.pop()
    out = '\n'.join(lines)
    out = re.sub(r'\n{3,}', '\n\n', out)
    return out.strip()


_SIZE_ORDER = {
    'XXXS': 0, 'XXS': 1, 'XS': 2, 'S': 3, 'M': 4, 'L': 5,
    'XL': 6, 'XXL': 7, 'XXXL': 8, '4XL': 9, '5XL': 10,
}


def _norm_size(s: str) -> str:
    s = _clean(s)
    if not s:
        return ''
    # normalize single-letter Cyrillic that often appears in supplier exports
    trans = { 'С': 'S', 'М': 'M', 'Л': 'L', 'Х': 'X', 'І': 'I' }
    if len(s) <= 4:
        s2 = ''.join(trans.get(ch, ch) for ch in s.upper())
        s = s2
    return s.strip()


def _size_key(size: str) -> tuple:
    s = _norm_size(size)
    if not s:
        return (999, '')
    # Patterns like XS25 / S30 / M35 / L40 should sort by letter bucket then numeric.
    m = re.fullmatch(r'(XXXS|XXS|XS|S|M|L|XL|XXL|XXXL|4XL|5XL)\s*(\d{1,3})', s, flags=re.I)
    if m:
        base = m.group(1).upper()
        num = int(m.group(2))
        return (_SIZE_ORDER.get(base, 500), num, f"{base}{num}")
    # Pure numeric sizes
    if re.fullmatch(r'\d{1,4}', s):
        return (450, int(s), s)
    return (_SIZE_ORDER.get(s, 500), 999, s)


_COLOR_WORDS = {
    # UA/RU
    'чорний', 'білий', 'сірий', 'сріблястий', 'графіт',
    'червоний', 'рожевий', 'помаранчевий', 'жовтий',
    'синій', 'блакитний', 'зелений', 'фіолетовий',
    'коричневий', 'бежевий',
    # EN (often in feeds)
    'black', 'white', 'grey', 'gray', 'silver', 'red', 'pink', 'orange', 'yellow',
    'blue', 'cyan', 'green', 'purple', 'brown', 'beige',
}


def _norm_color(s: str) -> str:
    return _clean(s)


def _extract_quoted(text: str) -> str:
    """Extract first quoted fragment from name like «Print» or "Print"."""
    t = _clean(text)
    if not t:
        return ''
    m = re.search(r'[«"]\s*([^»"]{2,60})\s*[»"]', t)
    return _clean(m.group(1)) if m else ''


def _extract_color_from_text(text: str) -> str:
    """Try to extract a color token from free text (name/series) and return it."""
    t = _clean(text).lower()
    if not t:
        return ''
    # Look at last 3 tokens first (colors are often appended)
    tokens = re.split(r'[\s,;/]+', t)
    tail = tokens[-3:]
    # Exact match
    for tok in reversed(tail):
        if tok in _COLOR_WORDS:
            return tok
    # Contains match (e.g., "темно-синій")
    for tok in reversed(tail):
        for c in _COLOR_WORDS:
            if c in tok:
                return c
    return ''


def _looks_like_color(s: str) -> bool:
    s0 = _norm_color(s).lower()
    if not s0:
        return False
    # single word color
    if s0 in _COLOR_WORDS:
        return True
    # common patterns like "чорний/бiлий" etc
    words = re.sub(r'[^a-z\u0400-\u04FF]+', ' ', s0, flags=re.I).split()
    if any(w in words for w in _COLOR_WORDS):
        return True
    # hyphenated or slashed composite
    if any(c in s0 for c in _COLOR_WORDS):
        return True
    return False



def _dim_label(params: dict) -> str:
    """Build a compact dimension label (used to disambiguate variants when sizes repeat)."""
    if not params:
        return ''

    def _pick(*keys):
        for k in keys:
            v=params.get(k)
            if v is None:
                continue
            v=_clean(str(v))
            if v:
                return v
        return ''

    width=_pick('Ширина, мм','Ширина мм','Ширина','Width, mm','Width')
    length=_pick('Довжина, мм','Довжина мм','Довжина, см','Довжина см','Довжина','Length, mm','Length, cm','Length')
    diameter=_pick('Діаметр, мм','Діаметр мм','Діаметр','Diameter, mm','Diameter')
    size_range=_pick('Розмір','Розмір, мм','Розмір, см')

    parts=[]
    if size_range and re.fullmatch(r"\d{1,3}\s*[-–]\s*\d{1,3}", size_range):
        # e.g. 15-40 -> keep as is
        parts.append(size_range.replace('–','-'))
    if width:
        parts.append(f"Ш{width}мм" if width.isdigit() else f"Ш{width}")
    if length:
        # try detect unit
        unit='мм'
        if re.search(r"см|cm", length.lower()):
            unit='см'
            length=re.sub(r"\s*(см|cm)","",length,flags=re.I).strip()
        elif re.search(r"мм|mm", length.lower()):
            unit='мм'
            length=re.sub(r"\s*(мм|mm)","",length,flags=re.I).strip()
        parts.append(f"Д{length}{unit}" if length else '')
    if diameter:
        parts.append(f"Ø{diameter}мм" if diameter.isdigit() else f"Ø{diameter}")

    parts=[p for p in parts if p]
    # de-duplicate
    out=[]
    for p in parts:
        if p not in out:
            out.append(p)
    return ' '.join(out)

def _is_numeric_like(s: str) -> bool:
    s0 = _clean(s)
    return bool(re.fullmatch(r'\d{3,}', s0))


def _norm_base(title: str) -> str:
    s = _clean(title).lower()
    # Remove quoted print fragments (print goes into the design key separately)
    s = re.sub(r'[«"]\s*[^»"]{2,60}\s*[»"]', ' ', s)
    # remove generic pet phrases that often differ between rows
    s = re.sub(r'\bдля\s+(собак|псів)\s*(і|та)\s*(котів|кішок)\b', '', s, flags=re.I)
    s = re.sub(r'\bдля\s+(котів|кішок)\s*(і|та)\s*(собак|псів)\b', '', s, flags=re.I)
    # metal synonyms frequently cause duplicates for the same SKU line
    s = re.sub(r'\bметалев(ий|а|е|і)\b', '', s, flags=re.I)
    s = re.sub(r'\bметалічн(ий|а|е|і)\b', '', s, flags=re.I)
    s = re.sub(r'\bметаллическ(ий|ая|ое|ие)\b', '', s, flags=re.I)
    s = re.sub(r'\bметалическ(ий|ая|ое|ие)\b', '', s, flags=re.I)
    # remove size tokens and common dimensions
    # remove explicit size words like "розмір M" / "size L"
    s = re.sub(r'\b(розмір|размер|size)\s*[:=]?\s*(xs|s|m|l|xl|xxl|xxxl|\d{1,3})(?:\s*\d{1,3})?\b', '', s, flags=re.I)
    s = re.sub(r'\b(розмір|размер|size)\b', '', s, flags=re.I)
    # plain sizes: S, M, L ...
    s = re.sub(r'\b(xs|s|m|l|xl|xxl|xxxl)\b', '', s, flags=re.I)
    # compounded sizes used in some series (e.g. XS25, S30, M35, L40)
    s = re.sub(r'\b(xs|s|m|l|xl|xxl|xxxl)\s*\d{1,3}\b', '', s, flags=re.I)
    s = re.sub(r'\b\d{1,3}\s*(xs|s|m|l|xl|xxl|xxxl)\b', '', s, flags=re.I)
    # remove ranged dimensions like 36-38 см or 15-40 mm (hyphen or en-dash)
    s = re.sub(r'\b\d+\s*[-–]\s*\d+\s*(мм|см|m|г|кг|ml|л)\b', '', s, flags=re.I)
    s = re.sub(r'\b\d+[\.,]?\d*\s*(мм|см|m|г|кг|ml|л)\b', '', s, flags=re.I)
    # remove measurement blocks like "А 26 см" / "B 52-62 см" / "C 33-42" (often used in Clothes)
    # Note: Cyrillic letters (А, В, С) are different from Latin A/B/C, so we handle both explicitly.
    s = re.sub(r'\b(?:[ABC]|[АВС])\s*\d+(?:\s*[-–]\s*\d+)?\s*(?:мм|см)?\b', '', s, flags=re.I)
    # remove leftover single-letter measurement markers like "В" or "С" after stripping ranges
    s = re.sub(r'\b[всc]\b', '', s, flags=re.I)
    s = re.sub(r'\bш\s*\d+\b', '', s)
    s = re.sub(r'\bдов\s*\d+\b', '', s)
    # _EXTRA_DIM_CLEAN: remove dimension patterns like 10x120, 15/40, 10*122 etc (often encodes size/color rows)
    s = re.sub(r'\d{1,4}\s*[xх*×]\s*\d{1,4}(?:\s*(?:мм|см|cm|mm))?', ' ', s, flags=re.I)
    s = re.sub(r'\d{1,4}\s*/\s*\d{1,4}(?:\s*(?:мм|см|cm|mm))?', ' ', s, flags=re.I)
    # remove bare small numbers (leave 4+ digits so we don't destroy vendor codes)
    s = re.sub(r'\d{1,3}', ' ', s)

    # drop color tokens anywhere (colors are variants)
    if _COLOR_WORDS:
        s = re.sub(r'\b(' + '|'.join(sorted(map(re.escape, _COLOR_WORDS), key=len, reverse=True)) + r')\b', ' ', s, flags=re.I)
    s = re.sub(r'[^\w\s\-\u0400-\u04FF]', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s


def _norm_series(series: str) -> str:
    """Normalize series/subcategory text.

    Collar exports sometimes embed size/measurements into the series field
    (e.g. "Clothes Avokado M" or "WAUDOG Family Ш 38-44"), which breaks
    grouping and produces duplicate cards in the catalog. We strip size/
    measurement fragments while preserving print/design keywords.
    """
    s = _clean(series)
    if not s:
        return ""
    # Remove explicit size markers
    s = re.sub(r"\b(розмір|size)\b\s*[:\-–—]?\s*(XXS|XS|S|M|L|XL|XXL|XXXL)\b", " ", s, flags=re.IGNORECASE)
    s = re.sub(r"\b(XXS|XS|S|M|L|XL|XXL|XXXL)\b", " ", s, flags=re.IGNORECASE)
    # Remove width/length markers often used for collars/leashes (Ш 38-44, 15-40 мм, etc.)
    s = re.sub(r"\b(ш|ширина)\b\s*[:\-–—]?\s*\d{1,4}(?:\s*[-–—]\s*\d{1,4})?\b", " ", s, flags=re.IGNORECASE)
    s = re.sub(r"\b\d{1,4}(?:\s*[-–—]\s*\d{1,4})?\s*(мм|см|cm|mm)\b", " ", s, flags=re.IGNORECASE)
    s = re.sub(r"\s{2,}", " ", s).strip(" ,.-")
    # Remove color tokens from series (colors are variants)
    if _COLOR_WORDS:
        s = re.sub(r'\b(' + '|'.join(sorted(map(re.escape, _COLOR_WORDS), key=len, reverse=True)) + r')\b', ' ', s, flags=re.I)
        s = re.sub(r"\s{2,}", " ", s).strip(" ,.-")
    return s


def _make_short_title(name: str, kind: str, series: str, brand: str, design: str) -> str:
    """Human-friendly short title for cards/modals.

    Goal: keep the meaningful product title (often 1-2 comma-separated parts),
    but strip brand/series and technical tails (sizes, colors, SKUs) that belong
    in variant selection and characteristics.
    """
    raw = _clean(name)

    parts = [p.strip() for p in raw.split(',') if p.strip()]
    stop_tokens = [
        _clean(brand),
        _clean(series),
        'WAUDOG', 'WAUCAT', 'COLLAR', 'CoLLar', 'Collar'
    ]
    stop_tokens = [t for t in stop_tokens if t]

    kept = []
    for p in parts:
        pl = p.lower()
        # Stop when brand/series appear
        if any(st.lower() in pl for st in stop_tokens):
            break
        # Stop on obvious size/tech tails
        if re.search(r'\b(розмір|size|ш\s*\d+|мм\b|cm\b|см\b|kg\b|г\b|гр\b|ml\b|мл\b|l\b|л\b)\b', pl, flags=re.I):
            break
        kept.append(p)
        # Usually 1-2 parts are enough (e.g. "AirTag ...", "силіконовий")
        if len(kept) >= 2:
            break

    t = ', '.join(kept) if kept else (parts[0] if parts else raw)

    # Remove generic pet phrases
    t = re.sub(r'\bдля\s+(собак|псів)\s*(і|та)\s*(котів|кішок)\b', '', t, flags=re.I)
    t = re.sub(r'\bдля\s+(котів|кішок)\s*(і|та)\s*(собак|псів)\b', '', t, flags=re.I)
    t = re.sub(r'\s{2,}', ' ', t).strip(' -–—')

    # Remove brand/series tokens from the title (we show them in characteristics)
    for tok in [brand, series, 'WAUDOG', 'WAUCAT', 'COLLAR', 'CoLLar', 'Collar']:
        tok = _clean(tok)
        if not tok:
            continue
        t = re.sub(rf'\b{re.escape(tok)}\b', '', t, flags=re.I)
    t = re.sub(r'\s{2,}', ' ', t).strip(' -–—')

    # Do not force kind prefix: many goods already have a natural name (e.g. "AirTag чохол...")

    # Add series as a suffix when it helps differentiate (do NOT add brand)
    ser = _clean(series)
    if ser:
        # Avoid repeating if already present
        if ser.lower() not in t.lower() and len(ser) <= 28:
            t = f"{t} · {ser}"

    # Add design as a suffix in quotes (helps differentiate prints/patterns)
    d = _clean(design)
    if d and d.lower() not in t.lower() and len(d) <= 40:
        t = f"{t} «{d}»".strip()

    # Clean extra whitespace
    t = re.sub(r'\s{2,}', ' ', t).strip()

    # Hard length cap for cards; keep readable end
    if len(t) > 60:
        t = t[:57].rstrip() + '…'
    return t


def _top_category(kind: str, series: str, name: str) -> str:
    t = f"{kind} {series} {name}".lower()
    if any(k in t for k in ['корм', 'feed', 'ration']):
        return 'korm'
    if any(k in t for k in ['ласощ', 'treat', 'snack', 'smak']):
        return 'treats'
    if any(k in t for k in ['іграш', 'toy', 'мяч', 'канат', 'фрізбі']):
        return 'toys'
    if any(k in t for k in ['шампун', 'крапл', 'гель', 'вітам', 'паста', 'догляд', 'гігієн', 'ear', 'tick', 'flea']):
        return 'care'
    if any(k in t for k in ['нашийник', 'поводок', 'рулетк', 'шлея', 'адресник', 'намордник', 'амуні']):
        return 'ammo'
    return 'access'


def _dim_size(params: dict) -> str:
    """Build a concise size label from dimension-like params when explicit size is absent.

    Examples:
      - Довжина, см = "20-30" + Ширина, мм = "15" -> "20–30 см / 15 мм"
      - Довжина, м = "5" + Ширина, мм = "20" -> "5 м / 20 мм"
      - Обхват шиї, см = "25-35" -> "25–35 см"
    """
    if not isinstance(params, dict) or not params:
        return ''

    def _get(*keys):
        for k in keys:
            v = params.get(k)
            if v:
                return _clean(v)
        return ''

    # Neck / chest girth (common for collars/harness)
    girth = _get('Обхват шиї, см', 'Обхват шиї', 'Обхват грудей, см', 'Обхват грудей', 'Окружність шиї, см', 'Окружність шиї')
    if girth:
        girth = re.sub(r'\s*[-–—]\s*', '–', girth)
        if not re.search(r'(см|mm|мм|м)\b', girth, flags=re.I):
            girth = f"{girth} см"
        return girth

    # Length
    length_cm = _get('Довжина, см', 'Довжина (см)', 'Довжина')
    length_m = _get('Довжина, м', 'Довжина (м)')
    width_mm = _get('Ширина, мм', 'Ширина')
    diam_mm = _get('Діаметр, мм', 'Діаметр')

    parts = []
    if length_cm:
        lc = re.sub(r'\s*[-–—]\s*', '–', length_cm)
        if not re.search(r'см\b', lc, flags=re.I):
            lc = f"{lc} см"
        parts.append(lc)
    elif length_m:
        lm = re.sub(r'\s*[-–—]\s*', '–', length_m)
        if not re.search(r'\bм\b', lm, flags=re.I):
            lm = f"{lm} м"
        parts.append(lm)

    if width_mm:
        ww = re.sub(r'\s+', '', width_mm)
        if not re.search(r'(мм|mm)\b', ww, flags=re.I):
            ww = f"{ww} мм"
        parts.append(ww)

    if not parts and diam_mm:
        dd = re.sub(r'\s+', '', diam_mm)
        if not re.search(r'(мм|mm)\b', dd, flags=re.I):
            dd = f"{dd} мм"
        parts.append(dd)

    # Cap to 2 pieces for readability
    out = ' / '.join([p for p in parts if p])
    out = _norm_size(out)
    return out


def load_xlsx(path: Path):
    wb = openpyxl.load_workbook(path)
    ws = wb.active
    headers = [c.value for c in next(ws.iter_rows(min_row=1, max_row=1))]
    idx = {h: i for i, h in enumerate(headers) if h}

    def get(row, key):
        i = idx.get(key)
        return row[i].value if i is not None else None

    def to_float(v, *, stock=False):
        if v is None:
            return 0.0
        if isinstance(v, (int, float)):
            return float(v)
        s = str(v).strip()
        if not s:
            return 0.0
        # Common stock text values
        if stock:
            sl = s.lower()
            if any(x in sl for x in ['в наявності', 'є в наявності', 'in stock', 'available']):
                return 999.0
            if any(x in sl for x in ['немає', 'відсут', 'out of stock']):
                return 0.0
        # Number-like string
        s = s.replace(' ', '').replace(',', '.')
        try:
            return float(s)
        except Exception:
            return 0.0

    out = {}
    for row in ws.iter_rows(min_row=2):
        sku = _clean(get(row, 'Артикул') or '')
        if not sku:
            continue
        price = to_float(get(row, 'Ваша ціна') or 0)
        mrp = to_float(get(row, 'MРЦ') or 0)
        stock = to_float(get(row, 'Залишки') or 0, stock=True)
        name = _clean(get(row, 'Назва товару') or '')
        desc = _clean_desc(get(row, 'Опис') or '')
        brand = _clean(get(row, 'Бренд') or '')
        series = _clean(get(row, 'Серія') or '')
        # Some exports use "Вид" without leading space
        kind = _clean(get(row, 'Вид') or get(row, ' Вид') or '')
        material = _clean(get(row, 'Матеріал') or '')
        size = _norm_size(get(row, 'Розмір') or '')
        color = _clean(get(row, 'Колір') or '')
        photos = []
        for k in [f'Фото{i}' for i in range(1, 11)]:
            v = _clean(get(row, k) or '')
            if v:
                photos.append(v)
        out[sku] = {
            'sku': sku,
            'price': price,
            'mrp': mrp,
            'stock': stock,
            'name': name,
            'desc': desc,
            'brand': brand,
            'series': series,
            'kind': kind,
            'material': material,
            'size': size,
            'color': color,
            'photos': photos,
        }
    return out


def parse_xml_offers(path: Path):
    offers = []
    ctx = ET.iterparse(path, events=('end',))
    for _, el in ctx:
        if el.tag.endswith('offer'):
            def child_text(tag):
                c = el.find(tag)
                return _clean(c.text) if c is not None and c.text else ''

            def child_raw(tag):
                c = el.find(tag)
                return unescape(c.text) if c is not None and c.text else ''

            # Important: XLSX + B2B URLs are keyed by the offer id (Артикул).
            # vendorCode is a separate field and is not unique enough to be used as SKU.
            sku = _clean(el.attrib.get('id') or '') or child_text('article') or child_text('sku') or child_text('vendorCode')
            vendor_code = child_text('vendorCode')
            name = child_text('name')
            desc = _clean_desc(child_raw('description'))
            url = child_text('url')
            price = float(child_text('price') or 0)
            old = float(child_text('oldprice') or 0)
            cat_id = child_text('categoryId')
            pics = [(_clean(p.text) if p.text else '') for p in el.findall('picture')]
            pics = [p for p in pics if p]
            params = {}
            for p in el.findall('param'):
                k = _clean(p.attrib.get('name', ''))
                v = _clean(p.text or '')
                if k and v:
                    params[k] = v

            offers.append({
                'sku': sku,
                'vendorCode': vendor_code,
                'name': name,
                'desc': desc,
                'url': url,
                'price': price,
                'old': old,
                'categoryId': cat_id,
                'pics': pics,
                'params': params,
            })
            el.clear()
    return offers


def stores_from_pets(pets: str):
    t = (pets or '').lower()
    out = set()
    if 'кот' in t or 'кіт' in t:
        out.add('cats')
    if 'соб' in t or 'пес' in t:
        out.add('dogs')
    if not out and t:
        # generic pets -> both
        out.update(['cats', 'dogs'])
    return list(out)


def main(xml_path: str, xlsx_path: str, db_path: str):
    xml_p = Path(xml_path)
    xlsx_p = Path(xlsx_path)
    db_p = Path(db_path)

    db = json.loads(db_p.read_text(encoding='utf-8'))
    price_map = load_xlsx(xlsx_p) if xlsx_p.exists() else {}
    offers = parse_xml_offers(xml_p)

    top_defs = [
        ('korm', 'Корм'),
        ('treats', 'Ласощі'),
        ('ammo', 'Амуніція'),
        ('toys', 'Іграшки'),
        ('access', 'Аксесуари'),
        ('care', 'Догляд'),
    ]

    categories = { 'cats': [], 'dogs': [] }
    for store in categories:
        categories[store] = [{ 'id': cid, 'parentId': '', 'title': title } for cid, title in top_defs]

    subcat_seen = { 'cats': set(), 'dogs': set() }
    products_by_store = { 'cats': {}, 'dogs': {} }
    next_id = 100000

    for o in offers:
        p = o['params']
        pets = p.get('Улюбленці') or p.get('Pets') or ''
        stores = stores_from_pets(pets)
        # Some offers don't have explicit "Pets" params (e.g., universal accessories).
        # Put them into both stores by default so they are not lost.
        if not stores:
            stores = ['cats', 'dogs']

        # use XLSX row when available
        sku = o['sku'] or ''
        vendor_code = _clean(o.get('vendorCode') or '')
        x = price_map.get(sku)

        # Raw full name/description (prefer XLSX, fallback to XML)
        name = _clean((x or {}).get('name') or o['name'] or '')

        brand = _clean((x or {}).get('brand') or p.get('Бренд') or '')

        # Series can contain embedded size/measurements in some exports; normalize to avoid duplicates.
        series_raw = _clean((x or {}).get('series') or p.get('ТМ / серія') or p.get('Серія') or '')
        series = _norm_series(series_raw)

        kind = _clean((x or {}).get('kind') or p.get('Вид') or '')
        material = _clean((x or {}).get('material') or p.get('Матеріал') or '')

        # Design/print: different print should be a separate product position.
        design = _clean(
            p.get('Дизайн')
            or p.get('Малюнок')
            or p.get('Принт')
            or p.get('Дизайн/малюнок')
            or p.get('Колір / дизайн')
            or ''
        )

        size = _norm_size((x or {}).get('size') or p.get('Розмір') or '')
        # If XML includes dimensions (width/length/diameter etc.), fold them into size so we can
        # merge offers that only differ by length/width while keeping options unique in UI.
        params = o.get('params') or {}
        dim = _dim_label(params)
        if dim:
            if size:
                if dim not in size:
                    size = f"{size} ({dim})"
            else:
                size = dim

        if not size:
            size = _dim_size(p)
        color = _clean((x or {}).get('color') or p.get('Колір') or '')

        # If design is missing, try to extract print name from quoted fragments in the offer name.
        if not design:
            q = _extract_quoted(name)
            if q and not _looks_like_color(q):
                design = q

        # If color is missing, try to extract it from name/series tails.
        if not color:
            c1 = _extract_color_from_text(name)
            c2 = _extract_color_from_text(series_raw)
            color = _clean(c1 or c2 or '')

        # Guard against numeric garbage (sometimes design/size gets filled with SKU)
        if design and (design == sku or _is_numeric_like(design)):
            design = ''
        if size and (size == sku or _is_numeric_like(size)):
            size = ''
        if color and (color == sku or _is_numeric_like(color)):
            color = ''

        # If "Дизайн" actually contains a color name, treat it as color (variant), not print
        if design and _looks_like_color(design) and not color:
            color = design
            design = ''

        # Normalize color to a human-readable token (keep original casing from inputs when possible)
        color = _clean(color)

        price = float((x or {}).get('price') or o['price'] or 0)
        old = float((x or {}).get('mrp') or o['old'] or 0)
        if not (old and old > price):
            old = 0.0

        desc = _clean_desc((x or {}).get('desc') or o['desc'] or '')
        pics = (x or {}).get('photos') or o['pics'] or []

        top = _top_category(kind, series, name)

        # series as subcategory (fallback to brand)
        sub_title = series or brand or (kind or 'Інше')

        for st in stores:
            sub_id = f"{top}__{_slug(sub_title)}"
            if sub_id not in subcat_seen[st]:
                subcat_seen[st].add(sub_id)
                categories[st].append({ 'id': sub_id, 'parentId': top, 'title': sub_title })

            base = _norm_base(name)
            key_parts = [st, top, kind.lower(), series.lower(), design.lower(), material.lower()] + ([base] if not design else [])
            group_key = '|'.join(key_parts)

            if group_key not in products_by_store[st]:
                next_id += 1
                pid = str(next_id)

                short = _make_short_title(name=name, kind=kind, series=series, brand=brand, design=design)

                products_by_store[st][group_key] = {
                    'id': pid,
                    'title': short,
                    'fullTitle': name,
                    'description': desc,
                    'vendorCode': vendor_code,
                    'brand': brand,
                    'series': series,
                    'kind': kind,
                    'material': material,
                    'price': price,
                    'oldPrice': old,
                    'inStock': True,
                    'image': pics[0] if pics else '',
                    'images': list(dict.fromkeys(pics))[:10],
                    'variants': [],
                    'categoryId': sub_id,
                    'categoryIds': [sub_id],
                }

            pr = products_by_store[st][group_key]

            # Track all category memberships for merged offers
            if sub_id is not None:
                pr.setdefault('categoryIds', [pr.get('categoryId')])
                if sub_id not in pr['categoryIds']:
                    pr['categoryIds'].append(sub_id)


            # If the first row had empty description/name, fill from later rows
            if desc and not _clean(pr.get('description') or ''):
                pr['description'] = desc
            if name and not _clean(pr.get('fullTitle') or ''):
                pr['fullTitle'] = name

            # Variant label should never be SKU/print; use size/color only.
            label = ' / '.join([v for v in [size, color] if v]) or 'Стандарт'
            vid = f"{pr['id']}::{_slug(sku or label)}"

            pr['variants'].append({
                'id': vid,
                'sku': sku,
                'vendorCode': vendor_code,
                'label': label,
                'size': size,
                'color': color,
                'price': price,
                'cost': 0,
                'oldPrice': old,
                'stock': float((x or {}).get('stock') or 0),
                'url': o['url'],
                'images': list(dict.fromkeys(pics))[:10],
            })

            # keep minimal price for card
            pr['price'] = min(pr.get('price') or price, price)
            # card oldPrice: use max oldPrice among discounted variants
            pr['oldPrice'] = max(pr.get('oldPrice') or 0, old)
            # card image: first non-empty
            if not pr.get('image') and pics:
                pr['image'] = pics[0]

    # finalize (dedupe + stable sort variants)
    for st in products_by_store:
        for pr in products_by_store[st].values():
            # dedupe variants by sku (some feeds repeat offers)
            seen = set()
            v2 = []
            for v in pr.get('variants', []):
                key = (v.get('sku') or '', v.get('label') or '')
                if key in seen:
                    continue
                seen.add(key)
                v2.append(v)
            v2.sort(key=lambda v: (_size_key(v.get('size') or ''), (v.get('color') or '').lower(), v.get('sku') or ''))
            pr['variants'] = v2

    # finalize
    products = { st: list(products_by_store[st].values()) for st in products_by_store }

    # stable sort
    for st in products:
        products[st].sort(key=lambda x: (x.get('categoryId') or '', x.get('title') or '', x.get('id') or ''))

    for st in categories:
        categories[st].sort(key=lambda c: (0 if not c.get('parentId') else 1, c.get('parentId') or '', c.get('title') or ''))

    db['categories'] = categories
    db['products'] = products

    db_p.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding='utf-8')

    print('OK: rebuilt db.json')
    print(' products:', {k: len(v) for k, v in products.items()})
    print(' categories:', {k: len(v) for k, v in categories.items()})


if __name__ == '__main__':
    import sys
    root = Path(__file__).resolve().parents[1]
    xml_path = sys.argv[1] if len(sys.argv) > 1 else str(root / 'imports' / 'collar.xml')
    xlsx_path = sys.argv[2] if len(sys.argv) > 2 else str(root / 'imports' / 'price.xlsx')
    db_path = sys.argv[3] if len(sys.argv) > 3 else str(root / 'admin-api' / 'data' / 'db.json')
    main(xml_path, xlsx_path, db_path)
