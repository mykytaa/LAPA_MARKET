import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../utils/api';
import { TG_BOT_USERNAME } from '../catalogConfig';

function getLocalUserId() {
  try {
    const key = 'zoo_user_id';
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const tg = window.Telegram?.WebApp?.initDataUnsafe?.user;
    const id = tg?.id ? String(tg.id) : `guest_${Math.random().toString(16).slice(2)}`;
    localStorage.setItem(key, id);
    return id;
  } catch {
    return `guest_${Math.random().toString(16).slice(2)}`;
  }
}

function getDisplayName() {
  try {
    const u = window.Telegram?.WebApp?.initDataUnsafe?.user;
    if (!u) return 'Гість';
    const base = [u.first_name, u.last_name].filter(Boolean).join(' ').trim();
    return base || u.username || 'Гість';
  } catch {
    return 'Гість';
  }
}

async function fileToDataURL(file) {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('file_read_error'));
    reader.readAsDataURL(file);
  });
}

function timeAgo(ts) {
  const t = new Date(ts || 0).getTime();
  if (!t) return '';
  const sec = Math.floor((Date.now() - t) / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
}

function buildCommentTree(comments) {
  const list = Array.isArray(comments) ? comments : [];
  const byId = new Map();
  const roots = [];

  for (const c of list) byId.set(String(c.id), { ...c, __children: [] });

  for (const c of byId.values()) {
    const pid = c.parentId ? String(c.parentId) : '';
    if (pid && byId.has(pid)) {
      byId.get(pid).__children.push(c);
    } else {
      roots.push(c);
    }
  }

  const sortByTime = (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
  const sortTree = (nodes) => {
    nodes.sort(sortByTime);
    for (const n of nodes) sortTree(n.__children);
  };
  sortTree(roots);
  return roots;
}

function PostModal({ open, post, myUserId, onClose, onLikePost, onComment }) {
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [expanded, setExpanded] = useState(() => ({}));
  const [viewImg, setViewImg] = useState(false);

  // NOTE: Hooks must be called unconditionally.
  // When the modal is closed (or post is null), we still compute safe derived values.
  const liked = !!post?.likedByMe;
  const tree = useMemo(() => buildCommentTree(post?.comments || []), [post?.comments]);

  useEffect(() => {
    if (open) {
      setText('');
      setReplyTo(null);
      setExpanded({});
      setViewImg(false);
    }
  }, [open, post?.id]);

  if (!open || !post) return null;

  const flatten = (node, depth = 1, out = []) => {
    const kids = Array.isArray(node?.__children) ? node.__children : [];
    for (const k of kids) {
      out.push({ c: k, depth });
      flatten(k, Math.min(4, depth + 1), out);
    }
    return out;
  };

  const CommentHeader = ({ c }) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 900, fontSize: 13 }}>{c.userName || 'Гість'}</div>
        <div style={{ fontSize: 12, opacity: .65 }}>{timeAgo(c.createdAt)}</div>
      </div>
      <button
        className="zoo-btn"
        style={{ padding: '8px 10px', borderRadius: 999 }}
        onClick={() => onComment?.({ postId: post.id, kind: 'like_comment', commentId: c.id })}
        title="Лайк"
      >
        {c.likedByMe ? '❤️' : '🤍'} {c.likeCount || 0}
      </button>
    </div>
  );

  const renderRoot = (root) => {
    const allReplies = flatten(root, 1, []);
    const isExpanded = !!expanded[String(root.id)];
    const shown = isExpanded ? allReplies : allReplies.slice(0, 2);
    const hiddenCount = Math.max(0, allReplies.length - shown.length);

    const ReplyLine = ({ c, depth }) => {
      const indent = Math.min(24, (depth - 1) * 10);
      return (
        <div key={c.id} style={{ marginLeft: indent }}>
          {c.replyToUserName ? (
            <div style={{ fontSize: 12, opacity: .65, marginBottom: 6 }}>
              ↪ у відповідь <b>{c.replyToUserName}</b>
            </div>
          ) : null}
          <CommentHeader c={c} />
          <div style={{ marginTop: 8, fontSize: 13, lineHeight: '18px' }}>{c.text}</div>
          <div style={{ marginTop: 8 }}>
            <button className="zoo-btn" style={{ padding: '8px 10px', borderRadius: 999 }} onClick={() => setReplyTo({ id: c.id, userName: c.userName || 'Гість' })}>
              Reply
            </button>
          </div>
        </div>
      );
    };

    return (
      <div key={root.id} style={{ border: '1px solid var(--line)', background: 'rgba(255,255,255,.80)', borderRadius: 14, padding: 12 }}>
        <CommentHeader c={root} />
        <div style={{ marginTop: 8, fontSize: 13, lineHeight: '18px' }}>{root.text}</div>

        <div style={{ marginTop: 10 }}>
          <button className="zoo-btn" style={{ padding: '8px 10px', borderRadius: 999 }} onClick={() => setReplyTo({ id: root.id, userName: root.userName || 'Гість' })}>
            Reply
          </button>
        </div>

        {allReplies.length ? (
          <div
            style={{
              marginTop: 12,
              paddingLeft: 12,
              borderLeft: '2px solid rgba(15,23,42,.12)',
              display: 'grid',
              gap: 12,
              overflow: 'hidden',
              maxHeight: isExpanded ? 1200 : 320,
              transition: 'max-height 180ms ease, opacity 180ms ease',
            }}
          >
            {shown.map(({ c, depth }) => (
              <ReplyLine key={c.id} c={c} depth={depth} />
            ))}

            {!isExpanded && hiddenCount > 0 ? (
              <button
                className="zoo-btn"
                style={{ marginTop: -4, padding: '10px 12px', borderRadius: 999, fontWeight: 900, justifySelf: 'start' }}
                onClick={() => setExpanded(s => ({ ...s, [String(root.id)]: true }))}
              >
                Читати ще ({hiddenCount})
              </button>
            ) : null}

            {isExpanded && allReplies.length > 2 ? (
              <button
                className="zoo-btn"
                style={{ marginTop: -4, padding: '10px 12px', borderRadius: 999, fontWeight: 900, justifySelf: 'start' }}
                onClick={() => setExpanded(s => ({ ...s, [String(root.id)]: false }))}
              >
                Згорнути
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="pm-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="pm-sheet" style={{ display: 'flex', flexDirection: 'column', width: 'min(92vw, 720px)', maxWidth: 720 }}>
        <div className="pm-header">
          <div className="pm-title">Інтерактив</div>
          <button className="pm-close" onClick={() => onClose?.()}>✕</button>
        </div>

        <div className="pm-body" style={{ overflow: 'auto' }}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ borderRadius: 18, overflow: 'hidden', border: '1px solid var(--line)', background: 'var(--bg)', cursor: 'zoom-in' }}>
              <img
                src={post.image}
                alt=""
                style={{ width: '100%', height: 'auto', display: 'block' }}
                onClick={() => setViewImg(true)}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 900, lineHeight: '18px' }}>{post.userName || 'Гість'}</div>
                <div style={{ fontSize: 12, opacity: .65 }}>{timeAgo(post.createdAt)}</div>
              </div>

              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <button className="zoo-btn" onClick={() => onLikePost?.(post)} style={{ padding: '10px 12px', borderRadius: 999, display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ fontWeight: 900 }}>{liked ? '❤️' : '🤍'}</span>
                <span style={{ fontWeight: 900 }}>{post.likeCount || 0}</span>
                </button>

                <button
                  className="zoo-btn"
                  style={{ padding: '10px 12px', borderRadius: 999, fontWeight: 900 }}
                  onClick={() => {
                    const uid = String(myUserId || '').trim();
                    const ref = uid ? `https://t.me/${TG_BOT_USERNAME}?start=ref_${uid}` : '';
                    const shareText = `🐾 Дивись фото улюбленця та голосуй ❤️\n${ref}`.trim();
                    const url = `https://t.me/share/url?url=${encodeURIComponent(ref || window.location.href)}&text=${encodeURIComponent(shareText)}`;
                    try { window.Telegram?.WebApp?.openTelegramLink?.(url); } catch { window.open(url, '_blank'); }
                  }}
                  title="Поділитись"
                >
                  📤
                </button>
              </div>
            </div>

            {post.productTitle ? (
              <div className="zoo-card" style={{ padding: 12, display: 'grid', gap: 6 }}>
                <div style={{ fontSize: 12, opacity: .65 }}>Товар</div>
                <div style={{ fontWeight: 900, lineHeight: '18px' }}>{post.productTitle}</div>
              </div>
            ) : null}

            {post.caption ? (
              <div className="zoo-card" style={{ padding: 12, lineHeight: '18px' }}>{post.caption}</div>
            ) : null}

            <div className="zoo-card" style={{ padding: 12 }}>
              <div style={{ fontWeight: 900 }}>Коментарі</div>
              <div style={{ marginTop: 10, display: 'grid', gap: 10 }}>
                {(post.comments || []).length ? (
                  <div style={{ display: 'grid', gap: 8 }}>
                    {tree.map(c => renderRoot(c))}
                  </div>
                ) : (
                  <div style={{ fontSize: 13, opacity: .7 }}>Поки що немає коментарів.</div>
                )}
              </div>

              <div style={{ marginTop: 12, display: 'grid', gap: 8 }}>
                {replyTo ? (
                  <div style={{ fontSize: 12, opacity: .75 }}>
                    Відповідь для <b>{replyTo.userName}</b> · <button className="zoo-btn" style={{ padding: '4px 8px', borderRadius: 999 }} onClick={() => setReplyTo(null)}>Скасувати</button>
                  </div>
                ) : null}
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Напишіть коментар…"
                  rows={3}
                  style={{ width: '100%', borderRadius: 16, border: '1px solid var(--line)', padding: 12, fontWeight: 700, resize: 'none' }}
                />
                <button
                  className="zoo-btn zoo-btn--primary"
                  style={{ width: '100%', padding: 12, borderRadius: 16 }}
                  onClick={() => {
                    const t = String(text || '').trim();
                    if (!t) return;
                    onComment?.({ postId: post.id, kind: 'add_comment', text: t, parentId: replyTo?.id || null });
                    setText('');
                    setReplyTo(null);
                  }}
                >
                  Надіслати
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="pm-footer">
          <div className="pm-actions">
            <button className="zoo-btn" onClick={() => onClose?.()}>Закрити</button>
          </div>
        </div>
      </div>

      {viewImg ? (
        <div
          className="pm-overlay"
          style={{ background: 'rgba(0,0,0,.75)', zIndex: 9999 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setViewImg(false); }}
        >
          <img
            src={post.image}
            alt=""
            style={{ maxWidth: '96vw', maxHeight: '92vh', borderRadius: 16, boxShadow: '0 20px 60px rgba(0,0,0,.35)' }}
            onClick={() => setViewImg(false)}
          />
        </div>
      ) : null}
    </div>
  );
}

function AddPostModal({ open, onClose, onSubmit }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [caption, setCaption] = useState('');
  const [q, setQ] = useState('');
  const [product, setProduct] = useState(null);
  const [productResults, setProductResults] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setPreview('');
    setCaption('');
    setQ('');
    setProduct(null);
    setProductResults([]);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const qq = String(q || '').trim();
        if (qq.length < 2) { if (alive) setProductResults([]); return; }
        const res = await api.products({ q: qq });
        const list = res?.products || [];
        if (alive) setProductResults(list.slice(0, 12));
      } catch {
        if (alive) setProductResults([]);
      }
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [q, open]);

  if (!open) return null;

  return (
    <div className="pm-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="pm-sheet" style={{ display: 'flex', flexDirection: 'column' }}>
        <div className="pm-header">
          <div className="pm-title">Додати фото</div>
          <button className="pm-close" onClick={() => onClose?.()}>✕</button>
        </div>

        <div className="pm-body" style={{ overflow: 'auto' }}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div className="zoo-card" style={{ padding: 12 }}>
              <div style={{ fontWeight: 900, marginBottom: 8 }}>Фото улюбленця</div>
              <input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const f = e.target.files && e.target.files[0];
                  if (!f) return;
                  setFile(f);
                  const url = await fileToDataURL(f);
                  setPreview(url);
                }}
              />
              {preview ? (
                <div style={{ marginTop: 10, borderRadius: 16, overflow: 'hidden', border: '1px solid var(--line)', background: 'var(--bg)' }}>
                  <img src={preview} alt="" style={{ width: '100%', height: 'auto', display: 'block' }} />
                </div>
              ) : null}
              <div style={{ marginTop: 8, fontSize: 12, opacity: .65, lineHeight: '16px' }}>
                Після відправки фото потрапляє на модерацію та з’явиться у стрічці після підтвердження.
              </div>
            </div>

            <div className="zoo-card" style={{ padding: 12 }}>
              <div style={{ fontWeight: 900, marginBottom: 8 }}>Підпис</div>
              <textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Наприклад: Мій котик у новому комбезі 🐾"
                rows={3}
                style={{ width: '100%', borderRadius: 16, border: '1px solid var(--line)', padding: 12, fontWeight: 700, resize: 'none' }}
              />
            </div>

            <div className="zoo-card" style={{ padding: 12 }}>
              <div style={{ fontWeight: 900, marginBottom: 8 }}>Товар (необов’язково)</div>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Пошук товару…"
                style={{ width: '100%', borderRadius: 16, border: '1px solid var(--line)', padding: 12, fontWeight: 800 }}
              />
              {product ? (
                <div style={{ marginTop: 10, padding: 10, borderRadius: 16, border: '1px solid var(--line)', background: 'rgba(0,0,0,.04)' }}>
                  <div style={{ fontWeight: 900 }}>{product.title}</div>
                  <div style={{ marginTop: 8 }}>
                    <button className="zoo-btn" style={{ padding: '8px 10px', borderRadius: 999 }} onClick={() => setProduct(null)}>Зняти</button>
                  </div>
                </div>
              ) : null}
              {!product && productResults.length ? (
                <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                  {productResults.map(p => (
                    <button
                      key={p.id}
                      className="zoo-btn"
                      onClick={() => setProduct(p)}
                      style={{ textAlign: 'left', padding: 12, borderRadius: 16 }}
                    >
                      <div style={{ fontWeight: 900, lineHeight: '18px' }}>{p.title}</div>
                      <div style={{ marginTop: 6, fontSize: 12, opacity: .65 }}>{p.storeId ? `Store: ${p.storeId}` : ''}</div>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div className="pm-footer">
          <div className="pm-actions">
            <button className="zoo-btn" onClick={() => onClose?.()}>Скасувати</button>
            <button
              className="zoo-btn zoo-btn--primary"
              disabled={busy}
              onClick={async () => {
                if (!preview) return;
                try {
                  setBusy(true);
                  await onSubmit?.({ image: preview, caption, product });
                  // Show feedback outside the modal (toast lives at App level)
                  window.__zooToast?.('Фото відправлено на модерацію ✅');
                  onClose?.();
                } catch (e) {
                  console.error(e);
                  window.__zooToast?.('Помилка відправки. Спробуй ще раз');
                } finally {
                  setBusy(false);
                }
              }}
              style={{ opacity: busy ? .7 : 1 }}
            >
              Відправити на модерацію
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Interactive({ onOpenProduct, onOpenCatalog }) {
  const myUserId = useMemo(() => getLocalUserId(), []);
  const myName = useMemo(() => getDisplayName(), []);

  const [rulesOpen, setRulesOpen] = useState(false);
  const [top3, setTop3] = useState([]);

  const [posts, setPosts] = useState([]);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [viewPost, setViewPost] = useState(null);

  const sentinelRef = useRef(null);

  const loadTop = async () => {
    try {
      const r = await api.interactiveTop({ userId: myUserId });
      setTop3(r?.top || []);
    } catch {
      setTop3([]);
    }
  };

  const loadMore = async () => {
    if (loading || !hasMore) return;
    try {
      setLoading(true);
      const r = await api.interactivePosts({ status: 'approved', offset, limit: 12, userId: myUserId });
      const list = r?.posts || [];
      setPosts(prev => [...prev, ...list]);
      setOffset(prev => prev + list.length);
      setHasMore(!!r?.hasMore);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // initial
    setPosts([]);
    setOffset(0);
    setHasMore(true);
    loadTop();
    // load first page
    (async () => {
      try {
        setLoading(true);
        const r = await api.interactivePosts({ status: 'approved', offset: 0, limit: 12, userId: myUserId });
        const list = r?.posts || [];
        setPosts(list);
        setOffset(list.length);
        setHasMore(!!r?.hasMore);
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver((entries) => {
      if (entries.some(e => e.isIntersecting)) loadMore();
    }, { rootMargin: '600px 0px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [sentinelRef.current, offset, hasMore, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshOne = async (postId) => {
    try {
      const r = await api.interactivePost({ id: postId, userId: myUserId });
      const p = r?.post || null;
      if (!p) return;
      setPosts(prev => prev.map(x => x.id === p.id ? p : x));
      if (viewPost?.id === p.id) setViewPost(p);
    } catch {}
  };

  const likePost = async (post) => {
    if (!post?.id) return;
    // optimistic
    setPosts(prev => prev.map(x => {
      if (x.id !== post.id) return x;
      const liked = !x.likedByMe;
      const c = Number(x.likeCount || 0) + (liked ? 1 : -1);
      return { ...x, likedByMe: liked, likeCount: Math.max(0, c) };
    }));
    if (viewPost?.id === post.id) {
      setViewPost(v => v ? ({ ...v, likedByMe: !v.likedByMe, likeCount: Math.max(0, Number(v.likeCount || 0) + (!v.likedByMe ? 1 : -1)) }) : v);
    }

    try {
      await api.interactiveLikePost({ id: post.id, userId: myUserId, userName: myName });
      await refreshOne(post.id);
      await loadTop();
    } catch {
      // ignore
    }
  };

  const commentAction = async (payload) => {
    try {
      if (payload.kind === 'add_comment') {
        // optimistic UI (so user sees the comment immediately without any reload)
        const tmpId = `tmp_${Math.random().toString(16).slice(2)}`;
        const createdAt = new Date().toISOString();
        const parentId = payload.parentId || null;
        const optimistic = {
          id: tmpId,
          createdAt,
          userId: myUserId,
          userName: myName,
          parentId,
          text: String(payload.text || ''),
          likes: [],
          likeCount: 0,
          likedByMe: false
        };

        const addOptimisticToPost = (p) => {
          const comments = Array.isArray(p.comments) ? [...p.comments] : [];
          // compute replyToUserName for nicer tree UI
          if (parentId) {
            const parent = comments.find(x => String(x.id) === String(parentId));
            if (parent) optimistic.replyToUserName = parent.userName || '';
          }
          comments.push(optimistic);
          return { ...p, comments };
        };

        setPosts(prev => prev.map(p => p.id === payload.postId ? addOptimisticToPost(p) : p));
        if (viewPost?.id === payload.postId) setViewPost(v => v ? addOptimisticToPost(v) : v);

        await api.interactiveAddComment({ postId: payload.postId, userId: myUserId, userName: myName, text: payload.text, parentId });
        await refreshOne(payload.postId);
      }
      if (payload.kind === 'like_comment') {
        // optimistic comment-like
        const toggleLike = (p) => {
          const comments = Array.isArray(p.comments) ? p.comments.map(c => {
            if (String(c.id) !== String(payload.commentId)) return c;
            const liked = !c.likedByMe;
            const likeCount = Math.max(0, Number(c.likeCount || 0) + (liked ? 1 : -1));
            return { ...c, likedByMe: liked, likeCount };
          }) : [];
          return { ...p, comments };
        };

        setPosts(prev => prev.map(p => p.id === payload.postId ? toggleLike(p) : p));
        if (viewPost?.id === payload.postId) setViewPost(v => v ? toggleLike(v) : v);

        await api.interactiveLikeComment({ postId: payload.postId, commentId: payload.commentId, userId: myUserId, userName: myName });
        await refreshOne(payload.postId);
      }
    } catch {
      // ignore
    }
  };

  const onSubmitPost = async ({ image, caption, product }) => {
    try {
      await api.interactiveCreatePost({ userId: myUserId, userName: myName, image, caption, productId: product?.id || null, productTitle: product?.title || null, storeId: product?.storeId || product?.__storeId || null });
      // Optional Telegram popup, but we always show in-app toast too.
      window.Telegram?.WebApp?.showPopup?.({ title: 'Готово', message: 'Фото відправлено на модерацію ✅', buttons: [{ type: 'ok' }] });
      window.__zooToast?.('Фото відправлено на модерацію ✅');
    } catch (e) {
      window.__zooToast?.('Помилка: не вдалося відправити 😕');
      throw e;
    }
  };

  return (
    <div style={{ padding: 16, paddingBottom: 84 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontWeight: 900, fontSize: 18 }}>🐾 Інтерактив</div>
          <div style={{ fontSize: 12, opacity: .65, marginTop: 2 }}>Фото улюбленців · лайки · коментарі</div>
        </div>
        <button className="zoo-btn zoo-btn--primary" style={{ padding: '10px 12px', borderRadius: 16 }} onClick={() => setAddOpen(true)}>
          ➕ Додати фото
        </button>
      </div>

      {/* Rules */}
      <div className="zoo-card" style={{ marginTop: 12, padding: 12 }}>
        <button
          className="zoo-btn"
          onClick={() => setRulesOpen(v => !v)}
          style={{ width: '100%', padding: 12, borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <span style={{ fontWeight: 900 }}>Правила</span>
          <span style={{ opacity: .6, fontWeight: 900 }}>{rulesOpen ? '▴' : '▾'}</span>
        </button>
        {rulesOpen ? (
          <div style={{ marginTop: 10, fontSize: 13, lineHeight: '18px', opacity: .85 }}>
            <div>• Завантажуйте тільки фото з тваринами 🐶🐱</div>
            <div>• Без образ, реклами та посилань</div>
            <div>• Коментарі проходять анти-мат фільтр</div>
            <div style={{ marginTop: 8, opacity: .75 }}>Після модерації фото з’являється у стрічці.</div>
          </div>
        ) : null}
      </div>

      {/* Top 3 */}
      <div style={{ marginTop: 14 }}>
        <div style={{ fontWeight: 900, marginBottom: 10 }}>🏆 ТОП-3</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
          {[0, 1, 2].map((i) => {
            const p = top3[i];
            const place = i + 1;
            return (
              <button
                key={i}
                onClick={() => p ? setViewPost(p) : null}
                className="zoo-card"
                style={{ padding: 10, borderRadius: 18, textAlign: 'left', cursor: p ? 'pointer' : 'default', opacity: p ? 1 : .55 }}
              >
                <div style={{ fontWeight: 900, opacity: .85 }}>{place} місце</div>
                <div style={{ marginTop: 8, width: '100%', aspectRatio: '1 / 1', borderRadius: 14, overflow: 'hidden', border: '1px solid var(--line)', background: 'var(--bg)' }}>
                  {p?.image ? <img src={p.image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : null}
                </div>
                <div style={{ marginTop: 8, fontSize: 12, opacity: .75, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p?.userName || '—'}</span>
                  <span style={{ fontWeight: 900 }}>{p ? `❤️ ${p.likeCount || 0}` : ''}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Feed */}
      <div style={{ marginTop: 16 }}>
        <div style={{ fontWeight: 900, marginBottom: 10 }}>Стрічка</div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
          {posts.map(p => (
            <button
              key={p.id}
              onClick={() => setViewPost(p)}
              className="zoo-card"
              style={{ padding: 0, overflow: 'hidden', textAlign: 'left', cursor: 'pointer' }}
            >
              <div style={{ width: '100%', aspectRatio: '1 / 1', background: 'var(--bg)' }}>
                <img src={p.image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              </div>
              <div style={{ padding: 10, display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ fontWeight: 900, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.userName || 'Гість'}</div>
                  <div style={{ fontWeight: 900, fontSize: 13 }}>{p.likedByMe ? '❤️' : '🤍'} {p.likeCount || 0}</div>
                </div>
                {p.caption ? (
                  <div style={{ fontSize: 12, opacity: .75, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.caption}</div>
                ) : null}
              </div>
            </button>
          ))}
        </div>

        {loading ? (
          <div style={{ marginTop: 12, fontSize: 12, opacity: .65 }}>Завантаження…</div>
        ) : null}

        <div ref={sentinelRef} style={{ height: 1 }} />

        {!loading && !posts.length ? (
          <div className="zoo-empty" style={{ marginTop: 14 }}>
            <h4>Поки що немає фото</h4>
            <p>Додайте перше — після модерації воно з’явиться у стрічці.</p>
          </div>
        ) : null}
      </div>

      <AddPostModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSubmit={onSubmitPost}
      />

      <PostModal
        open={!!viewPost}
        post={viewPost}
        myUserId={myUserId}
        onClose={() => setViewPost(null)}
        onLikePost={likePost}
        onComment={commentAction}
      />
    </div>
  );
}
