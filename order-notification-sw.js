const DEFAULT_NOTIFICATION_URL = '/admin#orders';
const SAFE_NOTIFICATION_URL = /^\/(?:account\.html|admin\.html|admin|index\.html)(?:\?[A-Za-z0-9_=&%-]*)?(?:#[A-Za-z0-9_=&%-]*)?$/;

function safeNotificationUrl(value) {
  return typeof value === 'string' && SAFE_NOTIFICATION_URL.test(value) ? value : DEFAULT_NOTIFICATION_URL;
}

self.addEventListener('push', event => {
  let data;
  try { data = event.data?.json(); } catch {}
  if (!data?.title || !data?.body) return;
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body,
    lang: data.lang === 'en' ? 'en' : 'ar',
    dir: data.lang === 'en' ? 'ltr' : 'rtl',
    icon: '/assets/branding/favicon.png',
    tag: data.tag,
    data: { url: safeNotificationUrl(data.url) },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(safeNotificationUrl(event.notification?.data?.url), self.location.origin);
  event.waitUntil((async () => {
    const tabs = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = tabs.find(tab => {
      try {
        const tabUrl = new URL(tab.url);
        return tabUrl.origin === target.origin && tabUrl.pathname === target.pathname;
      } catch {
        return false;
      }
    });
    if (existing) {
      if (typeof existing.navigate === 'function') {
        try {
          await existing.navigate(target.href);
        } catch {}
      }
      await existing.focus();
    } else {
      await clients.openWindow(target.href);
    }
  })());
});
