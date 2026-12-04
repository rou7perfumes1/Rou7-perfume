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
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL('/admin.html#orders', self.location.origin);
  event.waitUntil((async () => {
    const tabs = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const admin = tabs.find(tab => new URL(tab.url).pathname === target.pathname);
    if (admin) {
      await admin.navigate(target.href);
      await admin.focus();
    } else {
      await clients.openWindow(target.href);
    }
  })());
});
