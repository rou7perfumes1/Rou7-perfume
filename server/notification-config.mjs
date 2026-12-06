export const BEARER_TOKEN = /^Bearer [A-Za-z0-9._-]{20,4096}$/;

export function isAdminUser(user) {
  const role = user?.app_metadata?.role;
  const roles = user?.app_metadata?.roles;
  return String(role || '').toLowerCase() === 'admin'
    || (Array.isArray(roles) && roles.some(entry => String(entry || '').toLowerCase() === 'admin'));
}

export function encodedBytes(value, size) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value) && Buffer.from(value, 'base64url').length === size;
}

export function notificationSecret(env) {
  const secret = env?.ORDER_NOTIFICATION_SECRET || '';
  return /^[a-f0-9]{64}$/.test(secret) ? secret : '';
}

export function pushVapidKeys(env) {
  const publicKey = typeof env?.ORDER_PUSH_PUBLIC_KEY === 'string' ? env.ORDER_PUSH_PUBLIC_KEY.trim() : '';
  const privateKey = typeof env?.ORDER_PUSH_PRIVATE_KEY === 'string' ? env.ORDER_PUSH_PRIVATE_KEY.trim() : '';
  if (!notificationSecret(env) || !encodedBytes(publicKey, 65) || !encodedBytes(privateKey, 32)) return null;
  return { publicKey, privateKey };
}

export function whatsappConfig(env) {
  const token = env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneId = env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
  const template = env.WHATSAPP_ORDER_TEMPLATE?.trim() || '';
  if (!notificationSecret(env) || !token || !/^\d{5,30}$/.test(phoneId) || !/^[a-z0-9_]{1,128}$/.test(template)) return null;
  return { token, phoneId, template };
}

export function telegramConfig(env) {
  const token = typeof env?.TELEGRAM_BOT_TOKEN === 'string' ? env.TELEGRAM_BOT_TOKEN.trim() : '';
  const chatId = typeof env?.TELEGRAM_CHAT_ID === 'string' ? env.TELEGRAM_CHAT_ID.trim() : '';
  if (!notificationSecret(env) || !/^\d{6,16}:[A-Za-z0-9_-]{20,64}$/.test(token) || !/^-?\d{5,20}$/.test(chatId)) {
    return null;
  }
  return { token, chatId };
}
