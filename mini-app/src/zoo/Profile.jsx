import { useEffect, useMemo, useState } from 'react';
import { api } from '../utils/api';
import { TG_BOT_USERNAME } from '../catalogConfig';

function getTgUser() {
  try {
    const u = window.Telegram?.WebApp?.initDataUnsafe?.user;
    if (!u) return null;
    return {
      id: u.id ? String(u.id) : null,
      first_name: u.first_name,
      last_name: u.last_name,
      username: u.username,
      photo_url: u.photo_url,
    };
  } catch {
    return null;
  }
}

export default function Profile() {
  const tg = useMemo(() => getTgUser(), []);
  const name = (tg?.first_name || tg?.username || 'Гість') + (tg?.last_name ? ` ${tg.last_name}` : '');

  const myUserId = tg?.id ? String(tg.id) : null;
  const [stats, setStats] = useState({ photos: 0, likes: 0, top3: 0 });

  const refLink = useMemo(() => {
    if (!myUserId) return '';
    return `https://t.me/${TG_BOT_USERNAME}?start=ref_${myUserId}`;
  }, [myUserId]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (!myUserId) return;
        // count my approved posts + likes on them
        const res = await api.interactivePosts({ status: 'approved', offset: 0, limit: 50, userId: myUserId });
        const posts = Array.isArray(res?.posts) ? res.posts : [];
        const mine = posts.filter(p => String(p.userId || '') === String(myUserId));
        const likes = mine.reduce((s, p) => s + (p.likeCount || 0), 0);

        const top = await api.interactiveTop({ userId: myUserId });
        const topList = Array.isArray(top?.top) ? top.top : [];
        const top3 = topList.some(p => String(p.userId || '') === String(myUserId)) ? 1 : 0;

        if (alive) setStats({ photos: mine.length, likes, top3 });
      } catch {
        if (alive) setStats({ photos: 0, likes: 0, top3: 0 });
      }
    })();
    return () => { alive = false; };
  }, [myUserId]);

  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success');
    } catch {
      // ignore
    }
  };

  const share = (textOrUrl) => {
    try {
      const url = `https://t.me/share/url?url=${encodeURIComponent(textOrUrl)}&text=${encodeURIComponent('🐾 Лапа Маркет — приєднуйся!')}`;
      window.Telegram?.WebApp?.openTelegramLink?.(url);
    } catch {
      window.open(textOrUrl, '_blank');
    }
  };

  return (
    <div style={{ padding: 16, paddingBottom: 84 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ width: 54, height: 54, borderRadius: 999, overflow: 'hidden', border: '1px solid var(--line)', background: 'var(--bg)' }}>
          {tg?.photo_url ? (
            <img alt="avatar" src={tg.photo_url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : null}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 900, fontSize: 18, lineHeight: '22px' }}>{name}</div>
          <div style={{ fontSize: 12, opacity: .65 }}>{tg ? 'Профіль' : 'Натисніть кнопку нижче для входу'}</div>
        </div>
      </div>

      {!tg ? (
        <div className="zoo-card" style={{ marginTop: 16, padding: 16 }}>
          <div style={{ fontWeight: 900, fontSize: 16 }}>🔐 Увійдіть через Telegram</div>
          <div style={{ marginTop: 8, fontSize: 13, opacity: .75, lineHeight: '18px' }}>
            Щоб працювала реф-система, лайки та статистика — відкрийте магазин через Telegram (Mini App).
          </div>
          <div style={{ marginTop: 14 }}>
            <button
              className="zoo-btn zoo-btn--primary"
              style={{ width: '100%', padding: 16, borderRadius: 18, fontWeight: 900, fontSize: 16 }}
              onClick={() => {
                const link = `https://t.me/${TG_BOT_USERNAME}`;
                try { window.Telegram?.WebApp?.openTelegramLink?.(link); } catch { window.open(link, '_blank'); }
              }}
            >
              Увійти через Telegram
            </button>
          </div>
        </div>
      ) : null}

      <div className="zoo-card" style={{ marginTop: 12, padding: 14 }}>
        <div style={{ fontWeight: 900 }}>📊 Статистика</div>
        <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          <div style={{ border: '1px solid var(--line)', borderRadius: 16, padding: 10, background: 'rgba(255,255,255,.75)' }}>
            <div style={{ fontSize: 12, opacity: .65 }}>Фото</div>
            <div style={{ fontSize: 18, fontWeight: 900 }}>{stats.photos}</div>
          </div>
          <div style={{ border: '1px solid var(--line)', borderRadius: 16, padding: 10, background: 'rgba(255,255,255,.75)' }}>
            <div style={{ fontSize: 12, opacity: .65 }}>Лайки</div>
            <div style={{ fontSize: 18, fontWeight: 900 }}>{stats.likes}</div>
          </div>
          <div style={{ border: '1px solid var(--line)', borderRadius: 16, padding: 10, background: 'rgba(255,255,255,.75)' }}>
            <div style={{ fontSize: 12, opacity: .65 }}>ТОП-3</div>
            <div style={{ fontSize: 18, fontWeight: 900 }}>{stats.top3}</div>
          </div>
        </div>
      </div>

      <div className="zoo-card" style={{ marginTop: 12, padding: 14 }}>
        <div style={{ fontWeight: 900 }}>🔗 Реферальне посилання</div>
        {myUserId ? (
          <>
            <div style={{ marginTop: 8, fontSize: 12, opacity: .75, lineHeight: '18px' }}>
              Ділись посиланням — друзі відкриють магазин через Telegram.
            </div>
            <div style={{ marginTop: 10, border: '1px solid var(--line)', background: 'rgba(255,255,255,.8)', borderRadius: 16, padding: 12, fontSize: 12, wordBreak: 'break-all' }}>
              {refLink}
            </div>
            <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button className="zoo-btn" style={{ padding: 12, borderRadius: 16 }} onClick={() => copy(refLink)}>📋 Скопіювати</button>
              <button className="zoo-btn zoo-btn--primary" style={{ padding: 12, borderRadius: 16 }} onClick={() => share(refLink)}>📤 Поділитись</button>
            </div>
          </>
        ) : (
          <div style={{ marginTop: 8, fontSize: 13, opacity: .7 }}>Відкрийте магазин у Telegram Mini App, щоб побачити профіль та реф-посилання.</div>
        )}
      </div>
    </div>
  );
}
