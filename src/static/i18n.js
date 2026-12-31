/* ==========================================================================
   ProxyGate i18n — Persian (default, RTL) / English (LTR).
   UI templates are authored in Persian. When English is active this helper
   translates text nodes and a few attributes in place using an exact
   dictionary plus placeholder patterns, and keeps translating newly rendered
   DOM nodes through a MutationObserver. Self-contained (CSP: script-src 'self').
   Exposed as window.ProxyGateI18n (and module.exports under Node for tests).
   ========================================================================== */
(function (global) {
  'use strict';

  const TITLE_FA = 'ProxyGate — پنل مدیریت پروکسی';
  const TITLE_EN = 'ProxyGate — Proxy Management Panel';
  const STORAGE_KEY = 'proxygate.lang';
  const FA_RE = /[\u0600-\u06FF]/;
  const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
  const SKIP_TAGS = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, PRE: 1, NOSCRIPT: 1 };
  const MAX_DEPTH = 4;

  // Exact Persian -> English dictionary (keys are cleaned single-space text).
  const EN = {
    "به‌روزرسانی": "Refresh",
    "غیرفعال": "Disabled",
    "وضعیت": "Status",
    "انصراف": "Cancel",
    "خطا": "Error",
    "بازیابی بکاپ": "Restore backup",
    "ربات تلگرام": "Telegram bot",
    "فعال": "Active",
    "مدیر": "Admin",
    "و": "and",
    "اینباندها": "Inbounds",
    "تغییر رمز عبور": "Change password",
    "حذف اینباند": "Delete inbound",
    "حذف مدیر": "Delete admin",
    "ذخیرهٔ تغییرات": "Save changes",
    "رمز عبور": "Password",
    "ساخت اینباند": "Create inbound",
    "کاربران پروکسی": "Proxy users",
    "مستقیم": "Direct",
    "نام کاربری": "Username",
    "(اختیاری)": "(optional)",
    "آخرین بکاپ": "Last backup",
    "آخرین بکاپ خودکار": "Last automatic backup",
    "آخرین خطا:": "Last error:",
    "آدرس عمومی:": "Public address:",
    "استفاده کنید.": "use it.",
    "برای حفظ رمز فعلی خالی بگذارید": "Leave empty to keep the current password",
    "بستن": "Close",
    "بکاپ خودکار": "Automatic backup",
    "بکاپ‌ها": "Backups",
    "پنهان‌کردن رمز عبور": "Hide password",
    "تلاش دوباره": "Try again",
    "حالت انتقال": "Transport mode",
    "حذف": "Delete",
    "حذف کاربر پروکسی": "Delete proxy user",
    "خطای ناشناخته": "Unknown error",
    "خطای ناشناخته رخ داد.": "An unknown error occurred.",
    "داشبورد": "Dashboard",
    "در حال دریافت لاگ‌ها…": "Fetching logs…",
    "در کلیپ‌بورد کپی شد.": "Copied to clipboard.",
    "دسترسی و دامنه": "Access & domain",
    "رمز عبور را وارد کنید.": "Enter the password.",
    "ساخت مدیر": "Create admin",
    "صفرکردن مصرف کاربر پروکسی": "Reset proxy user usage",
    "عملیات": "Actions",
    "غیرفعال کن": "Disable",
    "غیرفعال‌کردن": "Disable",
    "فعال‌کردن": "Enable",
    "کاربر پیدا نشد؛ فهرست به‌روزرسانی می‌شود.": "User not found; the list will be refreshed.",
    "مدیر اصلی": "Owner",
    "مدیران": "Admins",
    "مگابایت": "MB",
    "نسخه": "Version",
    "ویرایش": "Edit",
    "همهٔ رویدادها": "All events",
    "— با ذخیره، ربات شروع به دریافت پیام‌ها می‌کند. برای توقف، تیک را بردارید و ذخیره کنید.": "— once saved, the bot starts receiving messages. To stop it, uncheck this box and save.",
    "— برای تغییر فایل کلیک کنید": "— click to change the file",
    "— پس از ذخیره بلافاصله اجرا می‌شود.": "— it starts immediately after saving.",
    "— کاربران غیرفعال نمی‌توانند از پروکسی استفاده کنند.": "— disabled users cannot use the proxy.",
    "— گواهی Let's Encrypt به‌صورت خودکار صادر و تمدید می‌شود و ترافیک HTTPS روی پورت ۴۴۳ به پورت داخلی پنل (": "— a Let's Encrypt certificate is issued and renewed automatically, and HTTPS traffic on port 443 is forwarded to the panel's internal port (",
    "— مدیر نمی‌تواند وارد شود و نشست‌های فعالش خارج می‌شوند.": "— the admin cannot sign in and their active sessions are terminated.",
    ". لینک دعوت خصوصی پشتیبانی نمی‌شود.": ". Private invite links are not supported.",
    "· انقضا:": "· Expires:",
    "· با احراز هویت": "· with authentication",
    "· با نام کاربری": "· with username",
    "· پروتکل SOCKS5 · اتصال نیاز به نام کاربری و رمز دارد.": "· SOCKS5 protocol · connection requires a username and password.",
    "· توسط": "· by",
    "· حالت انتقال:": "· Transport mode:",
    "· دامنهٔ FakeTLS:": "· FakeTLS domain:",
    "(با": "(with",
    "(بدون محدودیت حجم)": "(no data limit)",
    "(برای IPv4) یا": "(for IPv4) or",
    "(برای IPv6) برای دامنه بسازید که به IP عمومی همین سرور اشاره کند؛ مثلاً": "(for IPv6) record for the domain pointing to this server's public IP; e.g.",
    ") باز کنید. Caddy برای صدور و تمدید خودکار گواهی به این پورت‌ها نیاز دارد.": ") in the server firewall. Caddy needs these ports to issue and renew certificates automatically.",
    ") نگهداری می‌شوند و از این صفحه قابل تغییر نیستند. تمام مسیرهای خارج از مسیر محرمانه پاسخ سادهٔ": ") and cannot be changed from this page. All paths outside the secret path return a plain",
    ") هدایت می‌شود.": ").",
    "). این مقدار فقط برای مدیران نمایش داده می‌شود.": "). This value is only shown to admins.",
    "/adduser <نام‌کاربری> <رمز> [نقش]": "/adduser <username> <password> [role]",
    "/deluser <نام‌کاربری>": "/deluser <username>",
    "۰ بایت": "0 B",
    "۱ تا ۶۴ کاراکتر؛ حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط. باید در این اینباند یکتا باشد.": "1 to 64 characters: English letters, digits, dot, hyphen and underscore. Must be unique within this inbound.",
    "آپلینک:": "Upload:",
    "آخرین بررسی پیام‌ها": "Last message poll",
    "آخرین تغییر": "Last modified",
    "آخرین خطا": "Last error",
    "آخرین خطای ربات:": "Last bot error:",
    "آخرین رویدادها": "Recent events",
    "آخرین وضعیت پردازش پیام‌ها": "Latest message processing status",
    "آدرس اوتباند": "Outbound address",
    "آدرس اوتباند (تانل) را وارد کنید.": "Enter the outbound (tunnel) address.",
    "آدرس شنود (Listen Host)": "Listen address (Listen Host)",
    "آدرس عمومی": "Public address",
    "آدرس عمومی اینباند (اختیاری)": "Public address of this inbound (optional)",
    "آدرس عمومی سرور برای ساخت لینک ورود پنل و لینک‌های اتصال اینباندها استفاده می‌شود. SSL خودکار Let's Encrypt فقط برای دامنه و از طریق Caddy انجام می‌شود؛ برای IP گواهی خودکار صادر نمی‌شود.": "The server's public address is used to build the panel login link and inbound connection links. Automatic Let's Encrypt SSL is only available for a domain and is handled via Caddy; certificates are not issued automatically for an IP.",
    "آدرس عمومی هنوز تنظیم نشده است.": "The public address has not been set yet.",
    "آدرس عمومی هنوز تنظیم نشده؛ برای ساخت لینک اتصال به بخش «دسترسی و دامنه» بروید.": "The public address is not set yet; go to \"Access & domain\" to build connection links.",
    "آدرس و مشخصات اوتباند را می‌توانید بعداً هم از «ویرایش» تغییر دهید. برای حذف رمز فعلی، کادر را خالی کنید.": "You can change the outbound address and settings later via \"Edit\". To remove the current password, leave the field empty.",
    "آمار ترافیک برای موتور MTProto در دسترس نیست": "Traffic statistics are not available for the MTProto engine",
    "آی‌پی": "IP",
    "آی‌پی عمومی سرور": "Server public IP",
    "ابتدا توکن و حداقل یک Chat ID را ذخیره کنید": "Save the token and at least one Chat ID first",
    "ابتدا فایل بکاپ (.pgbackup) را انتخاب کنید.": "Select a backup file (.pgbackup) first.",
    "ابزار SSL خودکار": "Automatic SSL tool",
    "ابزار SSL خودکار (": "Automatic SSL tool (",
    "اتصال فعلی HTTPS نیست و رمز عبور به‌صورت رمزنگاری‌نشده ارسال می‌شود. برای ورود امن، دامنه را در بخش «دسترسی و دامنه» تنظیم و SSL خودکار را فعال کنید.": "The current connection is not HTTPS and the password is sent unencrypted. For a secure login, set a domain in \"Access & domain\" and enable automatic SSL.",
    "اتصالات فعال": "Active connections",
    "اتصالات فعال:": "Active connections:",
    "اجرا": "Start",
    "احراز هویت": "Authentication",
    "ارتباط با سرور برقرار نشد. اتصال شبکه یا وضعیت سرویس را بررسی کنید.": "Could not reach the server. Check the network connection or service status.",
    "ارسال به ربات تلگرام": "Send to Telegram bot",
    "ارسال پیام آزمایشی با تنظیمات ذخیره‌شده": "Send a test message using the saved settings",
    "ارسال پیام آزمایشی ناموفق بود:": "Sending the test message failed:",
    "ارسال پیام آزمایشی ناموفق بود.": "Sending the test message failed.",
    "از": "of",
    "از جایگزینی کامل وضعیت فعلی مطمئن هستم": "I am sure about replacing the current state completely",
    "از دکمهٔ «اینباند جدید» در بخش اینباندها استفاده کنید.": "use the \"New inbound\" button in the Inbounds section.",
    "از لینک‌های تلگرام فقط قالب t.me/socks پشتیبانی می‌شود.": "Of Telegram links, only the t.me/socks format is supported.",
    "اعتبارنامه و لینک اتصال هر کاربر مستقل است. هر کاربر می‌تواند محدودیت حجم، تاریخ انقضا و تعداد کاربر همزمان داشته باشد.": "Each user has independent credentials and a connection link. Every user can have a data limit, an expiry date and a concurrent-user limit.",
    "افزودن کاربر": "Add user",
    "اگر خالی باشد، از دامنه یا IP عمومی بخش «دسترسی و دامنه» استفاده می‌شود. می‌توانید دامنه یا IP دیگری مخصوص همین اینباند وارد کنید.": "If empty, the domain or public IP from \"Access & domain\" is used. You can enter a different domain or IP for this inbound only.",
    "اگر خالی باشد، رمز امن ۱۸ کاراکتری تولید می‌شود.": "If left empty, a secure 18-character password is generated.",
    "اگر دامنه پشت Cloudflare یا CDN است، برای صدور گواهی باید رکورد DNS فقط‌مستقیم (ابر نارنجی خاموش) باشد یا حالت SSL روی Full (strict) تنظیم شود. فعال‌سازی SSL بدون تنظیم صحیح DNS ناموفق خواهد بود و تنظیمات قبلی حفظ می‌شود.": "If the domain is behind Cloudflare or a CDN, the DNS record must be DNS-only (orange cloud off) for certificate issuance, or SSL mode must be set to Full (strict). Enabling SSL without correct DNS will fail and the previous settings are kept.",
    "اما ارسال به تلگرام ناموفق بود:": "but sending to Telegram failed:",
    "انتخاب فایل بکاپ (.pgbackup)": "Choose a backup file (.pgbackup)",
    "انقضا:": "Expires:",
    "اوتباند (تانل)": "Outbound (tunnel)",
    "اولویت شبکهٔ خروجی": "Outbound network preference",
    "این اینباند فقط نقش کانتینر را دارد و نام کاربری، رمز عبور یا سکرت روی خود آن ذخیره نمی‌شود. هر کاربر اعتبارنامه و لینک اتصال مستقل خود را دارد و موتور پروکسی فقط وقتی اجرا می‌شود که حداقل یک کاربر فعال وجود داشته باشد. برای SOCKS5 همیشه احراز هویت نام کاربری/رمز اجباری است و برای MTProto برای هر کاربر یک سکرت ۳۲ کاراکتری جداگانه ساخته می‌شود.": "This inbound only acts as a container and does not store a username, password or secret itself. Each user has independent credentials and a connection link, and the proxy engine only runs when at least one active user exists. SOCKS5 always requires username/password authentication, and for MTProto a separate 32-character secret is generated for each user.",
    "این صفحه فقط از مسیر محرمانهٔ پنل در دسترس است. تمامی نشست‌ها با کوکی امن و محافظت CSRF اداره می‌شوند.": "This page is only available via the panel's secret path. All sessions are managed with a secure cookie and CSRF protection.",
    "این کاربر غیرفعال است؛ لینک‌های زیر تا زمان فعال‌سازی او کار نمی‌کنند.": "This user is disabled; the links below will not work until the user is enabled.",
    "این لینک‌ها نام کاربری و رمز عبور همین کاربر را در خود دارند؛ آن‌ها را فقط با خود او به اشتراک بگذارید.": "These links contain this user's username and password; share them only with the user.",
    "این مقادیر در زمان راه‌اندازی تعیین می‌شوند": "These values are set during setup",
    "این نوع لینک پشتیبانی نمی‌شود؛ از socks5://، socks://، socks5h://، http://، https://، tg://socks یا https://t.me/socks استفاده کنید.": "This link type is not supported; use socks5://, socks://, socks5h://, http://, https://, tg://socks or https://t.me/socks.",
    "اینباند": "Inbound",
    "اینباند با موفقیت اجرا شد.": "Inbound started successfully.",
    "اینباند با موفقیت راه‌اندازی مجدد شد.": "Inbound restarted successfully.",
    "اینباند پیدا نشد؛ فهرست به‌روزرسانی می‌شود.": "Inbound not found; the list will be refreshed.",
    "اینباند جدید": "New inbound",
    "اینباند جدید ساخته شد.": "New inbound created.",
    "اینباند حذف شد.": "Inbound deleted.",
    "اینباند ساخته شد. برای اجرای موتور، اولین کاربر پروکسی را اضافه کنید.": "Inbound created. Add the first proxy user to start the engine.",
    "اینباند فعال باشد": "Inbound enabled",
    "اینباند متوقف شد.": "Inbound stopped.",
    "اینباندهای پروکسی": "Proxy inbounds",
    "با موفقیت از حساب خارج شدید.": "You have been signed out successfully.",
    "بارگذاری اطلاعات ناموفق بود": "Failed to load data",
    "بازیابی بکاپ از تلگرام": "Backup restored from Telegram",
    "بازیابی بکاپ با ریپلای روی فایل .pgbackup": "Restore a backup by replying to a .pgbackup file",
    "بازیابی، تمام تنظیمات، مدیران، اینباندها و کاربران پروکسی فعلی را با محتوای بکاپ جایگزین می‌کند، همهٔ نشست‌ها را خارج می‌کند و اینباندها را دوباره راه‌اندازی می‌کند. پیش از جایگزینی، یک بکاپ ایمنی خودکار از وضعیت فعلی روی سرور ساخته می‌شود. تنظیمات دسترسی همین سرور (مسیر پنل، پورت، دامنه، IP و SSL) حفظ می‌شود.": "Restoring replaces all current settings, admins, inbounds and proxy users with the backup content, signs out all sessions and restarts the inbounds. A safety backup of the current state is created on the server before replacing. The access settings of this server (panel path, port, domain, IP and SSL) are preserved.",
    "بایت": "B",
    "بدون کاربر فعال": "No active users",
    "بدون Ad Tag": "No Ad Tag",
    "بدهید؛ حتی اگر هنوز در فهرست مدیران نباشید، ربات شناسهٔ شما را در پاسخ نمایش می‌دهد. یا از": "to the bot; even if you are not in the admins list yet, the bot replies with your ID. Or use",
    "برای انتخاب فایل کلیک کنید (حداکثر ۲۵ مگابایت)": "Click to choose a file (max 25 MB)",
    "برای بازیابی با ربات، روی فایل ارسالی": "To restore via the bot, reply to the sent file",
    "برای بازیابی، تأییدیهٔ جایگزینی کامل وضعیت فعلی را تیک بزنید.": "To restore, tick the confirmation that the current state will be fully replaced.",
    "برای تانل MTProto فقط اوتباند SOCKS5 پشتیبانی می‌شود؛ لینک HTTP قابل استفاده نیست.": "For MTProto tunneling only a SOCKS5 outbound is supported; an HTTP link cannot be used.",
    "برای تغییر دامنه، IP یا SSL با مدیر پنل هماهنگ کنید.": "Contact the panel admin to change the domain, IP or SSL.",
    "برای تغییر ندادن رمز، کادر را خالی بگذارید.": "Leave the field empty to keep the password unchanged.",
    "برای شروع، «افزودن کاربر» را بزنید.": "To get started, click \"Add user\".",
    "برای شروع، یک پروکسی SOCKS5 یا MTProto با پورت اختصاصی بسازید.": "To get started, create a SOCKS5 or MTProto proxy on a dedicated port.",
    "برای شنود روی همهٔ رابط‌ها. برای شنود فقط روی localhost از": "to listen on all interfaces. To listen on localhost only, use",
    "برای فعال‌سازی ربات، توکن آن را وارد کنید.": "To enable the bot, enter its token.",
    "برای فعال‌سازی SSL خودکار ابتدا دامنه را وارد کنید. گواهی خودکار برای IP صادر نمی‌شود.": "To enable automatic SSL, enter a domain first. Certificates are not issued automatically for an IP.",
    "برای گرفتن Chat ID خود، به ربات پیام": "To get your Chat ID, send the bot",
    "برای لینک ورود با IP (وقتی HTTPS خودکار غیرفعال است) و لینک‌های اتصال اینباندها (وقتی دامنه تنظیم نشده) استفاده می‌شود. IPv4 یا IPv6 معتبر وارد کنید.": "Used for the IP login link (when automatic HTTPS is disabled) and inbound connection links (when no domain is set). Enter a valid IPv4 or IPv6.",
    "برای مدیر تلگرام ارسال شد.": "was sent to Telegram admins.",
    "برای نمایش کانال در تلگرام، باید Ad Tag را از ربات": "To show the channel in Telegram, you must get an Ad Tag from the bot",
    "برای نمایش واقعی کانال در تلگرام باید Ad Tag را از ربات": "To actually display the channel in Telegram, you must get the Ad Tag from the bot",
    "برای هر کاربر MTProto به‌صورت خودکار یک شناسهٔ Telemt و یک سکرت ۳۲ کاراکتری یکتا ساخته می‌شود. پس از ساخت، لینک اتصال همین کاربر نمایش داده می‌شود.": "For each MTProto user, a unique Telemt ID and a 32-character secret are generated automatically. After creation, the user's connection link is shown.",
    "برای همهٔ مدیران ارسال می‌کند؛ اگر تغییری داده‌اید اول ذخیره کنید.": "sends to all admins; if you made changes, save first.",
    "بکاپ خودکار فعال باشد": "Automatic backup enabled",
    "بکاپ رمزگذاری‌شده با موفقیت ساخته شد.": "Encrypted backup created successfully.",
    "بکاپ رمزگذاری‌شدهٔ خودکار و دستی": "Automatic and manual encrypted backups",
    "بکاپ رمزگذاری‌شده، زمان‌بندی خودکار و بازیابی کامل": "Encrypted backups, automatic schedule and full restore",
    "بکاپ شامل تنظیمات پنل، مدیران، اینباندها، کاربران پروکسی، کلیدها و اعتبارنامه‌ها است و با الگوریتم AES-256-GCM رمزگذاری می‌شود. فایل خروجی با پسوند": "The backup includes panel settings, admins, inbounds, proxy users, keys and credentials and is encrypted with AES-256-GCM. The output file has the extension",
    "بکاپ و بازیابی": "Backups & restore",
    "بله، بازیابی کن": "Yes, restore",
    "به‌روزرسانی لاگ‌ها": "Refresh logs",
    "به‌روزرسانی وضعیت": "Refresh status",
    "بین ۱ تا ۱۰۰ نسخه": "Between 1 and 100 backups",
    "بین ۱ تا ۱۶۸ ساعت": "Between 1 and 168 hours",
    "پاسخی از سرور دریافت نشد.": "No response was received from the server.",
    "پروتکل": "Protocol",
    "پروتکل اینباند پس از ساخت قابل تغییر نیست؛ برای پروتکل دیگر یک اینباند جدید بسازید.": "The inbound protocol cannot be changed after creation; create a new inbound for another protocol.",
    "پروتکل پروکسی": "Proxy protocol",
    "پس از ساخت اینباند، از کارت آن کاربر پروکسی اضافه کنید.": "After creating the inbound, add proxy users from its card.",
    "پس از صفرکردن، اگر محدودیت حجم یا تاریخ انقضا مانع نباشد، دسترسی کاربر دوباره برقرار می‌شود.": "After resetting, the user regains access if the data limit or expiry date does not block them.",
    "پنل از طریق ابزار": "The panel uses the",
    "پنل مدیریت پروکسی": "Proxy management panel",
    "پنهان کردن": "Hide",
    "پورت اوتباند": "Outbound port",
    "پورت اوتباند باید عددی بین ۱ تا ۶۵۵۳۵ باشد.": "Outbound port must be a number between 1 and 65535.",
    "پورت باید با پورت پنل و سایر اینباندها متفاوت باشد. برای پورت‌های زیر ۱۰۲۴ دسترسی ویژه لازم است.": "The port must differ from the panel port and other inbounds. Ports below 1024 require elevated privileges.",
    "پورت پنل": "Panel port",
    "پورت پنل باید عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰ و ۴۴۳) باشد.": "Panel port must be a number between 1 and 65535 (excluding 80 and 443).",
    "پورت پنل باید عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰) باشد.": "Panel port must be a number between 1 and 65535 (excluding 80).",
    "پورت پنل نمی‌تواند با پورت داخلی شنود پنل یکسان باشد.": "The panel port cannot be the same as the internal panel listen port.",
    "عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰). با فعال‌بودن HTTPS خودکار، پنل روی همین پورت از طریق دامنه با HTTPS سرو می‌شود و نباید با پورت اینباندها یکی باشد.": "A number between 1 and 65535 (excluding 80). While automatic HTTPS is active, the panel is served over HTTPS through the domain on this same port, and it must not match any inbound port.",
    "عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰ و ۴۴۳). این پورت برای دسترسی با دامنه و IP (HTTP) یکسان است و نباید با پورت اینباندها یکی باشد.": "A number between 1 and 65535 (excluding 80 and 443). The same port is used for domain and IP access over HTTP, and it must not match any inbound port.",
    "این پورت برای دامنه و IP یکسان است. با فعال‌بودن HTTPS خودکار، پیکربندی Caddy هم به‌روزرسانی می‌شود، ورود با IP غیرفعال است و پنل فقط از طریق دامنه روی همین پورت در دسترس خواهد بود. اگر پنل را از طریق دامنه باز کرده‌اید، پس از ذخیره به نشانی جدید هدایت می‌شوید.": "This port is shared by domain and IP access. While automatic HTTPS is active, the Caddy configuration is updated too, IP sign-in is disabled and the panel is only available through the domain on this same port. If you opened the panel through the domain, you are redirected to the new address after saving.",
    "برای غیرفعال‌سازی HTTPS خودکار، ابتدا پورت پنل را در بخش تنظیمات به پورتی غیر از ۸۰ و ۴۴۳ تغییر دهید.": "To disable automatic HTTPS, first change the panel port in Settings to a port other than 80 or 443.",
    "پورت شنود": "Listen port",
    "پورت شنود باید عددی بین ۱ تا ۶۵۵۳۵ باشد.": "Listen port must be a number between 1 and 65535.",
    "پورت‌های": "Ports",
    "پیام آزمایشی با موفقیت ارسال شد.": "Test message sent successfully.",
    "پیام آزمایشی فقط برای بخشی از مدیران ارسال شد.": "The test message was sent to only some of the admins.",
    "پیام دهید، دستور": "and send the command",
    "پیش از بازیابی": "Pre-restore",
    "پیکربندی Caddy را می‌نویسد، آن را بررسی و بارگذاری مجدد می‌کند. چند ثانیه صبر کنید تا گواهی صادر شود.": "writes the Caddy configuration, validates it and reloads it. Wait a few seconds for the certificate to be issued.",
    "تاریخ و ساعت انقضا": "Expiry date and time",
    "تاریخ و ساعت انقضا معتبر نیست.": "The expiry date and time is not valid.",
    "تاریخچه فعالیت‌های مدیریتی و امنیتی": "History of administrative and security activity",
    "تانل": "Tunnel",
    "تانل (اوتباند)": "Tunnel (outbound)",
    "تانل از طریق اوتباند": "Tunnel through outbound",
    "تأیید": "Confirm",
    "تأیید عملیات": "Confirm action",
    "ترابایت": "TB",
    "ترافیک SOCKS5": "SOCKS5 traffic",
    "تست اتصال و ارسال پیام آزمایشی": "Test connection and send test message",
    "تست ربات تلگرام": "Telegram bot test",
    "تعداد بکاپ‌های نگهداری‌شده باید عددی بین ۱ تا ۱۰۰ باشد.": "The number of retained backups must be between 1 and 100.",
    "تعداد نسخه‌های نگهداری": "Retained backups",
    "تغییر تنظیمات بکاپ": "Backup settings changed",
    "تغییر تنظیمات دسترسی": "Access settings changed",
    "تغییر تنظیمات ربات تلگرام": "Telegram bot settings changed",
    "تغییر پورت یا مسیر پنل": "Panel port or path changed",
    "تغییر رمز": "Change password",
    "تغییر رمز عبور (اختیاری)": "New password (optional)",
    "تغییرات اینباند ذخیره شد.": "Inbound changes saved.",
    "تغییرات پس از ذخیره اعمال می‌شوند": "Changes take effect after saving",
    "تغییرات کاربر ذخیره شد.": "User changes saved.",
    "تغییرات مدیر ذخیره شد.": "Admin changes saved.",
    "تکرار رمز عبور جدید": "Repeat new password",
    "تلاش ناموفق ورود": "Failed login attempt",
    "تلگرام": "Telegram",
    "تنظیم دامنه و IP عمومی": "Configure domain and public IP",
    "تنظیم نشده": "Not set",
    "تنظیمات بکاپ خودکار ذخیره شد.": "Automatic backup settings saved.",
    "تنظیمات دسترسی ذخیره شد.": "Access settings saved.",
    "تنظیمات ذخیره شد؛ در حال صدور گواهی و اعمال HTTPS خودکار.": "Settings saved; issuing the certificate and applying automatic HTTPS.",
    "تنظیمات دسترسی و HTTPS با موفقیت اعمال شد.": "Access and HTTPS settings applied successfully.",
    "مراحل پیشرفت SSL و HTTPS": "SSL and HTTPS progress",
    "در حال اعمال تنظیمات…": "Applying settings…",
    "همهٔ مراحل با موفقیت انجام شد.": "All steps completed successfully.",
    "عملیات ناموفق بود.": "Operation failed.",
    "پیکربندی قبلی Caddy بازگردانی شد.": "Previous Caddy configuration restored.",
    "بازگردانی پیکربندی قبلی Caddy ناموفق بود: {0}": "Rolling back previous Caddy configuration failed: {0}",
    "دامنه: {0}": "Domain: {0}",
    "بررسی رکورد DNS دامنه": "Checking domain DNS record",
    "اعمال پیکربندی Caddy و بارگذاری مجدد": "Applying Caddy config and reloading",
    "دریافت و بررسی گواهی SSL": "Obtaining and verifying SSL certificate",
    "بررسی دسترسی پنل از طریق HTTPS": "Checking panel access over HTTPS",
    "در انتظار": "Pending",
    "در حال انجام…": "In progress…",
    "انجام شد": "Done",
    "ناموفق": "Failed",
    "رد شد": "Skipped",
    "روش ورود به پنل": "Panel login method",
    "هر دو (دامنه و آی‌پی)": "Both (domain and IP)",
    "فقط دامنه": "Domain only",
    "فقط آی‌پی": "IP only",
    "نکته: جلسه‌های موجود مانده و خروج نمی‌شوند. این تنظیم فقط برای ورودهای جدید اثر دارد.": "Note: existing sessions stay logged in. This setting only affects new sign-ins.",
    "با فعال‌بودن HTTPS خودکار، ورود با IP غیرفعال است و ورود فقط از طریق دامنه انجام می‌شود.": "With automatic HTTPS enabled, IP sign-in is disabled and you can only sign in through the domain.",
    "ورود به پنل فقط از طریق دامنه فعال است. اگر از آی‌پی وارد شده‌ید، از لینک دامنه استفاده کنید.": "Panel sign-in is enabled through the domain only. If you opened the IP address, use the domain link instead.",
    "ورود به پنل فقط از طریق آی‌پی فعال است. اگر از دامنه وارد شده‌ید، از لینک آی‌پی استفاده کنید.": "Panel sign-in is enabled through the IP address only. If you opened the domain, use the IP link instead.",
    "برای ورود فقط با دامنه ابتدا دامنهٔ پنل را وارد کنید.": "For domain-only login, please enter the panel domain first.",
    "برای ورود فقط با آی‌پی ابتدا آی‌پی عمومی سرور را وارد کنید.": "For IP-only login, please enter the server public IP first.",
    "ورود به پنل فقط از طریق دامنهٔ {0} مجاز است.": "Panel sign-in is only allowed through domain {0}.",
    "ورود به پنل فقط از طریق آی‌پی {0} مجاز است.": "Panel sign-in is only allowed through IP {0}.",
    "یک به‌روزرسانی دسترسی و SSL دیگر در حال انجام است. تا پایان آن صبر کنید.": "Another access and SSL update is in progress. Please wait for it to finish.",
    "HTTPS خودکار غیرفعال است؛ بررسی DNS لازم نیست.": "Automatic HTTPS is disabled; DNS check not needed.",
    "آی‌پی عمومی تنظیم نشده است؛ بررسی رکورد DNS انجام نشد.": "Public IP not configured; DNS record check skipped.",
    "در حال بررسی رکورد DNS دامنه…": "Checking domain DNS record…",
    "بررسی رکورد DNS ناموفق بود: {0}": "DNS record check failed: {0}",
    "هیچ رکورد A یا AAAA برای دامنهٔ {0} پیدا نشد.": "No A or AAAA record found for domain {0}.",
    "رکورد DNS دامنه ({0}) به IP سرور ({1}) اشاره نمی‌کند.": "Domain DNS record ({0}) does not point to server IP ({1}).",
    "رکورد DNS دامنه به IP سرور اشاره می‌کند ({0}).": "Domain DNS record points to server IP ({0}).",
    "در حال نوشتن پیکربندی Caddy و بارگذاری مجدد…": "Writing Caddy config and reloading…",
    "پیکربندی Caddy برای دامنهٔ {0} روی پورت {1} اعمال شد.": "Caddy config for domain {0} on port {1} applied.",
    "در حال غیرفعال‌سازی HTTPS خودکار و توقف Caddy…": "Disabling automatic HTTPS and stopping Caddy…",
    "HTTPS خودکار غیرفعال شد و سرویس Caddy متوقف گردید.": "Automatic HTTPS disabled and Caddy service stopped.",
    "تغییری در پیکربندی HTTPS لازم نبود.": "No change in HTTPS configuration was needed.",
    "در حال دریافت و بررسی گواهی SSL دامنه…": "Obtaining and verifying domain SSL certificate…",
    "بررسی گواهی SSL ناموفق بود: {0}": "SSL certificate check failed: {0}",
    "گواهی SSL دامنهٔ {0} با موفقیت صادر و تأیید شد.": "SSL certificate for domain {0} successfully issued and verified.",
    "در حال بررسی دسترسی پنل از طریق HTTPS…": "Checking panel access over HTTPS…",
    "پنل از طریق HTTPS در دسترس است (کد {0}).": "Panel accessible via HTTPS (code {0}).",
    "بررسی دسترسی HTTPS پنل ناموفق بود: {0}": "Panel HTTPS access check failed: {0}",
    "HTTPS خودکار غیرفعال است؛ گواهی SSL بررسی نشد.": "Automatic HTTPS disabled; SSL certificate not checked.",
    "HTTPS خودکار غیرفعال است؛ دسترسی HTTPS بررسی نشد.": "Automatic HTTPS disabled; HTTPS access not checked.",
    "به دلیل خطای مرحلهٔ قبل انجام نشد.": "Skipped due to previous step error.",
    "اعمال تنظیمات دسترسی ناموفق بود.": "Failed to apply access settings.",
    "اعمال تنظیمات دسترسی ناموفق بود: {0}": "Failed to apply access settings: {0}",
    "تنظیمات دسترسی و HTTPS با موفقیت اعمال شد.": "Access and HTTPS settings applied successfully.",
    "تنظیمات دسترسی ذخیره شد.": "Access settings saved.",
    "تنظیمات ربات": "Bot settings",
    "تنظیمات ربات ذخیره شد؛ ربات غیرفعال است.": "Bot settings saved; the bot is disabled.",
    "تنظیمات ربات ذخیره و ربات فعال شد.": "Bot settings saved and the bot enabled.",
    "تنظیمات MTProto (موتور Telemt)": "MTProto settings (Telemt engine)",
    "توقف": "Stop",
    "توکن را از": "Get the token from",
    "توکن را در کادر «توکن ربات» وارد کنید و در صورت نیاز تیک «ربات فعال باشد» را بزنید و ذخیره کنید.": "Enter the token in the \"Bot token\" field, tick \"Telegram bot enabled\" if needed and save.",
    "توکن ربات (Bot Token)": "Bot token (Bot Token)",
    "توکن ربات و شناسهٔ چت مدیران": "Bot token and admin chat IDs",
    "تولید مجدد": "Regenerate",
    "تولید مجدد اعتبارنامه (نسخهٔ قدیمی)": "Regenerate credentials (legacy)",
    "تولید مجدد اعتبارنامهٔ کاربر": "Regenerate user credentials",
    "تولید مجدد اعتبارنامهٔ کاربر پروکسی": "Regenerate proxy user credentials",
    "ثانیه": "seconds",
    "جایگزینی کامل وضعیت پنل با محتوای یک فایل بکاپ": "Fully replace the panel state with the content of a backup file",
    "جدیدترین رویدادها در بالا نمایش داده می‌شوند": "Newest events are shown first",
    "چسباندن لینک پروکسی برای اوتباند (اختیاری)": "Paste proxy link for outbound (optional)",
    "حافظهٔ مصرفی": "Memory usage",
    "حالت": "Mode",
    "حالت اتصال": "Connection mode",
    "حجم": "Data",
    "حجم تمام‌شده": "Data limit reached",
    "حجم فایل بکاپ بیشتر از ۲۵ مگابایت است.": "The backup file is larger than 25 MB.",
    "حجم مجاز مصرف ترافیک (آپلینک + دانلینک) بر حسب گیگابایت. خالی یا ۰ یعنی نامحدود؛ پس از تمام‌شدن حجم، دسترسی کاربر مسدود می‌شود.": "Allowed traffic (upload + download) in gigabytes. Empty or 0 means unlimited; once the data is used up, the user's access is blocked.",
    "حداقل ۸ کاراکتر شامل حرف و عدد": "At least 8 characters with letters and digits",
    "حداقل ۸ کاراکتر و شامل حروف و اعداد. با دکمهٔ بالا یک رمز ۸ حرفی رندوم (شامل حرف بزرگ، حرف کوچک و عدد) ساخته و در کادر گذاشته می‌شود. مدیر می‌تواند بعداً رمز خود را از پنل تغییر دهد.": "At least 8 characters with letters and digits. The button above generates a random 8-character password (uppercase, lowercase and digit) and fills the field. The admin can change their password later from the panel.",
    "حداکثر تعداد کاربر همزمان (دستگاه / IP)": "Max concurrent users (devices / IPs)",
    "حداکثر تعداد کاربر همزمان باید عددی بین ۰ تا ۱۰۰۰ باشد (خالی یا ۰ = نامحدود).": "Max concurrent users must be a number between 0 and 1000 (empty or 0 = unlimited).",
    "حداکثر تعداد کاربران پروکسی این اینباند": "Maximum proxy users for this inbound",
    "حداکثر تعداد کاربران پروکسی اینباند باید عددی بین ۱ تا ۱۰۰۰۰ باشد.": "Maximum proxy users for this inbound must be a number between 1 and 10000.",
    "حداکثر تعداد IP یکتای همزمان برای این کاربر (۰ تا ۱۰۰۰). چند اتصال از یک IP یک کاربر حساب می‌شود؛ خالی یا ۰ یعنی نامحدود.": "Maximum unique concurrent IPs for this user (0 to 1000). Multiple connections from one IP count as one user; empty or 0 means unlimited.",
    "حذف کاربر": "Delete user",
    "حذف مدیر فرعی": "Delete sub-admin",
    "حساب غیرفعال باشد": "Account disabled",
    "حساب مدیر اصلی": "Owner account",
    "حساب مدیر غیرفعال شد.": "Admin account disabled.",
    "حساب مدیر فعال شد.": "Admin account enabled.",
    "خالی یعنی بدون تاریخ انقضا. پس از این زمان (به وقت محلی مرورگر) دسترسی کاربر خودکار مسدود می‌شود.": "Empty means no expiry. After this time (in the browser's local time) the user's access is blocked automatically.",
    "خاموش‌کردن اینباند": "Stop inbound",
    "خروج": "Sign out",
    "خروج از حساب": "Sign out",
    "خطا در راه‌اندازی مجدد": "Restart failed",
    "خواندن فایل بکاپ ناموفق بود.": "Failed to read the backup file.",
    "خواندن لینک": "Read link",
    "خودکار": "Automatic",
    "خودکار تولید می‌شود": "Generated automatically",
    "خودکار: کاربر N": "Auto: User N",
    "دامنه": "Domain",
    "دامنه با HTTPS خودکار": "Domain with automatic HTTPS",
    "دامنه (بدون SSL)": "Domain (no SSL)",
    "دامنهٔ پنل (اختیاری)": "Panel domain (optional)",
    "دامنهٔ FakeTLS": "FakeTLS domain",
    "دامنه، IP عمومی، لینک‌های ورود و HTTPS خودکار": "Domain, public IP, login links and automatic HTTPS",
    "دامنه، IP و HTTPS": "Domain, IP and HTTPS",
    "دامنه:": "Domain:",
    "دامنه‌ای که در دست‌دادن TLS جعل می‌شود؛ معمولاً یک دامنهٔ معتبر و پرترافیک مثل": "The domain spoofed in the TLS handshake; usually a valid, high-traffic domain such as",
    "دانلود": "Download",
    "دانلود بکاپ": "Download backup",
    "دانلود فایل بکاپ آغاز شد.": "Backup file download started.",
    "دانلینک:": "Download:",
    "در این دسته رویدادی ثبت نشده است.": "No events have been recorded in this category.",
    "در تلگرام به": "In Telegram, open",
    "در حال اجرا": "Running",
    "در حال بارگذاری…": "Loading…",
    "در حال راه‌اندازی": "Starting",
    "در حال شروع": "Starting",
    "در حالت مستقیم، ترافیک خروجی مستقیماً از سرور شما به مقصد ارسال می‌شود.": "In direct mode, outbound traffic is sent straight from your server to the destination.",
    "در دسترس": "Available",
    "در صورت فعال بودن ربات تلگرام، بکاپ‌های خودکار برای مدیران تلگرام هم ارسال می‌شوند. نسخه‌های قدیمی‌تر از حد نگهداری به‌صورت خودکار حذف می‌شوند.": "If the Telegram bot is enabled, automatic backups are also sent to Telegram admins. Backups older than the retention limit are deleted automatically.",
    "در صورت واردکردن رمز جدید، همهٔ نشست‌های فعال این مدیر خارج می‌شوند. با دکمهٔ بالا می‌توانید یک رمز ۸ حرفی رندوم بسازید.": "If a new password is entered, all active sessions of this admin are signed out. The button above generates a random 8-character password.",
    "در فرم روبه‌رو دامنه را وارد کنید، تیک «فعال‌سازی HTTPS خودکار» را بزنید و ذخیره کنید.": "Enter the domain in the form, tick \"Enable automatic HTTPS\" and save.",
    "در لینک، آدرس سرور اوتباند مشخص نشده است.": "The outbound server address is missing in the link.",
    "در لینک، پورت اوتباند معتبر نیست (باید بین ۱ تا ۶۵۵۳۵ باشد).": "The outbound port in the link is not valid (must be between 1 and 65535).",
    "دروازه امن پروکسی شما": "Your secure proxy gateway",
    "دریافت کنید (قالب:": "to get it (format:",
    "دریافت و اینجا وارد کنید. واردکردن لینک یا شناسهٔ کانال به‌تنهایی کانال را تبلیغ نمی‌کند و بدون Ad Tag، کانال فقط به‌عنوان یادداشت ذخیره می‌شود.": "and enter it here. Entering only a channel link or ID does not advertise the channel, and without an Ad Tag the channel is stored as a note only.",
    "دریافت و در «ویرایش اینباند» وارد کنید. واردکردن لینک یا شناسهٔ کانال به‌تنهایی کافی نیست.": "and enter it in \"Edit inbound\". Entering only a channel link or ID is not enough.",
    "دسترسی": "Access",
    "دسترسی شما فقط مشاهده است؛ برای تغییر تنظیمات با مدیر پنل هماهنگ کنید.": "Your access is view-only; contact the panel admin to change settings.",
    "دسترسی و SSL": "Access & SSL",
    "دستی": "Manual",
    "دقیقه": "minutes",
    "دکمهٔ «تست اتصال» را بزنید تا از دریافت پیام آزمایشی مطمئن شوید. اگر خطای": "Click \"Test connection\" to make sure the test message arrives. If you see the error",
    "دکمهٔ تست، پیام آزمایشی را با تنظیمات": "The test button sends the test message using the",
    "دیدید، ربات در جای دیگری (مثلاً یک Webhook فعال) در حال استفاده است.": "error, the bot is being used elsewhere (for example an active webhook).",
    "ذخیرهٔ تنظیمات بکاپ": "Save backup settings",
    "ذخیرهٔ تنظیمات ربات": "Save bot settings",
    "ذخیره و اعمال تنظیمات": "Save and apply settings",
    "ذخیره‌شده": "saved",
    "را بزنید و توکن ربات را دریافت کنید.": "and get the bot token.",
    "را تنظیم کنید.": ".",
    "را در فایروال سرور (مثلاً": "in the server firewall (e.g.",
    "راه‌اندازی گام‌به‌گام": "Step-by-step setup",
    "راه‌اندازی مجدد": "Restart",
    "راه‌اندازی مجدد اینباند": "Restart inbound",
    "راهنمای HTTPS خودکار با Caddy": "Automatic HTTPS with Caddy guide",
    "ربات تلگرام با روش Long Polling کار می‌کند و به سرور یا Webhook اضافه نیاز ندارد. فقط شناسه‌های چت تعریف‌شده در فهرست مدیران اجازهٔ استفاده از دستورها را دارند؛ پیام سایر افراد با نمایش Chat ID آن‌ها رد می‌شود.": "The Telegram bot uses long polling and needs no extra server or webhook. Only chat IDs listed as admins may use the commands; messages from anyone else are rejected with their Chat ID shown.",
    "ربات تلگرام غیرفعال است؛ برای ارسال، ابتدا از بخش «ربات تلگرام» آن را فعال کنید.": "The Telegram bot is disabled; to send, enable it first in the \"Telegram bot\" section.",
    "ربات تلگرام فعال باشد": "Telegram bot enabled",
    "ربات را فعال کنید و سپس دستورها را از همان چتی بفرستید که Chat ID آن را به‌عنوان مدیر ثبت کرده‌اید. برای گروه‌ها، ربات باید عضو گروه باشد و در صورت نیاز Privacy Mode آن در BotFather غیرفعال شود.": "Enable the bot, then send commands from the same chat whose ID you registered as admin. For groups, the bot must be a member and its Privacy Mode may need to be disabled in BotFather.",
    "رمز ۸ حرفی رندوم": "Random 8-character password",
    "رمز جدید باید حداقل ۸ کاراکتر و شامل حروف و اعداد باشد. پس از تغییر رمز، سایر نشست‌های فعال شما خارج می‌شوند و نشست فعلی باقی می‌ماند.": "The new password must be at least 8 characters and include letters and digits. After changing the password, your other active sessions are signed out and the current session remains.",
    "رمز عبور (اختیاری)": "Password (optional)",
    "رمز عبور اوتباند (اختیاری)": "Outbound password (optional)",
    "رمز عبور با موفقیت تغییر کرد. سایر نشست‌های شما خارج شدند.": "Password changed successfully. Your other sessions were signed out.",
    "رمز عبور جدید": "New password",
    "رمز عبور جدید (اختیاری)": "New password (optional)",
    "رمز عبور جدید باید حداقل ۸ کاراکتر باشد.": "The new password must be at least 8 characters.",
    "رمز عبور جدید و تکرار آن یکسان نیستند.": "The new password and its confirmation do not match.",
    "رمز عبور جدید SOCKS5 ساخته شد.": "New SOCKS5 password generated.",
    "رمز عبور فعلی": "Current password",
    "رمز عبور فعلی را وارد کنید.": "Enter the current password.",
    "روشن‌کردن اینباند": "Start inbound",
    "رویداد": "Event",
    "رویدادها": "Events",
    "رویدادهای پنل": "Panel events",
    "رویدادهای مدیریتی و امنیتی پنل (حداکثر ۲۰۰ مورد آخر نمایش داده می‌شود). ورودهای ناموفق، تغییرات اینباندها، بکاپ‌ها و تنظیمات همگی ثبت می‌شوند.": "Administrative and security events of the panel (the latest 200 entries are shown). Failed logins and changes to inbounds, backups and settings are all recorded.",
    "ریپلای کنید و بنویسید:": "reply and write:",
    "زمان‌بندی و تعداد نسخه‌های نگهداری‌شده": "Schedule and number of retained backups",
    "ساخت اولین اینباند": "Create first inbound",
    "ساخت اینباند جدید": "Create new inbound",
    "ساخت اینباند و مدیریت کاربران پروکسی SOCKS5 و MTProto": "Create inbounds and manage SOCKS5 and MTProto proxy users",
    "ساخت بکاپ": "Create backup",
    "ساخت بکاپ دستی": "Create manual backup",
    "ساخت بکاپ رمزگذاری‌شده": "Create encrypted backup",
    "ساخت بکاپ رمزگذاری‌شده و ارسال فایل در همان چت": "Create an encrypted backup and send the file in the same chat",
    "ساخت کاربر": "Create user",
    "ساخت کاربر پروکسی": "Create proxy user",
    "ساخت مدیر فرعی": "Create sub-admin",
    "ساعت": "hours",
    "سقف تعداد کاربران پروکسی قابل ساخت روی این اینباند (۱ تا ۱۰۰۰۰؛ پیش‌فرض ۲۰۰). نمی‌تواند کمتر از تعداد کاربران فعلی باشد.": "Maximum number of proxy users that can be created on this inbound (1 to 10000; default 200). It cannot be less than the current number of users.",
    "سکرت ۳۲ کاراکتری این کاربر با «تولید مجدد اعتبارنامه» عوض می‌شود.": "This user's 32-character secret is replaced via \"Regenerate credentials\".",
    "سکرت جدید MTProto ساخته شد.": "New MTProto secret generated.",
    "سیستم‌عامل": "Operating system",
    "شما": "You",
    "شما اجازهٔ مشاهدهٔ لینک‌ها و اعتبارنامه‌های کاربران پروکسی را ندارید.": "You do not have permission to view proxy user links and credentials.",
    "شما امکان مشاهدهٔ فهرست بکاپ‌ها را دارید، اما ساخت، دانلود، بازیابی و تغییر تنظیمات بکاپ فقط توسط مدیر یا مدیر اصلی انجام می‌شود.": "You can view the backup list, but creating, downloading, restoring and changing backup settings can only be done by an admin or the owner.",
    "شما به این بخش دسترسی ندارید.": "You do not have access to this section.",
    "شما فقط اجازهٔ مشاهدهٔ تنظیمات ربات را دارید.": "You only have permission to view bot settings.",
    "شناسه": "IDs",
    "شناسهٔ چت": "chat IDs",
    "شناسهٔ عددی را در فهرست «شناسه‌های چت مدیران» اضافه کنید و دوباره ذخیره کنید.": "Add the numeric ID to the \"Admin chat IDs\" list and save again.",
    "شناسه‌های چت مدیران (Chat ID)": "Admin chat IDs (Chat ID)",
    "شنود روی": "Listening on",
    "صفر کن": "Reset",
    "ظرفیت تکمیل است": "Capacity full",
    "غیرفعال در تنظیمات": "Disabled in settings",
    "غیرفعال‌سازی": "Disable",
    "غیرفعال‌کردن حساب مدیر": "Disable admin account",
    "غیرفعال‌کردن کاربر پروکسی": "Disable proxy user",
    "فاصلهٔ بکاپ خودکار باید عددی بین ۱ تا ۱۶۸ ساعت باشد.": "The automatic backup interval must be between 1 and 168 hours.",
    "فاصلهٔ زمانی (ساعت)": "Interval (hours)",
    "فایل بکاپ": "Backup file",
    "فایل بکاپ برای همهٔ مدیران تلگرام ارسال می‌شود.": "The backup file is sent to all Telegram admins.",
    "فایل‌های رمزگذاری‌شدهٔ ذخیره‌شده روی سرور": "Encrypted files stored on the server",
    "فعال‌سازی": "Enable",
    "فعال‌سازی HTTPS خودکار با Caddy (فقط دامنه)": "Enable automatic HTTPS with Caddy (domain only)",
    "فعال‌سازی SSL خودکار تا نصب ابزار Caddy ممکن نیست؛ دامنه بدون SSL ذخیره می‌شود.": "Automatic SSL cannot be enabled until the Caddy tool is installed; the domain is saved without SSL.",
    "فعالیت‌های اخیر مدیریتی و امنیتی": "Recent administrative and security activity",
    "فقط برای چت‌های مدیر مجاز": "Only for authorized admin chats",
    "فقط برای نمایش در پنل و برچسب لینک اتصال استفاده می‌شود.": "Used only for display in the panel and as the connection link label.",
    "فقط کانال عمومی؛ شناسه مثل": "Public channels only; an ID such as",
    "فقط لینک‌های tg://socks برای اوتباند پشتیبانی می‌شوند.": "Only tg://socks links are supported for outbound.",
    "فقط مدیران امکان تغییر این تنظیمات را دارند": "Only admins can change these settings",
    "فقط مشاهده": "View only",
    "فقط مشاهده داشبورد و فهرست اینباندها": "View dashboard and inbound list only",
    "فقط نام دامنه را وارد کنید (بدون": "Enter the domain name only (without",
    "فهرست اینباندها، تعداد کاربران پروکسی و وضعیت آن‌ها": "List of inbounds, their proxy user counts and status",
    "فهرست بکاپ‌ها": "Backup list",
    "فهرست مدیران": "Admin list",
    "فهرست مدیران پنل (نه کاربران پروکسی)": "List of panel admins (not proxy users)",
    "فیلتر:": "Filter:",
    "کاربر پروکسی جدید ساخته شد.": "New proxy user created.",
    "کاربر حذف شد؛ چون کاربر فعالی باقی نمانده، موتور این اینباند متوقف شد.": "User deleted; because no active user remains, this inbound's engine was stopped.",
    "کاربر حذف شد.": "User deleted.",
    "کاربر ذخیره شد، اما هنوز کاربر فعالی وجود ندارد؛ موتور پروکسی اجرا نمی‌شود.": "User saved, but there is still no active user; the proxy engine will not run.",
    "کاربر غیرفعال شد؛ چون کاربر فعالی باقی نمانده، موتور این اینباند متوقف شد.": "User disabled; because no active user remains, this inbound's engine was stopped.",
    "کاربر غیرفعال شد.": "User disabled.",
    "کاربر فعال باشد": "User enabled",
    "کاربر فعال شد.": "User enabled.",
    "کاربران (فعال/کل)": "Users (active/total)",
    "کاربران را از کارت همین اینباند مدیریت کنید.": "Manage users from this inbound's card.",
    "کانال تبلیغاتی": "Ad channel",
    "کانال تبلیغاتی تلگرام (اختیاری)": "Telegram ad channel (optional)",
    "کپی": "Copy",
    "کپی خودکار ممکن نشد؛ متن را دستی انتخاب و کپی کنید.": "Automatic copy failed; select the text and copy it manually.",
    "کل اتصالات برقرارشده:": "Total connections established:",
    "کل اتصالات:": "Total connections:",
    "کلید رمزگشایی فایل‌های .pgbackup": "Decryption key for .pgbackup files",
    "کیلوبایت": "KB",
    "گیگابایت": "GB",
    "لاگ‌ها": "Logs",
    "لینک اتصال تلگرام": "Telegram connection link",
    "لینک اتصال تلگرام (tg://)": "Telegram connection link (tg://)",
    "لینک استاندارد SOCKS5": "Standard SOCKS5 link",
    "لینک پروکسی را اینجا بچسبانید تا نوع اوتباند، آدرس، پورت، نام کاربری و رمز عبور به‌صورت خودکار پر شوند. قالب‌های پشتیبانی‌شده:": "Paste a proxy link here to fill in the outbound type, address, port, username and password automatically. Supported formats:",
    "لینک پروکسی را وارد کنید.": "Enter the proxy link.",
    "لینک پروکسی معتبر نیست. قالب درست مثل socks5://user:pass@host:port است.": "The proxy link is not valid. The correct format is socks5://user:pass@host:port.",
    "لینک دارای رمز عبور است اما نام کاربری ندارد؛ هر دو را در لینک وارد کنید.": "The link has a password but no username; include both in the link.",
    "لینک کانال تبلیغاتی": "Ad channel link",
    "لینک وب تلگرام (t.me)": "Telegram web link (t.me)",
    "لینک‌ها شامل مسیر محرمانهٔ پنل هستند": "Links include the panel's secret path",
    "لینک‌های ورود به پنل": "Panel login links",
    "لینک‌های MTProto (tg://proxy یا t.me/proxy) پشتیبانی نمی‌شوند؛ لطفاً لینک پروکسی SOCKS5 یا HTTP وارد کنید.": "MTProto links (tg://proxy or t.me/proxy) are not supported; enter a SOCKS5 or HTTP proxy link.",
    "متوقف": "Stopped",
    "محدودیت حجم مصرفی (گیگابایت)": "Data limit (GB)",
    "محدودیت حجم مصرفی باید عددی نامنفی بر حسب گیگابایت باشد (خالی یا ۰ = نامحدود).": "The data limit must be a non-negative number in gigabytes (empty or 0 = unlimited).",
    "مدت اجرا": "Uptime",
    "مدیر اصلی و مدیران فرعی پنل": "Panel owner and sub-admins",
    "مدیر پنل باید اینباند ایجاد کند.": "A panel admin must create an inbound.",
    "مدیر جدید": "New admin",
    "مدیر جدید ساخته شد.": "New admin created.",
    "مدیر حذف شد.": "Admin deleted.",
    "مدیران پنل": "Panel admins",
    "مدیران تلگرام": "Telegram admins",
    "مدیران مجاز": "Authorized admins",
    "مدیری یافت نشد.": "No admins found.",
    "مدیریت": "Management",
    "مدیریت اینباندها": "Manage inbounds",
    "مدیریت اینباندها و مشاهده بکاپ‌ها، تنظیمات و رویدادها": "Manage inbounds and view backups, settings and events",
    "مدیریت اینباندها، بکاپ‌ها، مدیران، ربات تلگرام و تنظیمات (به‌جز مدیر اصلی)": "Manage inbounds, backups, admins, Telegram bot and settings (except the owner)",
    "مدیریت ربات برای بکاپ، بازیابی و ساخت مدیر": "Manage the bot for backups, restore and admin creation",
    "مدیریت مدیران فرعی و سطح دسترسی‌ها": "Manage sub-admins and permission levels",
    "مستقیم از سرور": "Direct from the server",
    "مسدود": "Blocked",
    "مسیر خروج": "Outbound route",
    "مسیر محرمانهٔ پنل": "Panel secret path",
    "مسیر محرمانه و پورت": "Secret path & port",
    "مسیر محرمانه و پورت پنل از طریق فایل تنظیمات سرور (": "The panel secret path and port are kept in the server state file (",
    "مسیر محرمانه و پورت پنل از بخش «تنظیمات» قابل تغییرند. تمام مسیرهای خارج از مسیر محرمانه پاسخ سادهٔ": "The secret path and panel port can be changed from \"Settings\". All paths outside the secret path get a plain",
    "مسیر پنل (Path)": "Panel path",
    "مسیر پنل را وارد کنید.": "Enter the panel path.",
    "ساخت مسیر رندوم": "Generate random path",
    "ذخیرهٔ پورت و مسیر پنل": "Save panel port and path",
    "پورت و مسیر پنل": "Panel port and path",
    "برای تغییر پورت و مسیر به بخش تنظیمات بروید": "To change the port or path, go to Settings",
    "مصرف کاربر پروکسی صفر شد.": "Proxy user usage reset.",
    "معمولاً": "Usually",
    "منقضی": "Expired",
    "موتور MTProto فقط از اوتباند SOCKS5 پشتیبانی می‌کند.": "The MTProto engine only supports a SOCKS5 outbound.",
    "موجود": "Available",
    "می‌دهند.": "in response.",
    "میزبان اشتراک‌گذاری": "Share host",
    "نام اینباند": "Inbound name",
    "نام اینباند را وارد کنید.": "Enter the inbound name.",
    "نام کاربری اوتباند (اختیاری)": "Outbound username (optional)",
    "نام کاربری پس از ساخت قابل تغییر نیست.": "The username cannot be changed after creation.",
    "نام کاربری را وارد کنید.": "Enter the username.",
    "نام کاربری ربات": "Bot username",
    "نام کاربری و رمز (اختصاصی هر کاربر)": "Username and password (unique per user)",
    "نام کاربری یا رمز عبور داخل لینک کاراکتر غیرمجاز دارد.": "The username or password in the link contains invalid characters.",
    "نام کاربری SOCKS5": "SOCKS5 username",
    "نام نمایشی": "Display name",
    "نام نمایشی کاربر": "User display name",
    "نام نمایشی کاربر را وارد کنید.": "Enter the user's display name.",
    "ناموجود روی دیسک": "Missing on disk",
    "نسخهٔ آخر": "recent backups",
    "نسخهٔ پنل": "Panel version",
    "نشست شما منقضی شد یا معتبر نیست. لطفاً دوباره وارد شوید.": "Your session has expired or is invalid. Please sign in again.",
    "نشست شما منقضی شد؛ دوباره وارد شوید.": "Your session has expired; please sign in again.",
    "نصب نشده": "Not installed",
    "نقش": "Role",
    "نگهداری": "Retention",
    "نمای کلی وضعیت پنل، اینباندها و سرویس‌ها": "Overview of the panel, inbounds and services",
    "نمایش این بخش با خطا مواجه شد.": "Rendering this section failed.",
    "نمایش تبلیغات کانال فقط برای کانال‌های عمومی کار می‌کند و ممکن است با تأخیر یا شرایط خاص تلگرام همراه باشد. هر کاربر سکرت و لینک اتصال مستقل خود را دارد؛ این لینک‌ها را فقط با خود او به اشتراک بگذارید.": "Channel ads only work for public channels and may be delayed or subject to Telegram conditions. Each user has an independent secret and connection link; share these links only with the user.",
    "نمایش راهنمای دستورها": "Show command help",
    "نمایش رمز عبور": "Show password",
    "نمایش Chat ID شما": "Show your Chat ID",
    "نوع": "Type",
    "نوع آدرسی که موتور برای اتصال به سرورهای تلگرام ترجیح می‌دهد.": "The address family the engine prefers when connecting to Telegram servers.",
    "نوع اوتباند": "Outbound type",
    "و بدون مسیر). رکورد A/AAAA دامنه باید از قبل به IP این سرور اشاره کند.": "and no path). The domain's A/AAAA record must already point to this server's IP.",
    "و می‌دانم پس از بازیابی باید دوباره وارد شوم.": "and I know I will have to sign in again after restoring.",
    "و Caddy) روی این سرور در دسترس نیست. دامنه بدون HTTPS کار می‌کند، اما برای فعال‌سازی HTTPS خودکار باید نصب‌کننده را روی سرور لینوکس اجرا کنید یا": "and Caddy) are not available on this server. The domain works without HTTPS, but to enable automatic HTTPS run the installer on a Linux server or set",
    "ورود به پنل": "Sign in",
    "ورود به پنل را از لینک": "Test signing in to the panel via the link",
    "ورود به پنل مدیریت": "Sign in to the admin panel",
    "فعال‌سازی مدیر اصلی": "Activate owner account",
    "تلاش ناموفق فعال‌سازی مدیر اصلی": "Failed owner activation attempt",
    "این اولین ورود شماست. کد فعال‌سازی موقت را که پس از نصب دریافت کردید وارد کنید و نام کاربری و رمز عبور دلخواه خود را برای مدیر اصلی انتخاب کنید.": "This is your first sign-in. Enter the temporary activation code you received after installation and choose the owner username and password.",
    "کد فعال‌سازی موقت": "Temporary activation code",
    "نام کاربری مدیر اصلی": "Owner username",
    "تکرار رمز عبور": "Repeat password",
    "نام کاربری ۳ تا ۳۲ کاراکتر با حروف کوچک انگلیسی، عدد، نقطه، خط تیره یا زیرخط؛ رمز عبور حداقل ۸ کاراکتر.": "Username: 3–32 lowercase letters, digits, dot, dash or underscore; password: at least 8 characters.",
    "فعال‌سازی و ورود": "Activate & sign in",
    "کد فعال‌سازی را وارد کنید.": "Enter the activation code.",
    "کد فعال‌سازی نادرست است.": "The activation code is incorrect.",
    "کد فعال‌سازی منقضی شده یا در دسترس نیست. با دستور «sudo proxygate activation-code» کد جدید بسازید.": "The activation code has expired or is unavailable. Run \"sudo proxygate activation-code\" to generate a new one.",
    "حساب مدیر اصلی قبلاً فعال شده است؛ صفحه را تازه کنید و وارد شوید.": "The owner account is already activated; refresh the page and sign in.",
    "رمز عبور و تکرار آن یکسان نیستند.": "Passwords do not match.",
    "ورود موفق": "Successful login",
    "ورود و امنیت": "Login & security",
    "وضعیت پنل، اینباندها و تعداد کاربران پروکسی": "Panel status, inbounds and proxy user counts",
    "وضعیت ربات": "Bot status",
    "وضعیت سامانه": "System status",
    "وضعیت لحظه‌ای سرویس‌های SOCKS5 و MTProto": "Live status of SOCKS5 and MTProto services",
    "ویرایش اینباند": "Edit inbound",
    "ویرایش کاربر پروکسی": "Edit proxy user",
    "ویرایش مدیر": "Edit admin",
    "هر اینباند یک کانتینر پروکسی با پورت شنود اختصاصی است. ابتدا اینباند SOCKS5 یا MTProto را بسازید، سپس کاربران پروکسی را زیر آن اضافه کنید تا موتور اجرا شود و لینک اتصال هر کاربر ساخته شود.": "Each inbound is a proxy container with its own listen port. First create a SOCKS5 or MTProto inbound, then add proxy users under it so the engine starts and each user's connection link is generated.",
    "هر شناسه را در یک خط یا با کاما جدا کنید. شناسهٔ گروه‌ها و کانال‌ها معمولاً منفی است. اگر فهرست خالی باشد، ربات به همهٔ پیام‌ها پاسخ «عدم دسترسی» می‌دهد و Chat ID فرستنده را نشان می‌دهد.": "Put each ID on its own line or separate them with commas. Group and channel IDs are usually negative. If the list is empty, the bot replies \"access denied\" to every message and shows the sender's Chat ID.",
    "هم).": "as well).",
    "هنوز آدرس عمومی (IP یا دامنه) تنظیم نشده است؛ لینک ورود قابل ساخت نیست.": "No public address (IP or domain) has been set yet; the login link cannot be built.",
    "هنوز اینباندی ساخته نشده است": "No inbounds have been created yet",
    "هنوز اینباندی نساخته‌اید": "You haven't created any inbound yet",
    "هنوز بکاپی ساخته نشده است.": "No backups have been created yet.",
    "هنوز رویدادی ثبت نشده است.": "No events have been recorded yet.",
    "هنوز لاگی برای این اینباند ثبت نشده است.": "No logs have been recorded for this inbound yet.",
    "هیچ آدرس عمومی‌ای تنظیم نشده است. تا زمانی که IP عمومی یا دامنه را وارد نکنید، لینک‌های اتصال اینباندها و لینک ورود با IP نمایش داده نمی‌شوند.": "No public address has been set. Until you enter a public IP or domain, inbound connection links and the IP login link are not shown.",
    "هیچ کاربر فعالی برای این اینباند وجود ندارد؛ برای اجرای موتور حداقل یک کاربر فعال بسازید یا فعال کنید.": "There are no active users for this inbound; create or enable at least one active user to run the engine.",
    "یا لینک": "or a link",
    "یک رکورد DNS از نوع": "Create a DNS record of type",
    "یک نسخهٔ کامل و رمزگذاری‌شده از وضعیت پنل بگیرید": "Take a complete encrypted snapshot of the panel state",
    "Ad Tag (۳۲ کاراکتر هگز)": "Ad Tag (32 hex characters)",
    "Ad Tag فعال": "Ad Tag active",
    "FakeTLS (پیشنهادی)": "FakeTLS (recommended)",
    "FakeTLS ترافیک را شبیه TLS معمولی می‌کند و برای شبکه‌های دارای فیلترینگ مناسب‌تر است.": "FakeTLS makes traffic look like regular TLS and is better suited to filtered networks.",
    "https://دامنه/مسیر-محرمانه/": "https://domain/secret-path/",
    "IP سرور": "server IP",
    "MTProto (تلگرام)": "MTProto (Telegram)",
    "SOCKS5 برای کلاینت‌های عمومی و MTProto برای اتصال از تلگرام (موتور Telemt) است.": "SOCKS5 is for general clients and MTProto is for connecting from Telegram (Telemt engine).",
    "SSL خودکار": "Automatic SSL",
    "باز کردن در زبانهٔ جدید": "Open in new tab",
    "باز کردن لینک ورود": "Open login link",
    "باز کردن منو": "Open menu",
    "به‌روزرسانی اطلاعات": "Refresh data",
    "تولید مجدد اعتبارنامه": "Regenerate credentials",
    "خالی یا ۰ = نامحدود": "Empty or 0 = unlimited",
    "دانلود فایل رمزگذاری‌شده": "Download encrypted file",
    "صفرکردن مصرف": "Reset usage",
    "ظرفیت کاربران پروکسی این اینباند تکمیل شده است؛ برای افزودن کاربر بیشتر، «ویرایش» را بزنید و حداکثر کاربران را افزایش دهید.": "This inbound has reached its proxy user capacity; to add more users, click \"Edit\" and increase the maximum users.",
    "کاربران فعال از کل کاربران پروکسی": "Active users out of total proxy users",
    "کپی لینک ورود": "Copy login link",
    "لینک اتصال": "Connection link",
    "مثلاً 1080": "e.g. 1080",
    "مثلاً پروکسی اصلی": "e.g. Main proxy",
    "ناوبری پنل": "Panel navigation",
    "نمایش توکن": "Show token",
    "outbound.example.com یا 203.0.113.20": "outbound.example.com or 203.0.113.20",
    "مدیر پیدا نشد.": "Admin not found.",
    "نقش انتخاب‌شده معتبر نیست.": "The selected role is not valid.",
    "ابتدا توکن ربات را ذخیره کنید.": "Save the bot token first.",
    "احراز هویت لازم است. لطفاً دوباره وارد شوید.": "Authentication required. Please sign in again.",
    "اینباند غیرفعال است؛ ابتدا آن را روشن کنید.": "This inbound is disabled; enable it first.",
    "اینباند مورد نظر پیدا نشد.": "Inbound not found.",
    "بدنه درخواست باید یک شیء JSON باشد.": "The request body must be a JSON object.",
    "پنل هنوز راه‌اندازی نشده است.": "The panel has not been set up yet.",
    "تلاش‌های ناموفق ورود بیش از حد مجاز بود. کمی بعد دوباره تلاش کنید.": "Too many failed login attempts. Try again a bit later.",
    "حجم فایل بکاپ بیش از حد مجاز است.": "The backup file is too large.",
    "حداقل یک Chat ID مدیر وارد کنید.": "Enter at least one admin Chat ID.",
    "خطای داخلی سرور رخ داد.": "An internal server error occurred.",
    "ربات تلگرام فعال نیست.": "The Telegram bot is not enabled.",
    "رمز عبور فعلی نادرست است.": "The current password is incorrect.",
    "رمز عبور معتبر نیست.": "The password is not valid.",
    "فایل بکاپ خالی است.": "The backup file is empty.",
    "فرمت توکن ربات تلگرام معتبر نیست (قالب: 123456:ABC...).": "The Telegram bot token format is not valid (format: 123456:ABC...).",
    "فهرست شناسه‌های چت معتبر نیست.": "The chat ID list is not valid.",
    "مبدأ درخواست با میزبان پنل هم‌خوانی ندارد.": "The request origin does not match the panel host.",
    "متد درخواست پشتیبانی نمی‌شود.": "The request method is not supported.",
    "محتوای فایل بکاپ ارسال نشده است.": "The backup file content was not sent.",
    "محتوای Base64 فایل بکاپ معتبر نیست.": "The backup file's Base64 content is not valid.",
    "مسیر API پیدا نشد.": "API route not found.",
    "نام کاربری یا رمز عبور نادرست است.": "The username or password is incorrect.",
    "نشست معتبر نیست. لطفاً دوباره وارد شوید.": "The session is not valid. Please sign in again.",
    "هدر محافظت CSRF ارسال نشده است.": "The CSRF protection header is missing.",
    "هدر Origin معتبر نیست.": "The Origin header is not valid.",
    "این سکرت MTProto قبلاً برای کاربر دیگری استفاده شده است.": "This MTProto secret is already used by another user.",
    "کاربر اصلی": "Primary user",
    "آدرس شنود باید یک IP معتبر باشد؛ مثلاً 0.0.0.0 یا ::": "Listen address must be a valid IP; e.g. 0.0.0.0 or ::",
    "آدرس عمومی (دامنه یا IP) هنوز تنظیم نشده است. از بخش «دسترسی و دامنه» آن را مشخص کنید.": "The public address (domain or IP) is not set yet. Set it in the \"Access & domain\" section.",
    "این شناسهٔ کاربر MTProto قبلاً استفاده شده است.": "This MTProto user ID is already used.",
    "اینباند معتبر نیست.": "The inbound is not valid.",
    "برای تانل MTProto فقط اوتباند SOCKS5 پشتیبانی می‌شود.": "For MTProto tunneling only a SOCKS5 outbound is supported.",
    "برای رمز اوتباند، نام کاربری آن را هم وارد کنید.": "To set an outbound password, enter its username as well.",
    "برای فعال‌سازی Ad Tag، شناسه یا لینک کانال تلگرام را هم وارد کنید.": "To enable Ad Tag, also enter the Telegram channel ID or link.",
    "برای نمایش کانال در تلگرام باید Ad Tag را از ربات @MTProxybot بگیرید و در ویرایش اینباند وارد کنید.": "To show the channel in Telegram, get an Ad Tag from the @MTProxybot bot and enter it in Edit inbound.",
    "پروتکل اینباند پس از ساخت قابل تغییر نیست؛ یک اینباند جدید بسازید.": "The inbound protocol cannot be changed after creation; create a new inbound.",
    "پروتکل باید socks5 یا mtproto باشد.": "Protocol must be socks5 or mtproto.",
    "پورت": "Port",
    "پورت اینباند": "Inbound port",
    "تاریخ و ساعت انقضای کاربر معتبر نیست.": "The user's expiry date and time is not valid.",
    "تولید سکرت یکتا ناموفق بود؛ دوباره تلاش کنید.": "Failed to generate a unique secret; try again.",
    "تولید شناسهٔ کاربر یکتا ناموفق بود؛ دوباره تلاش کنید.": "Failed to generate a unique user ID; try again.",
    "تولید نام کاربری یکتا ناموفق بود؛ دوباره تلاش کنید.": "Failed to generate a unique username; try again.",
    "حالت اتصال باید direct یا tunnel باشد.": "Connection mode must be direct or tunnel.",
    "حالت انتقال MTProto معتبر نیست.": "The MTProto transport mode is not valid.",
    "رمز عبور کاربر SOCKS5 حداکثر ۱۲۸ کاراکتر می‌تواند باشد.": "The SOCKS5 user password can be at most 128 characters.",
    "رمز عبور کاربر SOCKS5 کاراکتر غیرمجاز دارد.": "The SOCKS5 user password contains invalid characters.",
    "رمز عبور کاربر SOCKS5 نمی‌تواند خالی باشد.": "The SOCKS5 user password cannot be empty.",
    "شناسهٔ کاربر MTProto معتبر نیست.": "The MTProto user ID is not valid.",
    "کاربر": "User",
    "کاربر پروکسی مورد نظر پیدا نشد.": "Proxy user not found.",
    "کانال تبلیغاتی از طریق Ad Tag فعال است.": "The ad channel is active via Ad Tag.",
    "محدودیت حجم مصرفی باید عدد صحیح و نامنفی بر حسب بایت باشد (۰ = نامحدود).": "The data limit must be a non-negative integer in bytes (0 = unlimited).",
    "محدودیت حجم مصرفی بیش از حد مجاز است.": "The data limit is too large.",
    "نام کاربر کاراکتر غیرمجاز دارد.": "The user name contains invalid characters.",
    "نام کاربر نمی‌تواند خالی باشد.": "The user name cannot be empty.",
    "نام کاربری یا رمز اوتباند کاراکتر غیرمجاز دارد.": "The outbound username or password contains invalid characters.",
    "نام کاربری SOCKS5 باید ۱ تا ۶۴ کاراکتر و فقط شامل حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط باشد.": "The SOCKS5 username must be 1 to 64 characters and contain only English letters, digits, dot, hyphen and underscore.",
    "نوع اوتباند باید socks5 یا http باشد.": "Outbound type must be socks5 or http.",
    "این نام کاربری رزرو شده است.": "This username is reserved.",
    "این نام کاربری قبلاً ثبت شده است.": "This username is already registered.",
    "رمز عبور باید حداقل ۸ کاراکتر باشد.": "The password must be at least 8 characters.",
    "رمز عبور بیش از حد طولانی است.": "The password is too long.",
    "نام کاربری باید ۳ تا ۳۲ کاراکتر و شامل حروف کوچک انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.": "The username must be 3 to 32 characters and contain lowercase English letters, digits, dot, hyphen or underscore.",
    "بکاپ مورد نظر پیدا نشد.": "Backup not found.",
    "تعداد بکاپ‌های نگهداری‌شده باید بین ۱ تا ۱۰۰ باشد.": "The number of retained backups must be between 1 and 100.",
    "فاصله بکاپ خودکار باید بین ۱ تا ۱۶۸ ساعت باشد.": "The automatic backup interval must be between 1 and 168 hours.",
    "فایل انتخاب‌شده یک بکاپ ProxyGate نیست.": "The selected file is not a ProxyGate backup.",
    "فایل بکاپ روی دیسک موجود نیست.": "The backup file is not available on disk.",
    "فایل بکاپ معتبر نیست یا حجم آن بیش از حد مجاز است.": "The backup file is not valid or its size exceeds the allowed limit.",
    "نام فایل بکاپ معتبر نیست.": "The backup file name is not valid.",
    "بدنه درخواست باید JSON معتبر باشد.": "The request body must be valid JSON.",
    "حجم بدنه درخواست بیش از حد مجاز است.": "The request body is too large.",
    "درخواست ناقص بود.": "The request was incomplete.",
    "راه‌اندازی موتور پروکسی ناموفق بود.": "Failed to start the proxy engine.",
    "هیچ کاربر فعالی برای این اینباند وجود ندارد؛ برای اجرای موتور حداقل یک کاربر فعال بسازید.": "There are no active users for this inbound; create at least one active user to run the engine.",
    "دامنه معتبر نیست.": "The domain is not valid.",
    "سکرت MTProto باید دقیقاً ۳۲ کاراکتر هگز باشد.": "The MTProto secret must be exactly 32 hex characters.",
    "آی‌پی عمومی معتبر نیست.": "The public IP is not valid.",
    "پسوند دامنه معتبر نیست.": "The domain suffix is not valid.",
    "دامنه باید فقط نام دامنه باشد؛ مثلاً panel.example.com": "The domain must be only a domain name; e.g. panel.example.com",
    "دامنه باید کامل باشد؛ مثلاً panel.example.com": "The domain must be complete; e.g. panel.example.com",
    "شناسه کانال تلگرام معتبر نیست؛ مثلاً @my_channel یا https://t.me/my_channel": "The Telegram channel ID is not valid; e.g. @my_channel or https://t.me/my_channel",
    "فقط کانال عمومی قابل ثبت است؛ لینک دعوت خصوصی پشتیبانی نمی‌شود.": "Only public channels can be registered; private invite links are not supported.",
    "لینک کانال عمومی مثل t.me/channelname وارد کنید.": "Enter a public channel link such as t.me/channelname.",
    "هیچ کاربر فعال MTProto برای ساخت تنظیمات Telemt وجود ندارد.": "There is no active MTProto user to build the Telemt configuration.",
    "Ad Tag باید دقیقاً ۳۲ کاراکتر هگز باشد (خروجی ربات @MTProxybot).": "Ad Tag must be exactly 32 hex characters (output of the @MTProxybot bot).",
    "Ad Tag همه‌صفر اثری ندارد؛ مقدار واقعی دریافتی از @MTProxybot را وارد کنید.": "An all-zero Ad Tag has no effect; enter the real value received from @MTProxybot.",
    "ساختار فایل بکاپ معتبر نیست (اطلاعات مدیر اصلی ناقص است).": "The backup file structure is not valid (owner information is incomplete).",
    "ساختار فایل بکاپ معتبر نیست.": "The backup file structure is not valid.",
    "نسخه فایل بکاپ با این پنل سازگار نیست.": "The backup file version is not compatible with this panel.",
    "توکن ربات تنظیم نشده است.": "Bot token is not set.",
    "توکن ربات تلگرام نامعتبر است.": "The Telegram bot token is invalid.",
    "ربات در جای دیگری در حال اجراست یا Webhook فعال دارد.": "The bot is running elsewhere or has an active webhook.",
    "محدودیت نرخ تلگرام؛ کمی بعد دوباره تلاش می‌شود.": "Telegram rate limit; retrying shortly.",
    "مهلت ارتباط با Telegram API تمام شد.": "The Telegram API request timed out.",
    "مسیر فایل در تلگرام پیدا نشد.": "File path not found in Telegram.",
    "سرویس بکاپ در دسترس نیست.": "Backup service is unavailable.",
    "کاربران": "Users",
    "فهرست کاربران پروکسی همهٔ اینباندها و ساخت کاربر جدید": "List of proxy users across all inbounds and create a new user",
    "برای ورود، نام کاربری و رمز عبور خود را وارد کنید. مدیر اصلی نام کاربری مدیر اصلی (پیش‌فرض admin) و مدیران فرعی نام کاربری خود را وارد می‌کنند.": "Enter your username and password to sign in. The owner enters the owner username (admin by default) and sub-admins enter their own username.",
    "برای مدیر اصلی نام کاربری مدیر اصلی (پیش‌فرض admin) را وارد کنید.": "For the owner, enter the owner username (admin by default).",
    "۳ تا ۳۲ کاراکتر؛ حروف کوچک انگلیسی، عدد، نقطه، خط تیره و زیرخط. با همین نام کاربری و رمز عبور وارد پنل شوید.": "3 to 32 characters: lowercase English letters, digits, dot, hyphen and underscore. Use this username and password to sign in to the panel.",
    "این لینک‌ها مسیر محرمانهٔ پنل را در خود دارند؛ آن‌ها را فقط با مدیران مورد اعتماد به اشتراک بگذارید. ورود مدیر اصلی و مدیران فرعی با نام کاربری و رمز عبور انجام می‌شود.": "These links contain the panel's secret path; share them only with trusted admins. The owner and sub-admins sign in with a username and password.",
    "در حال بارگذاری پنل…": "Loading panel…",
    "همهٔ کاربران پروکسی اینباندها یک‌جا؛ می‌توانید جستجو و فیلتر کنید، کاربر جدید بسازید و لینک اتصال، اعتبارنامه، وضعیت و محدودیت‌های هر کاربر را مدیریت کنید.": "All proxy users of every inbound in one place; search and filter, create a new user, and manage each user's connection link, credentials, status and limits.",
    "کاربر جدید": "New user",
    "برای ساخت کاربر پروکسی، ابتدا یک اینباند SOCKS5 یا MTProto بسازید. هر اینباند پورت و پروتکل مخصوص خود را دارد و کاربران پروکسی زیر آن ساخته می‌شوند.": "To create a proxy user, first create a SOCKS5 or MTProto inbound. Each inbound has its own port and protocol, and proxy users are created under it.",
    "هنوز کاربر پروکسی ساخته نشده است": "No proxy users have been created yet",
    "در این اینباندها هنوز کاربر پروکسی ساخته نشده است. برای شروع، اولین کاربر را بسازید تا اعتبارنامه و لینک اتصال او ساخته شود.": "No proxy users have been created in these inbounds yet. To get started, create the first user so their credentials and connection link are generated.",
    "جستجو": "Search",
    "نام کاربر، نام کاربری یا نام اینباند…": "User name, username or inbound name…",
    "همهٔ اینباندها": "All inbounds",
    "همهٔ وضعیت‌ها": "All statuses",
    "محدودیت‌ها": "Limits",
    "کاربری با این فیلترها پیدا نشد.": "No users match these filters.",
    "پاک‌کردن فیلترها": "Clear filters",
    "افزودن کاربر پروکسی": "Add proxy user",
    "کاربر جدید زیر این اینباند ساخته می‌شود. اینباندهایی که ظرفیتشان تکمیل شده در این فهرست نمایش داده نمی‌شوند.": "The new user is created under this inbound. Inbounds that have reached their capacity are not shown in this list.",
    "ابتدا یک اینباند بسازید.": "Create an inbound first.",
    "ظرفیت کاربران پروکسی همهٔ اینباندها تکمیل است؛ از «ویرایش» اینباند حداکثر کاربران را افزایش دهید.": "All inbounds have reached their proxy user capacity; increase the maximum users via an inbound's \"Edit\".",
    "هنوز کاربری برای این اینباند ساخته نشده است.": "No user has been created for this inbound yet.",
    "آی‌پی سرور": "Server IP",
    "خالی = نمایش نام کاربری": "Empty = show username",
    "اگر خالی بماند، نام کاربری به‌عنوان نام نمایشی در پنل و برچسب لینک اتصال نمایش داده می‌شود.": "If left empty, the username is shown as the display name in the panel and connection link label.",
    "لاگ‌های پنل": "Panel logs",
    "آخرین لاگ‌ها": "Recent logs",
    "همهٔ لاگ‌ها": "All logs",
    "هنوز لاگی ثبت نشده است.": "No logs have been recorded yet.",
    "در این دسته لاگی ثبت نشده است.": "No logs have been recorded in this category.",
    "لاگ": "Log",
    "جدیدترین لاگ‌ها در بالا نمایش داده می‌شوند": "Newest logs are shown first",
    "لاگ‌های مدیریتی و امنیتی پنل (حداکثر ۲۰۰ مورد آخر نمایش داده می‌شود). ورودهای ناموفق، تغییرات اینباندها، بکاپ‌ها و تنظیمات همگی ثبت می‌شوند.": "Administrative and security logs of the panel (the latest 200 entries are shown). Failed logins and changes to inbounds, backups and settings are all recorded.",
    "مدیریت اینباندها و مشاهده بکاپ‌ها، تنظیمات و لاگ‌ها": "Manage inbounds and view backups, settings and logs",
    "راهنمای ساخت و اتصال دامنه": "Domain setup and connection guide",
    "در سرویس‌دهندهٔ دامنه (DNS) خود، برای دامنه یا زیردامنهٔ دلخواه یک رکورد A (برای IPv4) یا AAAA (برای IPv6) بسازید که به IP عمومی همین سرور اشاره کند؛ مثلاً": "At your domain (DNS) provider, create an A (for IPv4) or AAAA (for IPv6) record for your domain or subdomain pointing to this server's public IP; e.g.",
    "کمی صبر کنید تا رکورد DNS منتشر شود (معمولاً چند دقیقه تا چند ساعت طول می‌کشد).": "Wait a little for the DNS record to propagate (usually a few minutes to a few hours).",
    "در فرم روبه‌رو، دامنه را در کادر «دامنهٔ پنل» وارد کنید، در صورت تمایل HTTPS خودکار را فعال کنید و ذخیره بزنید.": "In the form, enter the domain in the \"Panel domain\" field, enable automatic HTTPS if you want, and save.",
    "دامنه باید به IP سرور اشاره کند. اعمال تنظیمات SSL ممکن است چند ثانیه طول بکشد. با فعال‌بودن SSL، ورود با IP غیرفعال می‌شود، پنل فقط از طریق دامنه روی همین پورت پنل در دسترس است و لینک‌های اتصال اینباندها هم از دامنه استفاده می‌کنند.": "The domain must point to the server IP. Applying SSL settings may take a few seconds. With SSL enabled, IP sign-in is disabled, the panel is only available through the domain on this same panel port, and inbound connection links also use the domain.",
    "— گواهی Let's Encrypt به‌صورت خودکار صادر و تمدید می‌شود و پنل از طریق HTTPS روی پورت پنل در دسترس قرار می‌گیرد.": "— a Let's Encrypt certificate is issued and renewed automatically and the panel becomes available over HTTPS on the panel port.",
    "پس از ذخیره، ورود به پنل را از این لینک آزمایش کنید:": "After saving, test signing in to the panel via this link:",
    "خروج از سایر نشست‌ها": "Sign out of other sessions",
    "تنظیمات پنل": "Panel settings",
    "نام کاربری و رمز عبور مدیر اصلی": "Owner username and password",
    "نشست فعلی": "Current session",
    "۳ تا ۳۲ کاراکتر شامل حروف کوچک انگلیسی، عدد، نقطه، خط تیره یا زیرخط. برای ورود باید همین نام کاربری را در کادر نام کاربری وارد کنید.": "3 to 32 characters: lowercase English letters, digits, dot, hyphen and underscore. To sign in, enter this same username in the username field.",
    "آخرین فعالیت:": "Last activity:",
    "اطلاعات ورود فعلی پنل؛ نام کاربری و رمز عبور هر دو از همین‌جا قابل تغییرند": "Current panel sign-in details; both the username and password can be changed here",
    "اطلاعات ورود مدیر اصلی ذخیره شد. سایر نشست‌های مدیر اصلی خارج شدند.": "Owner sign-in details saved. Other owner sessions were signed out.",
    "برای تأیید تغییر، رمز عبور فعلی را وارد کنید.": "Enter your current password to confirm the change.",
    "برای ذخیرهٔ نام کاربری جدید یا رمز عبور جدید، رمز عبور فعلی خود را وارد کنید.": "To save a new username or a new password, enter your current password.",
    "برای ورود باید نام کاربری را وارد کنید.": "You must enter a username to sign in.",
    "برای ورود، نام کاربری و رمز عبور خود را وارد کنید و نام کاربری مدیر اصلی را وارد کنید؛ مدیران فرعی نام کاربری خود را وارد می‌کنند.": "Enter your username and password to sign in; the owner enters the owner username and sub-admins enter their own username.",
    "بین ۱ تا ۱۲۰ دقیقه؛ پس از تلاش‌های ناموفق بیش از حد، ورود از آن IP موقتاً مسدود می‌شود. پیش‌فرض ۱۰ دقیقه.": "Between 1 and 120 minutes; after too many failed attempts, sign-in from that IP is temporarily blocked. The default is 10 minutes.",
    "بین ۱ تا ۷۲۰ ساعت (پیش‌فرض ۱۶۸ ساعت = ۷ روز). برای ورودهای جدید اعمال می‌شود.": "Between 1 and 720 hours (default 168 hours = 7 days). Applies to new sign-ins.",
    "بین ۳ تا ۲۰ تلاش ناموفق از یک IP؛ پیش‌فرض ۸.": "Between 3 and 20 failed attempts from one IP; the default is 8.",
    "تغییر تنظیمات پنل": "Panel settings changed",
    "تغییر نام کاربری مدیر اصلی": "Owner username changed",
    "تنظیمات": "Settings",
    "تنظیمات پنل ذخیره شد.": "Panel settings saved.",
    "حداقل ۸ کاراکتر. اگر نمی‌خواهید رمز عبور تغییر کند، این کادر را خالی بگذارید.": "At least 8 characters. Leave this field empty if you do not want to change the password.",
    "حداکثر تلاش ناموفق ورود": "Maximum failed sign-in attempts",
    "حداکثر تلاش ناموفق ورود باید بین ۳ تا ۲۰ باشد.": "Maximum failed sign-in attempts must be between 3 and 20.",
    "خروج از سایر نشست‌ها همهٔ نشست‌های دیگر این حساب را در دستگاه‌ها و مرورگرهای دیگر می‌بندد؛ نشست فعلی شما باقی می‌ماند.": "Signing out of other sessions closes all other sessions of this account on other devices and browsers; your current session stays active.",
    "ذخیرهٔ تنظیمات": "Save settings",
    "ذخیرهٔ نام کاربری و رمز عبور": "Save username and password",
    "رمز عبور به‌صورت هش نگهداری می‌شود و قابل نمایش نیست؛ برای تغییر رمز، رمز جدید را وارد کنید. برای هر تغییر، وارد کردن رمز عبور فعلی لازم است. با تغییر نام کاربری یا رمز عبور، سایر نشست‌های فعال مدیر اصلی خارج می‌شوند و نشست فعلی شما باقی می‌ماند.": "The password is stored hashed and cannot be displayed; to change it, enter a new password. Every change requires your current password. Changing the username or password signs out other active owner sessions and keeps your current session.",
    "رمز عبور فعلی (برای تأیید تغییر)": "Current password (to confirm the change)",
    "سایر نشست‌ها خارج شدند.": "Other sessions were signed out.",
    "فقط مدیر اصلی می‌تواند نام کاربری و رمز عبور پنل را ببیند و تغییر دهد.": "Only the owner can view and change the panel username and password.",
    "فقط مدیران با دسترسی تغییر تنظیمات می‌توانند این مقادیر را ذخیره کنند.": "Only admins with permission to change settings can save these values.",
    "مخصوص مدیر اصلی": "Owner only",
    "مدت اعتبار نشست (ساعت)": "Session lifetime (hours)",
    "مدت اعتبار نشست باید بین ۱ تا ۷۲۰ ساعت باشد.": "Session lifetime must be between 1 and 720 hours.",
    "مدت قفل‌شدن ورود (دقیقه)": "Sign-in lockout duration (minutes)",
    "مدت قفل‌شدن ورود باید بین ۱ تا ۱۲۰ دقیقه باشد.": "Sign-in lockout duration must be between 1 and 120 minutes.",
    "نام کاربری فعلی مدیر اصلی": "Current owner username",
    "نام کاربری مدیر اصلی ذخیره شد. سایر نشست‌های مدیر اصلی خارج شدند.": "Owner username saved. Other owner sessions were signed out.",
    "نشست": "Session",
    "نشست فعالی پیدا نشد.": "No active session found.",
    "نشست‌های فعال شما": "Your active sessions",
    "نشست‌های ورود فعلی این حساب و امکان خروج از بقیه": "Current sign-in sessions of this account and option to sign out the rest",
    "ورود:": "Signed in:",
    "همهٔ نشست‌های دیگر این حساب بسته شوند؟ نشست فعلی شما باقی می‌ماند و دستگاه‌های دیگر باید دوباره وارد شوند.": "Close all other sessions of this account? Your current session stays active and other devices must sign in again.",
    "هیچ تغییری برای ذخیره وارد نشده است.": "No changes have been entered to save.",
    "خالی = بدون تغییر رمز": "Empty = keep password unchanged",
    "فقط مدیر اصلی می‌تواند نام کاربری و رمز عبور را تغییر دهد.": "Only the owner can change the username and password.",
    "نام کاربری معتبر نیست.": "The username is not valid.",
    "این نام کاربری قبلاً برای یک مدیر فرعی ثبت شده است.": "This username is already registered for a sub-admin.",
    "امنیت نشست و ورود، و حساب مدیر اصلی": "Session and sign-in security, and owner account",
    "مدت اعتبار نشست، محدودیت تلاش‌های ورود و اطلاعات ورود مدیر اصلی.": "Session lifetime, sign-in attempt limits and owner sign-in details.",
    "امنیت نشست و ورود": "Session and sign-in security",
    "مدت اعتبار نشست و محدودیت تلاش‌های ورود": "Session lifetime and sign-in attempt limits",
    "ساخت رمز رندوم": "Generate random password",
    "پردازنده (CPU)": "Processor (CPU)",
    "حافظه (RAM)": "Memory (RAM)",
    "دیسک": "Disk",
    "مصرف منابع سرور": "Server resource usage",
    "مصرف لحظه‌ای پردازنده، حافظه و دیسک": "Live processor, memory and disk usage",
    "نیازی به وارد کردن عبارت عبور نیست؛ فایل بکاپ با کلید داخلی همین سرور رمزگشایی می‌شود. فایل‌هایی که با سرور دیگری ساخته شده باشند قابل بازیابی نیستند.": "No passphrase is needed; the backup file is decrypted with this server's internal key. Files created by another server cannot be restored.",
    "بکاپ شامل تنظیمات پنل، مدیران، اینباندها، کاربران پروکسی، کلیدها و اعتبارنامه‌ها است و با الگوریتم AES-256-GCM و کلید داخلی همین سرور رمزگذاری می‌شود. فایل خروجی با پسوند": "The backup includes panel settings, admins, inbounds, proxy users, keys and credentials and is encrypted with AES-256-GCM using this server's internal key. The output file has the extension",
    "است و بازیابی آن نیازی به وارد کردن رمز ندارد؛ فقط باید با همین سرور ساخته شده باشد.": "and restoring it does not require entering a password; it only has to be created with this same server.",
    "ورود به پنل با نام کاربری و رمز عبور انجام می‌شود؛ مدیر اصلی با نام کاربری مدیر اصلی (پیش‌فرض admin) و مدیران فرعی با نام کاربری خود وارد می‌شوند. همهٔ مدیران فرعی نقش «مدیر» دارند و به همهٔ بخش‌های پنل به‌جز تغییرات حساب مدیر اصلی دسترسی دارند. مدیران فرعی را می‌توان از همین صفحه یا از ربات تلگرام ساخت.": "Signing in to the panel uses a username and password; the owner signs in with the owner username (admin by default) and sub-admins enter their own username. All sub-admins have the \"Admin\" role and can access every panel section except owner account changes. Sub-admins can be created on this page or from the Telegram bot.",
    "مدیریت ربات برای بکاپ، بازیابی و ساخت کاربر پروکسی و مدیر": "Manage the bot for backups, restore, and creating proxy users and admins",
    "مدیریت مدیران فرعی پنل": "Manage panel sub-admins",
    "فایل بکاپ با کلید رمزنگاری این سرور سازگار نیست یا فایل آسیب دیده است.": "The backup file is not compatible with this server's encryption key or the file is corrupted.",
    "آمار": "Stats",
    "آمار مصرف ترافیک": "Traffic usage stats",
    "مصرف ترافیک روزانه و هفتگی اینباندها": "Daily and weekly traffic usage of inbounds",
    "امروز": "Today",
    "۷ روز اخیر": "Last 7 days",
    "۳۰ روز اخیر": "Last 30 days",
    "کل دوره": "All time",
    "مصرف روزانه": "Daily usage",
    "مصرف هفتگی": "Weekly usage",
    "آپلینک": "Upload",
    "دانلینک": "Download",
    "نمودار مصرف ترافیک": "Traffic usage chart",
    "ثبت آمار از": "Tracking since",
    "هنوز آماری ثبت نشده است.": "No traffic recorded yet.",
    "روزها و هفته‌ها بر اساس ساعت هماهنگ جهانی (UTC) محاسبه می‌شوند و هفته‌ها از دوشنبه شروع می‌شوند. آمار ترافیک برای موتور MTProto در دسترس نیست و این بخش فقط ترافیک اینباندهای SOCKS5 را نشان می‌دهد.": "Days and weeks are calculated in Coordinated Universal Time (UTC) and weeks start on Monday. Traffic statistics are not available for the MTProto engine, so this section only shows SOCKS5 inbound traffic.",
    "حداقل ۸ کاراکتر. با دکمهٔ بالا یک رمز رندوم ۸ کاراکتری ساخته و در هر دو کادر رمز جدید و تکرار آن گذاشته می‌شود. اگر نمی‌خواهید رمز عبور تغییر کند، این کادر را خالی بگذارید.": "At least 8 characters. The button above generates a random 8-character password and fills both the new password and confirmation fields. Leave this field empty if you do not want to change the password.",
    "رمز جدید باید حداقل ۸ کاراکتر و شامل حروف و اعداد باشد. با دکمهٔ «ساخت رمز رندوم» می‌توانید یک رمز تصادفی ۸ کاراکتری بسازید که در هر دو کادر رمز جدید و تکرار آن قرار می‌گیرد. پس از تغییر رمز، سایر نشست‌های فعال شما خارج می‌شوند و نشست فعلی باقی می‌ماند.": "The new password must be at least 8 characters and include letters and numbers. Use the \"Generate random password\" button to create a random 8-character password and fill both the new password and confirmation fields. After changing the password, your other active sessions are signed out and the current session stays signed in.",
    "ربات تلگرام با روش Long Polling کار می‌کند و به سرور یا Webhook اضافه نیاز ندارد. فقط شناسه‌های چت تعریف‌شده در فهرست مدیران اجازهٔ استفاده از ربات و دکمه‌های شیشه‌ای آن را دارند؛ پیام سایر افراد با نمایش Chat ID آن‌ها رد می‌شود.": "The Telegram bot uses long polling and needs no extra server or webhook. Only chat IDs listed in the admins list may use the bot and its inline buttons; messages from anyone else are rejected with their Chat ID shown.",
    "راهنمای استفاده از ربات": "Bot usage guide",
    "همهٔ کارها با دکمه‌های شیشه‌ای انجام می‌شود؛ نیازی به حفظ‌کردن دستور نیست": "Everything is done with inline buttons; there is no need to memorize commands",
    "در چت ربات دکمهٔ «منو» را بزنید یا هر پیامی بفرستید تا منوی دکمه‌های شیشه‌ای باز شود؛ فقط چت‌های مدیر مجاز به ربات دسترسی دارند.": "In the bot chat, tap the Menu button or send any message to open the inline-button menu; only authorized admin chats can use the bot.",
    "«وضعیت سامانه»:": "\"System status\":",
    "وضعیت پنل، اینباندها و مدیران را همراه با مصرف لحظه‌ای پردازنده (CPU)، حافظه (RAM) و دیسک سرور نشان می‌دهد.": "Shows the panel, inbounds and admins along with live server processor (CPU), memory (RAM) and disk usage.",
    "«ساخت کاربر پروکسی»:": "\"Create proxy user\":",
    "اینباند، نام نمایشی، نام کاربری، رمز عبور، محدودیت حجم، تاریخ انقضا و تعداد دستگاه را مرحله‌به‌مرحله می‌پرسد و لینک اتصال را تحویل می‌دهد.": "Asks for the inbound, display name, username, password, data limit, expiry date and device limit step by step, and returns the connection link.",
    "«ساخت مدیر پنل»:": "\"Create panel admin\":",
    "مدیر جدید را با نام کاربری و رمز عبور دلخواه یا رمز رندوم می‌سازد؛ نقش همهٔ مدیران «مدیر» است. «مدیران پنل» فهرست مدیران را نشان می‌دهد.": "Creates a new admin with a custom username and password or a random password; every admin has the \"Admin\" role. \"Panel admins\" shows the admin list.",
    "«ساخت بکاپ»:": "\"Create backup\":",
    "یک بکاپ رمزگذاری‌شده می‌سازد و فایل": "Creates an encrypted backup and sends the file",
    "را در همان چت می‌فرستد.": "in the same chat.",
    "«بازیابی بکاپ»:": "\"Restore backup\":",
    "این دکمه را بزنید و سپس فایل": "Tap this button and then send the",
    "را در چت ارسال کنید؛ بازیابی بدون نیاز به عبارت عبور انجام می‌شود.": "file in the chat; restoring needs no passphrase.",
    "«Chat ID من»:": "\"My Chat ID\":",
    "شناسهٔ چت شما را نشان می‌دهد تا در فهرست مدیران مجاز قرار بگیرد.": "Shows your chat ID so it can be added to the authorized admins list.",
    "در هر مرحله از ساخت کاربر یا مدیر می‌توانید با دکمهٔ «انصراف» عملیات را لغو کنید. پیام‌های حاوی رمز عبور پس از پردازش حذف می‌شوند، اما بهتر است مدیر جدید را وادار کنید رمز خود را در پنل تغییر دهد.": "At any step of creating a user or admin you can cancel with the \"Cancel\" button. Messages containing passwords are deleted after processing, but it is better to make new admins change their password in the panel."
  };

  // Placeholder patterns: [{ fa: '... {0} ...', en: '... {0} ...' }, ...]
  const PATTERN_SOURCE = [
    {
      "fa": "نسخه {0}",
      "en": "Version {0}"
    },
    {
      "fa": "— وضعیت: {0}؛ تا صفرکردن مصرف یا تمدید، دسترسی این کاربر مسدود است.",
      "en": "— Status: {0}; until usage is reset or the user is renewed, this user's access is blocked."
    },
    {
      "fa": "· انقضا: {0}",
      "en": "· Expires: {0}"
    },
    {
      "fa": "· حالت انتقال: {0}{1}",
      "en": "· Transport mode: {0}{1}"
    },
    {
      "fa": "(حدود {0} دقیقه دیگر تلاش کنید)",
      "en": "(try again in about {0} minutes)"
    },
    {
      "fa": "{0} — برای تغییر فایل کلیک کنید",
      "en": "{0} — click to change the file"
    },
    {
      "fa": "{0} · توسط {1}",
      "en": "{0} · by {1}"
    },
    {
      "fa": "{0} اینباند فعال در تنظیمات",
      "en": "{0} inbounds enabled in settings"
    },
    {
      "fa": "· {0} خطا",
      "en": "· {0} errors"
    },
    {
      "fa": "{0} شناسه",
      "en": "{0} IDs"
    },
    {
      "fa": "{0} شناسهٔ چت",
      "en": "{0} chat IDs"
    },
    {
      "fa": "{0} فعال از {1}",
      "en": "{0} active of {1}"
    },
    {
      "fa": "{0} مسدود",
      "en": "{0} blocked"
    },
    {
      "fa": "{0} مگابایت",
      "en": "{0} MB"
    },
    {
      "fa": "{0} نسخهٔ آخر",
      "en": "{0} recent backups"
    },
    {
      "fa": "آپلینک {0} · دانلینک {1}",
      "en": "Upload {0} · Download {1}"
    },
    {
      "fa": "ارسال پیام آزمایشی ناموفق بود: {0}",
      "en": "Sending the test message failed: {0}"
    },
    {
      "fa": "از {0} (باقی‌مانده {1})",
      "en": "of {0} (remaining {1})"
    },
    {
      "fa": "از {0}",
      "en": "of {0}"
    },
    {
      "fa": "افزودن کاربر پروکسی — {0}",
      "en": "Add proxy user — {0}"
    },
    {
      "fa": "اما ارسال به تلگرام ناموفق بود: {0}",
      "en": "but sending to Telegram failed: {0}"
    },
    {
      "fa": "انقضا: {0}",
      "en": "Expires: {0}"
    },
    {
      "fa": "این اینباند فقط نقش کانتینر را دارد و نام کاربری، رمز عبور یا سکرت روی خود آن ذخیره نمی‌شود. {0} هر کاربر اعتبارنامه و لینک اتصال مستقل خود را دارد و موتور پروکسی فقط وقتی اجرا می‌شود که حداقل یک کاربر فعال وجود داشته باشد. برای SOCKS5 همیشه احراز هویت نام کاربری/رمز اجباری است و برای MTProto برای هر کاربر یک سکرت ۳۲ کاراکتری جداگانه ساخته می‌شود.",
      "en": "This inbound only acts as a container and does not store a username, password or secret itself. {0} Each user has independent credentials and a connection link, and the proxy engine only runs when at least one active user exists. SOCKS5 always requires username/password authentication, and for MTProto a separate 32-character secret is generated for each user."
    },
    {
      "fa": "اینباند «{0}» ({1} روی پورت {2}) متوقف و برای همیشه حذف شود؟ لینک‌های اتصال آن از کار می‌افتند و این عملیات قابل بازگشت نیست.",
      "en": "Should the inbound \"{0}\" ({1} on port {2}) be stopped and permanently deleted? Its connection links will stop working and this action cannot be undone."
    },
    {
      "fa": "برای {0} مدیر تلگرام ارسال شد.",
      "en": "was sent to {0} Telegram admins."
    },
    {
      "fa": "برای شروع، یک پروکسی SOCKS5 یا MTProto با پورت اختصاصی بسازید. {0}",
      "en": "To get started, create a SOCKS5 or MTProto proxy on a dedicated port. {0}"
    },
    {
      "fa": "بکاپ با موفقیت بازیابی شد ({0} اینباند و {1} مدیر فرعی). همهٔ نشست‌ها خارج شدند؛ لطفاً با اطلاعات کاربری داخل بکاپ دوباره وارد شوید.{2}",
      "en": "Backup restored successfully ({0} inbounds and {1} sub-admins). All sessions were signed out; please sign in again with the credentials inside the backup.{2}"
    },
    {
      "fa": "پیام آزمایشی با موفقیت برای {0} مدیر تلگرام ارسال شد.",
      "en": "Test message sent successfully to {0} Telegram admins."
    },
    {
      "fa": "پیام آزمایشی برای {0} مدیر ارسال شد، اما برای {1} مدیر ناموفق بود: {2}",
      "en": "Test message was sent to {0} admins, but failed for {1} admins: {2}"
    },
    {
      "fa": "تمام تنظیمات، مدیران، اینباندها و کاربران پروکسی فعلی با محتوای فایل «{0}» جایگزین می‌شوند و از حساب خارج خواهید شد. ادامه می‌دهید؟",
      "en": "All current settings, admins, inbounds and proxy users will be replaced with the content of the file \"{0}\" and you will be signed out. Continue?"
    },
    {
      "fa": "تولید مجدد اعتبارنامه {0}",
      "en": "Regenerate credentials {0}"
    },
    {
      "fa": "حجم: {0} از {1} (باقی‌مانده {2})",
      "en": "Data: {0} of {1} (remaining {2})"
    },
    {
      "fa": "حداکثر {0} کاربر همزمان",
      "en": "Up to {0} concurrent users"
    },
    {
      "fa": "حذف {0}",
      "en": "Delete {0}"
    },
    {
      "fa": "حساب مدیر «{0}» غیرفعال شود؟ همهٔ نشست‌های فعال این مدیر خارج می‌شوند و تا فعال‌سازی دوباره نمی‌تواند وارد شود.",
      "en": "Disable the admin account \"{0}\"? All active sessions of this admin will be signed out and they cannot sign in until re-enabled."
    },
    {
      "fa": "خوش آمدید، {0}",
      "en": "Welcome, {0}"
    },
    {
      "fa": "دامنه: {0}",
      "en": "Domain: {0}"
    },
    {
      "fa": "دانلود بکاپ ناموفق بود (کد {0}).",
      "en": "Backup download failed (code {0})."
    },
    {
      "fa": "درخواست با خطا مواجه شد (کد {0}).",
      "en": "Request failed (code {0})."
    },
    {
      "fa": "رمز {0} حرفی رندوم ساخته شد.",
      "en": "Random {0}-character password generated."
    },
    {
      "fa": "رمز عبور SOCKS5 کاربر «{0}» دوباره تولید می‌شود و اتصال‌های قبلی او با رمز قدیمی قطع خواهند شد. ادامه می‌دهید؟",
      "en": "The SOCKS5 password of user \"{0}\" will be regenerated and their previous connections with the old password will be disconnected. Continue?"
    },
    {
      "fa": "سکرت MTProto کاربر «{0}» دوباره تولید می‌شود و لینک‌های اتصال قبلی او دیگر کار نمی‌کنند. ادامه می‌دهید؟",
      "en": "The MTProto secret of user \"{0}\" will be regenerated and their previous connection links will stop working. Continue?"
    },
    {
      "fa": "صفرکردن مصرف {0}",
      "en": "Reset usage {0}"
    },
    {
      "fa": "ظرفیت: {0} از {1}",
      "en": "Capacity: {0} of {1}"
    },
    {
      "fa": "فعال — هر {0} ساعت",
      "en": "Active — every {0} hours"
    },
    {
      "fa": "فعال: {0} · مدیران پنل: {1}",
      "en": "Active: {0} · Panel admins: {1}"
    },
    {
      "fa": "کاربر «{0}» ({1}) برای همیشه از این اینباند حذف شود؟ لینک اتصال او از کار می‌افتد و این عملیات قابل بازگشت نیست.",
      "en": "Should user \"{0}\" ({1}) be permanently deleted from this inbound? Their connection link will stop working and this action cannot be undone."
    },
    {
      "fa": "کاربر «{0}» غیرفعال شود؟ اتصال‌های فعلی او قطع می‌شوند و لینک‌هایش تا فعال‌سازی دوباره کار نمی‌کنند. اگر آخرین کاربر فعال این اینباند باشد، موتور پروکسی متوقف می‌شود.",
      "en": "Disable user \"{0}\"? Their current connections will be disconnected and their links will not work until re-enabled. If this is the last active user of the inbound, the proxy engine will stop."
    },
    {
      "fa": "کاربر {0}",
      "en": "User {0}"
    },
    {
      "fa": "کپی {0}",
      "en": "Copy {0}"
    },
    {
      "fa": "کل اتصالات برقرارشده: {0}",
      "en": "Total connections established: {0}"
    },
    {
      "fa": "لاگ‌های اینباند — {0}",
      "en": "Inbound logs — {0}"
    },
    {
      "fa": "لینک اتصال — {0} · {1}",
      "en": "Connection link — {0} · {1}"
    },
    {
      "fa": "لینک اتصال {0}",
      "en": "Connection link {0}"
    },
    {
      "fa": "لینک خوانده شد: {0} · {1}:{2}{3}",
      "en": "Link parsed: {0} · {1}:{2}{3}"
    },
    {
      "fa": "محدودیت‌ها: {0}",
      "en": "Limits: {0}"
    },
    {
      "fa": "مدیر «{0}» ({1}) برای همیشه حذف شود؟ این عملیات قابل بازگشت نیست و نشست‌های فعال او خارج می‌شوند.",
      "en": "Should admin \"{0}\" ({1}) be permanently deleted? This action cannot be undone and their active sessions will be signed out."
    },
    {
      "fa": "مصرف ترافیک کاربر «{0}» ({1}) صفر شود؟ برای اعمال این تغییر، موتور این اینباند لحظه‌ای متوقف و دوباره اجرا می‌شود و اتصال‌های فعال کاربر قطع می‌شوند.{2}",
      "en": "Reset the traffic usage of user \"{0}\" ({1})? To apply this change, this inbound's engine will be briefly stopped and restarted and the user's active connections will be disconnected.{2}"
    },
    {
      "fa": "مصرف فعلی: {0} از {1} (باقی‌مانده {2})",
      "en": "Current usage: {0} of {1} (remaining {2})"
    },
    {
      "fa": "مصرف فعلی: {0} (بدون محدودیت حجم)",
      "en": "Current usage: {0} (no data limit)"
    },
    {
      "fa": "مصرف: {0}",
      "en": "Usage: {0}"
    },
    {
      "fa": "نام کاربری SOCKS5 {0}",
      "en": "SOCKS5 username {0}"
    },
    {
      "fa": "نام نمایشی کاربر {0}",
      "en": "User display name {0}"
    },
    {
      "fa": "وضعیت: {0} — این کاربر در حال حاضر مسدود است و اتصالش برقرار نمی‌شود.",
      "en": "Status: {0} — this user is currently blocked and cannot connect."
    },
    {
      "fa": "ویرایش اینباند «{0}»",
      "en": "Edit inbound \"{0}\""
    },
    {
      "fa": "ویرایش کاربر «{0}»",
      "en": "Edit user \"{0}\""
    },
    {
      "fa": "ویرایش مدیر «{0}»",
      "en": "Edit admin \"{0}\""
    },
    {
      "fa": "ویرایش {0}",
      "en": "Edit {0}"
    },
    {
      "fa": "فعال‌کردن {0}",
      "en": "Enable {0}"
    },
    {
      "fa": "غیرفعال‌کردن {0}",
      "en": "Disable {0}"
    },
    {
      "fa": "هشدارها: {0}",
      "en": "Warnings: {0}"
    },
    {
      "fa": "هنوز کاربری برای این اینباند ساخته نشده است. {0}",
      "en": "No user has been created for this inbound yet. {0}"
    },
    {
      "fa": "{0} · {1}",
      "en": "{0} · {1}"
    },
    {
      "fa": "(بازگردانی خودکار هم ناموفق بود: {0})",
      "en": "(automatic rollback also failed: {0})"
    },
    {
      "fa": "اعمال تغییرات کاربر ناموفق بود و وضعیت قبلی بازگردانده شد: {0}{1}",
      "en": "Failed to apply user changes and the previous state was restored: {0}{1}"
    },
    {
      "fa": "اعمال تغییرات ناموفق بود و تنظیمات قبلی بازگردانده شد: {0}{1}",
      "en": "Failed to apply changes and the previous settings were restored: {0}{1}"
    },
    {
      "fa": "پورت {0} در حال استفاده است و پنل نمی‌تواند روی آن گوش دهد.",
      "en": "Port {0} is already in use and the panel cannot listen on it."
    },
    {
      "fa": "راه‌اندازی اینباند ناموفق بود: {0}",
      "en": "Failed to start the inbound: {0}"
    },
    {
      "fa": "راه‌اندازی مجدد ناموفق بود: {0}",
      "en": "Restart failed: {0}"
    },
    {
      "fa": "روشن‌کردن اینباند ناموفق بود: {0}",
      "en": "Failed to enable the inbound: {0}"
    },
    {
      "fa": "شناسه چت نامعتبر: {0} — شناسه‌ها باید عددی باشند (مثلاً 123456789).",
      "en": "Invalid chat ID: {0} — IDs must be numeric (e.g. 123456789)."
    },
    {
      "fa": "صفرکردن مصرف کاربر ناموفق بود: {0}{1}",
      "en": "Failed to reset user usage: {0}{1}"
    },
    {
      "fa": "فایل وضعیت پنل پیدا نشد: {0}. ابتدا دستور init را اجرا کنید.",
      "en": "Panel state file not found: {0}. Run the init command first."
    },
    {
      "fa": "نام کاربری «{0}» قبلاً در این اینباند استفاده شده است.",
      "en": "Username \"{0}\" is already used in this inbound."
    },
    {
      "fa": "{0} باید عددی بین ۱ تا ۶۵۵۳۵ باشد.",
      "en": "{0} must be a number between 1 and 65535."
    },
    {
      "fa": "آدرس عمومی اینباند معتبر نیست: {0}",
      "en": "The inbound's public address is not valid: {0}"
    },
    {
      "fa": "پورت {0} برای خود پنل رزرو شده است.",
      "en": "Port {0} is reserved for the panel itself."
    },
    {
      "fa": "پورت {0} قبلاً توسط اینباند «{1}» استفاده شده است.",
      "en": "Port {0} is already used by the inbound \"{1}\"."
    },
    {
      "fa": "حداکثر {0} کاربر پروکسی برای هر اینباند مجاز است.",
      "en": "A maximum of {0} proxy users per inbound is allowed."
    },
    {
      "fa": "حداکثر تعداد کاربر همزمان باید عددی بین ۰ تا {0} باشد (۰ = نامحدود).",
      "en": "Max concurrent users must be a number between 0 and {0} (0 = unlimited)."
    },
    {
      "fa": "حداکثر تعداد کاربران پروکسی اینباند ({0}) نمی‌تواند کمتر از تعداد کاربران فعلی ({1}) باشد.",
      "en": "The maximum number of proxy users for this inbound ({0}) cannot be less than the current number of users ({1})."
    },
    {
      "fa": "حداکثر تعداد کاربران پروکسی اینباند باید عددی بین ۱ تا {0} باشد.",
      "en": "Maximum proxy users for this inbound must be a number between 1 and {0}."
    },
    {
      "fa": "دامنه FakeTLS معتبر نیست: {0}",
      "en": "The FakeTLS domain is not valid: {0}"
    },
    {
      "fa": "سال تاریخ انقضا باید بین {0} تا {1} باشد.",
      "en": "The expiry year must be between {0} and {1}."
    },
    {
      "fa": "اعمال تنظیمات پس از بازیابی با هشدار انجام شد: {0}",
      "en": "Applying settings after restore completed with a warning: {0}"
    },
    {
      "fa": "اجرای موتور Telemt ناموفق بود: {0}",
      "en": "Failed to run the Telemt engine: {0}"
    },
    {
      "fa": "آدرس شنود {0} روی این سرور وجود ندارد.",
      "en": "Listen address {0} does not exist on this server."
    },
    {
      "fa": "اجازه اجرای موتور Telemt وجود ندارد («{0}»).",
      "en": "No permission to run the Telemt engine (\"{0}\")."
    },
    {
      "fa": "پروسه Telemt به‌طور غیرمنتظره متوقف شد (کد {0}، سیگنال {1}).",
      "en": "The Telemt process stopped unexpectedly (code {0}, signal {1})."
    },
    {
      "fa": "پورت {0} در حال استفاده است و موتور نمی‌تواند روی آن گوش دهد.",
      "en": "Port {0} is already in use and the engine cannot listen on it."
    },
    {
      "fa": "دسترسی کافی برای گوش دادن روی پورت {0} وجود ندارد (پورت‌های زیر ۱۰۲۴ نیاز به دسترسی ویژه دارند).",
      "en": "Not enough permission to listen on port {0} (ports below 1024 require elevated privileges)."
    },
    {
      "fa": "موتور Telemt پیدا نشد («{0}»). نصب‌کننده را اجرا کنید.",
      "en": "Telemt engine not found (\"{0}\"). Run the installer."
    },
    {
      "fa": "موتور Telemt در {0} ثانیه روی پورت {1} آماده نشد.",
      "en": "Telemt engine did not become ready on port {1} within {0} seconds."
    },
    {
      "fa": "موتور Telemt نصب نشده یا مسیر «{0}» پیدا نشد. نصب‌کننده را اجرا کنید یا PROXYGATE_TELEMT_BIN را تنظیم کنید.",
      "en": "Telemt engine is not installed or the path \"{0}\" was not found. Run the installer or set PROXYGATE_TELEMT_BIN."
    },
    {
      "fa": "موتور Telemt هنگام راه‌اندازی خارج شد (کد {0}). {1}",
      "en": "Telemt engine exited during startup (code {0}). {1}"
    },
    {
      "fa": "نوشتن فایل تنظیمات Telemt ناموفق بود: {0}",
      "en": "Failed to write the Telemt config file: {0}"
    },
    {
      "fa": "دریافت فایل از تلگرام ناموفق بود (HTTP {0}).",
      "en": "Failed to download the file from Telegram (HTTP {0})."
    },
    {
      "fa": "خطای Telegram API (HTTP {0})",
      "en": "Telegram API error (HTTP {0})"
    },
    {
      "fa": "حالت انتقال: {0}",
      "en": "Transport mode: {0}"
    },
    {
      "fa": "— {0}",
      "en": "— {0}"
    },
    {
      "fa": "مصرف ترافیک کاربر «{0}» صفر شود؟ برای اعمال این تغییر، موتور این اینباند لحظه‌ای متوقف و دوباره اجرا می‌شود و اتصال‌های فعال کاربر قطع می‌شوند.{1}",
      "en": "Reset the traffic usage of user \"{0}\"? To apply this change, this inbound's engine will be briefly stopped and restarted and the user's active connections will be disconnected.{1}"
    },
    {
      "fa": "کاربر «{0}» برای همیشه از این اینباند حذف شود؟ لینک اتصال او از کار می‌افتد و این عملیات قابل بازگشت نیست.",
      "en": "Should user \"{0}\" be permanently deleted from this inbound? Their connection link will stop working and this action cannot be undone."
    },
    {
      "fa": "رمز {0} حرفی رندوم ساخته شد و در کادر تکرار هم قرار گرفت.",
      "en": "Random {0}-character password generated and copied into the confirmation field."
    },
    {
      "fa": "مدیر «{0}» برای همیشه حذف شود؟ این عملیات قابل بازگشت نیست و نشست‌های فعال او خارج می‌شوند.",
      "en": "Should admin \"{0}\" be permanently deleted? This action cannot be undone and their active sessions will be signed out."
    },
    {
      "fa": "https://دامنه:{0}/مسیر-محرمانه/",
      "en": "https://domain:{0}/secret-path/"
    },
    {
      "fa": "روش ورود باید یکی از گزینه‌های «هر دو»، «فقط دامنه» یا «فقط آی‌پی» باشد.",
      "en": "Login method must be one of \"both\", \"domain\", or \"ip\"."
    },
    {
      "fa": "برای ورود فقط با دامنه ابتدا دامنهٔ پنل را وارد کنید.",
      "en": "For domain-only login, please enter the panel domain first."
    },
    {
      "fa": "برای ورود فقط با آی‌پی ابتدا آی‌پی عمومی سرور را وارد کنید.",
      "en": "For IP-only login, please enter the server public IP first."
    },
    {
      "fa": "ورود به پنل فقط از طریق دامنهٔ {0} مجاز است.",
      "en": "Panel sign-in is only allowed through domain {0}."
    },
    {
      "fa": "ورود به پنل فقط از طریق آی‌پی {0} مجاز است.",
      "en": "Panel sign-in is only allowed through IP {0}."
    },
    {
      "fa": "یک به‌روزرسانی دسترسی و SSL دیگر در حال انجام است. تا پایان آن صبر کنید.",
      "en": "Another access and SSL update is in progress. Please wait for it to finish."
    },
    {
      "fa": "HTTPS خودکار غیرفعال است؛ بررسی DNS لازم نیست.",
      "en": "Automatic HTTPS is disabled; DNS check not needed."
    },
    {
      "fa": "آی‌پی عمومی تنظیم نشده است؛ بررسی رکورد DNS انجام نشد.",
      "en": "Public IP not configured; DNS record check skipped."
    },
    {
      "fa": "در حال بررسی رکورد DNS دامنه…",
      "en": "Checking domain DNS record…"
    },
    {
      "fa": "بررسی رکورد DNS ناموفق بود: {0}",
      "en": "DNS record check failed: {0}"
    },
    {
      "fa": "هیچ رکورد A یا AAAA برای دامنهٔ {0} پیدا نشد.",
      "en": "No A or AAAA record found for domain {0}."
    },
    {
      "fa": "رکورد DNS دامنه ({0}) به IP سرور ({1}) اشاره نمی‌کند.",
      "en": "Domain DNS record ({0}) does not point to server IP ({1})."
    },
    {
      "fa": "رکورد DNS دامنه به IP سرور اشاره می‌کند ({0}).",
      "en": "Domain DNS record points to server IP ({0})."
    },
    {
      "fa": "در حال نوشتن پیکربندی Caddy و بارگذاری مجدد…",
      "en": "Writing Caddy config and reloading…"
    },
    {
      "fa": "پیکربندی Caddy برای دامنهٔ {0} روی پورت {1} اعمال شد.",
      "en": "Caddy config for domain {0} on port {1} applied."
    },
    {
      "fa": "در حال غیرفعال‌سازی HTTPS خودکار و توقف Caddy…",
      "en": "Disabling automatic HTTPS and stopping Caddy…"
    },
    {
      "fa": "HTTPS خودکار غیرفعال شد و سرویس Caddy متوقف گردید.",
      "en": "Automatic HTTPS disabled and Caddy service stopped."
    },
    {
      "fa": "تغییری در پیکربندی HTTPS لازم نبود.",
      "en": "No change in HTTPS configuration was needed."
    },
    {
      "fa": "در حال دریافت و بررسی گواهی SSL دامنه…",
      "en": "Obtaining and verifying domain SSL certificate…"
    },
    {
      "fa": "بررسی گواهی SSL ناموفق بود: {0}",
      "en": "SSL certificate check failed: {0}"
    },
    {
      "fa": "گواهی SSL دامنهٔ {0} با موفقیت صادر و تأیید شد.",
      "en": "SSL certificate for domain {0} successfully issued and verified."
    },
    {
      "fa": "در حال بررسی دسترسی پنل از طریق HTTPS…",
      "en": "Checking panel access over HTTPS…"
    },
    {
      "fa": "پنل از طریق HTTPS در دسترس است (کد {0}).",
      "en": "Panel accessible via HTTPS (code {0})."
    },
    {
      "fa": "بررسی دسترسی HTTPS پنل ناموفق بود: {0}",
      "en": "Panel HTTPS access check failed: {0}"
    },
    {
      "fa": "HTTPS خودکار غیرفعال است؛ گواهی SSL بررسی نشد.",
      "en": "Automatic HTTPS disabled; SSL certificate not checked."
    },
    {
      "fa": "HTTPS خودکار غیرفعال است؛ دسترسی HTTPS بررسی نشد.",
      "en": "Automatic HTTPS disabled; HTTPS access not checked."
    },
    {
      "fa": "به دلیل خطای مرحلهٔ قبل انجام نشد.",
      "en": "Skipped due to previous step error."
    },
    {
      "fa": "اعمال تنظیمات دسترسی ناموفق بود.",
      "en": "Failed to apply access settings."
    },
    {
      "fa": "اعمال تنظیمات دسترسی ناموفق بود: {0}",
      "en": "Failed to apply access settings: {0}"
    },
    {
      "fa": "زمان بررسی گواهی SSL به پایان رسید.",
      "en": "SSL certificate check timed out."
    },
    {
      "fa": "اتصال TLS ناموفق بود: {0}",
      "en": "TLS connection failed: {0}"
    },
    {
      "fa": "گواهی SSL معتبر نیست: {0}",
      "en": "SSL certificate is not valid: {0}"
    },
    {
      "fa": "گواهی SSL معتبر نیست",
      "en": "SSL certificate is not valid"
    },
    {
      "fa": "گواهی SSL دریافت نشد.",
      "en": "SSL certificate not received."
    },
    {
      "fa": "زمان بررسی HTTPS پنل به پایان رسید.",
      "en": "Panel HTTPS check timed out."
    },
    {
      "fa": "پاسخ HTTPS پنل نامعتبر بود (کد {0}).",
      "en": "Panel HTTPS response was invalid (code {0})."
    },
    {
      "fa": "اتصال HTTPS به پنل ناموفق بود: {0}",
      "en": "HTTPS connection to panel failed: {0}"
    },
    {
      "fa": "زمان بررسی رکورد DNS به پایان رسید.",
      "en": "DNS record check timed out."
    },
    {
      "fa": "زمان انتظار به پایان رسید.",
      "en": "Operation timed out."
    },
    {
      "fa": "اعمال تنظیمات SSL ناموفق بود: {0}",
      "en": "Failed to apply SSL settings: {0}"
    }
  ];

  const hasOwn = Object.prototype.hasOwnProperty;
  const REGEX_ESCAPE = /[.*+?^${}()|[\]\\]/g;

  function compilePatterns(list) {
    const out = [];
    for (const item of list) {
      const fa = String((item && item.fa) || '');
      const en = String((item && item.en) || '');
      if (!fa || !en || fa === en) continue;
      let literal = 0;
      let last = 0;
      let src = '';
      fa.replace(/\{(\d+)\}/g, (m, _idx, offset) => {
        const chunk = fa.slice(last, offset);
        literal += chunk.length;
        src += chunk.replace(REGEX_ESCAPE, '\\$&') + '([\\s\\S]*?)';
        last = offset + m.length;
        return m;
      });
      const tail = fa.slice(last);
      literal += tail.length;
      src += tail.replace(REGEX_ESCAPE, '\\$&');
      try {
        out.push({ re: new RegExp(`^${src}$`), en, literal });
      } catch (e) { /* ignore malformed pattern */ }
    }
    // Longer literal parts are matched first so specific patterns win over generic ones.
    out.sort((a, b) => b.literal - a.literal);
    return out;
  }

  const PATTERNS = compilePatterns(PATTERN_SOURCE);

  function splitEdge(text) {
    const lead = text.match(/^\s*/)[0];
    const rest = text.slice(lead.length);
    const trail = rest.match(/\s*$/)[0];
    return { lead, core: rest.slice(0, rest.length - trail.length), trail };
  }

  function lookupExact(core) {
    return hasOwn.call(EN, core) ? EN[core] : null;
  }

  function lookupCore(core, depth) {
    const direct = lookupExact(core);
    if (direct !== null) return direct;
    const norm = core.replace(/\s+/g, ' ').trim();
    if (norm !== core) {
      const normalized = lookupExact(norm);
      if (normalized !== null) return normalized;
    }
    if (!norm || depth >= MAX_DEPTH) return null;
    for (const p of PATTERNS) {
      const m = p.re.exec(norm);
      if (!m) continue;
      return p.en.replace(/\{(\d+)\}/g, (all, idx) => {
        const g = m[Number(idx) + 1];
        return g === undefined ? all : translateGroup(g, depth + 1);
      });
    }
    return null;
  }

  function translateGroup(value, depth) {
    const raw = String(value === null || value === undefined ? '' : value);
    if (!FA_RE.test(raw)) return raw;
    const edge = splitEdge(raw);
    if (!edge.core) return raw;
    const hit = lookupCore(edge.core, depth);
    return hit === null ? raw : `${edge.lead}${hit}${edge.trail}`;
  }

  /** Translates a single string (leading/trailing whitespace is preserved). */
  function translateText(raw) {
    const text = String(raw === null || raw === undefined ? '' : raw);
    if (!FA_RE.test(text)) return text;
    const edge = splitEdge(text);
    if (!edge.core) return text;
    const hit = lookupCore(edge.core, 0);
    return hit === null ? text : `${edge.lead}${hit}${edge.trail}`;
  }

  // ------------------------------------------------------------------ DOM

  let lang = 'fa';
  let observer = null;

  function isSkipped(el) {
    if (!el || el.nodeType !== 1) return false;
    if (SKIP_TAGS[String(el.tagName || '').toUpperCase()] === 1) return true;
    if (el.hasAttribute && el.hasAttribute('data-no-i18n')) return true;
    return Boolean(el.closest && el.closest('[data-no-i18n]'));
  }

  function translateAttr(el, name) {
    if (!el || el.nodeType !== 1 || !el.hasAttribute || !el.hasAttribute(name)) return;
    const value = el.getAttribute(name);
    if (!value || !FA_RE.test(value)) return;
    const next = translateText(value);
    if (next !== value) el.setAttribute(name, next);
  }

  function translateNode(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      const parent = node.parentNode;
      if (parent && parent.nodeType === 1 && isSkipped(parent)) return;
      const value = node.nodeValue;
      if (!value || !FA_RE.test(value)) return;
      const next = translateText(value);
      if (next !== value) node.nodeValue = next;
      return;
    }
    if (node.nodeType !== 1) return;
    if (isSkipped(node)) return;
    for (const name of ATTRS) translateAttr(node, name);
    let child = node.firstChild;
    while (child) {
      const next = child.nextSibling;
      translateNode(child);
      child = next;
    }
  }

  function apply(root) {
    if (lang !== 'en' || !root) return;
    if (root.nodeType === 1 || root.nodeType === 3) {
      translateNode(root);
      return;
    }
    let child = root.firstChild;
    while (child) {
      const next = child.nextSibling;
      translateNode(child);
      child = next;
    }
  }

  function startObserver() {
    if (observer || typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
    const target = document.documentElement;
    if (!target) return;
    observer = new MutationObserver((records) => {
      if (lang !== 'en') return;
      for (const rec of records) {
        if (rec.type === 'childList') {
          for (const node of rec.addedNodes) translateNode(node);
        } else if (rec.type === 'characterData') {
          translateNode(rec.target);
        } else if (rec.type === 'attributes') {
          const el = rec.target;
          if (el && el.nodeType === 1 && !isSkipped(el)) translateAttr(el, rec.attributeName);
        }
      }
    });
    observer.observe(target, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS,
    });
  }

  function applyDocumentLang() {
    if (typeof document === 'undefined' || !document.documentElement) return;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
    document.title = lang === 'en' ? TITLE_EN : TITLE_FA;
  }

  function getLang() {
    return lang;
  }

  function isEn() {
    return lang === 'en';
  }

  /** Switches the active language, persists it and updates <html> plus the title. */
  function setLang(next) {
    const value = next === 'en' ? 'en' : 'fa';
    const changed = value !== lang;
    lang = value;
    try {
      if (global && global.localStorage) global.localStorage.setItem(STORAGE_KEY, value);
    } catch (e) { /* storage may be unavailable */ }
    applyDocumentLang();
    if (lang === 'en' && typeof document !== 'undefined') apply(document.documentElement);
    return changed;
  }

  function init() {
    let stored = null;
    try {
      stored = global && global.localStorage ? global.localStorage.getItem(STORAGE_KEY) : null;
    } catch (e) { stored = null; }
    if (stored === 'en' || stored === 'fa') lang = stored;
    applyDocumentLang();
    startObserver();
    if (lang === 'en' && typeof document !== 'undefined') apply(document.documentElement);
  }

  init();

  const api = {
    TITLE_FA,
    TITLE_EN,
    STORAGE_KEY,
    dictionary: EN,
    patterns: PATTERN_SOURCE,
    translate: translateText,
    lookup: lookupCore,
    apply,
    setLang,
    getLang,
    isEn,
  };

  if (global) global.ProxyGateI18n = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : null);
