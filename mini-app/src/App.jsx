import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './utils/api';

import HomeChat from './zoo/HomeChat';
import Catalog from './zoo/Catalog';
import Cart from './zoo/Cart';
import Interactive from './zoo/Interactive';
import Profile from './zoo/Profile';
import ProductModal from './zoo/ProductModal';
import AboutModal from './zoo/AboutModal';

function loadCart() {
  try { return JSON.parse(localStorage.getItem('zoo_cart') || '[]'); } catch { return []; }
}
function saveCart(items) {
  try { localStorage.setItem('zoo_cart', JSON.stringify(items)); } catch {}
}

const FALLBACK_STORES = [
  { id: 'cats', title: 'Для котів', emoji: '🐱', isActive: true },
  { id: 'dogs', title: 'Для собак', emoji: '🐶', isActive: true }
];

function normalizeUi(ui) {
  const cfg = ui && typeof ui === 'object' ? ui : {};
  let homeBlocks = Array.isArray(cfg.homeBlocks) ? cfg.homeBlocks : [];

  if (!homeBlocks.length) {
    const intro = Array.isArray(cfg.homeIntro) ? cfg.homeIntro : [];
    const introTexts = intro.map(x => (typeof x === 'string' ? x : x?.text)).filter(Boolean);
    homeBlocks = introTexts.map(t => ({ kind: 'text', text: t }));
    if (cfg.promo) homeBlocks.push({ kind: 'promo', ...cfg.promo });
  }

  return {
    brandName: cfg.brandName || 'ЛапаМаркет',
    brandAvatar: cfg.brandAvatar || '/img/zoo/catdog.jpg',
    managerLink: cfg.managerLink || '@your_manager_username',
    aboutText: String(cfg.aboutText || cfg.about || '').trim(),
    promo: cfg.promo || null,
    homeIntro: cfg.homeIntro || [],
    homeBlocks,
    theme: cfg.theme || {},
    catalog: cfg.catalog || {},
    bottomNav: cfg.bottomNav || {}
  };
}

export default function App() {
  const [screen, setScreen] = useState('home'); // home | catalog | interactive | profile | cart
  const [stores, setStores] = useState(FALLBACK_STORES);
  const [uiConfig, setUiConfig] = useState(normalizeUi({ homeBlocks: [] }));
  const [activeStore, setActiveStore] = useState(null);

  const [cartItems, setCartItems] = useState(loadCart);
  const [modalProduct, setModalProduct] = useState(null);

  const [toast, setToast] = useState('');
  const [showAbout, setShowAbout] = useState(false);
  const toastTimerRef = useRef(null);

  const cartCount = useMemo(() => cartItems.reduce((s, it) => s + it.qty, 0), [cartItems]);

  const navBtnStyle = (isActive) => ({
    border: 'none',
    background: isActive ? 'rgba(15,23,42,.08)' : 'transparent',
    fontWeight: 900,
    opacity: isActive ? 1 : .78,
    padding: '10px 14px',
    borderRadius: 999,
    transition: 'transform .08s ease, background .12s ease, opacity .12s ease',
  });

  const navPress = (next) => {
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('light');
    setScreen(next);
  };

  useEffect(() => { saveCart(cartItems); }, [cartItems]);

  useEffect(() => {
    if (window.Telegram?.WebApp) {
      const tg = window.Telegram.WebApp;
      tg.ready();
      tg.expand();
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await api.ui();
        if (!mounted) return;

        const nextUi = normalizeUi(res.uiConfig || res || {});
        setUiConfig(nextUi);

        const list = (res.stores || res?.stores || [])
          .filter(s => s.isActive !== false)
          .map(s => ({ ...s, title: s.title || s.name || s.id }));

        setStores(list.length ? list : FALLBACK_STORES);
      } catch (e) {
        console.error(e);
        setStores(FALLBACK_STORES);
      }
    })();
    return () => { mounted = false; };
  }, []);

  const showToast = (msg) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 1200);
  };

  // Expose a tiny global helper so nested components (modals, etc.) can show toasts
  // without prop-drilling. This avoids "white screen" situations where a modal closes
  // before the user sees feedback.
  useEffect(() => {
    try {
      window.__zooToast = showToast;
    } catch {}
    return () => {
      try {
        if (window.__zooToast === showToast) delete window.__zooToast;
      } catch {}
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const addToCart = (product) => {
    const normalized = (()=>{
      const imgs = Array.isArray(product?.images) && product.images.length ? product.images : (product?.image ? [product.image] : []);
      const image = (imgs[0] || product?.image || (activeStore?.id==='dogs' ? '/img/zoo/dog.jpg' : '/img/zoo/cat.jpg'));
      return { ...product, images: imgs.length ? imgs : [image], image };
    })();
    setCartItems(prev => {
      const i = prev.findIndex(x => x.product.id === product.id);
      if (i >= 0) {
        const copy = [...prev];
        copy[i] = { ...copy[i], qty: copy[i].qty + 1 };
        return copy;
      }
      return [...prev, { product: normalized, qty: 1 }];
    });
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('light');
    showToast('Товар додано у кошик');
  };

  const decCart = (product) => {
    setCartItems(prev => {
      const i = prev.findIndex(x => x.product.id === product.id);
      if (i < 0) return prev;
      const copy = [...prev];
      const nextQty = copy[i].qty - 1;
      if (nextQty <= 0) copy.splice(i, 1);
      else copy[i] = { ...copy[i], qty: nextQty };
      return copy;
    });
  };

  const removeCart = (product) => {
    setCartItems(prev => prev.filter(x => x.product.id !== product.id));
  };

  const openBlock = async (block) => {
    try {
      const b = block || {};
      const storeId = b.storeId || b.store || b.store_id;
      const productId = b.productId || b.product || b.product_id;
      if (!storeId || !productId) { toast('Ця кнопка ще не прив’язана до товару'); return; }

      const res = await api.products({ storeId, id: productId });
      const prod = (res.products || [])[0];
      if (prod) setModalProduct({ ...prod, __storeId: storeId });
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div style={{ minHeight: '100vh' }}>
      {screen === 'catalog' && activeStore ? (
        <Catalog
          store={activeStore}
          onBack={() => setScreen('home')}
          onOpenProduct={(p) => setModalProduct(p)}
          onAddToCart={(p) => addToCart(p)}
        />
      ) : screen === 'interactive' ? (
        <Interactive
          onOpenProduct={(p) => setModalProduct(p)}
          onOpenCatalog={(storeId) => {
            const s = stores.find(x => String(x.id) === String(storeId)) || stores[0] || null;
            if (s) { setActiveStore(s); setScreen('catalog'); }
            else { setScreen('home'); }
          }}
        />
      ) : screen === 'profile' ? (
        <Profile />
      ) : screen === 'cart' ? (
        <Cart
          items={cartItems}
          managerLink={uiConfig.managerLink}
          onDec={decCart}
          onInc={addToCart}
          onRemove={removeCart}
          onBack={() => setScreen('home')}
        />
      ) : (
        <HomeChat
          brandName={uiConfig.brandName}
          brandAvatar={uiConfig.brandAvatar}
          blocks={uiConfig.homeBlocks}
          stores={stores}
          onSelectStore={(s) => { setActiveStore(s); setScreen('catalog'); }}
          onOpenBlock={openBlock}
        />
      )}

      {/* Toast */}
      {toast ? (
        <div style={{
          position: 'fixed',
          left: '50%',
          transform: 'translateX(-50%)',
          bottom: 78,
          background: 'linear-gradient(135deg, rgba(210,255,210,.80), rgba(120,255,170,.50))',
          color: '#0b2a16',
          padding: '10px 14px',
          borderRadius: 999,
          fontWeight: 800,
          border: '1px solid rgba(35, 120, 60, .22)',
          boxShadow: '0 10px 30px rgba(20,120,60,.18)',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          // Must be above product modal overlay (z-index: 2000)
          zIndex: 4000}}>
          {toast}
        </div>
      ) : null}


      {/* About (home menu only) */}
      {screen === 'home' ? (
        <button
          className="zoo-aboutFab"
          onClick={() => setShowAbout(true)}
          aria-label="Про нас"
          title="Про нас"
        >
          <span className="zoo-aboutFab__text">Про нас</span>
        </button>
      ) : null}

      <AboutModal
        open={showAbout}
        aboutText={uiConfig.aboutText}
        onClose={() => setShowAbout(false)}
      />

      {/* Bottom bar */}
      <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, height: 64, background: 'rgba(255,255,255,.92)', borderTop: '1px solid #eee', backdropFilter: 'blur(10px)', zIndex: 1200 }}>
        <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-around' }}>
          <button onClick={() => navPress('home')} style={navBtnStyle(screen==='home')}>
            🏠 Головна
          </button>
          <button onClick={() => navPress('interactive')} style={navBtnStyle(screen==='interactive')}>
            🐾 Інтерактив
          </button>
          <button onClick={() => navPress('profile')} style={navBtnStyle(screen==='profile')}>
            👤 Профіль
          </button>
          <button onClick={() => navPress('cart')} style={{ ...navBtnStyle(screen==='cart'), position: 'relative', paddingRight: 34 }}>
            🛒 Кошик
            {cartCount > 0 ? (
              <span style={{ position: 'absolute', top: -10, right: -16, minWidth: 22, height: 22, padding: '0 7px', background: '#000', color: '#fff', borderRadius: 999, fontSize: 12, fontWeight: 900, lineHeight: '22px', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid rgba(255,255,255,.35)', boxShadow: '0 8px 18px rgba(0,0,0,.18)', pointerEvents: 'none' }}>
                {cartCount}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      <ProductModal
        product={modalProduct}
        managerLink={uiConfig.managerLink}
        onClose={() => setModalProduct(null)}
        onAddToCart={(p) => addToCart(p)}
        onOpenProduct={(p) => setModalProduct(p)}
      />
    </div>
  );
}
