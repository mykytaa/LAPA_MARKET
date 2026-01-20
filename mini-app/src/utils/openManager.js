export function openManager(managerLink, message) {
  const link = managerLink || '@your_manager_username';
  const text = encodeURIComponent(message || '');
  const url = link.startsWith('@')
    ? `https://t.me/${link.slice(1)}?text=${text}`
    : `${link}?text=${text}`;

  if (window.Telegram?.WebApp) {
    window.Telegram.WebApp.openTelegramLink(url);
    window.Telegram.WebApp.HapticFeedback?.impactOccurred('light');
  } else {
    window.open(url, '_blank');
  }
}
