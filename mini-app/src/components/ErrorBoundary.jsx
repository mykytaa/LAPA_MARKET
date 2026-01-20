import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('UI crashed:', error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div style={{ minHeight: '100vh', padding: 16, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ maxWidth: 420, width: '100%', background: 'white', borderRadius: 20, border: '1px solid rgba(0,0,0,0.12)', padding: 16 }}>
          <div style={{ fontWeight: 900, fontSize: 16 }}>Щось пішло не так 🙁</div>
          <div style={{ marginTop: 8, opacity: 0.75, lineHeight: '18px', fontSize: 13 }}>
            Спробуй оновити сторінку. Якщо проблема повторюється, відкрий DevTools → Console і надішли помилку.
          </div>
          <button
            onClick={() => window.location.reload()}
            style={{ marginTop: 12, width: '100%', borderRadius: 999, padding: '12px 14px', border: 'none', background: 'black', color: 'white', fontWeight: 900 }}
          >
            Оновити
          </button>
        </div>
      </div>
    );
  }
}
