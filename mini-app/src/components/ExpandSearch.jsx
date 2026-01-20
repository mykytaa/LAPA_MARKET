
import React, { useEffect, useRef, useState } from 'react';
import '../styles/expand-search.css';

export default function ExpandSearch({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open && inputRef.current) inputRef.current.focus();
  }, [open]);

  return (
    <div className={`expand-search ${open ? 'open' : ''}`}>
      <button
        className="search-btn"
        onClick={() => setOpen(v => !v)}
        aria-label="Search"
      >
        🔍
      </button>
      <input
        ref={inputRef}
        type="text"
        placeholder="Пошук..."
        value={value}
        onChange={e => onChange(e.target.value)}
        onBlur={() => setOpen(false)}
      />
    </div>
  );
}
