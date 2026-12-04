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

## تفعيل حسابات العملاء

اضبط مزوّد SMTP في Supabase Auth لإرسال رسائل تأكيد البريد واستعادة كلمة المرور. فعّل تسجيل العملاء وتأكيد البريد، وأضف `https://rou7-perfumes.vercel.app/account.html` و`https://rou7-perfumes.vercel.app/account.html?mode=recovery` إلى قائمة روابط العودة المسموح بها. استخدم رسالة التأكيد ورابط الاستعادة الافتراضيين من Supabase. اختبر المسارين ببريد عميل تجريبي قبل تفعيل `CUSTOMER_ACCOUNTS_ENABLED=true` في بيئة Production على Vercel. استخدم القيمة نفسها في بيئة معاينة خاصة لاختبار النموذج قبل فتحه للعملاء. [إعداد البريد في Supabase](https://supabase.com/docs/guides/auth/auth-smtp)

## تفعيل الشحن مع بوسطة

1. نفّذ [تهيئة حقول الشحن](supabase/bosta-shipping.sql) على مشروع Supabase الخاص بالمتجر.
2. جهّز موقع استلام في حساب بوسطة، وأنشئ مفتاح API بصلاحية **Read/Write**. [دليل إنشاء المفتاح](https://docs.bosta.co/docs/how-to/get-your-api-key/)
3. احفظ المفتاح باسم `BOSTA_API_KEY` من نوع **Secret** في بيئة **Production** لمشروع Vercel، ثم أعد النشر. لا يحتاج المفتاح إلى الظهور في الكود أو في المتصفح. يمكن اختيار موقع استلام محدد بإضافة `BOSTA_PICKUP_LOCATION_ID`. [إعداد أسرار Vercel](https://vercel.com/docs/environment-variables/sensitive-environment-variables)
4. من **إدارة الطلبات** اضغط **اختبار اتصال بوسطة** للتحقق من المفتاح وموقع الاستلام. من فاتورة الطلب المؤكّد، اختر المحافظة والمنطقة وحجم الطرد وراجع الدفع والرسوم المتفق عليها، ثم اضغط **إرسال الشحنة إلى بوسطة**. يظهر رقم التتبع في نفس الفاتورة.

إذا ظهرت رسالة المراجعة، ابحث عن الشحنة بمرجع الطلب في حساب بوسطة قبل اتخاذ أي إجراء. إنشاء الشحنة في بوسطة يسبق عادةً تسليم الطرد لشركة الشحن، ولذلك يمكن تحديث حالة الطلب في لوحة رُوح بعد الاستلام الفعلي.

## تفعيل إشعارات الطلبات

نفّذ [ترحيل إتمام الطلب](supabase/bosta-checkout.sql) ثم [ترحيل الإشعارات](supabase/order-notifications.sql) على Supabase. أنشئ قيمة عشوائية من 32 بايت بترميز hex واحفظها باسم `rooh_order_notification_secret` في Supabase Vault وباسم `ORDER_NOTIFICATION_SECRET` في بيئة Production في Vercel. يرسل مشغّل قاعدة البيانات رقم الطلب وتوقيعه فقط إلى الموقع بعد حفظ الطلب.

### إشعار جهاز الإدارة

أنشئ مفتاحي VAPID باستخدام `npx web-push generate-vapid-keys` في طرفية خاصة. أضف المفتاح العام إلى `ORDER_PUSH_PUBLIC_KEY` والخاص إلى `ORDER_PUSH_PRIVATE_KEY` في Vercel ثم أعد النشر. افتح **الطلبات** واضغط **تفعيل إشعارات الطلبات** على كل جهاز. يظهر إشعار اختبار عند اكتمال الاشتراك. على iOS وiPadOS 16.4 فأحدث، أضف لوحة الإدارة إلى الشاشة الرئيسية وافتحها من الأيقونة قبل تفعيل الإشعارات. [دعم إشعارات iOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

### تأكيد العميل عبر واتساب

اربط رقم المتجر بمنصة WhatsApp Business Platform. أنشئ قالب Utility بالنسختين `ar` و`en_US` ومتغيرين بالترتيب هما رقم الطلب وإجمالي الدفع عند الاستلام بالجنيه. مثال عربي للقالب «استلمنا طلبك رقم {{1}} من رُوح للعطور. إجمالي الدفع عند الاستلام {{2}} جنيه مصري. شكرًا لاختيارك رُوح.» [قوالب Meta](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/)

بعد اعتماد القالب، أضف `WHATSAPP_ACCESS_TOKEN` كسر لخادم Vercel و`WHATSAPP_PHONE_NUMBER_ID` و`WHATSAPP_ORDER_TEMPLATE` إلى بيئة Production، ثم أعد النشر. خيار الموافقة يظهر في Checkout عند تهيئة الإرسال لمسار شحن بوسطة التلقائي. حالة قبول الإرسال تظهر في تفاصيل الطلب داخل لوحة الإدارة. [WhatsApp Cloud API](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/)
