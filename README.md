# رُوح | Rou7-perfume

متجر إلكتروني فاخر مستوحى من الهوية البصرية لعلامة **رُوح | Rou7 Perfume**.

## الميزات الرئيسية
- **دعم ثنائي اللغة كامل (عربي / إنجليزي):** مع دعم كامل للاتجاهين RTL و LTR.
- **تكامل مباشر مع Supabase:** إدارة العطور وتتبع الطلبات وتحديث فوري (Realtime).
- **لوحة إدارة متطورة (`admin.html`):**
  - إضافة وتعديل وحذف المنتجات مع رفع الصور مباشرة إلى Supabase Storage (`products` bucket).
  - إدارة الطلبات، وتغيير حالات الطلبات فوريًا.
  - فتح محادثة WhatsApp مباشرة مع العميل بنقرة واحدة مع رسالة مجهزة ومخصصة لكل طلب.
  - فاتورة قابلة للطباعة وعرض تفاصيل الطلب بالكامل.
- **تأكيد الطلب عبر WhatsApp:** رسالة اختيارية برقم الطلب بعد تسجيل بيانات التوصيل في المتجر.
- **روابط التواصل الاجتماعي الرسمية:** فيسبوك، إنستغرام، وواتساب.
- **مظهر داكن وفاتح (Dark / Light mode):** متناسق مع ألوان الهوية: الكحلي الفاخر، العاجي، والوردي.

## روابط المنصات الرسمية
- **Instagram:** [roou7_perfume](https://www.instagram.com/roou7_perfume?mdxt=MWR6bnhobnNjNjZjNg==)
- **Facebook:** [Rou7 Perfume](https://www.facebook.com/share/1ZeZtRoWD5/)
- **WhatsApp:** [تواصل مباشر](https://wa.me/message/2YHV6BH76ZRGO1)

## تفعيل حسابات العملاء والرسائل والإشعارات

يدعم المتجر حسابات العملاء عبر **Google OAuth** المجاني واختياريًا عبر البريد الإلكتروني وكلمة المرور، مع لوحة طلبات، وصندوق رسائل فوري (Realtime)، وإشعارات Web Push مجانية للعملاء عند تغيير حالة الطلب أو إرسال رسائل الإدارة.

1. **ترحيلات قاعدة البيانات (Supabase):** نفّذ الترحيلات بالترتيب التالي على مشروع Supabase:
   - [تهيئة حقول الشحن](supabase/bosta-shipping.sql)
   - [تهيئة إتمام الطلب](supabase/bosta-checkout.sql)
   - [تهيئة إشعارات الطلبات](supabase/order-notifications.sql)
   - [تهيئة حسابات العملاء وصندوق الرسائل](supabase/customer-accounts-messaging.sql)
   - [تهيئة تنبيهات الإدارة الفورية](supabase/shopify-admin-alerts.sql)
2. **سر الإشعارات المشترك (Vault وVercel):** أنشئ قيمة عشوائية من 32 بايت بترميز hex (`64` محرفًا) واحفظها في **Supabase Vault** باسم `rooh_order_notification_secret` وفي بيئة **Production** على Vercel باسم `ORDER_NOTIFICATION_SECRET`.
3. **إعداد Google OAuth المجاني:**
   - في **Google Cloud Console** أنشئ **OAuth 2.0 Client ID** (نوع **Web application**) وأضف رابط الاستدعاء التالي في **Authorized redirect URIs**:
     `https://qnqawxaktgbxewhwiikr.supabase.co/auth/v1/callback`
   - فعّل مزوّد **Google** في **Supabase Auth → Providers** وأدخل **Client ID** و**Client Secret**.
   - في **Supabase Auth → URL Configuration** أضف `https://rou7-perfumes.vercel.app/account.html` و`https://rou7-perfumes.vercel.app/account.html?mode=recovery` إلى **Redirect URLs** المسموح بها.
4. **إعداد البريد الإلكتروني (اختياري عبر Gmail App Password SMTP):**
   - في **Supabase Auth → SMTP Settings** فعّل **Custom SMTP** باستخدام خادم Gmail المجاني (`smtp.gmail.com` منفذ `465` مع `SSL/TLS`) وكلمة مرور تطبيق Google (**App Password**). [إعداد البريد في Supabase](https://supabase.com/docs/guides/auth/auth-smtp)
   - إذا رغبت في تسجيل الدخول بالبريد وكلمة المرور بجانب Google، أضف `CUSTOMER_EMAIL_AUTH_ENABLED=true` في Vercel؛ وعند تركه غير مضبوط أو `false` يظل تسجيل الدخول عبر Google متاحًا وحده.
5. **متغيرات البيئة وإشعارات Web Push في Vercel (Production):**
   - أضف `CUSTOMER_ACCOUNTS_ENABLED=true` و`CUSTOMER_GOOGLE_AUTH_ENABLED=true` (و`CUSTOMER_EMAIL_AUTH_ENABLED=true` عند تفعيل البريد).
   - أضف مفتاحي VAPID في Vercel باسمي `ORDER_PUSH_PUBLIC_KEY` و`ORDER_PUSH_PRIVATE_KEY` (مع `ORDER_NOTIFICATION_SECRET`) لتفعيل إشعارات الطلبات للإدارة وإشعارات العملاء الفورية معًا. على أجهزة **iOS / iPadOS 16.4+** يجب تثبيت صفحة الحساب على الشاشة الرئيسية (`account.webmanifest`) لتفعيل إشعارات الويب.
   - اختبر المسار كاملًا (تسجيل Google، وضع طلب أو ربط طلب سابق، تحديث الحالة من لوحة الإدارة، رسالة فردية أو جماعية، وإشعار Push) قبل الإعلان عنه للعملاء.

## تفعيل الشحن مع بوسطة

1. نفّذ [تهيئة حقول الشحن](supabase/bosta-shipping.sql) على مشروع Supabase الخاص بالمتجر.
2. جهّز موقع استلام في حساب بوسطة، وأنشئ مفتاح API بصلاحية **Read/Write**. [دليل إنشاء المفتاح](https://docs.bosta.co/docs/how-to/get-your-api-key/)
3. احفظ المفتاح باسم `BOSTA_API_KEY` من نوع **Secret** في بيئة **Production** لمشروع Vercel، ثم أعد النشر. لا يحتاج المفتاح إلى الظهور في الكود أو في المتصفح. يمكن اختيار موقع استلام محدد بإضافة `BOSTA_PICKUP_LOCATION_ID`. [إعداد أسرار Vercel](https://vercel.com/docs/environment-variables/sensitive-environment-variables)
4. من **إدارة الطلبات** اضغط **اختبار اتصال بوسطة** للتحقق من المفتاح وموقع الاستلام. من فاتورة الطلب المؤكّد، اختر المحافظة والمنطقة وحجم الطرد وراجع الدفع والرسوم المتفق عليها، ثم اضغط **إرسال الشحنة إلى بوسطة**. يظهر رقم التتبع في نفس الفاتورة.

إذا ظهرت رسالة المراجعة، ابحث عن الشحنة بمرجع الطلب في حساب بوسطة قبل اتخاذ أي إجراء. إنشاء الشحنة في بوسطة يسبق عادةً تسليم الطرد لشركة الشحن، ولذلك يمكن تحديث حالة الطلب في لوحة رُوح بعد الاستلام الفعلي.

## تفعيل إشعارات الطلبات

نفّذ الترحيلات التالية بالترتيب على مشروع Supabase: [تهيئة حقول الشحن](supabase/bosta-shipping.sql) ثم [ترحيل إتمام الطلب](supabase/bosta-checkout.sql) ثم [ترحيل الإشعارات](supabase/order-notifications.sql) ثم [ترحيل حسابات العملاء وصندوق الرسائل](supabase/customer-accounts-messaging.sql) ثم [ترحيل تنبيهات الإدارة الفورية](supabase/shopify-admin-alerts.sql). أنشئ قيمة عشوائية من 32 بايت بترميز hex واحفظها باسم `rooh_order_notification_secret` في Supabase Vault وباسم `ORDER_NOTIFICATION_SECRET` في بيئة Production في Vercel. يرسل مشغّل قاعدة البيانات رقم الطلب وأحداث الإدارة الموقّعة فقط إلى الموقع بعد حفظها دون تعطيل تسجيل العملاء أو إتمام الطلبات.

### إشعار جهاز الإدارة (Web Push)

أنشئ مفتاحي VAPID باستخدام `npx web-push generate-vapid-keys` في طرفية خاصة. أضف المفتاح العام إلى `ORDER_PUSH_PUBLIC_KEY` والخاص إلى `ORDER_PUSH_PRIVATE_KEY` في Vercel ثم أعد النشر. افتح **الطلبات** واضغط **تفعيل إشعارات الطلبات** على كل جهاز، ثم اضغط **تجربة الإشعارات** للتحقق من وصول التنبيه فورًا. على iOS وiPadOS 16.4 فأحدث، أضف لوحة الإدارة إلى الشاشة الرئيسية وافتحها من الأيقونة قبل تفعيل إشعارات المتصفح. [دعم إشعارات iOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

### تنبيهات الإدارة عبر تيليجرام (Telegram Bot)

للحصول على إيصالات الطلبات الفورية وتنبيهات تسجيل العملاء وربط الطلبات ومراجعة شحنات بوسطة مجانًا على الهاتف أو سطح المكتب (بما في ذلك متصفحات iOS العادية دون تثبيت PWA):

1. أنشئ بوتًا خاصًا عبر `@BotFather` على تيليجرام (`/newbot`) واحفظ التوكن في متغير البيئة `TELEGRAM_BOT_TOKEN` من نوع **Sensitive / Secret** في بيئة **Production** على Vercel.
2. ابدأ محادثة مع البوت (أو أضفه إلى مجموعة الإدارة) واحصل على معرّف المحادثة الرقمي (`chat_id`)، ثم احفظه في متغير `TELEGRAM_CHAT_ID` في Vercel وأعد النشر.
3. افتح قسم **الطلبات** في `admin.html` واضغط **تجربة الإشعارات** لاختبار وصول التنبيهات عبر Web Push وتيليجرام معًا في ضغطة واحدة.

### تأكيد العميل عبر واتساب

اربط رقم المتجر بمنصة WhatsApp Business Platform. أنشئ قالب Utility بالنسختين `ar` و`en_US` ومتغيرين بالترتيب هما رقم الطلب وإجمالي الدفع عند الاستلام بالجنيه. مثال عربي للقالب «استلمنا طلبك رقم {{1}} من رُوح للعطور. إجمالي الدفع عند الاستلام {{2}} جنيه مصري. شكرًا لاختيارك رُوح.» [قوالب Meta](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/)

بعد اعتماد القالب، أضف `WHATSAPP_ACCESS_TOKEN` كسر لخادم Vercel و`WHATSAPP_PHONE_NUMBER_ID` و`WHATSAPP_ORDER_TEMPLATE` إلى بيئة Production، ثم أعد النشر. خيار الموافقة يظهر في Checkout عند تهيئة الإرسال لمسار شحن بوسطة التلقائي. حالة قبول الإرسال تظهر في تفاصيل الطلب داخل لوحة الإدارة. [WhatsApp Cloud API](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/)


## تفعيل Meta Ads وConversions API وكتالوج المنتجات

يدعم المتجر الربط الكامل مع **Meta Pixel** و**Conversions API (CAPI)** على المتجر (`index.html` و`product.html`)، بالإضافة إلى تغذية كتالوج منتجات تلقائية بصيغة RSS 2.0 XML مع تحويل الصور إلى `800×800 JPEG` تلقائيًا دون التأثير على سرعة تصفح المتجر، وتتبّع نقرات الواتساب (`Contact`).

1. **ترحيل قاعدة البيانات:** نفّذ الترحيل [مزامنة عناصر الطلبات لـ Meta](supabase/meta-commerce-sync.sql) على مشروع Supabase بعد ترحيلات الإشعارات السابقة لإدراج معرّف المنتج (`id`) مع كل عنصر طلب.
2. **متغيرات البيئة في Vercel (`Production`):**
   - `META_PIXEL_ID`: معرّف Meta Pixel المكون من 10 إلى 20 رقمًا (من **Meta Events Manager → Data Sources**).
   - `META_CAPI_TOKEN` *(نوع Secret/Sensitive)*: رمز وصول System User / Conversions API لإرسال الأحداث من الخادم (`CAPI`) ومنع فقدان إشارات iOS ومانعات الإعلانات.
   - `META_TEST_EVENT_CODE` *(اختياري ومؤقت)*: رمز الاختبار من تبويب **Test Events** في **Meta Events Manager** للتحقق من وصول أحداث المتصفح والخادم وتطابق `event_id` ثم يُحذف قبل الإطلاق الكامل.
3. **أحداث القمع والتحويل والتطابق التلقائي (`Event Deduplication`):**
   - يرسل المتصفح عبر `store-events.js` + `POST /api/commerce-events` الأحداث التالية مع معرّف UUID مشترك: `PageView`، `ViewContent`، `AddToCart`، `InitiateCheckout` (مع منع التكرار عند الانتقال للدفع)، `Search`، و`Contact` (`contact_channel = whatsapp`) مع إبقاء `_fbp` و`_fbc` من `?fbclid=`.
   - حدث `Purchase` يُرسل حصريًا من الخادم عبر `/api/order-notifications` بقيمة **إجمالي العطور فقط (`total` EGP دون رسوم الشحن)** ومعرّف التطابق `pur_<order_number>` مطابقًا لحدث المتصفح `fbq('track', 'Purchase', ..., { eventID: 'pur_' + orderNumber })`، مع تجزئة الهاتف والاسم والمدينة بـ `SHA-256`.
4. **ربط كتالوج المنتجات في Meta Commerce Manager:**
   - افتح **Meta Commerce Manager → Catalog → Data Sources → Data Feed** وأضف رابط التغذية التلقائي:
     `https://rou7-perfumes.vercel.app/catalog.xml`
   - يوفّر الرابط منتجات المتجر بعملة `EGP` وتحديثات المخزون والأسعار المخفّضة وعطر اليوم تلقائيًا، كما يحوّل الصور عبر `/catalog-image/<id>.jpg`. يمكن نسخ الرابط مباشرة من لوحة الإدارة داخل قسم **تحليلات الزيارات** (`#traffic-panel`).
5. **التحقق من ملكية النطاق (Domain Verification):**
   - من **Meta Business Settings → Brand Safety & Suitability → Domains** أضف النطاق `rou7-perfumes.vercel.app` واختر التحقق عبر سجل **DNS `TXT`** (`facebook-domain-verification=...`) لدى مزود النطاق، ثم اضغط **Verify Domain** وأسند البيكسل في **Connected Assets**.
6. **إنشاء الجماهير المخصصة وإعادة الاستهداف (Custom Audiences):**
   - في **Meta Audiences → Create Custom Audience → Website**:
     - **جمهور المتروكين (`AddToCart` بدون شراء):** **Include** زوار حدث `AddToCart` (آخر 14–30 يومًا) ثم **Exclude** زوار حدث `Purchase` (آخر 30–180 يومًا).
     - يمكن كذلك إنشاء جماهير إضافية لأحداث `ViewContent` و`InitiateCheckout` و`Contact` (`contact_channel = whatsapp`) لاستبعاد المشترين وتحسين إعلانات التحويل والواتساب.
