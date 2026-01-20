import 'dotenv/config';
import { Telegraf, Markup } from 'telegraf';

const BOT_TOKEN = process.env.BOT_TOKEN;
const SHOP_URL = process.env.SHOP_URL;
const TG_BOT_USERNAME = process.env.TG_BOT_USERNAME || '';

if (!BOT_TOKEN) {
  console.error('Missing BOT_TOKEN in env');
  process.exit(1);
}
if (!SHOP_URL) {
  console.error('Missing SHOP_URL in env');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);

function refLink(telegramId) {
  if (!TG_BOT_USERNAME) return '';
  return `https://t.me/${TG_BOT_USERNAME}?start=ref_${telegramId}`;
}

function mainKeyboard() {
  // Blue button at the bottom (reply keyboard)
  return Markup.keyboard([
    [Markup.button.webApp('Завітати до крамниці', SHOP_URL)]
  ]).resize().persistent();
}

bot.start(async (ctx) => {
  const user = ctx.from;
  const telegramId = user?.id;
  const rl = telegramId ? refLink(telegramId) : '';
  const text = [
    'Лапа Маркет 🐾',
    'Відкрийте крамницю з кнопки внизу.',
    rl ? `\nВаше реф-посилання: ${rl}` : ''
  ].filter(Boolean).join('\n');

  return ctx.reply(text, mainKeyboard());
});

bot.command('menu', (ctx) => ctx.reply('Меню', mainKeyboard()));

// Helper command to send an ad post with an inline button under the message
// Usage: /ad <text>
bot.command('ad', async (ctx) => {
  const raw = ctx.message.text || '';
  const msg = raw.replace(/^\/ad\s*/i, '').trim();
  if (!msg) {
    return ctx.reply('Використання: /ad текст_поста');
  }
  return ctx.reply(msg, Markup.inlineKeyboard([
    Markup.button.url('Завітати до крамниці', SHOP_URL)
  ]));
});

// In Telegram ads/channels you can also send web_app button inside inline keyboard for private chats.
// For channels, use url button (shown under the post).

bot.launch().then(() => console.log('Bot started'));

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
