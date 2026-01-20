import { useEffect, useMemo, useRef, useState } from 'react';

// Fullscreen viewer with swipe + zoom (wheel + pinch) for mobile/desktop.
export default function ImageViewer({ open, images = [], startIndex = 0, index, onIndex, onClose }) {
  const list = useMemo(() => (Array.isArray(images) ? images.filter(Boolean) : []), [images]);
  const [idxInner, setIdxInner] = useState(Math.max(0, Math.min(startIndex || 0, (list.length || 1) - 1)));
  const idx = (index != null) ? Math.max(0, Math.min(Number(index) || 0, (list.length || 1) - 1)) : idxInner;

  const setIdx = (next) => {
    const val = typeof next === 'function' ? next(idx) : next;
    const clamped = Math.max(0, Math.min(Number(val) || 0, (list.length || 1) - 1));
    if (typeof onIndex === 'function') onIndex(clamped);
    else setIdxInner(clamped);
  };

  const [scale, setScale] = useState(1);
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);

  const pointers = useRef(new Map());
  const last = useRef({
    startX: 0,
    startY: 0,
    startTx: 0,
    startTy: 0,
    startScale: 1,
    startDist: 0,
    moved: false,
    lastTap: 0,
  });

  useEffect(() => {
    if (!open) return;
    // Reset index when opened
    const init = Math.max(0, Math.min((index != null ? index : startIndex) || 0, (list.length || 1) - 1));
    if (typeof onIndex === 'function') onIndex(init);
    else setIdxInner(init);
    setScale(1);
    setTx(0);
    setTy(0);
    pointers.current.clear();
  }, [open, startIndex, list.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
      if (e.key === 'ArrowLeft') prev();
      if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, idx, list.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const zoomTo = (s, keepPan = false) => {
    const ns = clamp(s, 1, 4);
    setScale(ns);
    if (!keepPan || ns === 1) {
      setTx(0);
      setTy(0);
    }
  };

  const prev = () => {
    if (list.length < 2) return;
    setIdx((i) => (i - 1 + list.length) % list.length);
    zoomTo(1);
  };
  const next = () => {
    if (list.length < 2) return;
    setIdx((i) => (i + 1) % list.length);
    zoomTo(1);
  };

  const onWheel = (e) => {
    if (!open) return;
    e.preventDefault();
    const delta = e.deltaY || 0;
    const step = delta > 0 ? -0.12 : 0.12;
    zoomTo(scale + step, true);
  };

  const onPointerDown = (e) => {
    if (!open) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    last.current.startX = e.clientX;
    last.current.startY = e.clientY;
    last.current.startTx = tx;
    last.current.startTy = ty;
    last.current.startScale = scale;
    last.current.moved = false;

    if (pointers.current.size === 2) {
      const pts = Array.from(pointers.current.values());
      const dx = pts[0].x - pts[1].x;
      const dy = pts[0].y - pts[1].y;
      last.current.startDist = Math.hypot(dx, dy);
    }
  };

  const onPointerMove = (e) => {
    if (!open) return;
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const dx = e.clientX - last.current.startX;
    const dy = e.clientY - last.current.startY;

    // 2-finger pinch zoom
    if (pointers.current.size === 2) {
      const pts = Array.from(pointers.current.values());
      const ddx = pts[0].x - pts[1].x;
      const ddy = pts[0].y - pts[1].y;
      const dist = Math.hypot(ddx, ddy) || 1;
      const ratio = dist / (last.current.startDist || dist);
      const ns = clamp(last.current.startScale * ratio, 1, 4);
      setScale(ns);
      if (ns === 1) {
        setTx(0);
        setTy(0);
      }
      last.current.moved = true;
      return;
    }

    // 1 finger: swipe (scale==1) or pan (scale>1)
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) last.current.moved = true;

    if (scale > 1) {
      setTx(last.current.startTx + dx);
      setTy(last.current.startTy + dy);
    }
  };

  const onPointerUp = (e) => {
    if (!open) return;
    pointers.current.delete(e.pointerId);

    // double-tap to zoom
    const now = Date.now();
    if (!last.current.moved && pointers.current.size === 0) {
      if (now - last.current.lastTap < 320) {
        zoomTo(scale > 1 ? 1 : 2);
        last.current.lastTap = 0;
        return;
      }
      last.current.lastTap = now;
    }

    // swipe to change image when not zoomed
    if (scale === 1 && last.current.moved && pointers.current.size === 0) {
      const dx = e.clientX - last.current.startX;
      if (Math.abs(dx) > 50) {
        if (dx > 0) prev();
        else next();
      }
    }
  };

  if (!open) return null;
  const src = list[idx];

  return (
    <div className="iv-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="iv-top">
        <button className="iv-close" onClick={() => onClose?.()}>✕</button>
      </div>

      <div
        className="iv-stage"
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <img
          className="iv-img"
          src={src}
          alt=""
          draggable={false}
          style={{ transform: `translate(${tx}px, ${ty}px) scale(${scale})` }}
        />
      </div>

      {list.length > 1 ? (
        <>
          <button className="iv-nav iv-prev" onClick={prev} aria-label="prev">‹</button>
          <button className="iv-nav iv-next" onClick={next} aria-label="next">›</button>

          <div className="iv-dots">
            {list.slice(0, 12).map((_, i) => (
              <button
                key={i}
                className={i === idx ? 'iv-dot active' : 'iv-dot'}
                onClick={() => { setIdx(i); zoomTo(1); }}
                aria-label={`img ${i + 1}`}
              />
            ))}
          </div>
        </>
      ) : null}

      <div className="iv-hint">Свайп — фото · Подвійний тап / колесо / пінч — зум</div>
    </div>
  );
}
