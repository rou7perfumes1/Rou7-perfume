export function notificationSecret(env) {
  const secret = env.ORDER_NOTIFICATION_SECRET || '';
  return /^[a-f0-9]{64}$/.test(secret) ? secret : '';
}

export function whatsappConfig(env) {
  const token = env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneId = env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
  const template = env.WHATSAPP_ORDER_TEMPLATE?.trim() || '';
  if (!notificationSecret(env) || !token || !/^\d{5,30}$/.test(phoneId) || !/^[a-z0-9_]{1,128}$/.test(template)) return null;
  return { token, phoneId, template };
}
