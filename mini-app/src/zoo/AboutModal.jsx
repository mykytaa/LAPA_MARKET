import React from "react";

export default function AboutModal({ open, aboutText, onClose }) {
  if (!open) return null;
  const text = String(aboutText || "").trim();

  return (
    <div className="pm-overlay" onClick={onClose}>
      <div className="pm-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="pm-header">
          <div className="pm-title">Про магазин</div>
          <button className="pm-close" onClick={onClose} aria-label="Закрити">×</button>
        </div>
        <div className="pm-body">
          <div style={{ whiteSpace: "pre-wrap", lineHeight: "20px", color: "rgba(15,23,42,.80)", fontSize: 13 }}>
            {text || "Опис магазину ще не заповнений."}
          </div>
        </div>
      </div>
    </div>
  );
}
