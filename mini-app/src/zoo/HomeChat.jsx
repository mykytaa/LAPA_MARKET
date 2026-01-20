import { useEffect, useMemo, useRef, useState } from 'react';
import './homeChat.css';

const DEFAULT_BLOCKS = [
  { kind: 'text', text: 'Вітаємо у зоомагазині 🐾' },
  { kind: 'text', text: 'Товари тільки для котів і собак' },
  { kind: 'text', text: 'Оберіть магазин нижче, щоб відкрити каталог' },
  { kind: 'promo', storeId: 'cats', image: '/img/zoo/promo.jpg', buttonText: 'Відкрити акцію', productId: 'cats-food-1' },
];

function normalizeBlocks(blocks) {
  if (Array.isArray(blocks) && blocks.length) return blocks.map(b => ({
    kind: b?.kind === 'promo' ? 'promo' : 'text',
    enabled: (b && typeof b === 'object' && Object.prototype.hasOwnProperty.call(b,'enabled')) ? !!b.enabled : true,
    text: String(b?.text || ''),
    image: String(b?.image || ''),
    buttonText: String(b?.buttonText || ''),
    storeId: String(b?.storeId || 'cats'),
    productId: String(b?.productId || ''),
  })).filter(b => {
    if (!b.enabled) return false;
    if (b.kind === 'text') return b.text.trim();
    // promo
    const hasLink = !!(b.storeId && b.productId);
    const hasContent = !!((b.image && b.image.trim()) || (b.buttonText && b.buttonText.trim()) || (b.text && b.text.trim()));
    return hasLink || hasContent;
  });
  return DEFAULT_BLOCKS;
}

export default function HomeChat({
  brandName = 'ЛапаМаркет',
  brandAvatar = '/img/zoo/catdog.jpg',
  blocks,
  stores,
  onSelectStore,
  onOpenBlock
}) {
  const flow = useMemo(() => normalizeBlocks(blocks), [blocks]);
  const storesList = (Array.isArray(stores) && stores.length ? stores : [
    { id: 'cats', title: 'Для котів', emoji: '🐱' },
    { id: 'dogs', title: 'Для собак', emoji: '🐶' }
  ]);

  const [items, setItems] = useState([]);
  const chatRef = useRef(null);

  const typingActive = useMemo(() => items.some(x => x.kind === 'typing'), [items]);
  const revealedCount = useMemo(() => items.filter(x => x.kind === 'block').length, [items]);
  const revealDone = revealedCount >= flow.length;

  useEffect(() => {
    let timers = [];
    setItems([]);

    let t = 0;
    flow.forEach((b, i) => {
      const typingId = `t-${i}`;

      t += (i === 0 ? 260 : 520);
      timers.push(window.setTimeout(() => {
        setItems(prev => [...prev, { id: typingId, kind: 'typing' }]);
      }, t));

      t += (b.kind === 'promo' ? 880 : 640);
      timers.push(window.setTimeout(() => {
        setItems(prev => prev.filter(x => x.id !== typingId).concat({ id: `b-${i}`, kind: 'block', block: b }));
      }, t));
    });

    return () => timers.forEach(id => window.clearTimeout(id));
  }, [flow]);

  useEffect(() => {
    const el = chatRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [items]);

  const status = typingActive && !revealDone ? 'друкує…' : 'онлайн';

  return (
    <div className="zooHomeRoot">
      <div className="zooChatHeader">
        <img className="zooAvatar" src={brandAvatar} alt="avatar" onError={(e) => { e.currentTarget.src = '/img/zoo/catdog.jpg'; }} />
        <div style={{ display: 'grid', lineHeight: 1.1 }}>
          <div className="zooHeaderTitle">{brandName}</div>
          <div className="zooHeaderStatus">{status}</div>
        </div>
      </div>

      <div ref={chatRef} className="zooChatArea">
        {items.map((it, idx) => {
          if (it.kind === 'typing') {
            return (
              <div key={it.id} className="zooBubble zooTyping">
                <div className="zooDots" aria-label="typing">
                  <span className="zooDot" />
                  <span className="zooDot" />
                  <span className="zooDot" />
                </div>
              </div>
            );
          }

          const b = it.block;
          if (b.kind === 'promo') {
            return (
              <div key={it.id} className="zooBubble zooPromo">
                {(b.text || '').trim() ? (
                  <div className="zooPromoText">{b.text}</div>
                ) : null}
                <img className="zooPromoImg" src={b.image || '/img/zoo/promo.jpg'} alt="promo" className="zooPromoImg" onError={(e)=>{e.currentTarget.src='/img/zoo/promo.jpg';}} />
                {(b.buttonText || '').trim() ? (
                  <button
                    className="zooPromoBtn"
                    disabled={!(b.storeId && b.productId)}
                    onClick={() => {
                      if (b.storeId && b.productId) onOpenBlock?.(b);
                    }}
                  >
                    {b.buttonText}
                  </button>
                ) : null}
              </div>
            );
          }

          return (
            <div key={it.id} className="zooBubble">
              {b.text}
            </div>
          );
        })}
      </div>

      <div className="zooCatalogWrap">
        <div style={{ fontWeight: 800, marginBottom: 10, color: "#111", opacity: .9 }}>Оберіть розділ нижче — відкриємо каталог 👇</div>
        <div style={{ display: 'flex', gap: 10 }}>
          {storesList.map(s => (
            <button
              key={s.id}
              onClick={() => onSelectStore(s)}
              style={{ flex: 1, padding: 14, borderRadius: 14, border: 'none', background: '#000', color: '#fff', fontWeight: 900 }}
            >
              {(s.emoji ? s.emoji + ' ' : '')}{s.title}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
