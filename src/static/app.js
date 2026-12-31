/* ==========================================================================
   ProxyGate panel UI — self-contained, no external dependencies.
   Served from ${basePath}/assets/app.js as a classic script (CSP: script-src 'self').
   All server data is escaped before it is placed into templates.
   ========================================================================== */
(function () {
  'use strict';

  // ------------------------------------------------------------------ icons

  const ICONS = {
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
    server: '<rect x="2" y="3" width="20" height="7" rx="2"/><rect x="2" y="14" width="20" height="7" rx="2"/><line x1="6" y1="6.5" x2="6.01" y2="6.5"/><line x1="6" y1="17.5" x2="6.01" y2="17.5"/>',
    archive: '<polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5" rx="1"/><line x1="10" y1="12" x2="14" y2="12"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3"/>',
    stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
    restart: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3L21 2M16 7l3 3M19 4l3 3"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    checkCircle: '<circle cx="12" cy="12" r="10"/><polyline points="8 12 11 15 16 9"/>',
    alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
    menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
    zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
    filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
    chevronDown: '<polyline points="6 9 12 15 18 9"/>',
    arrow: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
    sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
    palette: '<circle cx="13.5" cy="6.5" r="1.25"/><circle cx="17.5" cy="10.5" r="1.25"/><circle cx="8.5" cy="7.5" r="1.25"/><circle cx="6.5" cy="12.5" r="1.25"/><path d="M12 2a10 10 0 0 0 0 20 2.5 2.5 0 0 0 2.5-2.5c0-.6-.2-1.1-.6-1.5-.4-.4-.6-.9-.6-1.5A2.5 2.5 0 0 1 15.8 14H18a4 4 0 0 0 4-4c0-4.4-4.5-8-10-8z"/>',
    chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/><line x1="3" y1="20" x2="21" y2="20"/>',
  };

  function icon(name, cls) {
    const body = ICONS[name] || '';
    return `<svg class="icon${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  // ------------------------------------------------------------------ i18n

  const I18n = window.ProxyGateI18n || null;
  let currentLangCode = I18n ? I18n.getLang() : 'fa';

  function currentLang() { return currentLangCode === 'en' ? 'en' : 'fa'; }
  function isEn() { return currentLangCode === 'en'; }
  function localeTag() { return isEn() ? 'en-US' : 'fa-IR'; }
  /** Picks the English variant when the UI language is English (for composed strings). */
  function L(fa, en) { return isEn() ? en : fa; }

  function langSwitchHtml() {
    const en = isEn();
    return `<div class="lang-switch" role="group" aria-label="${en ? 'Language' : 'زبان'}" data-no-i18n>`
      + `<button class="lang-btn${en ? '' : ' active'}" type="button" data-action="set-lang" data-lang="fa" aria-pressed="${en ? 'false' : 'true'}">فارسی</button>`
      + `<button class="lang-btn${en ? ' active' : ''}" type="button" data-action="set-lang" data-lang="en" aria-pressed="${en ? 'true' : 'false'}">English</button>`
      + '</div>';
  }

  /** Switches the UI language, re-rendering the current screen in the new direction. */
  function setLanguage(lang) {
    const next = lang === 'en' ? 'en' : 'fa';
    if (next === currentLangCode) return;
    currentLangCode = next;
    state.sidebarOpen = false;
    closeModal();
    const toastHost = document.getElementById('toasts');
    if (toastHost) toastHost.innerHTML = '';
    if (I18n) I18n.setLang(next);
    if (state.user) renderShell();
    else renderLogin();
  }

  // ------------------------------------------------------------------ state

  function defaultUi() {
    return {
      backups: { restoreFile: null },
      auditFilter: 'all',
      telegramTest: null,
      proxyUsers: { q: '', inbound: 'all', status: 'all' },
      accessProgress: null,
    };
  }

  const state = {
    meta: null,
    user: null,
    session: null,
    tab: 'dashboard',
    loginNotice: '',
    modalOpen: false,
    sidebarOpen: false,
    loading: {},
    errors: {},
    page: {},
    ui: defaultUi(),
    savedTheme: null,
    previewTheme: null,
  };

  const TABS = [
    { id: 'dashboard', label: 'داشبورد', icon: 'grid', perm: 'dashboard', title: 'داشبورد', sub: 'نمای کلی وضعیت پنل، اینباندها و سرویس‌ها' },
    { id: 'stats', label: 'آمار', icon: 'chart', perm: 'dashboard', title: 'آمار مصرف ترافیک', sub: 'مصرف ترافیک روزانه و هفتگی اینباندها' },
    { id: 'proxy-users', label: 'کاربران', icon: 'user', perm: 'inbounds.read', title: 'کاربران', sub: 'مدیریت کاربران پروکسی همهٔ اینباندها و آمار کلی آن‌ها', subEn: 'Manage all proxy users across inbounds and their overall stats' },
    { id: 'inbounds', label: 'اینباندها', icon: 'server', perm: 'inbounds.read', title: 'اینباندها', sub: 'ساخت و مدیریت اینباندها، پورت‌ها و تانل‌ها', subEn: 'Create and manage inbounds, ports and tunnels' },
    { id: 'users', label: 'مدیران', icon: 'users', perm: 'users.read', title: 'مدیران پنل', sub: 'مدیریت مدیران فرعی پنل' },
    { id: 'telegram', label: 'ربات تلگرام', icon: 'send', perm: 'telegram.read', title: 'ربات تلگرام', sub: 'مدیریت ربات برای بکاپ، بازیابی و ساخت کاربر پروکسی و مدیر' },
    { id: 'backups', label: 'بکاپ‌ها', icon: 'archive', perm: 'backups.read', title: 'بکاپ و بازیابی', sub: 'بکاپ رمزگذاری‌شده، زمان‌بندی خودکار و بازیابی کامل' },
    { id: 'access', label: 'دسترسی و دامنه', icon: 'globe', perm: 'settings.read', title: 'دسترسی و دامنه', sub: 'دامنه، IP عمومی، لینک‌های ورود و HTTPS خودکار' },
    { id: 'settings', label: 'تنظیمات', icon: 'sliders', perm: 'settings.read', title: 'تنظیمات پنل', sub: 'تم و شخصی‌سازی پنل، امنیت نشست و ورود، و حساب مدیر اصلی', subEn: 'Panel theme and customization, session security and owner account' },
    { id: 'audit', label: 'لاگ‌ها', icon: 'activity', perm: 'audit.read', title: 'لاگ‌های پنل', sub: 'تاریخچه فعالیت‌های مدیریتی و امنیتی' },
  ];

  // ------------------------------------------------------------ panel theme

  const THEME_DEFAULTS = Object.freeze({
    accent: 'blue',
    snow: 'white',
    snowDensity: 'normal',
    background: 'midnight',
    radius: 'rounded',
    density: 'comfortable',
  });

  const THEME_OPTIONS = {
    accent: [
      { value: 'blue', fa: 'آبی', en: 'Blue', c1: '#5b8cff', c2: '#7c5cff' },
      { value: 'violet', fa: 'بنفش', en: 'Violet', c1: '#a855f7', c2: '#7c3aed' },
      { value: 'emerald', fa: 'سبز', en: 'Emerald', c1: '#2fd48a', c2: '#14b8a6' },
      { value: 'rose', fa: 'صورتی', en: 'Rose', c1: '#f472b6', c2: '#db2777' },
      { value: 'amber', fa: 'کهربایی', en: 'Amber', c1: '#f7b955', c2: '#f97316' },
      { value: 'cyan', fa: 'فیروزه‌ای', en: 'Cyan', c1: '#22d3ee', c2: '#0ea5e9' },
      { value: 'red', fa: 'قرمز', en: 'Red', c1: '#ff6b7d', c2: '#e11d48' },
    ],
    background: [
      { value: 'midnight', fa: 'نیمه‌شب', en: 'Midnight', c1: '#080d1a', c2: '#15203d' },
      { value: 'obsidian', fa: 'ابسیدین', en: 'Obsidian', c1: '#05070d', c2: '#1b2335' },
      { value: 'violet', fa: 'بنفش', en: 'Violet', c1: '#100821', c2: '#33205f' },
      { value: 'ocean', fa: 'اقیانوسی', en: 'Ocean', c1: '#04141c', c2: '#164154' },
    ],
    snow: [
      { value: 'white', fa: 'برف سفید', en: 'White snow', c1: '#ffffff', c2: '#cfe3ff' },
      { value: 'gold', fa: 'برف طلایی', en: 'Golden snow', c1: '#fde68a', c2: '#f59e0b' },
      { value: 'purple', fa: 'برف بنفش', en: 'Purple snow', c1: '#e9d5ff', c2: '#a855f7' },
      { value: 'cyan', fa: 'برف فیروزه‌ای', en: 'Cyan snow', c1: '#cffafe', c2: '#22d3ee' },
      { value: 'off', fa: 'بدون برف', en: 'No snow', c1: '#64748b', c2: '#334155', off: true },
    ],
    snowDensity: [
      { value: 'light', fa: 'کم', en: 'Light' },
      { value: 'normal', fa: 'معمولی', en: 'Normal' },
      { value: 'heavy', fa: 'زیاد', en: 'Heavy' },
    ],
    radius: [
      { value: 'rounded', fa: 'گرد', en: 'Rounded', hintFa: 'پیش‌فرض', hintEn: 'Default' },
      { value: 'soft', fa: 'خیلی گرد', en: 'Soft', hintFa: 'نرم', hintEn: 'Soft' },
      { value: 'square', fa: 'زاویه‌دار', en: 'Square', hintFa: 'تیز', hintEn: 'Sharp' },
    ],
    density: [
      { value: 'comfortable', fa: 'استاندارد', en: 'Comfortable', hintFa: 'فاصله‌های معمولی', hintEn: 'Regular spacing' },
      { value: 'compact', fa: 'فشرده', en: 'Compact', hintFa: 'اطلاعات بیشتر در صفحه', hintEn: 'More on screen' },
    ],
  };

  function themeInputName(key) {
    return `theme-${key.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)}`;
  }

  /** Coerces any value into a complete, whitelisted theme object. */
  function normalizeTheme(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const theme = {};
    for (const key of Object.keys(THEME_DEFAULTS)) {
      const allowed = THEME_OPTIONS[key].map((opt) => opt.value);
      theme[key] = allowed.includes(source[key]) ? source[key] : THEME_DEFAULTS[key];
    }
    return theme;
  }

  function currentThemeFromDom() {
    const root = document.documentElement;
    return normalizeTheme({
      accent: root.getAttribute('data-accent'),
      snow: root.getAttribute('data-snow'),
      snowDensity: root.getAttribute('data-snow-density'),
      background: root.getAttribute('data-bg'),
      radius: root.getAttribute('data-radius'),
      density: root.getAttribute('data-density'),
    });
  }

  /** Applies a theme to the whole document (CSS reads the data attributes). */
  function applyTheme(theme) {
    const clean = normalizeTheme(theme);
    const root = document.documentElement;
    root.setAttribute('data-accent', clean.accent);
    root.setAttribute('data-bg', clean.background);
    root.setAttribute('data-radius', clean.radius);
    root.setAttribute('data-density', clean.density);
    root.setAttribute('data-snow', clean.snow);
    root.setAttribute('data-snow-density', clean.snowDensity);
    initSnow();
    return clean;
  }

  /** The last theme confirmed by the server (login screen, meta, or saved settings). */
  function savedTheme() {
    if (state.savedTheme) return normalizeTheme(state.savedTheme);
    if (state.page.settings && state.page.settings.settings && state.page.settings.settings.theme) {
      return normalizeTheme(state.page.settings.settings.theme);
    }
    if (state.meta && state.meta.theme) return normalizeTheme(state.meta.theme);
    return normalizeTheme(THEME_DEFAULTS);
  }

  function readThemeForm(form) {
    const read = (key) => {
      const checked = form.querySelector(`input[name="${themeInputName(key)}"]:checked`);
      return checked ? checked.value : THEME_DEFAULTS[key];
    };
    return normalizeTheme({
      accent: read('accent'),
      snow: read('snow'),
      snowDensity: read('snowDensity'),
      background: read('background'),
      radius: read('radius'),
      density: read('density'),
    });
  }

  const PROTOCOL_LABELS = { socks5: 'SOCKS5', mtproto: 'MTProto' };
  const STATE_LABELS = {
    running: 'در حال اجرا',
    stopped: 'متوقف',
    starting: 'در حال راه‌اندازی',
    error: 'خطا',
    no_users: 'بدون کاربر فعال',
  };
  const NO_USERS_MSG = 'هیچ کاربر فعالی برای این اینباند وجود ندارد؛ برای اجرای موتور حداقل یک کاربر فعال بسازید یا فعال کنید.';
  function roleLabelText(role) {
    if (role === 'owner') return L('مدیر اصلی', 'Owner');
    return L('مدیر', 'Admin');
  }
  const BACKUP_KIND_LABELS = { manual: 'دستی', auto: 'خودکار', telegram: 'تلگرام', 'pre-restore': 'پیش از بازیابی' };
  const AUDIT_LABELS = {
    'auth.login': 'ورود موفق',
    'auth.login_failed': 'تلاش ناموفق ورود',
    'auth.owner_activated': 'فعال‌سازی مدیر اصلی',
    'auth.owner_activation_failed': 'تلاش ناموفق فعال‌سازی مدیر اصلی',
    'auth.logout': 'خروج از حساب',
    'auth.password_changed': 'تغییر رمز عبور',
    'auth.username_changed': 'تغییر نام کاربری مدیر اصلی',
    'auth.sessions_revoked': 'خروج از سایر نشست‌ها',
    'inbound.created': 'ساخت اینباند',
    'inbound.updated': 'ویرایش اینباند',
    'inbound.deleted': 'حذف اینباند',
    'inbound.started': 'روشن‌کردن اینباند',
    'inbound.stopped': 'خاموش‌کردن اینباند',
    'inbound.restarted': 'راه‌اندازی مجدد اینباند',
    'inbound.restart_failed': 'خطا در راه‌اندازی مجدد',
    'inbound.credentials_regenerated': 'تولید مجدد اعتبارنامه (نسخهٔ قدیمی)',
    'proxy_user.created': 'ساخت کاربر پروکسی',
    'proxy_user.updated': 'ویرایش کاربر پروکسی',
    'proxy_user.deleted': 'حذف کاربر پروکسی',
    'proxy_user.credentials_regenerated': 'تولید مجدد اعتبارنامهٔ کاربر پروکسی',
    'proxy_user.usage_reset': 'صفرکردن مصرف کاربر پروکسی',
    'backup.created': 'ساخت بکاپ',
    'backup.settings': 'تغییر تنظیمات بکاپ',
    'backup.downloaded': 'دانلود بکاپ',
    'backup.restored': 'بازیابی بکاپ',
    'backup.restored_telegram': 'بازیابی بکاپ از تلگرام',
    'user.created': 'ساخت مدیر',
    'user.updated': 'ویرایش مدیر',
    'user.deleted': 'حذف مدیر',
    'telegram.updated': 'تغییر تنظیمات ربات تلگرام',
    'telegram.tested': 'تست ربات تلگرام',
    'access.updated': 'تغییر تنظیمات دسترسی',
    'settings.updated': 'تغییر تنظیمات پنل',
    'settings.panel_address_updated': 'تغییر پورت یا مسیر پنل',
  };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const app = () => document.getElementById('app');
  const modalRoot = () => document.getElementById('modal-root');

  // ------------------------------------------------------------------ utils

  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  // Same unambiguous alphabet the server uses for generated credentials
  // (no 0/O, 1/l/I) so short passwords stay easy to read aloud and share.
  const RANDOM_PASSWORD_CLASSES = [
    'ABCDEFGHJKLMNPQRSTUVWXYZ',
    'abcdefghijkmnopqrstuvwxyz',
    '23456789',
  ];
  const RANDOM_PASSWORD_ALPHABET = RANDOM_PASSWORD_CLASSES.join('');

  // Uniform random integer in [0, max) using rejection sampling (256 is not
  // a multiple of the alphabet length, so plain modulo would be biased).
  function randomIndex(max) {
    const limit = Math.floor(256 / max) * max;
    const buf = new Uint8Array(1);
    for (;;) {
      globalThis.crypto.getRandomValues(buf);
      if (buf[0] < limit) return buf[0] % max;
    }
  }

  function generateRandomPassword(length) {
    const len = Math.max(1, Math.min(128, Number(length) || 8));
    const out = [];
    // Guarantee at least one uppercase letter, one lowercase letter and one
    // digit when the requested length allows it.
    for (const cls of RANDOM_PASSWORD_CLASSES) {
      if (out.length < len) out.push(cls[randomIndex(cls.length)]);
    }
    while (out.length < len) out.push(RANDOM_PASSWORD_ALPHABET[randomIndex(RANDOM_PASSWORD_ALPHABET.length)]);
    // Shuffle (Fisher-Yates) so the guaranteed characters are not at fixed positions.
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = randomIndex(i + 1);
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out.join('');
  }

  function fmtDate(iso, withTime) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    try {
      return new Intl.DateTimeFormat(localeTag(), withTime === false
        ? { year: 'numeric', month: 'short', day: 'numeric' }
        : { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
    } catch (e) {
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    }
  }

  function fmtNum(n) {
    const value = Number(n || 0);
    try { return value.toLocaleString(localeTag()); } catch (e) { return String(value); }
  }

  function fmtBytes(bytes) {
    let n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return L('۰ بایت', '0 B');
    const units = isEn()
      ? ['B', 'KB', 'MB', 'GB', 'TB']
      : ['بایت', 'کیلوبایت', 'مگابایت', 'گیگابایت', 'ترابایت'];
    let i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i += 1; }
    const text = i === 0 ? String(Math.round(n)) : n.toFixed(n >= 100 ? 0 : 1);
    return `${fmtNum(text)} ${units[i]}`;
  }

  function fmtDuration(sec) {
    let s = Math.max(0, Math.floor(Number(sec || 0)));
    const d = Math.floor(s / 86400); s -= d * 86400;
    const h = Math.floor(s / 3600); s -= h * 3600;
    const m = Math.floor(s / 60); s -= m * 60;
    const parts = [];
    if (isEn()) {
      if (d) parts.push(`${fmtNum(d)} ${d === 1 ? 'day' : 'days'}`);
      if (h) parts.push(`${fmtNum(h)} ${h === 1 ? 'hour' : 'hours'}`);
      if (m) parts.push(`${fmtNum(m)} ${m === 1 ? 'minute' : 'minutes'}`);
      if (!parts.length) parts.push(`${fmtNum(s)} ${s === 1 ? 'second' : 'seconds'}`);
      return parts.slice(0, 2).join(' and ');
    }
    if (d) parts.push(`${fmtNum(d)} روز`);
    if (h) parts.push(`${fmtNum(h)} ساعت`);
    if (m) parts.push(`${fmtNum(m)} دقیقه`);
    if (!parts.length) parts.push(`${fmtNum(s)} ثانیه`);
    return parts.slice(0, 2).join(' و ');
  }

  function can(perm) {
    if (!state.user) return false;
    if (state.user.isOwner || state.user.role === 'owner') return true;
    return Array.isArray(state.user.permissions) && state.user.permissions.includes(perm);
  }

  function visibleTabs() {
    return TABS.filter((t) => can(t.perm));
  }

  function isLocalHost() {
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname);
  }

  function initialBase() {
    try { return new URL('.', location.href).pathname.replace(/\/+$/, ''); } catch (e) { return ''; }
  }

  function apiUrl(path) {
    const base = (state.meta && state.meta.basePath) || initialBase();
    return `${base}${path}`;
  }

  function byteLen(str) {
    try { return new TextEncoder().encode(str).length; } catch (e) { return str.length; }
  }

  // -------------------------------------------------------------------- API

  class ApiError extends Error {
    constructor(message, status, code, data) {
      super(message);
      this.status = status;
      this.code = code;
      this.data = data || null;
    }
  }

  let sessionExpiredLock = false;

  async function api(method, path, options) {
    const opts = options || {};
    const headers = { Accept: 'application/json' };
    const init = { method, headers, credentials: 'same-origin' };
    if (method !== 'GET' && method !== 'HEAD') {
      headers['X-Requested-With'] = (state.meta && state.meta.csrfValue) || 'ProxyGate';
    }
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    let res;
    try {
      res = await fetch(apiUrl(path), init);
    } catch (e) {
      throw new ApiError('ارتباط با سرور برقرار نشد. اتصال شبکه یا وضعیت سرویس را بررسی کنید.', 0, 'network_error');
    }
    let data = null;
    const text = await res.text();
    if (text) { try { data = JSON.parse(text); } catch (e) { data = text; } }
    if (!res.ok) {
      const message = (data && typeof data === 'object' && data.error) ? data.error : `درخواست با خطا مواجه شد (کد ${res.status}).`;
      const err = new ApiError(message, res.status, data && data.code, data);
      if (res.status === 401 && opts.auth !== false && state.user && !sessionExpiredLock) {
        sessionExpiredLock = true;
        try { onSessionExpired(); } finally { setTimeout(() => { sessionExpiredLock = false; }, 1500); }
      }
      throw err;
    }
    return data;
  }

  function errMessage(err) {
    if (!err) return 'خطای ناشناخته رخ داد.';
    let msg = err.message || 'خطای ناشناخته رخ داد.';
    if (err.status === 429 && err.data && err.data.details && err.data.details.retryAfterSec) {
      const mins = Math.max(1, Math.ceil(Number(err.data.details.retryAfterSec) / 60));
      msg += ` (حدود ${fmtNum(mins)} دقیقه دیگر تلاش کنید)`;
    }
    return msg;
  }

  // ----------------------------------------------------------------- toasts

  function toast(message, type, timeout) {
    const host = document.getElementById('toasts');
    if (!host) return;
    const kind = type || 'info';
    const iconName = kind === 'success' ? 'checkCircle' : kind === 'error' ? 'alert' : kind === 'warn' ? 'alert' : 'info';
    const el = document.createElement('div');
    el.className = `toast toast-${kind}`;
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    el.innerHTML = `${icon(iconName)}<div class="grow">${esc(message)}</div>`;
    host.appendChild(el);
    const remove = () => {
      if (!el.isConnected) return;
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 220);
    };
    setTimeout(remove, timeout || (kind === 'error' ? 6500 : 4200));
    el.addEventListener('click', remove);
  }

  function toastError(err) {
    toast(errMessage(err), 'error');
  }

  // ----------------------------------------------------------------- modals

  let modalKeyHandler = null;
  let confirmResolver = null;

  function openModal(html, options) {
    const opts = options || {};
    const root = modalRoot();
    if (!root) return;
    root.innerHTML = `<div class="modal-overlay" data-action="modal-overlay" role="presentation"><div class="modal ${opts.size === 'lg' ? 'modal-lg' : opts.size === 'sm' ? 'modal-sm' : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title">${html}</div></div>`;
    state.modalOpen = true;
    if (!modalKeyHandler) {
      modalKeyHandler = (ev) => {
        if (ev.key === 'Escape' && state.modalOpen) {
          if (opts && opts.persistent) return;
          closeModal();
        }
      };
      document.addEventListener('keydown', modalKeyHandler);
    }
    const autofocus = root.querySelector('[data-autofocus]');
    if (autofocus) setTimeout(() => { try { autofocus.focus(); } catch (e) { /* ignore */ } }, 30);
  }

  function closeModal() {
    const root = modalRoot();
    if (root) root.innerHTML = '';
    state.modalOpen = false;
    if (confirmResolver) {
      const resolve = confirmResolver;
      confirmResolver = null;
      resolve(false);
    }
  }

  function modalHead(title) {
    return `<div class="modal-head"><h2 id="modal-title">${esc(title)}</h2><button class="modal-close" type="button" data-action="close-modal" aria-label="بستن">${icon('x')}</button></div>`;
  }

  function showFormError(form, message) {
    if (!form) return;
    const box = form.querySelector('[data-role="form-error"]');
    if (box) {
      box.textContent = message;
      box.classList.remove('hidden');
    }
    try { box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* ignore */ }
  }

  function clearFormError(form) {
    const box = form && form.querySelector('[data-role="form-error"]');
    if (box) { box.classList.add('hidden'); box.textContent = ''; }
  }

  function confirmDialog(opts) {
    return new Promise((resolve) => {
      confirmResolver = resolve;
      const danger = opts.danger !== false;
      openModal(`
        ${modalHead(opts.title || 'تأیید عملیات')}
        <div class="modal-body"><div class="confirm-message">${opts.html || esc(opts.message || '')}</div></div>
        <div class="modal-foot">
          <button class="btn btn-ghost" type="button" data-action="confirm-cancel">انصراف</button>
          <button class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" type="button" data-action="confirm-ok" data-autofocus>${esc(opts.confirmLabel || 'تأیید')}</button>
        </div>`, { size: 'sm' });
    });
  }

  async function setBusy(btn, fn) {
    if (!btn || btn.dataset.busy === '1') return undefined;
    btn.dataset.busy = '1';
    btn.disabled = true;
    const previous = btn.innerHTML;
    btn.innerHTML = '<span class="spinner" style="width:15px;height:15px;border-width:2px" aria-hidden="true"></span>';
    try {
      return await fn();
    } finally {
      if (btn.isConnected) {
        btn.disabled = false;
        btn.innerHTML = previous;
      }
      delete btn.dataset.busy;
    }
  }

  // --------------------------------------------------------------- status UI

  function stateBadge(status) {
    const key = ['running', 'stopped', 'starting', 'error', 'no_users'].includes(status) ? status : 'stopped';
    const cls = key === 'no_users' ? 'badge-amber' : `badge-${key}`;
    return `<span class="badge ${cls}"><span class="dot"></span>${esc(STATE_LABELS[key])}</span>`;
  }

  function protocolLabel(protocol) {
    return PROTOCOL_LABELS[protocol] || protocol || '—';
  }

  function modeLabel(mode) {
    return mode === 'tunnel' ? 'تانل (اوتباند)' : 'مستقیم';
  }

  function shortId(id) {
    return String(id || '').replace(/^inb_/, '');
  }

  function loadingBox(text) {
    return `<div class="loading-box"><div class="spinner" aria-hidden="true"></div><p>${esc(text || 'در حال بارگذاری…')}</p></div>`;
  }

  function errorBox(message) {
    return `<div class="error-box">${icon('alert', 'icon-lg')}<div class="strong">بارگذاری اطلاعات ناموفق بود</div><div class="small">${esc(message)}</div><button class="btn btn-soft btn-sm" type="button" data-action="refresh-page">${icon('refresh')}<span>تلاش دوباره</span></button></div>`;
  }

  function formErrorBox() {
    return '<div class="alert alert-danger hidden" data-role="form-error" role="alert"></div>';
  }

  // ------------------------------------------------------------- auth screens

  function brandBlock(tagline) {
    return `<div class="brand"><div class="brand-logo">${icon('shield')}</div><div><div class="brand-name">ProxyGate</div><div class="brand-tag">${esc(tagline || 'دروازه امن پروکسی شما')}</div></div></div>`;
  }

  function renderLogin() {
    const version = state.meta ? state.meta.version : '';
    const activationRequired = Boolean(state.meta && state.meta.activationRequired);
    const minLen = (state.meta && Number(state.meta.minPasswordLength)) || 8;
    const notice = state.loginNotice
      ? `<div class="alert alert-info" role="status">${icon('info')}<div>${esc(state.loginNotice)}</div></div>`
      : '';
    const insecure = location.protocol === 'http:' && !isLocalHost();
    const loginForm = `
      <div class="login-title">${esc(L('ورود به پنل مدیریت', 'Sign in to the admin panel'))}</div>
      ${notice}
      <form class="login-form" id="login-form" data-form="login" autocomplete="off" novalidate method="post">
        <div class="alert alert-danger hidden" data-role="form-error" role="alert"></div>
        <div class="field" id="login-username-field">
          <label for="login-username">${esc(L('نام کاربری', 'Username'))}</label>
          <input class="input ltr" id="login-username" name="username" type="text" maxlength="32" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="admin" required>
        </div>
        <div class="field">
          <label for="login-password">${esc(L('رمز عبور', 'Password'))}</label>
          <div class="input-with-btn">
            <input class="input ltr" id="login-password" name="password" type="password" maxlength="256" autocomplete="current-password" required autofocus>
            <button class="btn btn-ghost btn-icon" type="button" data-action="toggle-secret" data-target="login-password" aria-label="${esc(L('نمایش رمز عبور', 'Show password'))}">${icon('eye')}</button>
          </div>
        </div>
        <button class="btn btn-primary btn-block" type="submit" id="login-submit">${icon('lock')}<span>${esc(L('ورود به پنل', 'Sign in'))}</span></button>
      </form>`;
    const activationForm = `
      <div class="login-title">${esc(L('فعال‌سازی مدیر اصلی', 'Activate owner account'))}</div>
      ${notice}
      <div class="alert alert-info" role="status">${icon('info')}<div>${esc(L('این اولین ورود شماست. کد فعال‌سازی موقت را که پس از نصب دریافت کردید وارد کنید و نام کاربری و رمز عبور دلخواه خود را برای مدیر اصلی انتخاب کنید.', 'This is your first sign-in. Enter the temporary activation code you received after installation and choose the owner username and password.'))}</div></div>
      <form class="login-form" id="activate-form" data-form="activate-owner" autocomplete="off" novalidate method="post">
        <div class="alert alert-danger hidden" data-role="form-error" role="alert"></div>
        <div class="field">
          <label for="activate-code">${esc(L('کد فعال‌سازی موقت', 'Temporary activation code'))}</label>
          <input class="input ltr" id="activate-code" name="code" type="text" maxlength="32" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX" required autofocus>
        </div>
        <div class="field">
          <label for="activate-username">${esc(L('نام کاربری مدیر اصلی', 'Owner username'))}</label>
          <input class="input ltr" id="activate-username" name="username" type="text" maxlength="32" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="admin" required>
        </div>
        <div class="field">
          <label for="activate-password">${esc(L('رمز عبور جدید', 'New password'))}</label>
          <div class="input-with-btn">
            <input class="input ltr" id="activate-password" name="password" type="password" maxlength="256" autocomplete="new-password" minlength="${minLen}" required>
            <button class="btn btn-ghost btn-icon" type="button" data-action="toggle-secret" data-target="activate-password" aria-label="${esc(L('نمایش رمز عبور', 'Show password'))}">${icon('eye')}</button>
          </div>
        </div>
        <div class="field">
          <label for="activate-password2">${esc(L('تکرار رمز عبور', 'Repeat password'))}</label>
          <input class="input ltr" id="activate-password2" name="password2" type="password" maxlength="256" autocomplete="new-password" minlength="${minLen}" required>
        </div>
        <div class="hint">${esc(L('نام کاربری ۳ تا ۳۲ کاراکتر با حروف کوچک انگلیسی، عدد، نقطه، خط تیره یا زیرخط؛ رمز عبور حداقل ۸ کاراکتر.', 'Username: 3–32 lowercase letters, digits, dot, dash or underscore; password: at least 8 characters.'))}</div>
        <button class="btn btn-primary btn-block" type="submit" id="activate-submit">${icon('key')}<span>${esc(L('فعال‌سازی و ورود', 'Activate & sign in'))}</span></button>
      </form>`;
    app().innerHTML = `
      <div class="login-wrap">
        <div class="login-shell">
          <div class="login-card">
            ${brandBlock()}
            ${activationRequired ? activationForm : loginForm}
            <div class="login-foot">
              ${langSwitchHtml()}
              <span>${version ? `${esc(L('نسخه', 'Version'))} ${esc(version)}` : ''}</span>
            </div>
          </div>
          ${insecure ? `<div class="alert alert-warn">${icon('alert')}<div>${esc(L('اتصال فعلی HTTPS نیست و رمز عبور به‌صورت رمزنگاری‌نشده ارسال می‌شود. برای ورود امن، دامنه را در بخش «دسترسی و دامنه» تنظیم و SSL خودکار را فعال کنید.', 'The current connection is not HTTPS and the password is sent unencrypted. For a secure login, set a domain in "Access & domain" and enable automatic SSL.'))}</div></div>` : ''}
          <div class="login-note">${esc(L('این صفحه فقط از مسیر محرمانهٔ پنل در دسترس است. تمامی نشست‌ها با کوکی امن و محافظت CSRF اداره می‌شوند.', 'This page is only reachable through the panel secret path. All sessions use secure cookies and CSRF protection.'))}</div>
        </div>
      </div>`;
  }

  function onSessionExpired() {
    if (!state.user) return;
    state.user = null;
    state.session = null;
    state.page = {};
    state.loading = {};
    state.errors = {};
    state.ui = defaultUi();
    state.previewTheme = null;
    state.savedTheme = state.meta && state.meta.theme ? normalizeTheme(state.meta.theme) : state.savedTheme;
    applyTheme(savedTheme());
    state.loginNotice = 'نشست شما منقضی شد یا معتبر نیست. لطفاً دوباره وارد شوید.';
    closeModal();
    try { history.replaceState(null, '', `${apiUrl('/')}`); } catch (e) { /* ignore */ }
    renderLogin();
    toast('نشست شما منقضی شد؛ دوباره وارد شوید.', 'warn');
  }

  // ------------------------------------------------------------------ shell

  function currentTabDef() {
    return TABS.find((t) => t.id === state.tab) || TABS[0];
  }

  function navItemHtml(tab) {
    return `<button class="nav-item${state.tab === tab.id ? ' active' : ''}" type="button" data-action="nav" data-tab="${tab.id}" data-nav="${tab.id}">${icon(tab.icon)}<span>${esc(tab.label)}</span><span class="nav-badge hidden" data-nav-badge="${tab.id}"></span></button>`;
  }

  function renderShell() {
    const user = state.user;
    const version = state.meta ? state.meta.version : '';
    const tabs = visibleTabs();
    if (!tabs.some((t) => t.id === state.tab)) state.tab = tabs.length ? tabs[0].id : 'dashboard';
    const rawName = user.displayName || user.username || '';
    const displayName = (user.isOwner && (!rawName || rawName === 'مدیر اصلی'))
      ? L('مدیر اصلی', 'Owner')
      : (rawName || L('مدیر', 'Admin'));
    const initial = Array.from(displayName.trim())[0] || 'P';
    app().innerHTML = `
      <div class="shell" id="shell">
        <aside class="sidebar" aria-label="ناوبری پنل">
          <div class="sidebar-brand">
            <div class="brand-logo">${icon('shield')}</div>
            <div><div class="brand-name">ProxyGate</div><div class="brand-tag">${version ? `نسخه ${esc(version)}` : 'پنل مدیریت پروکسی'}</div></div>
          </div>
          <div class="nav-label">مدیریت</div>
          <nav class="nav">${tabs.map(navItemHtml).join('')}</nav>
          <div class="sidebar-foot">
            <div class="sidebar-lang">${langSwitchHtml()}</div>
            <div class="user-chip">
              <div class="avatar" aria-hidden="true">${esc(initial)}</div>
              <div class="grow">
                <div class="user-name" data-no-i18n>${esc(displayName)}</div>
                <div class="user-role"><span data-no-i18n>${esc(roleLabelText(user.isOwner ? 'owner' : user.role))}</span>${user.username ? ` · <span class="ltr" data-no-i18n>${esc(user.username)}</span>` : ''}</div>
              </div>
            </div>
            <div class="sidebar-actions">
              <button class="btn btn-ghost btn-sm" type="button" data-action="open-change-password" title="تغییر رمز عبور">${icon('key')}<span>تغییر رمز</span></button>
              <button class="btn btn-ghost btn-sm" type="button" data-action="logout" title="خروج از حساب">${icon('logout')}<span>خروج</span></button>
            </div>
          </div>
        </aside>
        <div class="sidebar-overlay" data-action="close-sidebar"></div>
        <div class="main">
          <header class="topbar">
            <button class="btn btn-ghost btn-icon menu-btn" type="button" data-action="open-sidebar" aria-label="باز کردن منو">${icon('menu')}</button>
            <div class="grow">
              <h1 id="page-title"></h1>
              <div class="topbar-sub" id="page-sub"></div>
            </div>
            <button class="btn btn-ghost btn-sm" type="button" data-action="refresh-page" title="به‌روزرسانی اطلاعات">${icon('refresh')}<span class="nowrap">به‌روزرسانی</span></button>
          </header>
          <main class="content" id="content"></main>
        </div>
      </div>`;
    updateChrome();
    renderContent();
  }

  function updateChrome() {
    const tab = currentTabDef();
    const title = document.getElementById('page-title');
    const sub = document.getElementById('page-sub');
    if (title) title.textContent = tab.title;
    if (sub) sub.textContent = L(tab.sub, tab.subEn || tab.sub);
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.nav === state.tab);
    });
    const inbounds = state.page.inbounds && state.page.inbounds.inbounds;
    const badge = document.querySelector('[data-nav-badge="inbounds"]');
    if (badge) {
      if (state.tab !== 'inbounds' && Array.isArray(inbounds) && inbounds.length > 0) {
        badge.textContent = fmtNum(inbounds.length);
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }
  }

  const LOADERS = {
    async dashboard() {
      const data = await api('GET', '/api/dashboard');
      state.page.dashboard = data;
    },
    async stats() {
      const data = await api('GET', '/api/stats/traffic?days=14&weeks=12');
      state.page.stats = data;
    },
    async inbounds() {
      const data = await api('GET', '/api/inbounds');
      state.page.inbounds = data;
    },
    async 'proxy-users'() {
      const data = await api('GET', '/api/inbounds');
      state.page.inbounds = data;
    },
    async backups() {
      const data = await api('GET', '/api/backups');
      state.page.backups = data;
    },
    async users() {
      const data = await api('GET', '/api/users');
      state.page.users = data;
    },
    async telegram() {
      const data = await api('GET', '/api/telegram');
      state.page.telegram = data;
    },
    async access() {
      const [data, progressData] = await Promise.all([
        api('GET', '/api/settings/access'),
        api('GET', '/api/settings/access/progress').catch(() => null),
      ]);
      state.page.access = data;
      if (progressData) state.ui.accessProgress = progressData.progress || null;
    },
    async settings() {
      const data = await api('GET', '/api/settings/panel');
      state.page.settings = data;
      // The server copy is authoritative when this tab is (re)opened.
      const saved = normalizeTheme(data.settings && data.settings.theme);
      state.savedTheme = saved;
      state.previewTheme = null;
      if (state.meta) state.meta.theme = saved;
      applyTheme(saved);
    },
    async audit() {
      const data = await api('GET', '/api/audit?limit=200');
      state.page.audit = data;
    },
  };

  async function refreshTab(tabId, options) {
    const opts = options || {};
    if (!state.user) return;
    const loader = LOADERS[tabId];
    if (!loader) return;
    if (state.loading[tabId] && opts.silent) return;
    state.loading[tabId] = true;
    if (!opts.silent) {
      state.errors[tabId] = null;
      if (state.tab === tabId) renderContent();
    }
    try {
      await loader();
      state.errors[tabId] = null;
    } catch (err) {
      if (err && err.status === 401) return;
      if (opts.silent) return;
      state.errors[tabId] = errMessage(err);
    } finally {
      state.loading[tabId] = false;
    }
    if (!state.user) return;
    if (state.tab === tabId && (!opts.silent || !state.modalOpen)) renderContent();
  }

  function renderContent() {
    const host = document.getElementById('content');
    if (!host) return;
    const tabId = state.tab;
    const dataKey = tabId === 'proxy-users' ? 'inbounds' : tabId;
    const def = currentTabDef();
    if (!visibleTabs().some((t) => t.id === tabId)) {
      host.innerHTML = errorBox('شما به این بخش دسترسی ندارید.');
      return;
    }
    if (state.loading[tabId] && !state.page[dataKey]) {
      host.innerHTML = loadingBox();
      return;
    }
    if (state.errors[tabId] && !state.loading[tabId]) {
      host.innerHTML = errorBox(state.errors[tabId]);
      return;
    }
    const data = state.page[dataKey];
    if (data === undefined) {
      host.innerHTML = loadingBox();
      return;
    }
    const renderers = {
      dashboard: renderDashboard,
      stats: renderStats,
      inbounds: renderInbounds,
      'proxy-users': renderProxyUsers,
      backups: renderBackups,
      users: renderUsers,
      telegram: renderTelegram,
      access: renderAccess,
      settings: renderSettings,
      audit: renderAudit,
    };
    try {
      host.innerHTML = renderers[tabId](data, def);
    } catch (err) {
      host.innerHTML = errorBox('نمایش این بخش با خطا مواجه شد.');
      if (window.console && console.error) console.error(err);
    }
    updateChrome();
  }

  async function navigate(tabId, options) {
    const opts = options || {};
    if (!state.user) return;
    const allowed = visibleTabs();
    const target = allowed.some((t) => t.id === tabId) ? tabId : (allowed[0] ? allowed[0].id : 'dashboard');
    const changed = state.tab !== target;
    state.tab = target;
    // Leaving the Settings tab discards any unsaved live theme preview.
    if (target !== 'settings' && state.previewTheme) {
      state.previewTheme = null;
      applyTheme(savedTheme());
    }
    state.sidebarOpen = false;
    const shell = document.getElementById('shell');
    if (shell) shell.classList.remove('sidebar-open');
    // Also normalize the hash when the requested tab was not permitted, so the
    // address bar never advertises a section the current user cannot open.
    if (opts.updateHash !== false || target !== tabId) {
      try { history.replaceState(null, '', `${apiUrl('/')}#${target}`); } catch (e) { /* ignore */ }
    }
    if (changed) window.scrollTo(0, 0);
    updateChrome();
    if (changed || opts.force) {
      await refreshTab(target, { silent: false });
    } else {
      renderContent();
    }
  }

  async function refreshCurrent(options) {
    return refreshTab(state.tab, options || {});
  }

  // -------------------------------------------------------------- dashboard

  function resourceBarHtml(percent) {
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    const tone = value >= 90 ? ' danger' : (value >= 75 ? ' warn' : '');
    return `<div class="resource-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${fmtNum(Math.round(value))}"><div class="resource-fill${tone}" style="width:${value}%"></div></div>`;
  }

  function resourceItemHtml(iconName, tone, label, percent, detail) {
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    return `<div class="resource-item">
      <div class="resource-head">
        <div class="resource-label"><span class="resource-icon ${tone}">${icon(iconName)}</span><span>${esc(label)}</span></div>
        <div class="resource-value">${esc(L(`${fmtNum(value)}٪`, `${fmtNum(value)}%`))}</div>
      </div>
      ${resourceBarHtml(value)}
      <div class="resource-detail">${esc(detail)}</div>
    </div>`;
  }

  function resourcesCardHtml(resources) {
    const res = resources || {};
    const cpu = res.cpu || {};
    const mem = res.memory || {};
    const disk = res.disk || null;
    const cpuCores = Number(cpu.cores) > 0 ? Number(cpu.cores) : 1;
    const cpuDetail = L(
      `${fmtNum(cpuCores)} هستهٔ پردازشی`,
      `${fmtNum(cpuCores)} CPU ${cpuCores === 1 ? 'core' : 'cores'}`,
    );
    const memDetail = L(
      `${fmtBytes(mem.usedBytes || 0)} از ${fmtBytes(mem.totalBytes || 0)}`,
      `${fmtBytes(mem.usedBytes || 0)} of ${fmtBytes(mem.totalBytes || 0)}`,
    );
    const diskDetail = disk
      ? L(
        `${fmtBytes(disk.usedBytes || 0)} از ${fmtBytes(disk.totalBytes || 0)}`,
        `${fmtBytes(disk.usedBytes || 0)} of ${fmtBytes(disk.totalBytes || 0)}`,
      )
      : L('در دسترس نیست', 'Unavailable');
    const diskPercent = disk ? Number(disk.percent) || 0 : 0;
    return `<div class="card">
      <div class="card-head">
        <div><div class="card-title">${icon('activity')} مصرف منابع سرور</div><div class="card-sub">مصرف لحظه‌ای پردازنده، حافظه و دیسک</div></div>
      </div>
      <div class="card-body">
        <div class="resource-grid">
          ${resourceItemHtml('zap', '', 'پردازنده (CPU)', Number(cpu.percent) || 0, cpuDetail)}
          ${resourceItemHtml('server', 'cyan', 'حافظه (RAM)', Number(mem.percent) || 0, memDetail)}
          ${resourceItemHtml('database', 'violet', 'دیسک', diskPercent, diskDetail)}
        </div>
      </div>
    </div>`;
  }

  function renderDashboard(data) {
    const sys = data.system || {};
    const backup = data.backup || {};
    const tg = data.telegram || {};
    const audit = Array.isArray(data.recentAudit) ? data.recentAudit : [];
    const traffic = data.traffic || {};
    const recentDays = Array.isArray(traffic.daily) ? traffic.daily : [];
    const recentSub = L(
      `${fmtNum(recentDays.length)} روز اخیر؛ از امروز تا هفتهٔ پیش (به وقت UTC)`,
      `Last ${fmtNum(recentDays.length)} days; from today back to last week (UTC)`,
    );

    return `<div class="stack">
      ${resourcesCardHtml(sys.resources)}

      ${trafficChartCard(L('آمار ترافیک هفتهٔ اخیر', 'Past week traffic'), recentSub, recentDays, 'daily')}

      <div class="two-col">
        <div class="card">
          <div class="card-head"><div class="card-title">${icon('archive')} بکاپ خودکار</div></div>
          <div class="card-body">
            <dl class="kv">
              <dt>وضعیت</dt><dd>${backup.enabled ? `<span class="badge badge-green"><span class="dot"></span>فعال — هر ${fmtNum(backup.intervalHours || 0)} ساعت</span>` : '<span class="badge badge-gray">غیرفعال</span>'}</dd>
              <dt>آخرین بکاپ</dt><dd>${esc(fmtDate(backup.lastBackupAt))}</dd>
              <dt>آخرین بکاپ خودکار</dt><dd>${esc(fmtDate(backup.lastAutoAt))}</dd>
              <dt>نگهداری</dt><dd>${fmtNum(backup.retention || 0)} نسخهٔ آخر</dd>
            </dl>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><div class="card-title">${icon('send')} ربات تلگرام</div></div>
          <div class="card-body">
            <dl class="kv">
              <dt>وضعیت</dt><dd>${tgStatusBadge(tg.status)}${tg.username ? ` <span class="ltr small muted">@${esc(tg.username)}</span>` : ''}</dd>
              <dt>مدیران تلگرام</dt><dd>${fmtNum((tg.adminChatIds || []).length)} شناسه</dd>
              ${tg.lastError ? `<dt>آخرین خطا</dt><dd class="text-danger small">${esc(tg.lastError)}</dd>` : ''}
            </dl>
          </div>
        </div>
      </div>

      ${can('audit.read') ? `<div class="card">
        <div class="card-head">
          <div><div class="card-title">${icon('activity')} آخرین لاگ‌ها</div><div class="card-sub">فعالیت‌های اخیر مدیریتی و امنیتی</div></div>
          <button class="btn btn-ghost btn-sm" type="button" data-action="nav" data-tab="audit">${icon('arrow')}همهٔ لاگ‌ها</button>
        </div>
        <div class="card-body tight">${audit.length ? auditListHtml(audit) : '<div class="note">هنوز لاگی ثبت نشده است.</div>'}</div>
      </div>` : ''}
    </div>`;
  }

  // ------------------------------------------------------------------- stats

  function fmtTrafficDay(key, options) {
    const text = String(key || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    const date = new Date(`${text}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) return text;
    try {
      return new Intl.DateTimeFormat(localeTag(), Object.assign({ timeZone: 'UTC' }, options || {})).format(date);
    } catch (e) {
      return text;
    }
  }

  function shiftTrafficDay(key, days) {
    const date = new Date(`${key}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) return key;
    return new Date(date.getTime() + days * 86400000).toISOString().slice(0, 10);
  }

  function trafficSummaryCard(iconName, tone, label, bucket) {
    const data = bucket || {};
    const up = Number(data.up) || 0;
    const down = Number(data.down) || 0;
    const total = Number(data.total) || (up + down);
    const sub = L(
      `آپلینک ${fmtBytes(up)} · دانلینک ${fmtBytes(down)}`,
      `Upload ${fmtBytes(up)} · Download ${fmtBytes(down)}`,
    );
    return `<div class="stat-card">
      <div class="stat-icon ${tone}">${icon(iconName)}</div>
      <div class="stat-info">
        <div class="stat-value">${esc(fmtBytes(total))}</div>
        <div class="stat-label">${esc(label)}</div>
        <div class="stat-sub">${esc(sub)}</div>
      </div>
    </div>`;
  }

  function trafficChartHtml(series, kind) {
    const list = Array.isArray(series) ? series : [];
    const max = Math.max(1, ...list.map((item) => Number(item.total) || 0));
    const cols = list.map((item) => {
      const key = kind === 'weekly' ? item.weekStart : item.date;
      const up = Number(item.up) || 0;
      const down = Number(item.down) || 0;
      const total = up + down;
      const height = total > 0 ? Math.max(4, Math.round((total / max) * 100)) : 0;
      const upShare = total > 0 ? Math.round((up / total) * 100) : 0;
      const shortLabel = fmtTrafficDay(key, { month: 'short', day: 'numeric' });
      const fullLabel = kind === 'weekly'
        ? L(
          `${fmtTrafficDay(key, { month: 'short', day: 'numeric' })} تا ${fmtTrafficDay(shiftTrafficDay(key, 6), { month: 'short', day: 'numeric' })}`,
          `${fmtTrafficDay(key, { month: 'short', day: 'numeric' })} – ${fmtTrafficDay(shiftTrafficDay(key, 6), { month: 'short', day: 'numeric' })}`,
        )
        : fmtTrafficDay(key, { year: 'numeric', month: 'long', day: 'numeric' });
      const tip = kind === 'weekly'
        ? L(
          `هفتهٔ ${fullLabel} — آپلینک: ${fmtBytes(up)} · دانلینک: ${fmtBytes(down)} · مجموع: ${fmtBytes(total)}`,
          `Week of ${fullLabel} — Upload: ${fmtBytes(up)} · Download: ${fmtBytes(down)} · Total: ${fmtBytes(total)}`,
        )
        : L(
          `${fullLabel} — آپلینک: ${fmtBytes(up)} · دانلینک: ${fmtBytes(down)} · مجموع: ${fmtBytes(total)}`,
          `${fullLabel} — Upload: ${fmtBytes(up)} · Download: ${fmtBytes(down)} · Total: ${fmtBytes(total)}`,
        );
      return `<div class="chart-col" tabindex="0" title="${esc(tip)}" aria-label="${esc(tip)}">
        <div class="chart-bar-slot">
          <div class="chart-bar${total > 0 ? '' : ' empty'}" style="height:${height}%">
            ${total > 0 ? `<span class="chart-seg up" style="height:${upShare}%"></span><span class="chart-seg down" style="height:${100 - upShare}%"></span>` : ''}
          </div>
        </div>
        <div class="chart-tick">${esc(shortLabel)}</div>
      </div>`;
    }).join('');
    return `<div class="chart" dir="ltr" role="group" aria-label="${esc(L('نمودار مصرف ترافیک', 'Traffic usage chart'))}">${cols}</div>`;
  }

  function trafficChartCard(title, sub, series, kind) {
    return `<div class="card">
      <div class="card-head">
        <div><div class="card-title">${icon('chart')} ${esc(title)}</div><div class="card-sub">${esc(sub)}</div></div>
        <div class="chart-legend">
          <span><i class="chart-dot up"></i>${esc(L('آپلینک', 'Upload'))}</span>
          <span><i class="chart-dot down"></i>${esc(L('دانلینک', 'Download'))}</span>
        </div>
      </div>
      <div class="card-body">${trafficChartHtml(series, kind)}</div>
    </div>`;
  }

  function renderStats(data) {
    const totals = data.totals || {};
    const daily = Array.isArray(data.daily) ? data.daily : [];
    const weekly = Array.isArray(data.weekly) ? data.weekly : [];
    const trackedSinceFa = data.trackedSince
      ? `ثبت آمار از ${fmtTrafficDay(data.trackedSince, { year: 'numeric', month: 'long', day: 'numeric' })}`
      : 'هنوز آماری ثبت نشده است.';
    const trackedSinceEn = data.trackedSince
      ? `Tracking since ${fmtTrafficDay(data.trackedSince, { year: 'numeric', month: 'long', day: 'numeric' })}`
      : 'No traffic recorded yet.';
    const desc = L(
      `مصرف ترافیک همهٔ اینباندهای در حال اجرا به تفکیک روز و هفته. پنل هر ۶۰ ثانیه مصرف موتورها را ثبت می‌کند و حداکثر ۱۸۰ روز نگه می‌دارد. ${trackedSinceFa}`,
      `Traffic usage of all running inbounds by day and week. The panel records engine usage every 60 seconds and keeps up to 180 days. ${trackedSinceEn}`,
    );
    const dailySub = L(`${fmtNum(daily.length)} روز اخیر به وقت UTC`, `Last ${fmtNum(daily.length)} days (UTC)`);
    const weeklySub = L(`${fmtNum(weekly.length)} هفتهٔ اخیر؛ هر هفته از دوشنبه تا یکشنبه`, `Last ${fmtNum(weekly.length)} weeks; each week runs Monday to Sunday`);

    return `<div class="stack">
      <div class="page-actions">
        <div class="page-desc">${esc(desc)}</div>
      </div>

      <div class="stats-grid">
        ${trafficSummaryCard('clock', 'cyan', L('امروز', 'Today'), totals.today)}
        ${trafficSummaryCard('chart', '', L('۷ روز اخیر', 'Last 7 days'), totals.last7Days)}
        ${trafficSummaryCard('activity', 'violet', L('۳۰ روز اخیر', 'Last 30 days'), totals.last30Days)}
        ${trafficSummaryCard('database', 'green', L('کل دوره', 'All time'), totals.allTime)}
      </div>

      ${trafficChartCard(L('مصرف روزانه', 'Daily usage'), dailySub, daily, 'daily')}
      ${trafficChartCard(L('مصرف هفتگی', 'Weekly usage'), weeklySub, weekly, 'weekly')}

      <div class="note info">${icon('info', 'icon-sm')} روزها و هفته‌ها بر اساس ساعت هماهنگ جهانی (UTC) محاسبه می‌شوند و هفته‌ها از دوشنبه شروع می‌شوند. آمار ترافیک برای موتور MTProto در دسترس نیست و این بخش فقط ترافیک اینباندهای SOCKS5 را نشان می‌دهد.</div>
    </div>`;
  }

  // --------------------------------------------------------------- inbounds

  function transportLabel(transport) {
    if (transport === 'secure') return 'Secure (dd)';
    if (transport === 'classic') return 'Classic';
    return 'FakeTLS (ee)';
  }

  /** Aggregate user counters for the inbound summary (never lists the users themselves). */
  function proxyUserStateCounts(inbound) {
    const users = Array.isArray(inbound && inbound.users) ? inbound.users : [];
    const counts = { total: users.length, active: 0, disabled: 0, quota: 0, expired: 0 };
    users.forEach((user) => {
      if (!user) return;
      if (!user.enabled) counts.disabled += 1;
      if (user.blocked) {
        if (user.blockReason === 'expired') counts.expired += 1;
        else counts.quota += 1;
      } else if (user.enabled) {
        counts.active += 1;
      }
    });
    return counts;
  }

  function inboundCardHtml(ib) {
    const st = ib.state || {};
    const status = st.status || 'stopped';
    const canWrite = can('inbounds.write');
    const isMt = ib.protocol === 'mtproto';
    const items = [];
    items.push(`<div class="item"><div class="k">شنود روی</div><div class="v mono">${esc(ib.listenHost)}:${esc(ib.port)}</div></div>`);
    items.push(`<div class="item"><div class="k">آدرس عمومی</div><div class="v mono">${esc(ib.effectivePublicHost || '—')}</div></div>`);
    if (ib.mode === 'tunnel' && ib.upstream) {
      const up = ib.upstream;
      items.push(`<div class="item"><div class="k">اوتباند (تانل)</div><div class="v mono">${esc(String(up.type || 'socks5').toUpperCase())} · ${esc(up.host)}:${esc(up.port)}${(up.username || up.hasAuth) ? ' <span>· با احراز هویت</span>' : ''}</div></div>`);
    } else {
      items.push(`<div class="item"><div class="k">مسیر خروج</div><div class="v">مستقیم از سرور</div></div>`);
    }
    if (isMt && ib.mtproto) {
      const mt = ib.mtproto;
      items.push(`<div class="item"><div class="k">حالت انتقال</div><div class="v">${esc(transportLabel(mt.transport))}</div></div>`);
      items.push(`<div class="item"><div class="k">کانال تبلیغاتی</div><div class="v">${mt.channel ? `<span class="ltr">${esc(mt.channel)}</span> ${mt.adTagActive ? '<span class="badge badge-green">Ad Tag فعال</span>' : '<span class="badge badge-amber">بدون Ad Tag</span>'}` : '<span class="muted">تنظیم نشده</span>'}</div></div>`);
    } else if (ib.protocol === 'socks5') {
      items.push(`<div class="item"><div class="k">احراز هویت</div><div class="v"><span class="badge badge-green">نام کاربری و رمز (اختصاصی هر کاربر)</span></div></div>`);
    }

    const counts = proxyUserStateCounts(ib);
    const maxProxyUsers = Number(ib.maxProxyUsers) > 0 ? Number(ib.maxProxyUsers) : 200;

    const stats = st.stats;
    let statsHtml = '';
    if (stats) {
      statsHtml = `<div class="inbound-stats">
        <span>اتصالات فعال: <b>${fmtNum(stats.activeConnections || 0)}</b></span>
        <span>کل اتصالات: <b>${fmtNum(stats.totalConnections || 0)}</b></span>
        <span>آپلینک: <b>${fmtBytes(stats.bytesUp || 0)}</b></span>
        <span>دانلینک: <b>${fmtBytes(stats.bytesDown || 0)}</b></span>
        ${st.pid ? `<span>PID: <b class="ltr">${esc(st.pid)}</b></span>` : ''}
      </div>`;
    } else if (isMt) {
      statsHtml = `<div class="inbound-stats"><span>${L('آمار ترافیک برای موتور MTProto در دسترس نیست', 'Traffic statistics are not available for the MTProto engine')}${st.pid ? ` · PID: <b class="ltr">${esc(st.pid)}</b>` : ''}</span></div>`;
    }

    const actions = [];
    if (canWrite) {
      actions.push(`<button class="btn btn-ghost btn-sm" type="button" data-action="inbound-edit" data-id="${esc(ib.id)}">${icon('edit')}<span>ویرایش</span></button>`);
      if (status === 'running' || status === 'starting') {
        actions.push(`<button class="btn btn-ghost btn-sm" type="button" data-action="inbound-stop" data-id="${esc(ib.id)}">${icon('stop')}<span>توقف</span></button>`);
      } else {
        actions.push(`<button class="btn btn-success btn-sm" type="button" data-action="inbound-start" data-id="${esc(ib.id)}">${icon('play')}<span>اجرا</span></button>`);
      }
      if (ib.enabled) {
        actions.push(`<button class="btn btn-ghost btn-sm" type="button" data-action="inbound-restart" data-id="${esc(ib.id)}">${icon('restart')}<span>راه‌اندازی مجدد</span></button>`);
      }
      actions.push(`<button class="btn btn-ghost btn-sm" type="button" data-action="inbound-logs" data-id="${esc(ib.id)}">${icon('terminal')}<span>لاگ‌ها</span></button>`);
      actions.push(`<button class="btn btn-ghost btn-sm text-danger" type="button" data-action="inbound-delete" data-id="${esc(ib.id)}">${icon('trash')}<span>حذف</span></button>`);
    }

    // The inbounds section never lists users: only aggregate counters are
    // shown here and all user management happens in the «کاربران» section.
    const userBadges = [
      `<span class="badge badge-gray">${esc(L(`${fmtNum(counts.total)} کاربر`, counts.total === 1 ? '1 user' : `${fmtNum(counts.total)} users`))}</span>`,
      `<span class="badge badge-green">${esc(L(`${fmtNum(counts.active)} فعال`, `${fmtNum(counts.active)} active`))}</span>`,
    ];
    if (counts.disabled) userBadges.push(`<span class="badge badge-gray">${esc(L(`${fmtNum(counts.disabled)} غیرفعال`, `${fmtNum(counts.disabled)} disabled`))}</span>`);
    if (counts.quota) userBadges.push(`<span class="badge badge-red">${esc(L(`${fmtNum(counts.quota)} اتمام حجم`, `${fmtNum(counts.quota)} data exhausted`))}</span>`);
    if (counts.expired) userBadges.push(`<span class="badge badge-purple">${esc(L(`${fmtNum(counts.expired)} تاریخ تمام شده`, `${fmtNum(counts.expired)} date expired`))}</span>`);
    userBadges.push(`<span class="badge badge-gray">${esc(L(`ظرفیت: ${fmtNum(counts.total)} از ${fmtNum(maxProxyUsers)}`, `Capacity: ${fmtNum(counts.total)} of ${fmtNum(maxProxyUsers)}`))}</span>`);
    const usersHtml = `<div class="inbound-users-summary">
      <div class="inbound-users-summary-head">
        <span class="inbound-users-summary-title">${icon('users')} ${esc(L('خلاصهٔ کاربران', 'Users summary'))}</span>
        <button class="btn btn-ghost btn-sm" type="button" data-action="inbound-view-users" data-id="${esc(ib.id)}">${icon('users')}<span>${esc(L('مدیریت در بخش کاربران', 'Manage in Users'))}</span></button>
      </div>
      <div class="inbound-users-summary-badges">${userBadges.join('')}</div>
    </div>`;
    const errorHtml = status === 'no_users'
      ? `<div class="note warn">${esc(NO_USERS_MSG)}</div>`
      : (st.lastError ? `<div class="inbound-error"><strong>آخرین خطا:</strong> ${esc(st.lastError)}</div>` : '');

    return `<div class="inbound-card">
      <div class="inbound-head">
        <div class="proto-icon ${isMt ? 'mtproto' : 'socks5'}">${icon(isMt ? 'send' : 'zap', 'icon-lg')}</div>
        <div class="grow">
          <div class="inbound-name">${esc(ib.name)}</div>
          <div class="inbound-sub">
            <span class="badge ${isMt ? 'badge-violet' : 'badge-cyan'}">${esc(protocolLabel(ib.protocol))}</span>
            <span class="badge ${ib.mode === 'tunnel' ? 'badge-blue' : 'badge-gray'}">${esc(ib.mode === 'tunnel' ? 'تانل' : 'مستقیم')}</span>
            ${stateBadge(status)}
            ${ib.enabled ? '' : '<span class="badge badge-amber">غیرفعال در تنظیمات</span>'}
          </div>
        </div>
      </div>
      <div class="inbound-kv">${items.join('')}</div>
      ${errorHtml}
      ${statsHtml}
      ${usersHtml}
      ${actions.length ? `<div class="inbound-actions">${actions.join('')}</div>` : '<div class="note">دسترسی شما فقط مشاهده است؛ برای تغییر تنظیمات با مدیر پنل هماهنگ کنید.</div>'}
    </div>`;
  }

  const AUTO_PROXY_USER_NAME = /^کاربر\s+[0-9۰-۹]+$/;

  /** Real display name for a proxy user; legacy auto labels («کاربر N») fall back to the username. */
  function proxyUserDisplayName(user) {
    const name = String((user && user.name) || '').trim();
    const username = String((user && user.username) || '').trim();
    if (name && !AUTO_PROXY_USER_NAME.test(name)) return name;
    return username || name || '—';
  }

  function proxyUserUsageSummary(user) {
    const limit = Number(user.dataLimitBytes) || 0;
    const used = Number(user.usedBytes) || 0;
    if (limit <= 0) {
      return isEn()
        ? `Usage: ${fmtBytes(used)} (unlimited)`
        : `حجم مصرفی: ${fmtBytes(used)} (بدون محدودیت)`;
    }
    const remaining = user.remainingBytes === null || user.remainingBytes === undefined
      ? Math.max(0, limit - used)
      : Number(user.remainingBytes);
    return isEn()
      ? `Data: ${fmtBytes(used)} of ${fmtBytes(limit)} (remaining ${fmtBytes(remaining)})`
      : `حجم: ${fmtBytes(used)} از ${fmtBytes(limit)} (باقی‌مانده ${fmtBytes(remaining)})`;
  }

  function proxyUserExpirySummary(user) {
    if (!user.expiresAt) return L('انقضا: ندارد', 'Expires: never');
    const dateText = fmtDate(user.expiresAt);
    const endMs = Date.parse(user.expiresAt);
    if (Number.isNaN(endMs)) return L(`انقضا: ${dateText}`, `Expires: ${dateText}`);
    const remainingSec = Math.floor((endMs - Date.now()) / 1000);
    if (remainingSec <= 0) return L(`انقضا: ${dateText} (منقضی شده)`, `Expires: ${dateText} (expired)`);
    return L(
      `انقضا: ${dateText} (${fmtDuration(remainingSec)} مانده)`,
      `Expires: ${dateText} (${fmtDuration(remainingSec)} left)`,
    );
  }

  /** Always lists usage volume, expiry date + remaining time and the concurrency cap (when set). */
  function proxyUserFullLimitParts(user) {
    const parts = [proxyUserUsageSummary(user), proxyUserExpirySummary(user)];
    if (Number(user.maxUsers) > 0) {
      parts.push(isEn() ? `Max ${fmtNum(user.maxUsers)} concurrent users` : `حداکثر ${fmtNum(user.maxUsers)} کاربر همزمان`);
    }
    return parts;
  }

  function proxyUserFullLimitSummary(user) {
    return proxyUserFullLimitParts(user).join(' · ');
  }

  /** Compact variant for the connection-link modal (omits unset limits). */
  function proxyUserLimitSummary(user) {
    const parts = [];
    const limit = Number(user.dataLimitBytes) || 0;
    const used = Number(user.usedBytes) || 0;
    if (limit > 0) parts.push(proxyUserUsageSummary(user));
    else if (used > 0) parts.push(L(`مصرف: ${fmtBytes(used)}`, `Usage: ${fmtBytes(used)}`));
    if (user.expiresAt) parts.push(L(`انقضا: ${fmtDate(user.expiresAt)}`, `Expires: ${fmtDate(user.expiresAt)}`));
    if (Number(user.maxUsers) > 0) {
      parts.push(isEn() ? `Max ${fmtNum(user.maxUsers)} concurrent users` : `حداکثر ${fmtNum(user.maxUsers)} کاربر همزمان`);
    }
    return parts.join(' · ');
  }

  function proxyUserBlockLabel(user) {
    if (!user || !user.blocked) return '';
    return user.blockReason === 'expired' ? L('تاریخ تمام شده', 'Date expired') : L('اتمام حجم', 'Data exhausted');
  }

  /** True only when the user is blocked because their expiry date has passed. */
  function proxyUserIsExpired(user) {
    return Boolean(user && user.blocked && user.blockReason === 'expired');
  }

  function proxyUserActionButtons(ib, user) {
    const canWrite = can('inbounds.write');
    const canShare = can('share.read');
    const iid = esc(ib.id);
    const uid = esc(user.id);
    const uname = esc(proxyUserDisplayName(user));
    const toggleLabel = user.enabled ? L('غیرفعال‌کردن', 'Disable') : L('فعال‌کردن', 'Enable');
    const actions = [];
    if (canShare && user.links) {
      const label = L('لینک اتصال', 'Connection link');
      actions.push(`<button class="btn btn-ghost btn-icon" type="button" data-action="proxy-user-share" data-id="${iid}" data-user-id="${uid}" title="${label}" aria-label="${label} ${uname}">${icon('link')}</button>`);
    }
    if (canWrite) {
      const editLabel = L('ویرایش', 'Edit');
      const resetLabel = L('صفرکردن مصرف', 'Reset usage');
      const regenLabel = L('تولید مجدد اعتبارنامه', 'Regenerate credentials');
      const deleteLabel = L('حذف', 'Delete');
      actions.push(`<button class="btn btn-ghost btn-icon" type="button" data-action="proxy-user-edit" data-id="${iid}" data-user-id="${uid}" title="${editLabel}" aria-label="${editLabel} ${uname}">${icon('edit')}</button>`);
      actions.push(`<button class="btn btn-ghost btn-icon" type="button" data-action="proxy-user-reset-usage" data-id="${iid}" data-user-id="${uid}" title="${resetLabel}" aria-label="${resetLabel} ${uname}">${icon('refresh')}</button>`);
      actions.push(`<button class="btn btn-ghost btn-icon" type="button" data-action="proxy-user-toggle" data-id="${iid}" data-user-id="${uid}" title="${toggleLabel}" aria-label="${toggleLabel} ${uname}">${icon(user.enabled ? 'lock' : 'check')}</button>`);
      actions.push(`<button class="btn btn-ghost btn-icon" type="button" data-action="proxy-user-regenerate" data-id="${iid}" data-user-id="${uid}" title="${regenLabel}" aria-label="${regenLabel} ${uname}">${icon('key')}</button>`);
      actions.push(`<button class="btn btn-ghost btn-icon text-danger" type="button" data-action="proxy-user-delete" data-id="${iid}" data-user-id="${uid}" title="${deleteLabel}" aria-label="${deleteLabel} ${uname}">${icon('trash')}</button>`);
    }
    return actions.join('');
  }

  // ----------------------------------------------------------- proxy users tab

  const PROXY_USER_STATUS_FILTERS = ['all', 'enabled', 'disabled', 'blocked', 'quota', 'expired'];

  /** Filter predicate for the users section (active means enabled and not blocked). */
  function matchesProxyUserStatus(user, status) {
    if (!user || status === 'all') return true;
    if (status === 'enabled') return Boolean(user.enabled) && !user.blocked;
    if (status === 'disabled') return !user.enabled;
    if (status === 'blocked') return Boolean(user.blocked);
    if (status === 'quota') return Boolean(user.blocked) && user.blockReason !== 'expired';
    if (status === 'expired') return Boolean(user.blocked) && user.blockReason === 'expired';
    return true;
  }

  /** Overall user counters shown at the top of the users section. */
  function proxyUsersOverallCounts(entries) {
    const counts = { total: entries.length, active: 0, disabled: 0, quota: 0, expired: 0 };
    entries.forEach(({ user }) => {
      if (!user) return;
      if (!user.enabled) counts.disabled += 1;
      if (user.blocked) {
        if (user.blockReason === 'expired') counts.expired += 1;
        else counts.quota += 1;
      } else if (user.enabled) {
        counts.active += 1;
      }
    });
    return counts;
  }

  function proxyUsersSummaryHtml(entries, inboundCount, activeStatus) {
    const c = proxyUsersOverallCounts(entries);
    const current = activeStatus || 'all';
    const card = (status, iconName, tone, value, label, sub) => `<button class="stat-card stat-card-btn${current === status ? ' active' : ''}" type="button" data-action="proxy-users-quick-filter" data-status="${esc(status)}" aria-pressed="${current === status ? 'true' : 'false'}">
      <span class="stat-icon ${tone}">${icon(iconName)}</span>
      <span class="stat-info">
        <span class="stat-value">${esc(fmtNum(value))}</span>
        <span class="stat-label">${esc(label)}</span>
        <span class="stat-sub">${esc(sub)}</span>
      </span>
    </button>`;
    return `<div class="stats-grid proxy-users-summary">
      ${card('all', 'users', '', c.total, L('کل کاربران', 'Total users'), L(`در ${fmtNum(inboundCount)} اینباند`, `Across ${fmtNum(inboundCount)} inbounds`))}
      ${card('enabled', 'checkCircle', 'green', c.active, L('فعال', 'Active'), L('قابل استفاده', 'Ready to use'))}
      ${card('disabled', 'lock', 'amber', c.disabled, L('غیرفعال', 'Disabled'), L('غیرفعال‌شده توسط مدیر', 'Disabled by an admin'))}
      ${card('quota', 'alert', 'red', c.quota, L('اتمام حجم', 'Data exhausted'), L('حجم مصرفی به سقف رسیده', 'Traffic quota is used up'))}
      ${card('expired', 'clock', 'purple', c.expired, L('تاریخ تمام شده', 'Date expired'), L('از تاریخ انقضا گذشته', 'Expiry date has passed'))}
    </div>`;
  }

  function allProxyUsers(inbounds) {
    const entries = [];
    (Array.isArray(inbounds) ? inbounds : []).forEach((ib) => {
      const users = Array.isArray(ib.users) ? ib.users : [];
      users.forEach((user) => { entries.push({ inbound: ib, user }); });
    });
    return entries;
  }

  function updateProxyUsersList() {
    const tbody = document.getElementById('proxy-users-tbody');
    if (!tbody) return;
    const data = state.page.inbounds;
    const filters = normalizeProxyUserFilters();
    const entries = allProxyUsers(data && data.inbounds);
    tbody.innerHTML = proxyUsersTbodyHtml(filteredProxyUsers(entries, filters), filters);
  }

  function normalizeProxyUserFilters() {
    const filters = state.ui.proxyUsers || (state.ui.proxyUsers = { q: '', inbound: 'all', status: 'all' });
    const inbounds = (state.page.inbounds && Array.isArray(state.page.inbounds.inbounds)) ? state.page.inbounds.inbounds : [];
    if (filters.inbound !== 'all' && !inbounds.some((ib) => ib.id === filters.inbound)) filters.inbound = 'all';
    if (!PROXY_USER_STATUS_FILTERS.includes(filters.status)) filters.status = 'all';
    if (typeof filters.q !== 'string') filters.q = '';
    return filters;
  }

  function filteredProxyUsers(entries, filters) {
    const q = String(filters.q || '').trim().toLowerCase();
    return entries.filter(({ inbound, user }) => {
      if (filters.inbound !== 'all' && inbound.id !== filters.inbound) return false;
      if (!matchesProxyUserStatus(user, filters.status)) return false;
      if (!q) return true;
      const hay = [proxyUserDisplayName(user), user.username, inbound.name].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  function proxyUserTableRowHtml(ib, user) {
    const blockedLabel = proxyUserBlockLabel(user);
    const expired = proxyUserIsExpired(user);
    const displayName = proxyUserDisplayName(user);
    const metaParts = proxyUserFullLimitParts(user);
    const st = (ib.state && ib.state.status) || 'stopped';
    const actions = proxyUserActionButtons(ib, user);
    return `<tr${expired ? ' class="row-expired"' : ''}>
      <td>
        <div class="strong" data-no-i18n>${esc(displayName)}</div>
        ${user.username && user.username !== displayName ? `<div class="tiny muted mono ltr" data-no-i18n>${esc(user.username)}</div>` : ''}
      </td>
      <td>
        <div class="strong" data-no-i18n>${esc(ib.name)}</div>
        <div class="row gap-8 row-wrap mt-4">
          <span class="badge ${ib.protocol === 'mtproto' ? 'badge-violet' : 'badge-cyan'}">${esc(protocolLabel(ib.protocol))}</span>
          ${st !== 'running' ? stateBadge(st) : ''}
        </div>
      </td>
      <td class="nowrap">
        <div class="row gap-8 row-wrap">
          <span class="badge ${user.enabled ? 'badge-green' : 'badge-gray'}"><span class="dot"></span>${user.enabled ? 'فعال' : 'غیرفعال'}</span>
          ${blockedLabel ? `<span class="badge ${expired ? 'badge-purple' : 'badge-red'}">${esc(blockedLabel)}</span>` : ''}
        </div>
      </td>
      <td class="small">${metaParts.map((part, index) => `<div${expired && index === 1 ? ' class="expired-meta"' : ''}>${esc(part)}</div>`).join('')}</td>
      <td><div class="cell-actions">${actions || '<span class="tiny muted">—</span>'}</div></td>
    </tr>`;
  }

  function proxyUsersTbodyHtml(entries, filters) {
    if (!entries.length) {
      return `<tr class="empty-row"><td colspan="5">کاربری با این فیلترها پیدا نشد. <button class="link-btn" type="button" data-action="proxy-users-clear-filters">پاک‌کردن فیلترها</button></td></tr>`;
    }
    return entries.map(({ inbound, user }) => proxyUserTableRowHtml(inbound, user)).join('');
  }

  function renderProxyUsers(data) {
    const list = data && Array.isArray(data.inbounds) ? data.inbounds : [];
    const writable = can('inbounds.write');
    const pageActions = (extra) => `<div class="page-actions">
        <div class="page-desc">${esc(L(
          'همهٔ کاربران پروکسی همهٔ اینباندها یک‌جا و کاملاً جدا از بخش «اینباندها»؛ می‌توانید جستجو و فیلتر کنید، کاربر جدید بسازید و لینک اتصال، اعتبارنامه، وضعیت و محدودیت‌های هر کاربر را مدیریت کنید. بالای صفحه آمار کلی کاربران (فعال، غیرفعال، اتمام حجم و تاریخ تمام شده) نمایش داده می‌شود.',
          'All proxy users of all inbounds in one place, completely separate from the "Inbounds" section; search and filter, create users and manage each user\'s connection link, credentials, status and limits. The overall user stats (active, disabled, data exhausted and date expired) are shown at the top of the page.',
        ))}</div>
        ${extra ? `<div class="row row-wrap">${extra}</div>` : ''}
      </div>`;
    if (!list.length) {
      return `<div class="stack">
        ${pageActions('')}
        <div class="empty-state"><div class="empty-icon">${icon('server', 'icon-lg')}</div><h3>هنوز اینباندی ساخته نشده است</h3><p>برای ساخت کاربر پروکسی، ابتدا یک اینباند SOCKS5 یا MTProto بسازید. هر اینباند پورت و پروتکل مخصوص خود را دارد و کاربران پروکسی زیر آن ساخته می‌شوند.</p>${writable ? `<button class="btn btn-primary" type="button" data-action="new-inbound">${icon('plus')}<span>ساخت اینباند</span></button>` : ''}</div>
      </div>`;
    }
    const entries = allProxyUsers(list);
    if (!entries.length) {
      return `<div class="stack">
        ${pageActions(writable ? `<button class="btn btn-primary btn-sm" type="button" data-action="new-proxy-user">${icon('plus')}<span>کاربر جدید</span></button>` : '')}
        ${proxyUsersSummaryHtml(entries, list.length, 'all')}
        <div class="empty-state"><div class="empty-icon">${icon('users', 'icon-lg')}</div><h3>هنوز کاربر پروکسی ساخته نشده است</h3><p>در این اینباندها هنوز کاربر پروکسی ساخته نشده است. برای شروع، اولین کاربر را بسازید تا اعتبارنامه و لینک اتصال او ساخته شود.</p>${writable ? `<button class="btn btn-primary" type="button" data-action="new-proxy-user">${icon('plus')}<span>کاربر جدید</span></button>` : ''}</div>
      </div>`;
    }
    const filters = normalizeProxyUserFilters();
    const visible = filteredProxyUsers(entries, filters);
    const statusOptions = [
      ['all', L('همهٔ وضعیت‌ها', 'All statuses')],
      ['enabled', L('فعال', 'Active')],
      ['disabled', L('غیرفعال', 'Disabled')],
      ['blocked', L('مسدود', 'Blocked')],
      ['quota', L('اتمام حجم', 'Data exhausted')],
      ['expired', L('تاریخ تمام شده', 'Date expired')],
    ];
    return `<div class="stack">
      ${pageActions(writable ? `<button class="btn btn-primary btn-sm" type="button" data-action="new-proxy-user">${icon('plus')}<span>کاربر جدید</span></button>` : '')}
      ${proxyUsersSummaryHtml(entries, list.length, filters.status)}
      <div class="card">
        <div class="card-head">
          <div><div class="card-title">${icon('users')} کاربران پروکسی <span class="badge badge-gray">${fmtNum(entries.length)}</span></div><div class="card-sub">اعتبارنامه و لینک اتصال هر کاربر مستقل است. هر کاربر می‌تواند محدودیت حجم، تاریخ انقضا و تعداد کاربر همزمان داشته باشد.</div></div>
        </div>
        <div class="card-body">
          <div class="filter-bar">
            <div class="field">
              <label for="pu-filter-q">جستجو</label>
              <input class="input" id="pu-filter-q" type="search" value="${esc(filters.q)}" placeholder="نام کاربر، نام کاربری یا نام اینباند…" autocomplete="off" spellcheck="false">
            </div>
            <div class="field">
              <label for="pu-filter-inbound">اینباند</label>
              <select class="input" id="pu-filter-inbound" data-change="proxy-users-inbound">
                <option value="all"${filters.inbound === 'all' ? ' selected' : ''}>همهٔ اینباندها</option>
                ${list.map((ib) => `<option value="${esc(ib.id)}" data-no-i18n${filters.inbound === ib.id ? ' selected' : ''}>${esc(ib.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="pu-filter-status">وضعیت</label>
              <select class="input" id="pu-filter-status" data-change="proxy-users-status">
                ${statusOptions.map(([value, label]) => `<option value="${value}"${filters.status === value ? ' selected' : ''}>${esc(label)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="table-wrap"><table class="table">
            <thead><tr><th>کاربر</th><th>اینباند</th><th>وضعیت</th><th>محدودیت‌ها</th><th>عملیات</th></tr></thead>
            <tbody id="proxy-users-tbody">${proxyUsersTbodyHtml(visible, filters)}</tbody>
          </table></div>
        </div>
      </div>
    </div>`;
  }

  function renderInbounds(data) {
    const list = data.inbounds || [];
    const writable = can('inbounds.write');
    const hostWarn = !data.publicHost
      ? `<div class="page-desc"><span class="text-warn">${esc(L('آدرس عمومی هنوز تنظیم نشده؛ برای ساخت لینک اتصال به بخش «دسترسی و دامنه» بروید.', 'The public address is not set yet; go to the "Access & Domain" section to build connection links.'))}</span></div>`
      : '';
    return `<div class="stack">
      <div class="page-actions">
        ${hostWarn || (!writable ? '' : '<div></div>')}
        ${writable ? `<div class="row row-wrap"><button class="btn btn-primary btn-sm" type="button" data-action="new-inbound">${icon('plus')}<span>${esc(L('اینباند جدید', 'New inbound'))}</span></button></div>` : ''}
      </div>
      ${list.length === 0
        ? `<div class="empty-state"><div class="empty-icon">${icon('server', 'icon-lg')}</div><h3>${esc(L('هنوز اینباندی ساخته نشده است', 'No inbound has been created yet'))}</h3><p>${esc(L('هر اینباند یک کانتینر پروکسی با پورت شنود اختصاصی است. ابتدا اینباند SOCKS5 یا MTProto را بسازید؛ سپس برای ساخت و مدیریت کاربران پروکسی به بخش «کاربران» بروید.', 'Each inbound is a proxy container with its own listen port. Create a SOCKS5 or MTProto inbound first, then go to the "Users" section to create and manage proxy users.'))}</p>${writable ? `<button class="btn btn-primary" type="button" data-action="new-inbound">${icon('plus')}<span>${esc(L('ساخت اولین اینباند', 'Create first inbound'))}</span></button>` : ''}</div>`
        : `<div class="inbound-grid">${list.map(inboundCardHtml).join('')}</div>`}
    </div>`;
  }

  function findInbound(id) {
    const data = state.page.inbounds;
    const list = data && Array.isArray(data.inbounds) ? data.inbounds : [];
    return list.find((item) => item.id === id) || null;
  }

  /** Silently reloads inbounds and re-renders whichever inbounds-based view is open. */
  async function refreshInboundsView() {
    await refreshTab('inbounds', { force: true, silent: true });
    if ((state.tab === 'inbounds' || state.tab === 'proxy-users') && !state.modalOpen) renderContent();
  }

  function openInboundModal(inbound) {
    const editing = Boolean(inbound);
    const protocol = editing ? inbound.protocol : 'socks5';
    const mode = editing ? inbound.mode : 'direct';
    const upstream = editing && inbound.upstream ? inbound.upstream : {};
    const mt = editing && inbound.mtproto ? inbound.mtproto : { transport: 'tls', fakeTlsDomain: 'google.com', channel: '', adTag: '', preferIp: 'ipv4' };
    const upType = upstream.type || 'socks5';
    const defaultHost = (state.page.inbounds && state.page.inbounds.publicHost) || '';
    const disabled = editing ? 'disabled' : '';
    const name = editing ? inbound.name : '';
    const port = editing ? inbound.port : '';
    const listenHost = editing ? inbound.listenHost : '0.0.0.0';
    const publicHost = editing ? (inbound.publicHost || '') : '';
    const enabled = editing ? Boolean(inbound.enabled) : true;
    const maxProxyUsers = editing && Number(inbound.maxProxyUsers) > 0 ? Number(inbound.maxProxyUsers) : 200;

    const html = `
      ${modalHead(editing ? `ویرایش اینباند «${inbound.name}»` : 'ساخت اینباند جدید')}
      <form id="inbound-form" data-form="inbound" data-id="${esc(editing ? inbound.id : '')}" autocomplete="off" novalidate>
        <div class="modal-body">
          ${formErrorBox()}
          <div class="form-grid">
            <div class="field span-2">
              <label>پروتکل پروکسی</label>
              <div class="seg">
                <label><input type="radio" name="protocol" value="socks5" ${protocol === 'socks5' ? 'checked' : ''} ${disabled}><span>${icon('zap')} SOCKS5</span></label>
                <label><input type="radio" name="protocol" value="mtproto" ${protocol === 'mtproto' ? 'checked' : ''} ${disabled}><span>${icon('send')} MTProto (تلگرام)</span></label>
              </div>
              ${editing ? '<div class="hint">پروتکل اینباند پس از ساخت قابل تغییر نیست؛ برای پروتکل دیگر یک اینباند جدید بسازید.</div>' : '<div class="hint">SOCKS5 برای کلاینت‌های عمومی و MTProto برای اتصال از تلگرام (موتور Telemt) است.</div>'}
            </div>
            <div class="field">
              <label for="f-name">نام اینباند <span class="req">*</span></label>
              <input class="input" id="f-name" type="text" maxlength="48" required value="${esc(name)}" placeholder="مثلاً پروکسی اصلی">
            </div>
            <div class="field">
              <label for="f-port">پورت شنود <span class="req">*</span></label>
              <input class="input ltr" id="f-port" type="number" min="1" max="65535" inputmode="numeric" required value="${esc(port)}" placeholder="مثلاً 1080">
              <div class="hint">پورت باید با پورت پنل و سایر اینباندها متفاوت باشد. برای پورت‌های زیر ۱۰۲۴ دسترسی ویژه لازم است.</div>
            </div>
            <div class="field">
              <label for="f-listen">آدرس شنود (Listen Host)</label>
              <input class="input ltr" id="f-listen" type="text" value="${esc(listenHost)}" placeholder="0.0.0.0" spellcheck="false">
              <div class="hint">معمولاً <code>0.0.0.0</code> برای شنود روی همهٔ رابط‌ها. برای شنود فقط روی localhost از <code>127.0.0.1</code> استفاده کنید.</div>
            </div>
            <div class="field">
              <label for="f-public">آدرس عمومی اینباند (اختیاری)</label>
              <input class="input ltr" id="f-public" type="text" value="${esc(publicHost)}" placeholder="${esc(defaultHost || 'proxy.example.com')}" spellcheck="false">
              <div class="hint">اگر خالی باشد، از دامنه یا IP عمومی بخش «دسترسی و دامنه» استفاده می‌شود. می‌توانید دامنه یا IP دیگری مخصوص همین اینباند وارد کنید.</div>
            </div>
            <div class="field span-2">
              <label class="check" for="f-enabled"><input type="checkbox" id="f-enabled" ${enabled ? 'checked' : ''}><span><strong>اینباند فعال باشد</strong> — پس از ذخیره بلافاصله اجرا می‌شود.</span></label>
            </div>
          </div>

          <div class="form-section">
            <div class="form-section-title">${icon('link')} حالت اتصال</div>
            <div class="seg">
              <label><input type="radio" name="mode" value="direct" ${mode === 'direct' ? 'checked' : ''}><span>مستقیم</span></label>
              <label><input type="radio" name="mode" value="tunnel" ${mode === 'tunnel' ? 'checked' : ''}><span>تانل از طریق اوتباند</span></label>
            </div>
            <div class="note info mt-8" data-role="direct-note">در حالت مستقیم، ترافیک خروجی مستقیماً از سرور شما به مقصد ارسال می‌شود.</div>
            <div class="stack mt-12" data-role="tunnel-fields">
              <div class="form-grid">
                <div class="field span-2">
                  <label for="f-up-link">چسباندن لینک پروکسی برای اوتباند (اختیاری)</label>
                  <div class="input-with-btn">
                    <input class="input ltr" id="f-up-link" type="text" placeholder="socks5://user:pass@host:port" autocomplete="off" spellcheck="false" dir="ltr">
                    <button class="btn btn-soft" type="button" data-action="parse-outbound-link">${icon('link')}<span>خواندن لینک</span></button>
                  </div>
                  <div class="hint">لینک پروکسی را اینجا بچسبانید تا نوع اوتباند، آدرس، پورت، نام کاربری و رمز عبور به‌صورت خودکار پر شوند. قالب‌های پشتیبانی‌شده: <code>socks5://</code>، <code>socks://</code>، <code>socks5h://</code>، <code>http://</code>، <code>https://</code>، <code>tg://socks?...</code> و <code>https://t.me/socks?...</code> (با <code>telegram.me</code> و <code>telegram.dog</code> هم).</div>
                  <div class="hint hidden" data-role="up-link-status" role="status"></div>
                </div>
                <div class="field">
                  <label for="f-up-type">نوع اوتباند</label>
                  <select class="input ltr" id="f-up-type">
                    <option value="socks5" ${upType === 'socks5' ? 'selected' : ''}>SOCKS5</option>
                    <option value="http" ${upType === 'http' ? 'selected' : ''}>HTTP CONNECT</option>
                  </select>
                  <div class="hint" data-role="mtproto-upstream-hint">موتور MTProto فقط از اوتباند SOCKS5 پشتیبانی می‌کند.</div>
                </div>
                <div class="field">
                  <label for="f-up-host">آدرس اوتباند <span class="req">*</span></label>
                  <input class="input ltr" id="f-up-host" type="text" value="${esc(upstream.host || '')}" placeholder="outbound.example.com یا 203.0.113.20" spellcheck="false">
                </div>
                <div class="field">
                  <label for="f-up-port">پورت اوتباند <span class="req">*</span></label>
                  <input class="input ltr" id="f-up-port" type="number" min="1" max="65535" inputmode="numeric" value="${esc(upstream.port || '')}" placeholder="مثلاً 1080">
                </div>
                <div class="field">
                  <label for="f-up-user">نام کاربری اوتباند (اختیاری)</label>
                  <input class="input ltr" id="f-up-user" type="text" value="${esc(upstream.username || '')}" maxlength="128" autocomplete="off" spellcheck="false">
                </div>
                <div class="field span-2">
                  <label for="f-up-pass">رمز عبور اوتباند (اختیاری)</label>
                  <div class="input-with-btn">
                    <input class="input ltr" id="f-up-pass" type="password" value="${esc(upstream.password || '')}" maxlength="256" autocomplete="new-password">
                    <button class="btn btn-ghost btn-icon" type="button" data-action="toggle-secret" data-target="f-up-pass" aria-label="نمایش رمز عبور">${icon('eye')}</button>
                  </div>
                  <div class="hint">آدرس و مشخصات اوتباند را می‌توانید بعداً هم از «ویرایش» تغییر دهید. برای حذف رمز فعلی، کادر را خالی کنید.</div>
                </div>
              </div>
            </div>
          </div>

          <div class="form-section">
            <div class="form-section-title">${icon('users')} کاربران پروکسی</div>
            <div class="note info">${L(
              'این اینباند فقط نقش کانتینر و تانل را دارد و نام کاربری، رمز عبور یا سکرت روی خود آن ذخیره نمی‌شود. ساخت و مدیریت کاربران پروکسی به‌طور کامل در بخش «کاربران» انجام می‌شود و در این بخش هیچ کاربری نمایش داده نمی‌شود. هر کاربر اعتبارنامه و لینک اتصال مستقل خود را دارد و موتور پروکسی فقط وقتی اجرا می‌شود که حداقل یک کاربر فعال وجود داشته باشد. برای SOCKS5 همیشه احراز هویت نام کاربری/رمز اجباری است و برای MTProto برای هر کاربر یک سکرت ۳۲ کاراکتری جداگانه ساخته می‌شود.',
              'This inbound is only a container and tunnel; no username, password or secret is stored on it. Creating and managing proxy users happens entirely in the "Users" section, and no users are shown here. Each user has independent credentials and a connection link, and the proxy engine only runs when at least one active user exists. SOCKS5 always requires username/password authentication, and for MTProto each user gets a separate 32-character secret.',
            )}</div>
            <div class="form-grid mt-12">
              <div class="field">
                <label for="f-max-users">حداکثر تعداد کاربران پروکسی این اینباند</label>
                <input class="input ltr" id="f-max-users" type="number" min="1" max="10000" inputmode="numeric" value="${esc(maxProxyUsers)}" placeholder="200">
                <div class="hint">سقف تعداد کاربران پروکسی قابل ساخت روی این اینباند (۱ تا ۱۰۰۰۰؛ پیش‌فرض ۲۰۰). نمی‌تواند کمتر از تعداد کاربران فعلی باشد.</div>
              </div>
            </div>
          </div>

          <div class="form-section" data-role="mtproto-fields">
            <div class="form-section-title">${icon('send')} تنظیمات MTProto (موتور Telemt)</div>
            <div class="field">
              <label>حالت انتقال</label>
              <div class="seg seg-3">
                <label><input type="radio" name="transport" value="tls" ${mt.transport === 'tls' ? 'checked' : ''}><span>FakeTLS (پیشنهادی)</span></label>
                <label><input type="radio" name="transport" value="secure" ${mt.transport === 'secure' ? 'checked' : ''}><span>Secure (dd)</span></label>
                <label><input type="radio" name="transport" value="classic" ${mt.transport === 'classic' ? 'checked' : ''}><span>Classic</span></label>
              </div>
              <div class="hint">FakeTLS ترافیک را شبیه TLS معمولی می‌کند و برای شبکه‌های دارای فیلترینگ مناسب‌تر است.</div>
            </div>
            <div class="form-grid mt-12">
              <div class="field" data-role="tls-domain-field">
                <label for="f-tls-domain">دامنهٔ FakeTLS</label>
                <input class="input ltr" id="f-tls-domain" type="text" value="${esc(mt.fakeTlsDomain || 'google.com')}" placeholder="google.com" spellcheck="false">
                <div class="hint">دامنه‌ای که در دست‌دادن TLS جعل می‌شود؛ معمولاً یک دامنهٔ معتبر و پرترافیک مثل <code>google.com</code>.</div>
              </div>
              <div class="field">
                <label for="f-channel">کانال تبلیغاتی تلگرام (اختیاری)</label>
                <input class="input ltr" id="f-channel" type="text" value="${esc(mt.channel || '')}" placeholder="@my_channel" spellcheck="false">
                <div class="hint">فقط کانال عمومی؛ شناسه مثل <code>@my_channel</code> یا لینک <code>https://t.me/my_channel</code>. لینک دعوت خصوصی پشتیبانی نمی‌شود.</div>
              </div>
              <div class="field span-2">
                <label for="f-adtag">Ad Tag (۳۲ کاراکتر هگز)</label>
                <input class="input ltr" id="f-adtag" type="text" maxlength="32" value="${esc(mt.adTag || '')}" placeholder="1234567890abcdef1234567890abcdef" autocomplete="off" spellcheck="false">
                <div class="hint">برای نمایش واقعی کانال در تلگرام باید Ad Tag را از ربات <code>@MTProxybot</code> دریافت و اینجا وارد کنید. واردکردن لینک یا شناسهٔ کانال به‌تنهایی کانال را تبلیغ نمی‌کند و بدون Ad Tag، کانال فقط به‌عنوان یادداشت ذخیره می‌شود.</div>
              </div>
            </div>
            <div class="field mt-12">
              <label>اولویت شبکهٔ خروجی</label>
              <div class="seg">
                <label><input type="radio" name="preferIp" value="ipv4" ${mt.preferIp !== 'ipv6' ? 'checked' : ''}><span>IPv4</span></label>
                <label><input type="radio" name="preferIp" value="ipv6" ${mt.preferIp === 'ipv6' ? 'checked' : ''}><span>IPv6</span></label>
              </div>
              <div class="hint">نوع آدرسی که موتور برای اتصال به سرورهای تلگرام ترجیح می‌دهد.</div>
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn btn-ghost" type="button" data-action="close-modal">انصراف</button>
          <button class="btn btn-primary" type="submit">${icon(editing ? 'check' : 'plus')}<span>${editing ? 'ذخیرهٔ تغییرات' : 'ساخت اینباند'}</span></button>
        </div>
      </form>`;
    openModal(html, { size: 'lg' });
    syncInboundForm();
  }

  /**
   * Parses a pasted proxy/outbound link into { type, host, port, username, password }.
   * Supports socks5://, socks://, socks5h://, http://, https://, tg://socks?... and
   * https://t.me/socks?... (also telegram.me / telegram.dog). MTProto links are rejected.
   */
  function parseOutboundLink(raw, options) {
    const protocol = (options && options.protocol) || 'socks5';
    const text = String(raw || '').trim();
    if (!text) return { ok: false, error: 'لینک پروکسی را وارد کنید.' };
    const mtprotoError = 'لینک‌های MTProto (tg://proxy یا t.me/proxy) پشتیبانی نمی‌شوند؛ لطفاً لینک پروکسی SOCKS5 یا HTTP وارد کنید.';
    const decode = (value) => {
      const s = String(value || '');
      try { return decodeURIComponent(s); } catch (e) { return s; }
    };
    let type = '';
    let host = '';
    let portText = '';
    let username = '';
    let password = '';

    const tgMatch = text.match(/^tg:\/\/([^/?#]*)\/?(?:\?([^#]*))?/i);
    if (tgMatch) {
      const kind = tgMatch[1].toLowerCase();
      if (kind === 'proxy') return { ok: false, error: mtprotoError };
      if (kind !== 'socks') return { ok: false, error: 'فقط لینک‌های tg://socks برای اوتباند پشتیبانی می‌شوند.' };
      const params = new URLSearchParams(tgMatch[2] || '');
      type = 'socks5';
      host = params.get('server') || params.get('host') || '';
      portText = params.get('port') || '';
      username = params.get('user') || params.get('username') || '';
      password = params.get('pass') || params.get('password') || '';
    } else {
      let url;
      try {
        url = new URL(text);
      } catch (e) {
        return { ok: false, error: 'لینک پروکسی معتبر نیست. قالب درست مثل socks5://user:pass@host:port است.' };
      }
      const scheme = url.protocol.toLowerCase();
      const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      const telegramHost = /^(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)$/.test(hostname);
      if (telegramHost && (scheme === 'https:' || scheme === 'http:')) {
        const path = url.pathname.replace(/\/+$/, '').toLowerCase();
        if (path === '/proxy') return { ok: false, error: mtprotoError };
        if (path !== '/socks') return { ok: false, error: 'از لینک‌های تلگرام فقط قالب t.me/socks پشتیبانی می‌شود.' };
        const params = url.searchParams;
        type = 'socks5';
        host = params.get('server') || params.get('host') || '';
        portText = params.get('port') || '';
        username = params.get('user') || params.get('username') || '';
        password = params.get('pass') || params.get('password') || '';
      } else if (scheme === 'socks5:' || scheme === 'socks:' || scheme === 'socks5h:') {
        type = 'socks5';
        host = hostname;
        portText = url.port;
        username = decode(url.username);
        password = decode(url.password);
      } else if (scheme === 'http:' || scheme === 'https:') {
        type = 'http';
        host = hostname;
        portText = url.port;
        username = decode(url.username);
        password = decode(url.password);
      } else {
        return { ok: false, error: 'این نوع لینک پشتیبانی نمی‌شود؛ از socks5://، socks://، socks5h://، http://، https://، tg://socks یا https://t.me/socks استفاده کنید.' };
      }
    }
    host = String(host || '').trim();
    if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
    if (!host) return { ok: false, error: 'در لینک، آدرس سرور اوتباند مشخص نشده است.' };
    const port = Number(portText);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { ok: false, error: 'در لینک، پورت اوتباند معتبر نیست (باید بین ۱ تا ۶۵۵۳۵ باشد).' };
    }
    if (password && !username) {
      return { ok: false, error: 'لینک دارای رمز عبور است اما نام کاربری ندارد؛ هر دو را در لینک وارد کنید.' };
    }
    if (protocol === 'mtproto' && type !== 'socks5') {
      return { ok: false, error: 'برای تانل MTProto فقط اوتباند SOCKS5 پشتیبانی می‌شود؛ لینک HTTP قابل استفاده نیست.' };
    }
    if (/[\u0000-\u001f\u007f]/.test(username) || /[\u0000-\u001f\u007f]/.test(password)) {
      return { ok: false, error: 'نام کاربری یا رمز عبور داخل لینک کاراکتر غیرمجاز دارد.' };
    }
    return { ok: true, value: { type, host, port, username, password } };
  }

  /** Applies the pasted outbound link to the inbound form fields and reports the outcome inline. */
  function applyOutboundLink() {
    const form = document.getElementById('inbound-form');
    if (!form) return false;
    const linkEl = form.querySelector('#f-up-link');
    const status = form.querySelector('[data-role="up-link-status"]');
    const protocolEl = form.querySelector('input[name="protocol"]:checked');
    const protocol = protocolEl ? protocolEl.value : 'socks5';
    const setStatus = (text, cls) => {
      if (!status) return;
      status.textContent = text;
      status.classList.remove('hidden', 'text-success', 'text-danger');
      if (cls) status.classList.add(cls);
    };
    const result = parseOutboundLink(linkEl ? linkEl.value : '', { protocol });
    if (!result.ok) {
      setStatus(result.error, 'text-danger');
      return false;
    }
    const v = result.value;
    const setVal = (sel, value) => { const el = form.querySelector(sel); if (el) el.value = value; };
    setVal('#f-up-type', v.type);
    setVal('#f-up-host', v.host);
    setVal('#f-up-port', String(v.port));
    setVal('#f-up-user', v.username);
    setVal('#f-up-pass', v.password);
    syncInboundForm();
    setStatus(`لینک خوانده شد: ${v.type === 'http' ? 'HTTP CONNECT' : 'SOCKS5'} · ${v.host}:${v.port}${v.username ? ' · با نام کاربری' : ''}`, 'text-success');
    return true;
  }

  function syncInboundForm() {
    const form = document.getElementById('inbound-form');
    if (!form) return;
    const protocolEl = form.querySelector('input[name="protocol"]:checked');
    const modeEl = form.querySelector('input[name="mode"]:checked');
    const protocol = protocolEl ? protocolEl.value : 'socks5';
    const mode = modeEl ? modeEl.value : 'direct';
    const isMt = protocol === 'mtproto';

    const show = (role, visible) => {
      const el = form.querySelector(`[data-role="${role}"]`);
      if (el) el.classList.toggle('hidden', !visible);
    };
    show('tunnel-fields', mode === 'tunnel');
    show('direct-note', mode !== 'tunnel');
    show('mtproto-fields', isMt);

    const transportEl = form.querySelector('input[name="transport"]:checked');
    const transport = transportEl ? transportEl.value : 'tls';
    show('tls-domain-field', isMt && transport === 'tls');

    const upType = form.querySelector('#f-up-type');
    if (upType) {
      const httpOpt = upType.querySelector('option[value="http"]');
      if (httpOpt) httpOpt.disabled = isMt;
      if (isMt) upType.value = 'socks5';
    }
    show('mtproto-upstream-hint', isMt && mode === 'tunnel');
  }

  async function submitInboundForm(form) {
    clearFormError(form);
    const id = form.dataset.id || '';
    const editing = Boolean(id);
    const protocolEl = form.querySelector('input[name="protocol"]:checked');
    const modeEl = form.querySelector('input[name="mode"]:checked');
    const transportEl = form.querySelector('input[name="transport"]:checked');
    const preferEl = form.querySelector('input[name="preferIp"]:checked');
    const protocol = protocolEl ? protocolEl.value : 'socks5';
    const mode = modeEl ? modeEl.value : 'direct';
    const val = (sel) => { const el = form.querySelector(sel); return el ? el.value : ''; };
    const name = val('#f-name').trim();
    const port = Number(val('#f-port'));
    if (!name) { showFormError(form, 'نام اینباند را وارد کنید.'); return; }
    if (!Number.isInteger(port) || port < 1 || port > 65535) { showFormError(form, 'پورت شنود باید عددی بین ۱ تا ۶۵۵۳۵ باشد.'); return; }

    const maxUsersRaw = val('#f-max-users').trim();
    const maxProxyUsers = maxUsersRaw === '' ? 200 : Number(maxUsersRaw);
    if (!Number.isInteger(maxProxyUsers) || maxProxyUsers < 1 || maxProxyUsers > 10000) {
      showFormError(form, 'حداکثر تعداد کاربران پروکسی اینباند باید عددی بین ۱ تا ۱۰۰۰۰ باشد.');
      return;
    }
    const payload = {
      protocol,
      name,
      port,
      listenHost: val('#f-listen').trim() || '0.0.0.0',
      publicHost: val('#f-public').trim(),
      enabled: Boolean(form.querySelector('#f-enabled').checked),
      mode,
      maxProxyUsers,
    };
    if (mode === 'tunnel') {
      const upType = protocol === 'mtproto' ? 'socks5' : val('#f-up-type');
      const host = val('#f-up-host').trim();
      const upPort = Number(val('#f-up-port'));
      if (!host) { showFormError(form, 'آدرس اوتباند (تانل) را وارد کنید.'); return; }
      if (!Number.isInteger(upPort) || upPort < 1 || upPort > 65535) { showFormError(form, 'پورت اوتباند باید عددی بین ۱ تا ۶۵۵۳۵ باشد.'); return; }
      payload.upstream = {
        type: upType,
        host,
        port: upPort,
        username: val('#f-up-user').trim(),
        password: val('#f-up-pass'),
      };
    } else {
      payload.upstream = null;
    }
    if (protocol === 'mtproto') {
      payload.mtproto = {
        transport: transportEl ? transportEl.value : 'tls',
        fakeTlsDomain: val('#f-tls-domain').trim() || 'google.com',
        channel: val('#f-channel').trim(),
        adTag: val('#f-adtag').trim(),
        preferIp: preferEl ? preferEl.value : 'ipv4',
      };
    }

    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      const res = await setBusy(submitBtn, () => api(editing ? 'PUT' : 'POST', editing ? `/api/inbounds/${encodeURIComponent(id)}` : '/api/inbounds', { body: payload }));
      if (!res) return;
      closeModal();
      const status = res.inbound && res.inbound.state ? res.inbound.state.status : '';
      if (!editing && status === 'no_users') {
        toast(L('اینباند ساخته شد. برای ساخت کاربر پروکسی به بخش «کاربران» بروید.', 'Inbound created. Go to the "Users" section to create a proxy user.'), 'success', 5000);
      } else {
        toast(editing ? 'تغییرات اینباند ذخیره شد.' : 'اینباند جدید ساخته شد.', 'success');
      }
      await refreshInboundsView();
    } catch (err) {
      if (err && err.status === 401) return;
      showFormError(form, errMessage(err));
    }
  }

  function codeLineHtml(label, value) {
    const text = String(value || '');
    return `<div class="share-block">
      <div class="share-label">${esc(label)}</div>
      <div class="code-line"><code class="wrap">${esc(text)}</code><button class="btn btn-ghost btn-icon" type="button" data-action="copy" data-copy="${esc(text)}" aria-label="کپی ${esc(label)}" title="کپی">${icon('copy')}</button></div>
    </div>`;
  }

  function findProxyUser(inbound, userId) {
    const users = inbound && Array.isArray(inbound.users) ? inbound.users : [];
    return users.find((u) => u.id === userId) || null;
  }

  function isoToLocalInput(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function openProxyUserModal(inbound, user) {
    const editing = Boolean(user);
    const selectable = !editing && !inbound;
    let choices = [];
    if (selectable) {
      const all = (state.page.inbounds && Array.isArray(state.page.inbounds.inbounds)) ? state.page.inbounds.inbounds : [];
      if (!all.length) { toast('ابتدا یک اینباند بسازید.', 'warn'); return; }
      choices = all.filter((ib) => {
        const count = Array.isArray(ib.users) ? ib.users.length : 0;
        const max = Number(ib.maxProxyUsers) > 0 ? Number(ib.maxProxyUsers) : 200;
        return count < max;
      });
      if (!choices.length) {
        toast('ظرفیت کاربران پروکسی همهٔ اینباندها تکمیل است؛ از «ویرایش» اینباند حداکثر کاربران را افزایش دهید.', 'warn', 5500);
        return;
      }
      inbound = choices[0];
    }
    const isMt = inbound.protocol === 'mtproto';
    const username = editing ? (user.username || '') : '';
    const password = editing ? (user.password || '') : '';
    const name = editing ? proxyUserDisplayName(user) : '';
    const enabled = editing ? Boolean(user.enabled) : true;
    const limitBytes = editing ? (Number(user.dataLimitBytes) || 0) : 0;
    const usedBytes = editing ? (Number(user.usedBytes) || 0) : 0;
    const quotaGbValue = limitBytes > 0 ? String(Math.round((limitBytes / (1024 ** 3)) * 1000) / 1000) : '';
    const expiresLocal = editing ? isoToLocalInput(user.expiresAt) : '';
    const maxDevices = editing && Number(user.maxUsers) > 0 ? String(Number(user.maxUsers)) : '';
    const blockedLabel = editing ? proxyUserBlockLabel(user) : '';
    const blockedExpired = editing && proxyUserIsExpired(user);
    const blockedState = blockedLabel
      ? (blockedExpired
        ? ` <span>— ${L(`وضعیت: ${blockedLabel}؛ تا تمدید تاریخ انقضا، دسترسی این کاربر مسدود است.`, `Status: ${blockedLabel}; access is blocked until the expiry date is extended.`)}</span>`
        : ` <span>— ${L(`وضعیت: ${blockedLabel}؛ تا صفرکردن مصرف یا افزایش سقف، دسترسی این کاربر مسدود است.`, `Status: ${blockedLabel}; access is blocked until usage is reset or the limit is raised.`)}</span>`)
      : '';
    const usageNote = editing
      ? `<div class="note ${blockedLabel ? (blockedExpired ? 'expired' : 'warn') : 'info'}"><span>مصرف فعلی: ${fmtBytes(usedBytes)}${limitBytes > 0 ? ` از ${fmtBytes(limitBytes)} (باقی‌مانده ${fmtBytes(Math.max(0, limitBytes - usedBytes))})` : ' (بدون محدودیت حجم)'}</span>${user.expiresAt ? ` · <span>انقضا: ${fmtDate(user.expiresAt)}</span>` : ''}${blockedState}</div>`
      : '';
    const headTitle = editing ? `ویرایش کاربر «${proxyUserDisplayName(user)}»` : (selectable ? 'افزودن کاربر پروکسی' : `افزودن کاربر پروکسی — ${inbound.name}`);
    const inboundField = selectable
      ? `<div class="field span-2">
          <label for="pu-inbound">اینباند <span class="req">*</span></label>
          <select class="input" id="pu-inbound">
            ${choices.map((ib) => `<option value="${esc(ib.id)}" data-no-i18n>${esc(ib.name)} — ${esc(protocolLabel(ib.protocol))} · ${esc(ib.listenHost)}:${esc(ib.port)}</option>`).join('')}
          </select>
          <div class="hint">کاربر جدید زیر این اینباند ساخته می‌شود. اینباندهایی که ظرفیتشان تکمیل شده در این فهرست نمایش داده نمی‌شوند.</div>
        </div>`
      : '';
    const html = `
      ${modalHead(headTitle)}
      <form id="proxy-user-form" data-form="proxy-user" data-id="${esc(inbound.id)}" data-user-id="${esc(editing ? user.id : '')}" data-protocol="${esc(inbound.protocol)}" autocomplete="off" novalidate>
        <div class="modal-body">
          ${formErrorBox()}
          <div class="form-grid">
            ${inboundField}
            <div class="field span-2">
              <label for="pu-name">نام نمایشی کاربر ${editing ? '' : '(اختیاری)'}</label>
              <input class="input" id="pu-name" type="text" maxlength="48" value="${esc(name)}" placeholder="خالی = نمایش نام کاربری">
              <div class="hint">اگر خالی بماند، نام کاربری به‌عنوان نام نمایشی در پنل و برچسب لینک اتصال نمایش داده می‌شود.</div>
            </div>
            <div class="field span-2${isMt ? '' : ' hidden'}" data-role="mtproto-note"><div class="note info">${editing ? 'سکرت ۳۲ کاراکتری این کاربر با «تولید مجدد اعتبارنامه» عوض می‌شود.' : 'برای هر کاربر MTProto به‌صورت خودکار یک شناسهٔ Telemt و یک سکرت ۳۲ کاراکتری یکتا ساخته می‌شود. پس از ساخت، لینک اتصال همین کاربر نمایش داده می‌شود.'}</div></div>
            <div class="field${isMt ? ' hidden' : ''}" data-role="socks-fields"><label for="pu-username">نام کاربری SOCKS5 ${editing ? '' : '(اختیاری)'}</label>
              <input class="input ltr" id="pu-username" type="text" maxlength="64" value="${esc(username)}" placeholder="خودکار تولید می‌شود" autocomplete="off" spellcheck="false">
              <div class="hint">۱ تا ۶۴ کاراکتر؛ حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط. باید در این اینباند یکتا باشد.</div>
            </div>
            <div class="field${isMt ? ' hidden' : ''}" data-role="socks-fields"><label for="pu-password">${editing ? 'رمز عبور جدید (اختیاری)' : 'رمز عبور (اختیاری)'}</label>
              <div class="input-with-btn">
                <input class="input ltr" id="pu-password" type="text" maxlength="128" value="${esc(password)}" placeholder="${editing ? 'برای حفظ رمز فعلی خالی بگذارید' : 'خودکار تولید می‌شود'}" autocomplete="off" spellcheck="false">
                <button class="btn btn-ghost btn-icon" type="button" data-action="toggle-secret" data-target="pu-password" aria-label="پنهان‌کردن رمز عبور">${icon('eyeOff')}</button>
              </div>
              <div class="hint">${editing ? 'برای تغییر ندادن رمز، کادر را خالی بگذارید.' : 'اگر خالی باشد، رمز امن ۱۸ کاراکتری تولید می‌شود.'}</div>
            </div>
            <div class="field">
              <label for="pu-quota-gb">محدودیت حجم مصرفی (گیگابایت)</label>
              <input class="input ltr" id="pu-quota-gb" type="number" min="0" step="0.1" inputmode="decimal" value="${esc(quotaGbValue)}" placeholder="خالی یا ۰ = نامحدود">
              <div class="hint">حجم مجاز مصرف ترافیک (آپلینک + دانلینک) بر حسب گیگابایت. خالی یا ۰ یعنی نامحدود؛ پس از تمام‌شدن حجم، دسترسی کاربر مسدود می‌شود.</div>
            </div>
            <div class="field">
              <label for="pu-expires">تاریخ و ساعت انقضا</label>
              <input class="input ltr" id="pu-expires" type="datetime-local" value="${esc(expiresLocal)}">
              <div class="hint">خالی یعنی بدون تاریخ انقضا. پس از این زمان (به وقت محلی مرورگر) دسترسی کاربر خودکار مسدود می‌شود.</div>
            </div>
            <div class="field">
              <label for="pu-max-users">حداکثر تعداد کاربر همزمان (دستگاه / IP)</label>
              <input class="input ltr" id="pu-max-users" type="number" min="0" max="1000" step="1" inputmode="numeric" value="${esc(maxDevices)}" placeholder="خالی یا ۰ = نامحدود">
              <div class="hint">حداکثر تعداد IP یکتای همزمان برای این کاربر (۰ تا ۱۰۰۰). چند اتصال از یک IP یک کاربر حساب می‌شود؛ خالی یا ۰ یعنی نامحدود.</div>
            </div>
            ${usageNote ? `<div class="field span-2">${usageNote}</div>` : ''}
            ${editing ? `<div class="field span-2"><label class="check" for="pu-enabled"><input type="checkbox" id="pu-enabled" ${enabled ? 'checked' : ''}><span><strong>کاربر فعال باشد</strong> — کاربران غیرفعال نمی‌توانند از پروکسی استفاده کنند.</span></label></div>` : ''}
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn btn-ghost" type="button" data-action="close-modal">انصراف</button>
          <button class="btn btn-primary" type="submit">${icon(editing ? 'check' : 'plus')}<span>${editing ? 'ذخیرهٔ تغییرات' : 'ساخت کاربر'}</span></button>
        </div>
      </form>`;
    openModal(html);
    syncProxyUserForm();
  }

  /** Keeps the user form in sync with the selected inbound (protocol-specific fields). */
  function syncProxyUserForm() {
    const form = document.getElementById('proxy-user-form');
    if (!form) return;
    const select = form.querySelector('#pu-inbound');
    if (select) {
      const ib = findInbound(select.value);
      if (ib) {
        form.dataset.id = ib.id;
        form.dataset.protocol = ib.protocol;
      }
    }
    const isMt = form.dataset.protocol === 'mtproto';
    form.querySelectorAll('[data-role="socks-fields"]').forEach((el) => el.classList.toggle('hidden', isMt));
    const note = form.querySelector('[data-role="mtproto-note"]');
    if (note) note.classList.toggle('hidden', !isMt);
  }

  async function submitProxyUserForm(form) {
    clearFormError(form);
    const inboundSelect = form.querySelector('#pu-inbound');
    const inboundId = (inboundSelect && inboundSelect.value) ? inboundSelect.value : (form.dataset.id || '');
    const userId = form.dataset.userId || '';
    const inboundDef = findInbound(inboundId);
    const protocol = (inboundDef && inboundDef.protocol) || form.dataset.protocol || 'socks5';
    const editing = Boolean(userId);
    const val = (sel) => { const el = form.querySelector(sel); return el ? el.value : ''; };
    const name = val('#pu-name').trim();
    const quotaRaw = val('#pu-quota-gb').trim();
    const quotaGb = quotaRaw === '' ? 0 : Number(quotaRaw);
    if (!Number.isFinite(quotaGb) || quotaGb < 0) {
      showFormError(form, 'محدودیت حجم مصرفی باید عددی نامنفی بر حسب گیگابایت باشد (خالی یا ۰ = نامحدود).');
      return;
    }
    const expiresRaw = val('#pu-expires').trim();
    let expiresAt = null;
    if (expiresRaw) {
      const parsed = new Date(expiresRaw);
      if (Number.isNaN(parsed.getTime())) { showFormError(form, 'تاریخ و ساعت انقضا معتبر نیست.'); return; }
      expiresAt = parsed.toISOString();
    }
    const maxUsersRaw = val('#pu-max-users').trim();
    const maxDeviceCount = maxUsersRaw === '' ? 0 : Number(maxUsersRaw);
    if (!Number.isInteger(maxDeviceCount) || maxDeviceCount < 0 || maxDeviceCount > 1000) {
      showFormError(form, 'حداکثر تعداد کاربر همزمان باید عددی بین ۰ تا ۱۰۰۰ باشد (خالی یا ۰ = نامحدود).');
      return;
    }
    const body = { dataLimitGB: quotaGb, expiresAt, maxUsers: maxDeviceCount };
    // Empty name falls back to the username on the server (also when clearing an existing name).
    if (name) body.name = name;
    else if (editing) body.name = '';
    if (protocol === 'socks5') {
      const username = val('#pu-username').trim();
      const password = val('#pu-password');
      if (username) body.username = username;
      if (password) body.password = password;
    }
    if (editing && form.querySelector('#pu-enabled')) {
      body.enabled = Boolean(form.querySelector('#pu-enabled').checked);
    }
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      const res = await setBusy(submitBtn, () => api(
        editing ? 'PATCH' : 'POST',
        editing
          ? `/api/inbounds/${encodeURIComponent(inboundId)}/users/${encodeURIComponent(userId)}`
          : `/api/inbounds/${encodeURIComponent(inboundId)}/users`,
        { body },
      ));
      if (!res) return;
      closeModal();
      await refreshInboundsView();
      if (res.inbound && res.inbound.state && res.inbound.state.status === 'no_users') {
        toast('کاربر ذخیره شد، اما هنوز کاربر فعالی وجود ندارد؛ موتور پروکسی اجرا نمی‌شود.', 'warn', 5000);
      } else {
        toast(editing ? 'تغییرات کاربر ذخیره شد.' : 'کاربر پروکسی جدید ساخته شد.', 'success');
      }
      if (!editing && res.user && res.user.links) {
        const ib = findInbound(inboundId);
        if (ib) openUserShareModal(ib, res.user);
      }
    } catch (err) {
      if (err && err.status === 401) return;
      showFormError(form, errMessage(err));
    }
  }

  function openUserShareModal(inbound, user) {
    const share = user.links;
    const disabledNote = user.enabled ? '' : `<div class="note warn">این کاربر غیرفعال است؛ لینک‌های زیر تا زمان فعال‌سازی او کار نمی‌کنند.</div>`;
    const limitSummary = proxyUserLimitSummary(user);
    const blockedLabel = proxyUserBlockLabel(user);
    const limitsNote = (limitSummary || blockedLabel)
      ? `<div class="note ${blockedLabel ? (proxyUserIsExpired(user) ? 'expired' : 'warn') : 'info'}">${blockedLabel ? `<span>وضعیت: ${esc(blockedLabel)} — این کاربر در حال حاضر مسدود است و اتصالش برقرار نمی‌شود.</span> ` : ''}${limitSummary ? `<span>${L('محدودیت‌ها:', 'Limits:')} ${esc(limitSummary)}</span>` : ''}</div>`
      : '';
    const stateNotes = `${disabledNote}${limitsNote}`;
    let body = '';
    if (!share) {
      body = `<div class="alert alert-warn">${icon('alert')}<div>شما اجازهٔ مشاهدهٔ لینک‌ها و اعتبارنامه‌های کاربران پروکسی را ندارید.</div></div>`;
    } else if (!share.available) {
      body = `${stateNotes}<div class="note warn">${esc(share.message || 'آدرس عمومی هنوز تنظیم نشده است.')}</div>
        ${can('settings.read') ? `<button class="btn btn-soft btn-sm" type="button" data-action="nav" data-tab="access">${icon('globe')}<span>تنظیم دامنه و IP عمومی</span></button>` : ''}`;
    } else if (share.protocol === 'socks5') {
      body = `
        ${stateNotes}
        <div class="note info">آدرس عمومی: <span class="mono">${esc(share.host)}:${esc(share.port)}</span> · پروتکل SOCKS5 · اتصال نیاز به نام کاربری و رمز دارد.</div>
        ${codeLineHtml('لینک اتصال تلگرام', share.tg)}
        ${codeLineHtml('لینک استاندارد SOCKS5', share.uri)}
        <dl class="kv"><dt>نام کاربری</dt><dd class="mono">${esc(share.username)}</dd><dt>رمز عبور</dt><dd class="mono">${esc(share.password)}</dd></dl>
        <div class="note warn">این لینک‌ها نام کاربری و رمز عبور همین کاربر را در خود دارند؛ آن‌ها را فقط با خود او به اشتراک بگذارید.</div>`;
    } else {
      body = `
        ${stateNotes}
        <div class="note info">آدرس عمومی: <span class="mono">${esc(share.host)}:${esc(share.port)}</span> · حالت انتقال: ${esc(transportLabel(share.transport))}${share.fakeTlsDomain ? ` · دامنهٔ FakeTLS: <span class="mono">${esc(share.fakeTlsDomain)}</span>` : ''}</div>
        ${codeLineHtml('لینک اتصال تلگرام (tg://)', share.tg)}
        ${codeLineHtml('لینک وب تلگرام (t.me)', share.tme)}
        ${share.channelUrl ? codeLineHtml('لینک کانال تبلیغاتی', share.channelUrl) : ''}
        ${share.adTagActive
          ? `<div class="note info">${L('Ad Tag فعال است و کانال تبلیغاتی', 'Ad Tag is active and the advertising channel')} ${share.channel ? `<span class="ltr">${esc(share.channel)}</span>` : ''} ${L('به تنظیمات MTProto اضافه شده است.', 'has been added to the MTProto settings.')}</div>`
          : `<div class="note warn">برای نمایش کانال در تلگرام، باید Ad Tag را از ربات <code>@MTProxybot</code> دریافت و در «ویرایش اینباند» وارد کنید. واردکردن لینک یا شناسهٔ کانال به‌تنهایی کافی نیست.</div>`}
        <div class="note">نمایش تبلیغات کانال فقط برای کانال‌های عمومی کار می‌کند و ممکن است با تأخیر یا شرایط خاص تلگرام همراه باشد. هر کاربر سکرت و لینک اتصال مستقل خود را دارد؛ این لینک‌ها را فقط با خود او به اشتراک بگذارید.</div>`;
    }
    openModal(`
      ${modalHead(`لینک اتصال — ${proxyUserDisplayName(user)} · ${inbound.name}`)}
      <div class="modal-body stack">${body}</div>
      <div class="modal-foot"><button class="btn btn-ghost" type="button" data-action="close-modal">بستن</button></div>`, { size: 'lg' });
  }

  function logsHtml(data) {
    const logs = (data && Array.isArray(data.logs)) ? data.logs : [];
    const st = (data && data.state) || {};
    const err = st.lastError ? `<div class="inbound-error"><strong>آخرین خطا:</strong> ${esc(st.lastError)}</div>` : '';
    const status = st.status ? `<div class="row row-wrap">${stateBadge(st.status)}</div>` : '';
    const pre = logs.length
      ? `<pre class="logs-pre">${esc(logs.join('\n'))}</pre>`
      : '<div class="note">هنوز لاگی برای این اینباند ثبت نشده است.</div>';
    return `${status}${err}${pre}`;
  }

  async function refreshLogsBody(id) {
    const target = document.getElementById('logs-body');
    if (!target) return;
    target.innerHTML = loadingBox('در حال دریافت لاگ‌ها…');
    try {
      const data = await api('GET', `/api/inbounds/${encodeURIComponent(id)}/logs`);
      const still = document.getElementById('logs-body');
      if (still) still.innerHTML = logsHtml(data);
    } catch (err) {
      const still = document.getElementById('logs-body');
      if (still) still.innerHTML = `<div class="alert alert-danger">${icon('alert')}<div>${esc(errMessage(err))}</div></div>`;
    }
  }

  function openLogsModal(inbound) {
    openModal(`
      ${modalHead(`لاگ‌های اینباند — ${inbound.name}`)}
      <div class="modal-body"><div class="stack" id="logs-body">${loadingBox('در حال دریافت لاگ‌ها…')}</div></div>
      <div class="modal-foot">
        <button class="btn btn-ghost" type="button" data-action="inbound-logs-refresh" data-id="${esc(inbound.id)}">${icon('refresh')}<span>به‌روزرسانی لاگ‌ها</span></button>
        <button class="btn btn-soft" type="button" data-action="close-modal">بستن</button>
      </div>`, { size: 'lg' });
    refreshLogsBody(inbound.id);
  }

  async function copyText(text) {
    const value = String(text || '');
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
        toast('در کلیپ‌بورد کپی شد.', 'success', 1800);
        return;
      }
    } catch (e) { /* fall through to legacy path */ }
    let ok = false;
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    } catch (e) { ok = false; }
    if (ok) toast('در کلیپ‌بورد کپی شد.', 'success', 1800);
    else toast('کپی خودکار ممکن نشد؛ متن را دستی انتخاب و کپی کنید.', 'warn');
  }

  // ---------------------------------------------------------------- backups

  async function handleBackupCreate(btn) {
    const sendEl = document.getElementById('backup-send-tg');
    const sendToTelegram = Boolean(sendEl && sendEl.checked && !sendEl.disabled);
    await setBusy(btn, async () => {
      try {
        const res = await api('POST', '/api/backups', { body: { sendToTelegram } });
        let msg = 'بکاپ رمزگذاری‌شده با موفقیت ساخته شد.';
        let kind = 'success';
        if (res.telegram) {
          if (res.telegram.ok) msg += ` برای ${fmtNum(res.telegram.sent || 0)} مدیر تلگرام ارسال شد.`;
          else { msg += ` اما ارسال به تلگرام ناموفق بود: ${res.telegram.error || 'خطای ناشناخته'}`; kind = 'warn'; }
        }
        toast(msg, kind, 6000);
        await refreshTab('backups', { force: true, silent: true });
        if (state.tab === 'backups') renderContent();
      } catch (err) {
        toastError(err);
      }
    });
  }

  async function handleBackupDownload(id, file, btn) {
    await setBusy(btn, async () => {
      try {
        const res = await fetch(apiUrl(`/api/backups/${encodeURIComponent(id)}/download`), { credentials: 'same-origin', headers: { Accept: '*/*' } });
        if (!res.ok) {
          let msg = `دانلود بکاپ ناموفق بود (کد ${res.status}).`;
          try { const data = await res.json(); if (data && data.error) msg = data.error; } catch (e) { /* ignore */ }
          throw new ApiError(msg, res.status);
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = file || 'proxygate.pgbackup';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        toast('دانلود فایل بکاپ آغاز شد.', 'success');
      } catch (err) {
        toastError(err);
      }
    });
  }

  async function submitBackupSettings(form) {
    clearFormError(form);
    const enabled = Boolean(form.querySelector('#bs-enabled').checked);
    const intervalHours = Number(form.querySelector('#bs-interval').value);
    const retention = Number(form.querySelector('#bs-retention').value);
    if (!Number.isInteger(intervalHours) || intervalHours < 1 || intervalHours > 168) {
      showFormError(form, 'فاصلهٔ بکاپ خودکار باید عددی بین ۱ تا ۱۶۸ ساعت باشد.');
      return;
    }
    if (!Number.isInteger(retention) || retention < 1 || retention > 100) {
      showFormError(form, 'تعداد بکاپ‌های نگهداری‌شده باید عددی بین ۱ تا ۱۰۰ باشد.');
      return;
    }
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      await setBusy(submitBtn, async () => {
        await api('PUT', '/api/backups/settings', { body: { enabled, intervalHours, retention } });
      });
      toast('تنظیمات بکاپ خودکار ذخیره شد.', 'success');
      await refreshTab('backups', { force: true, silent: true });
      if (state.tab === 'backups') renderContent();
    } catch (err) {
      if (err && err.status === 401) return;
      showFormError(form, errMessage(err));
    }
  }

  function handleRestoreFileSelect(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const max = 25 * 1024 * 1024;
    if (file.size > max) {
      toast('حجم فایل بکاپ بیشتر از ۲۵ مگابایت است.', 'error');
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      state.ui.backups.restoreFile = { name: file.name, size: file.size, data: String(reader.result || '') };
      if (state.tab === 'backups') renderContent();
    };
    reader.onerror = () => {
      toast('خواندن فایل بکاپ ناموفق بود.', 'error');
      input.value = '';
    };
    reader.readAsDataURL(file);
  }

  async function submitRestore(form) {
    clearFormError(form);
    const file = state.ui.backups.restoreFile;
    const confirmed = Boolean(form.querySelector('#restore-confirm').checked);
    if (!file || !file.data) { showFormError(form, 'ابتدا فایل بکاپ (.pgbackup) را انتخاب کنید.'); return; }
    if (!confirmed) { showFormError(form, 'برای بازیابی، تأییدیهٔ جایگزینی کامل وضعیت فعلی را تیک بزنید.'); return; }
    const ok = await confirmDialog({
      title: 'بازیابی بکاپ',
      message: `تمام تنظیمات، مدیران، اینباندها و کاربران پروکسی فعلی با محتوای فایل «${file.name}» جایگزین می‌شوند و از حساب خارج خواهید شد. ادامه می‌دهید؟`,
      confirmLabel: 'بله، بازیابی کن',
      danger: true,
    });
    if (!ok) return;
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      const res = await setBusy(submitBtn, () => api('POST', '/api/backups/restore', { body: { data: file.data } }));
      if (!res) return;
      const summary = res.summary || {};
      const warningList = Array.isArray(summary.warnings) && summary.warnings.length ? summary.warnings.join(' | ') : '';
      const warnings = warningList ? ' ' + L(`هشدارها: ${warningList}`, `Warnings: ${warningList}`) : '';
      const notice = L(
        `بکاپ با موفقیت بازیابی شد (${fmtNum(summary.inbounds || 0)} اینباند و ${fmtNum(summary.users || 0)} مدیر فرعی). همهٔ نشست‌ها خارج شدند؛ لطفاً با اطلاعات کاربری داخل بکاپ دوباره وارد شوید.${warnings}`,
        `Backup restored successfully (${fmtNum(summary.inbounds || 0)} inbounds and ${fmtNum(summary.users || 0)} sub-admins). All sessions were signed out; please sign in again with the credentials inside the backup.${warnings}`,
      );
      goToLogin(notice, 'success');
    } catch (err) {
      if (err && err.status === 401) return;
      showFormError(form, errMessage(err));
    }
  }

  function renderBackups(data) {
    const list = data.backups || [];
    const settings = data.settings || {};
    const canManage = Boolean(data.canManage) || can('backups.manage');
    const ui = state.ui.backups;
    const sendDisabled = !data.telegramEnabled;

    const rows = list.map((b) => {
      const kind = ['manual', 'auto', 'telegram', 'pre-restore'].includes(b.kind) ? b.kind : 'manual';
      const kindColor = { manual: 'badge-blue', auto: 'badge-green', telegram: 'badge-cyan', 'pre-restore': 'badge-amber' }[kind];
      return `<tr>
        <td><div class="mono small break">${esc(b.file)}</div><div class="tiny muted">${esc(fmtDate(b.createdAt))} · توسط ${esc(b.createdBy || '—')}</div></td>
        <td><span class="badge ${kindColor}">${esc(BACKUP_KIND_LABELS[kind])}</span></td>
        <td class="nowrap">${fmtBytes(b.size)}</td>
        <td>${b.exists ? '<span class="badge badge-green"><span class="dot"></span>موجود</span>' : '<span class="badge badge-red">ناموجود روی دیسک</span>'}</td>
        <td>
          <div class="cell-actions">
            ${canManage && b.exists ? `<button class="btn btn-soft btn-sm" type="button" data-action="backup-download" data-id="${esc(b.id)}" data-file="${esc(b.file)}" title="دانلود فایل رمزگذاری‌شده">${icon('download')}<span>دانلود</span></button>` : '<span class="tiny muted">—</span>'}
          </div>
        </td>
      </tr>`;
    }).join('');

    const manageCards = canManage ? `
      <div class="two-col">
        <div class="stack">
          <div class="card">
            <div class="card-head"><div><div class="card-title">${icon('archive')} ساخت بکاپ دستی</div><div class="card-sub">یک نسخهٔ کامل و رمزگذاری‌شده از وضعیت پنل بگیرید</div></div></div>
            <div class="card-body stack">
              <p class="card-sub">بکاپ شامل تنظیمات پنل، مدیران، اینباندها، کاربران پروکسی، کلیدها و اعتبارنامه‌ها است و با الگوریتم AES-256-GCM و کلید داخلی همین سرور رمزگذاری می‌شود. فایل خروجی با پسوند <code>.pgbackup</code> است و بازیابی آن نیازی به وارد کردن رمز ندارد؛ فقط باید با همین سرور ساخته شده باشد.</p>
              <label class="check" for="backup-send-tg">
                <input type="checkbox" id="backup-send-tg" ${sendDisabled ? 'disabled' : ''}>
                <span><strong>ارسال به ربات تلگرام</strong> — <span>${sendDisabled ? 'ربات تلگرام غیرفعال است؛ برای ارسال، ابتدا از بخش «ربات تلگرام» آن را فعال کنید.' : 'فایل بکاپ برای همهٔ مدیران تلگرام ارسال می‌شود.'}</span></span>
              </label>
              <div><button class="btn btn-primary" type="button" data-action="backup-create">${icon('database')}<span>ساخت بکاپ رمزگذاری‌شده</span></button></div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><div class="card-title">${icon('upload')} بازیابی بکاپ</div><div class="card-sub">جایگزینی کامل وضعیت پنل با محتوای یک فایل بکاپ</div></div></div>
            <div class="card-body stack">
              <div class="note warn">بازیابی، تمام تنظیمات، مدیران، اینباندها و کاربران پروکسی فعلی را با محتوای بکاپ جایگزین می‌کند، همهٔ نشست‌ها را خارج می‌کند و اینباندها را دوباره راه‌اندازی می‌کند. پیش از جایگزینی، یک بکاپ ایمنی خودکار از وضعیت فعلی روی سرور ساخته می‌شود. تنظیمات دسترسی همین سرور (مسیر پنل، پورت، دامنه، IP و SSL) حفظ می‌شود.</div>
              <form id="restore-form" data-form="backup-restore" autocomplete="off" novalidate>
                ${formErrorBox()}
                <div class="stack">
                  <label class="file-drop" for="restore-file">
                    ${icon('upload', 'icon-lg')}
                    <strong>${ui.restoreFile ? esc(ui.restoreFile.name) : 'انتخاب فایل بکاپ (.pgbackup)'}</strong>
                    <span class="hint">${ui.restoreFile ? `${fmtBytes(ui.restoreFile.size)} — برای تغییر فایل کلیک کنید` : 'برای انتخاب فایل کلیک کنید (حداکثر ۲۵ مگابایت)'}</span>
                    <input type="file" id="restore-file" accept=".pgbackup,application/octet-stream">
                  </label>
                  <div class="note info">نیازی به وارد کردن عبارت عبور نیست؛ فایل بکاپ با کلید داخلی همین سرور رمزگشایی می‌شود. فایل‌هایی که با سرور دیگری ساخته شده باشند قابل بازیابی نیستند.</div>
                  <label class="check" for="restore-confirm"><input type="checkbox" id="restore-confirm"><span><strong>از جایگزینی کامل وضعیت فعلی مطمئن هستم</strong> و می‌دانم پس از بازیابی باید دوباره وارد شوم.</span></label>
                  <div><button class="btn btn-danger-solid" type="submit">${icon('upload')}<span>بازیابی بکاپ</span></button></div>
                </div>
              </form>
            </div>
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-head"><div><div class="card-title">${icon('clock')} بکاپ خودکار</div><div class="card-sub">زمان‌بندی و تعداد نسخه‌های نگهداری‌شده</div></div></div>
            <div class="card-body">
              <form id="backup-settings-form" data-form="backup-settings" novalidate>
                ${formErrorBox()}
                <div class="stack">
                  <label class="check" for="bs-enabled"><input type="checkbox" id="bs-enabled" ${settings.enabled ? 'checked' : ''}><span><strong>بکاپ خودکار فعال باشد</strong></span></label>
                  <div class="form-grid">
                    <div class="field">
                      <label for="bs-interval">فاصلهٔ زمانی (ساعت)</label>
                      <input class="input ltr" id="bs-interval" type="number" min="1" max="168" inputmode="numeric" value="${esc(settings.intervalHours)}" required>
                      <div class="hint">بین ۱ تا ۱۶۸ ساعت</div>
                    </div>
                    <div class="field">
                      <label for="bs-retention">تعداد نسخه‌های نگهداری</label>
                      <input class="input ltr" id="bs-retention" type="number" min="1" max="100" inputmode="numeric" value="${esc(settings.retention)}" required>
                      <div class="hint">بین ۱ تا ۱۰۰ نسخه</div>
                    </div>
                  </div>
                  <div class="hint">در صورت فعال بودن ربات تلگرام، بکاپ‌های خودکار برای مدیران تلگرام هم ارسال می‌شوند. نسخه‌های قدیمی‌تر از حد نگهداری به‌صورت خودکار حذف می‌شوند.</div>
                  <div class="row row-wrap">
                    <button class="btn btn-soft" type="submit">${icon('check')}<span>ذخیرهٔ تنظیمات بکاپ</span></button>
                  </div>
                  <dl class="kv">
                    <dt>آخرین بکاپ</dt><dd>${esc(fmtDate(settings.lastBackupAt))}</dd>
                    <dt>آخرین بکاپ خودکار</dt><dd>${esc(fmtDate(settings.lastAutoAt))}</dd>
                  </dl>
                </div>
              </form>
            </div>
          </div>

        </div>
      </div>` : `<div class="alert alert-info">${icon('info')}<div>شما امکان مشاهدهٔ فهرست بکاپ‌ها را دارید، اما ساخت، دانلود، بازیابی و تغییر تنظیمات بکاپ فقط توسط مدیر یا مدیر اصلی انجام می‌شود.</div></div>`;

    return `<div class="stack">
      ${manageCards}
      <div class="card">
        <div class="card-head">
          <div><div class="card-title">${icon('database')} فهرست بکاپ‌ها <span class="badge badge-gray">${fmtNum(list.length)}</span></div><div class="card-sub">فایل‌های رمزگذاری‌شدهٔ ذخیره‌شده روی سرور</div></div>
        </div>
        <div class="card-body">
          <div class="table-wrap"><table class="table">
            <thead><tr><th>فایل بکاپ</th><th>نوع</th><th>حجم</th><th>وضعیت</th><th>عملیات</th></tr></thead>
            <tbody>${list.length ? rows : '<tr class="empty-row"><td colspan="5">هنوز بکاپی ساخته نشده است.</td></tr>'}</tbody>
          </table></div>
        </div>
      </div>
    </div>`;
  }

  // ------------------------------------------------------------------ users

  function roleBadge(role, label) {
    const color = { owner: 'badge-violet', admin: 'badge-blue' }[role] || 'badge-gray';
    return `<span class="badge ${color}">${esc(label || role)}</span>`;
  }

  function openUserModal(user) {
    const editing = Boolean(user);
    const isOwner = editing && user.isOwner;
    const username = editing ? user.username : '';
    const disabled = editing ? Boolean(user.disabled) : false;
    const html = `
      ${modalHead(editing ? (isOwner ? 'مدیر اصلی' : `ویرایش مدیر «${user.username}»`) : 'ساخت مدیر فرعی')}
      <form id="user-form" data-form="user" data-id="${esc(editing ? user.id : '')}" autocomplete="off" novalidate>
        <div class="modal-body">
          ${formErrorBox()}
          <div class="form-grid">
            <div class="field span-2">
              <label for="u-username">نام کاربری ${editing ? '' : '<span class="req">*</span>'}</label>
              <input class="input ltr" id="u-username" type="text" maxlength="32" value="${esc(username)}" autocomplete="off" spellcheck="false" ${editing ? 'disabled' : ''}>
              <div class="hint">${editing ? 'نام کاربری پس از ساخت قابل تغییر نیست.' : '۳ تا ۳۲ کاراکتر؛ حروف کوچک انگلیسی، عدد، نقطه، خط تیره و زیرخط. با همین نام کاربری و رمز عبور وارد پنل شوید.'}</div>
            </div>
            <div class="field span-2">
              <label for="u-password">${editing ? 'تغییر رمز عبور (اختیاری)' : 'رمز عبور <span class="req">*</span>'}</label>
              <div class="input-with-btn">
                <input class="input ltr" id="u-password" type="password" maxlength="256" autocomplete="new-password" placeholder="${editing ? 'برای حفظ رمز فعلی خالی بگذارید' : 'حداقل ۸ کاراکتر شامل حرف و عدد'}">
                <button class="btn btn-ghost btn-icon" type="button" data-action="toggle-secret" data-target="u-password" aria-label="نمایش رمز عبور">${icon('eye')}</button>
              </div>
              <div class="row row-wrap mt-8">
                <button class="btn btn-soft btn-sm" type="button" data-action="generate-password" data-target="u-password" data-length="8">${icon('key')}<span>رمز ۸ حرفی رندوم</span></button>
              </div>
              <div class="hint">${editing ? 'در صورت واردکردن رمز جدید، همهٔ نشست‌های فعال این مدیر خارج می‌شوند. با دکمهٔ بالا می‌توانید یک رمز ۸ حرفی رندوم بسازید.' : 'حداقل ۸ کاراکتر و شامل حروف و اعداد. با دکمهٔ بالا یک رمز ۸ حرفی رندوم (شامل حرف بزرگ، حرف کوچک و عدد) ساخته و در کادر گذاشته می‌شود. مدیر می‌تواند بعداً رمز خود را از پنل تغییر دهد.'}</div>
            </div>
            ${editing && !isOwner ? `<div class="field span-2"><label class="check" for="u-disabled"><input type="checkbox" id="u-disabled" ${disabled ? 'checked' : ''}><span><strong>حساب غیرفعال باشد</strong> — مدیر نمی‌تواند وارد شود و نشست‌های فعالش خارج می‌شوند.</span></label></div>` : ''}
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn btn-ghost" type="button" data-action="close-modal">انصراف</button>
          <button class="btn btn-primary" type="submit">${icon(editing ? 'check' : 'plus')}<span>${editing ? 'ذخیرهٔ تغییرات' : 'ساخت مدیر'}</span></button>
        </div>
      </form>`;
    openModal(html);
  }

  async function reloadMe() {
    try {
      const res = await api('GET', '/api/auth/me');
      if (res && res.user) state.user = res.user;
      return true;
    } catch (err) {
      return false;
    }
  }

  async function submitUserForm(form) {
    clearFormError(form);
    const id = form.dataset.id || '';
    const editing = Boolean(id);
    const val = (sel) => { const el = form.querySelector(sel); return el ? el.value : ''; };
    const password = val('#u-password');
    let body;
    if (editing) {
      const existing = ((state.page.users && state.page.users.users) || []).find((u) => u.id === id);
      const isOwner = existing && existing.isOwner;
      body = {};
      if (!isOwner) {
        body.disabled = Boolean(form.querySelector('#u-disabled') && form.querySelector('#u-disabled').checked);
      }
      if (password) body.password = password;
    } else {
      const username = val('#u-username').trim();
      if (!username) { showFormError(form, 'نام کاربری را وارد کنید.'); return; }
      if (!password) { showFormError(form, 'رمز عبور را وارد کنید.'); return; }
      body = { username, password };
    }
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      const res = await setBusy(submitBtn, () => api(editing ? 'PATCH' : 'POST', editing ? `/api/users/${encodeURIComponent(id)}` : '/api/users', { body }));
      if (!res) return;
      closeModal();
      toast(editing ? 'تغییرات مدیر ذخیره شد.' : 'مدیر جدید ساخته شد.', 'success');
      if (editing && state.user && res.user && res.user.id === state.user.id) {
        await reloadMe();
        if (state.user) {
          renderShell();
          await navigate(state.tab, { force: true });
          return;
        }
      }
      await refreshTab('users', { force: true });
    } catch (err) {
      if (err && err.status === 401) return;
      showFormError(form, errMessage(err));
    }
  }

  async function handleUserToggle(user, btn) {
    if (!user.disabled) {
      const ok = await confirmDialog({
        title: 'غیرفعال‌کردن حساب مدیر',
        message: `حساب مدیر «${user.username}» غیرفعال شود؟ همهٔ نشست‌های فعال این مدیر خارج می‌شوند و تا فعال‌سازی دوباره نمی‌تواند وارد شود.`,
        confirmLabel: 'غیرفعال کن',
        danger: true,
      });
      if (!ok) return;
    }
    await setBusy(btn, async () => {
      try {
        await api('PATCH', `/api/users/${encodeURIComponent(user.id)}`, { body: { disabled: !user.disabled } });
        toast(user.disabled ? 'حساب مدیر فعال شد.' : 'حساب مدیر غیرفعال شد.', 'success');
        await refreshTab('users', { force: true });
      } catch (err) {
        if (!err || err.status !== 401) toastError(err);
      }
    });
  }

  async function handleUserDelete(user, btn) {
    const ok = await confirmDialog({
      title: 'حذف مدیر',
      message: `مدیر «${user.username}» برای همیشه حذف شود؟ این عملیات قابل بازگشت نیست و نشست‌های فعال او خارج می‌شوند.`,
      confirmLabel: 'حذف مدیر',
      danger: true,
    });
    if (!ok) return;
    await setBusy(btn, async () => {
      try {
        await api('DELETE', `/api/users/${encodeURIComponent(user.id)}`);
        toast('مدیر حذف شد.', 'success');
        await refreshTab('users', { force: true });
      } catch (err) {
        if (!err || err.status !== 401) toastError(err);
      }
    });
  }

  function renderUsers(data) {
    const list = data.users || [];
    const canManage = can('users.manage');
    const me = state.user || {};
    const rows = list.map((u) => {
      const self = !u.isOwner && me.id === u.id;
      const name = u.username || '';
      return `<tr>
        <td>
          <div class="row gap-8">
            <div class="avatar" aria-hidden="true">${esc(Array.from(String(name || 'U').trim())[0] || 'U')}</div>
            <div class="grow">
              <div class="strong"><span class="ltr" data-no-i18n>${esc(name)}</span> ${self ? '<span class="badge badge-blue">شما</span>' : ''} ${u.isOwner ? '<span class="badge badge-violet">مدیر اصلی</span>' : ''}</div>
            </div>
          </div>
        </td>
        <td>${roleBadge(u.role, roleLabelText(u.role))}</td>
        <td>${u.disabled ? '<span class="badge badge-red"><span class="dot"></span>غیرفعال</span>' : '<span class="badge badge-green"><span class="dot"></span>فعال</span>'}</td>
        <td class="nowrap"><div class="small">${esc(fmtDate(u.updatedAt || u.createdAt))}</div></td>
        <td>
          <div class="cell-actions">
            ${canManage ? `<button class="btn btn-ghost btn-sm" type="button" data-action="user-edit" data-id="${esc(u.id)}">${icon('edit')}<span>ویرایش</span></button>` : ''}
            ${canManage && !u.isOwner && !self ? `<button class="btn btn-ghost btn-sm" type="button" data-action="user-toggle" data-id="${esc(u.id)}">${icon(u.disabled ? 'check' : 'lock')}<span>${u.disabled ? 'فعال‌سازی' : 'غیرفعال‌سازی'}</span></button>
            <button class="btn btn-ghost btn-sm text-danger" type="button" data-action="user-delete" data-id="${esc(u.id)}">${icon('trash')}<span>حذف</span></button>` : ''}
            ${!canManage || u.isOwner ? `<span class="tiny muted">${u.isOwner ? 'حساب مدیر اصلی' : 'فقط مشاهده'}</span>` : ''}
          </div>
        </td>
      </tr>`;
    }).join('');

    return `<div class="stack">
      <div class="page-actions">
        <div class="page-desc">ورود به پنل با نام کاربری و رمز عبور انجام می‌شود؛ مدیر اصلی با نام کاربری مدیر اصلی (پیش‌فرض admin) و مدیران فرعی با نام کاربری خود وارد می‌شوند. همهٔ مدیران فرعی نقش «مدیر» دارند و به همهٔ بخش‌های پنل به‌جز تغییرات حساب مدیر اصلی دسترسی دارند. مدیران فرعی را می‌توان از همین صفحه یا از ربات تلگرام ساخت.</div>
        ${canManage ? `<div class="row row-wrap"><button class="btn btn-primary btn-sm" type="button" data-action="new-user">${icon('plus')}<span>مدیر جدید</span></button></div>` : ''}
      </div>
      <div class="card">
        <div class="card-head">
          <div><div class="card-title">${icon('users')} فهرست مدیران <span class="badge badge-gray">${fmtNum(list.length)}</span></div><div class="card-sub">مدیر اصلی و مدیران فرعی پنل</div></div>
        </div>
        <div class="card-body">
          <div class="table-wrap"><table class="table">
            <thead><tr><th>مدیر</th><th>نقش</th><th>وضعیت</th><th>آخرین تغییر</th><th>عملیات</th></tr></thead>
            <tbody>${rows || '<tr class="empty-row"><td colspan="5">مدیری یافت نشد.</td></tr>'}</tbody>
          </table></div>
        </div>
      </div>
    </div>`;
  }

  // --------------------------------------------------------------- telegram

  function tgStatusBadge(status) {
    const map = {
      disabled: ['badge-gray', 'غیرفعال'],
      starting: ['badge-amber', 'در حال شروع'],
      running: ['badge-green', 'فعال'],
      error: ['badge-red', 'خطا'],
    };
    const entry = map[status] || map.disabled;
    return `<span class="badge ${entry[0]}"><span class="dot"></span>${esc(entry[1])}</span>`;
  }

  function telegramTestHtml(result) {
    if (!result) return '';
    const failed = Array.isArray(result.failed) ? result.failed : [];
    if (result.ok && failed.length === 0) {
      return `<div class="alert alert-success">${icon('checkCircle')}<div>پیام آزمایشی با موفقیت برای ${fmtNum(result.sent || 0)} مدیر تلگرام ارسال شد.</div></div>`;
    }
    if (result.sent > 0) {
      const list = failed.map((f) => `${f.chatId}: ${f.error || L('خطا', 'error')}`).join(' | ');
      return `<div class="alert alert-warn">${icon('alert')}<div>پیام آزمایشی برای ${fmtNum(result.sent)} مدیر ارسال شد، اما برای ${fmtNum(failed.length)} مدیر ناموفق بود: ${esc(list)}</div></div>`;
    }
    const detail = failed.length ? failed.map((f) => `${f.chatId}: ${f.error || L('خطا', 'error')}`).join(' | ') : (result.error || L('خطای ناشناخته', 'Unknown error'));
    return `<div class="alert alert-danger">${icon('alert')}<div>ارسال پیام آزمایشی ناموفق بود: ${esc(detail)}</div></div>`;
  }

  function renderTelegram(data) {
    const tg = data.telegram || {};
    const canManage = can('telegram.manage');
    const disabled = canManage ? '' : 'disabled';
    const canTest = tg.botToken && Array.isArray(tg.adminChatIds) && tg.adminChatIds.length > 0;
    const testResult = state.ui.telegramTest;

    return `<div class="stack">
      <div class="page-actions">
        <div class="page-desc">ربات تلگرام با روش Long Polling کار می‌کند و به سرور یا Webhook اضافه نیاز ندارد. فقط شناسه‌های چت تعریف‌شده در فهرست مدیران اجازهٔ استفاده از ربات و دکمه‌های شیشه‌ای آن را دارند؛ پیام سایر افراد با نمایش Chat ID آن‌ها رد می‌شود.</div>
      </div>

      <div class="card">
        <div class="card-head">
          <div><div class="card-title">${icon('send')} وضعیت ربات ${tgStatusBadge(tg.status)}</div><div class="card-sub">آخرین وضعیت پردازش پیام‌ها</div></div>
        </div>
        <div class="card-body stack">
          <dl class="kv">
            <dt>وضعیت</dt><dd>${tgStatusBadge(tg.status)}</dd>
            <dt>نام کاربری ربات</dt><dd>${tg.username ? `<span class="ltr">@${esc(tg.username)}</span>` : '<span class="muted">—</span>'}</dd>
            <dt>مدیران مجاز</dt><dd>${fmtNum((tg.adminChatIds || []).length)} شناسهٔ چت</dd>
            <dt>آخرین بررسی پیام‌ها</dt><dd>${esc(fmtDate(tg.lastPollAt))}</dd>
          </dl>
          ${tg.lastError ? `<div class="alert alert-danger">${icon('alert')}<div><strong>آخرین خطای ربات:</strong> ${esc(tg.lastError)}</div></div>` : ''}
          ${telegramTestHtml(testResult)}
        </div>
      </div>

      <div class="two-col">
        <div class="stack">
          <div class="card">
            <div class="card-head"><div><div class="card-title">${icon('edit')} تنظیمات ربات</div><div class="card-sub">توکن ربات و شناسهٔ چت مدیران</div></div></div>
            <div class="card-body">
              <form id="telegram-form" data-form="telegram" autocomplete="off" novalidate>
                ${formErrorBox()}
                <div class="stack">
                  <label class="check" for="tg-enabled">
                    <input type="checkbox" id="tg-enabled" ${tg.enabled ? 'checked' : ''} ${disabled}>
                    <span><strong>ربات تلگرام فعال باشد</strong> — با ذخیره، ربات شروع به دریافت پیام‌ها می‌کند. برای توقف، تیک را بردارید و ذخیره کنید.</span>
                  </label>
                  <div class="field">
                    <label for="tg-token">توکن ربات (Bot Token)</label>
                    <div class="input-with-btn">
                      <input class="input ltr" id="tg-token" type="password" value="${esc(tg.botToken || '')}" placeholder="123456789:ABCdef..." autocomplete="off" spellcheck="false" ${disabled}>
                      <button class="btn btn-ghost btn-icon" type="button" data-action="toggle-secret" data-target="tg-token" aria-label="نمایش توکن">${icon('eye')}</button>
                    </div>
                    <div class="hint">توکن را از <span class="ltr">@BotFather</span> دریافت کنید (قالب: <code>123456789:ABC...</code>). این مقدار فقط برای مدیران نمایش داده می‌شود.</div>
                  </div>
                  <div class="field">
                    <label for="tg-admins">شناسه‌های چت مدیران (Chat ID)</label>
                    <textarea class="input ltr" id="tg-admins" rows="4" placeholder="123456789&#10;-1001234567890" spellcheck="false" ${disabled}>${esc((tg.adminChatIds || []).join('\n'))}</textarea>
                    <div class="hint">هر شناسه را در یک خط یا با کاما جدا کنید. شناسهٔ گروه‌ها و کانال‌ها معمولاً منفی است. اگر فهرست خالی باشد، ربات به همهٔ پیام‌ها پاسخ «عدم دسترسی» می‌دهد و Chat ID فرستنده را نشان می‌دهد.</div>
                  </div>
                  ${canManage ? `<div class="row row-wrap">
                    <button class="btn btn-primary" type="submit">${icon('check')}<span>ذخیرهٔ تنظیمات ربات</span></button>
                    <button class="btn btn-soft" type="button" data-action="telegram-test" ${canTest ? '' : 'disabled'} title="${canTest ? 'ارسال پیام آزمایشی با تنظیمات ذخیره‌شده' : 'ابتدا توکن و حداقل یک Chat ID را ذخیره کنید'}">${icon('send')}<span>تست اتصال و ارسال پیام آزمایشی</span></button>
                  </div>
                  <div class="hint">دکمهٔ تست، پیام آزمایشی را با تنظیمات <strong>ذخیره‌شده</strong> برای همهٔ مدیران ارسال می‌کند؛ اگر تغییری داده‌اید اول ذخیره کنید.</div>` : '<div class="note">شما فقط اجازهٔ مشاهدهٔ تنظیمات ربات را دارید.</div>'}
                </div>
              </form>
            </div>
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-head"><div><div class="card-title">${icon('info')} راهنمای استفاده از ربات</div><div class="card-sub">همهٔ کارها با دکمه‌های شیشه‌ای انجام می‌شود؛ نیازی به حفظ‌کردن دستور نیست</div></div></div>
            <div class="card-body stack">
              <ul class="help-list">
                <li>${icon('checkCircle', 'icon-sm')}<span>در چت ربات دکمهٔ «منو» را بزنید یا هر پیامی بفرستید تا منوی دکمه‌های شیشه‌ای باز شود؛ فقط چت‌های مدیر مجاز به ربات دسترسی دارند.</span></li>
                <li>${icon('checkCircle', 'icon-sm')}<span><strong>«وضعیت سامانه»:</strong> وضعیت پنل، اینباندها و مدیران را همراه با مصرف لحظه‌ای پردازنده (CPU)، حافظه (RAM) و دیسک سرور نشان می‌دهد.</span></li>
                <li>${icon('checkCircle', 'icon-sm')}<span><strong>«ساخت کاربر پروکسی»:</strong> اینباند، نام نمایشی، نام کاربری، رمز عبور، محدودیت حجم، تاریخ انقضا و تعداد دستگاه را مرحله‌به‌مرحله می‌پرسد و لینک اتصال را تحویل می‌دهد.</span></li>
                <li>${icon('checkCircle', 'icon-sm')}<span><strong>«ساخت مدیر پنل»:</strong> مدیر جدید را با نام کاربری و رمز عبور دلخواه یا رمز رندوم می‌سازد؛ نقش همهٔ مدیران «مدیر» است. «مدیران پنل» فهرست مدیران را نشان می‌دهد.</span></li>
                <li>${icon('checkCircle', 'icon-sm')}<span><strong>«ساخت بکاپ»:</strong> یک بکاپ رمزگذاری‌شده می‌سازد و فایل <span class="ltr">.pgbackup</span> را در همان چت می‌فرستد.</span></li>
                <li>${icon('checkCircle', 'icon-sm')}<span><strong>«بازیابی بکاپ»:</strong> این دکمه را بزنید و سپس فایل <span class="ltr">.pgbackup</span> را در چت ارسال کنید؛ بازیابی بدون نیاز به عبارت عبور انجام می‌شود.</span></li>
                <li>${icon('checkCircle', 'icon-sm')}<span><strong>«Chat ID من»:</strong> شناسهٔ چت شما را نشان می‌دهد تا در فهرست مدیران مجاز قرار بگیرد.</span></li>
              </ul>
              <div class="note">در هر مرحله از ساخت کاربر یا مدیر می‌توانید با دکمهٔ «انصراف» عملیات را لغو کنید. پیام‌های حاوی رمز عبور پس از پردازش حذف می‌شوند، اما بهتر است مدیر جدید را وادار کنید رمز خود را در پنل تغییر دهد.</div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }

  async function submitTelegramForm(form) {
    clearFormError(form);
    const enabled = Boolean(form.querySelector('#tg-enabled').checked);
    const botToken = form.querySelector('#tg-token').value.trim();
    const adminChatIds = form.querySelector('#tg-admins').value;
    if (enabled && !botToken) { showFormError(form, 'برای فعال‌سازی ربات، توکن آن را وارد کنید.'); return; }
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      const res = await setBusy(submitBtn, () => api('PUT', '/api/telegram', { body: { enabled, botToken, adminChatIds } }));
      if (!res) return;
      state.page.telegram = res;
      state.ui.telegramTest = null;
      toast(enabled ? 'تنظیمات ربات ذخیره و ربات فعال شد.' : 'تنظیمات ربات ذخیره شد؛ ربات غیرفعال است.', 'success');
      renderContent();
    } catch (err) {
      if (err && err.status === 401) return;
      showFormError(form, errMessage(err));
    }
  }

  async function handleTelegramTest(btn) {
    await setBusy(btn, async () => {
      try {
        const res = await api('POST', '/api/telegram/test', { body: {} });
        state.ui.telegramTest = (res && res.result) || { ok: false, sent: 0, failed: [], error: 'پاسخی از سرور دریافت نشد.' };
        if (state.tab === 'telegram') renderContent();
        const r = state.ui.telegramTest;
        if (r.ok && (!r.failed || r.failed.length === 0)) toast('پیام آزمایشی با موفقیت ارسال شد.', 'success');
        else if (r.sent > 0) toast('پیام آزمایشی فقط برای بخشی از مدیران ارسال شد.', 'warn', 6000);
        else toast('ارسال پیام آزمایشی ناموفق بود.', 'error', 6000);
      } catch (err) {
        if (err && err.status === 401) return;
        state.ui.telegramTest = { ok: false, sent: 0, failed: [], error: errMessage(err) };
        if (state.tab === 'telegram') renderContent();
        toastError(err);
      }
    });
  }

  // ----------------------------------------------------------------- access

  // Progress stepper constants
  const ACCESS_STEP_IDS = ['dns', 'helper', 'certificate', 'https'];

  const ACCESS_STEP_LABELS = {
    dns: { fa: 'بررسی رکورد DNS دامنه', en: 'Checking domain DNS record' },
    helper: { fa: 'اعمال پیکربندی Caddy و بارگذاری مجدد', en: 'Applying Caddy config and reloading' },
    certificate: { fa: 'دریافت و بررسی گواهی SSL', en: 'Obtaining and verifying SSL certificate' },
    https: { fa: 'بررسی دسترسی پنل از طریق HTTPS', en: 'Checking panel access over HTTPS' },
  };

  const ACCESS_STEP_STATUS_LABELS = {
    pending: { fa: 'در انتظار', en: 'Pending' },
    active: { fa: 'در حال انجام…', en: 'In progress…' },
    done: { fa: 'انجام شد', en: 'Done' },
    failed: { fa: 'ناموفق', en: 'Failed' },
    skipped: { fa: 'رد شد', en: 'Skipped' },
  };

  function accessProgressHtml(progress) {
    if (!progress) return '';
    const active = progress.active === true;
    const steps = Array.isArray(progress.steps) ? progress.steps : [];
    const overallOk = progress.ok === true;
    const rollbackNote = progress.rollback
      ? `<div class="access-rollback">${icon('alert')}<span>${esc(L('پیکربندی قبلی Caddy بازگردانی شد.', 'Previous Caddy configuration restored.'))} ${progress.rollback.ok === false ? esc(L('بازگردانی پیکربندی قبلی Caddy ناموفق بود: {0}', 'Rolling back previous Caddy configuration failed: {0}', progress.rollback.error || '')) : ''}</span></div>`
      : '';
    const stepHtml = steps.map((s) => {
      const label = ACCESS_STEP_LABELS[s.id] || { fa: s.id, en: s.id };
      const statusLabel = ACCESS_STEP_STATUS_LABELS[s.status] || { fa: s.status, en: s.status };
      const detail = s.detail ? `<div class="access-step-detail">${esc(s.detail)}</div>` : '';
      const started = s.startedAt ? `<span class="muted ltr">${esc(fmtDate(s.startedAt))}</span>` : '';
      const finished = s.finishedAt ? `<span class="muted ltr">${esc(fmtDate(s.finishedAt))}</span>` : '';
      const timeHtml = started || finished ? `<div class="access-step-time">${started}${started && finished ? ' → ' : ''}${finished}</div>` : '';
      return `<div class="access-step ${esc(s.status)}" data-step="${esc(s.id)}">
        <div class="access-step-head">
          <span class="access-step-icon" aria-hidden="true">${icon(s.status === 'done' ? 'check' : s.status === 'failed' ? 'x' : s.status === 'active' ? 'spinner' : 'circle')}</span>
          <span class="access-step-label">${esc(L(label.fa, label.en))}</span>
          <span class="access-step-status">${esc(L(statusLabel.fa, statusLabel.en))}</span>
        </div>
        ${detail}
        ${timeHtml}
      </div>`;
    }).join('');

    const title = L('مراحل پیشرفت SSL و HTTPS', 'SSL and HTTPS progress');
    const overallMsg = active
      ? L('در حال اعمال تنظیمات…', 'Applying settings…')
      : overallOk
        ? L('همهٔ مراحل با موفقیت انجام شد.', 'All steps completed successfully.')
        : progress.code === 'access_update_in_progress'
          ? L('یک به‌روزرسانی دسترسی و SSL دیگر در حال انجام است. تا پایان آن صبر کنید.', 'Another access and SSL update is in progress. Please wait for it to finish.')
          : L('عملیات ناموفق بود.', 'Operation failed.');
    const overallClass = active ? 'alert-info' : overallOk ? 'alert-success' : 'alert-error';

    return `<div class="access-progress-card">
      <div class="card-head"><div><div class="card-title">${icon('activity')} ${esc(title)}</div></div></div>
      <div class="card-body">
        <div class="alert ${overallClass}">${icon(active ? 'info' : overallOk ? 'check' : 'x')}<div>${esc(overallMsg)}</div></div>
        <div class="access-steps">
          ${stepHtml}
        </div>
        ${rollbackNote}
      </div>
    </div>`;
  }

  function updateAccessProgressDom(progress) {
    const host = document.querySelector('[data-role="access-progress-host"]');
    if (!host) return;
    host.innerHTML = accessProgressHtml(progress);
  }

  let accessProgressPollTimer = null;
  function startAccessProgressPolling() {
    if (accessProgressPollTimer) return;
    accessProgressPollTimer = setInterval(async () => {
      try {
        const res = await api('GET', '/api/settings/access/progress');
        if (res && res.progress) {
          state.ui.accessProgress = res.progress;
          updateAccessProgressDom(res.progress);
          if (res.progress.active === false) stopAccessProgressPolling();
        }
      } catch (e) {
        // ignore
      }
    }, 700);
  }

  function stopAccessProgressPolling() {
    if (accessProgressPollTimer) {
      clearInterval(accessProgressPollTimer);
      accessProgressPollTimer = null;
    }
  }

  // While automatic HTTPS is enabled the panel is served through the domain
  // only; IP sign-in is disabled completely, so force the login-mode select to
  // "domain only" and lock it. Unchecking SSL unlocks the select again.
  function syncAccessLoginModeForSsl(form) {
    const sslInput = form.querySelector('#a-ssl');
    const loginSelect = form.querySelector('#a-login-mode');
    if (!sslInput || !loginSelect) return;
    const hint = form.querySelector('[data-role="login-mode-hint"]');
    if (sslInput.checked) {
      loginSelect.value = 'domain';
      loginSelect.disabled = true;
      if (hint) hint.textContent = L('با فعال‌بودن HTTPS خودکار، ورود با IP غیرفعال است و ورود فقط از طریق دامنه انجام می‌شود.', 'With automatic HTTPS enabled, IP sign-in is disabled and you can only sign in through the domain.');
    } else if (!sslInput.disabled) {
      loginSelect.disabled = false;
      if (hint) hint.textContent = L('نکته: جلسه‌های موجود مانده و خروج نمی‌شوند. این تنظیم فقط برای ورودهای جدید اثر دارد.', 'Note: existing sessions stay logged in. This setting only affects new sign-ins.');
    }
  }

  function syncAccessSslFromDomain(form) {
    const domainInput = form.querySelector('#a-domain');
    const sslInput = form.querySelector('#a-ssl');
    if (!domainInput || !sslInput) return;
    const domain = domainInput.value.trim();
    const manual = sslInput.dataset.manual === '1';
    const disabled = sslInput.disabled;
    if (!manual && !disabled) {
      sslInput.checked = !!domain;
      syncAccessLoginModeForSsl(form);
    }
  }

  function renderAccess(data) {
    const a = data.access || {};
    const canWrite = can('settings.write');
    const helperMissing = !a.sslHelperAvailable;
    const sslDisabled = !canWrite || (helperMissing && !a.sslEnabled);
    const disabled = canWrite ? '' : 'disabled';
    const panelPort = Number(a.panelPort) || 8080;
    const httpsExample = `https://دامنه${panelPort !== 443 ? `:${panelPort}` : ''}/مسیر-محرمانه/`;
    const urls = Array.isArray(a.loginUrls) ? a.loginUrls : [];
    const loginHtml = urls.length ? urls.map((u) => `
      <div class="share-block">
        <div class="share-label">${esc(u.label || (u.type === 'domain' ? 'دامنه' : 'آی‌پی'))} ${u.scheme === 'https' ? '<span class="badge badge-green">HTTPS</span>' : '<span class="badge badge-gray">HTTP</span>'}</div>
        <div class="code-line">
          <code class="wrap">${esc(u.url)}</code>
          <button class="btn btn-ghost btn-icon" type="button" data-action="copy" data-copy="${esc(u.url)}" aria-label="کپی لینک ورود" title="کپی">${icon('copy')}</button>
          <a class="btn btn-ghost btn-icon" href="${esc(u.url)}" target="_blank" rel="noopener" aria-label="باز کردن لینک ورود" title="باز کردن در زبانهٔ جدید">${icon('external')}</a>
        </div>
      </div>`).join('') : '<div class="note warn">هنوز آدرس عمومی (IP یا دامنه) تنظیم نشده است؛ لینک ورود قابل ساخت نیست.</div>';

    const sslChecked = Boolean(a.sslEnabled);
    const loginMode = sslChecked ? 'domain' : (a.loginMode || 'both');
    const loginModeDisabled = (!canWrite || sslChecked) ? 'disabled' : '';
    const loginModeHint = sslChecked
      ? L('با فعال‌بودن HTTPS خودکار، ورود با IP غیرفعال است و ورود فقط از طریق دامنه انجام می‌شود.', 'With automatic HTTPS enabled, IP sign-in is disabled and you can only sign in through the domain.')
      : L('نکته: جلسه‌های موجود مانده و خروج نمی‌شوند. این تنظیم فقط برای ورودهای جدید اثر دارد.', 'Note: existing sessions stay logged in. This setting only affects new sign-ins.');
    const loginModeHtml = `
      <div class="field span-2">
        <label for="a-login-mode">${L('روش ورود به پنل', 'Panel login method')}</label>
        <select class="input ltr" id="a-login-mode" ${loginModeDisabled}>
          <option value="both"${loginMode === 'both' ? ' selected' : ''}>${L('هر دو (دامنه و آی‌پی)', 'Both (domain and IP)')}</option>
          <option value="domain"${loginMode === 'domain' ? ' selected' : ''}>${L('فقط دامنه', 'Domain only')}</option>
          <option value="ip"${loginMode === 'ip' ? ' selected' : ''}>${L('فقط آی‌پی', 'IP only')}</option>
        </select>
        <div class="hint" data-role="login-mode-hint">${loginModeHint}</div>
      </div>`;

    return `<div class="stack">
      ${!a.publicIp && !a.domain ? `<div class="alert alert-warn">${icon('alert')}<div>هیچ آدرس عمومی‌ای تنظیم نشده است. تا زمانی که IP عمومی یا دامنه را وارد نکنید، لینک‌های اتصال اینباندها و لینک ورود با IP نمایش داده نمی‌شوند.</div></div>` : ''}
      ${helperMissing ? `<div class="alert alert-warn">${icon('alert')}<div>ابزار SSL خودکار (<code>proxygate-ssl</code> و Caddy) روی این سرور در دسترس نیست. دامنه بدون HTTPS کار می‌کند، اما برای فعال‌سازی HTTPS خودکار باید نصب‌کننده را روی سرور لینوکس اجرا کنید یا <code>PROXYGATE_SSL_HELPER</code> را تنظیم کنید.</div></div>` : ''}

      <div class="two-col">
        <div class="stack">
          <div class="card">
            <div class="card-head"><div><div class="card-title">${icon('link')} لینک‌های ورود به پنل</div><div class="card-sub">لینک‌ها شامل مسیر محرمانهٔ پنل هستند</div></div></div>
            <div class="card-body stack">
              ${loginHtml}
              <div class="note">این لینک‌ها مسیر محرمانهٔ پنل را در خود دارند؛ آن‌ها را فقط با مدیران مورد اعتماد به اشتراک بگذارید. ورود مدیر اصلی و مدیران فرعی با نام کاربری و رمز عبور انجام می‌شود.</div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><div class="card-title">${icon('globe')} دامنه، IP و HTTPS</div><div class="card-sub">${canWrite ? 'تغییرات پس از ذخیره اعمال می‌شوند' : 'فقط مدیران امکان تغییر این تنظیمات را دارند'}</div></div></div>
            <div class="card-body">
              <form id="access-form" data-form="access" autocomplete="off" novalidate>
                ${formErrorBox()}
                <div class="stack">
                  <div class="form-grid">
                    <div class="field">
                      <label for="a-domain">دامنهٔ پنل (اختیاری)</label>
                      <input class="input ltr" id="a-domain" type="text" value="${esc(a.domain || '')}" placeholder="panel.example.com" spellcheck="false" ${disabled}>
                      <div class="hint">فقط نام دامنه را وارد کنید (بدون <code>https://</code> و بدون مسیر). رکورد A/AAAA دامنه باید از قبل به IP این سرور اشاره کند.</div>
                    </div>
                    <div class="field span-2">
                      <label for="a-ip">آی‌پی عمومی سرور</label>
                      <input class="input ltr" id="a-ip" type="text" value="${esc(a.publicIp || '')}" placeholder="203.0.113.10" spellcheck="false" ${disabled}>
                      <div class="hint">برای لینک ورود با IP (وقتی HTTPS خودکار غیرفعال است) و لینک‌های اتصال اینباندها (وقتی دامنه تنظیم نشده) استفاده می‌شود. IPv4 یا IPv6 معتبر وارد کنید.</div>
                    </div>
                    ${loginModeHtml}
                    <div class="field span-2">
                      <label class="check" for="a-ssl">
                        <input type="checkbox" id="a-ssl" ${a.sslEnabled ? 'checked' : ''} ${sslDisabled ? 'disabled' : ''}>
                        <span><strong>فعال‌سازی HTTPS خودکار با Caddy (فقط دامنه)</strong> — گواهی Let's Encrypt به‌صورت خودکار صادر و تمدید می‌شود و پنل از طریق HTTPS روی پورت پنل در دسترس قرار می‌گیرد.</span>
                      </label>
                      <div class="hint">دامنه باید به IP سرور اشاره کند. اعمال تنظیمات SSL ممکن است چند ثانیه طول بکشد. با فعال‌بودن SSL، ورود با IP غیرفعال می‌شود، پنل فقط از طریق دامنه روی همین پورت پنل در دسترس است و لینک‌های اتصال اینباندها هم از دامنه استفاده می‌کنند.</div>
                    </div>
                  </div>
                  ${canWrite ? `<div class="row row-wrap">
                    <button class="btn btn-primary" type="submit">${icon('check')}<span>ذخیره و اعمال تنظیمات</span></button>
                    ${helperMissing ? '<span class="hint">فعال‌سازی SSL خودکار تا نصب ابزار Caddy ممکن نیست؛ دامنه بدون SSL ذخیره می‌شود.</span>' : ''}
                  </div>` : '<div class="note">برای تغییر دامنه، IP یا SSL با مدیر پنل هماهنگ کنید.</div>'}
                </div>
              </form>
              <div data-role="access-progress-host">${accessProgressHtml(state.ui.accessProgress)}</div>
            </div>
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-head"><div><div class="card-title">${icon('lock')} مسیر محرمانه و پورت</div><div class="card-sub">برای تغییر پورت و مسیر به بخش تنظیمات بروید</div></div></div>
            <div class="card-body stack">
              <dl class="kv">
                <dt>مسیر محرمانهٔ پنل</dt><dd class="mono">${esc(a.basePath || '')}</dd>
                <dt>پورت پنل</dt><dd class="mono">${esc(a.panelPort || '')}</dd>
                <dt>میزبان اشتراک‌گذاری</dt><dd class="mono">${esc(a.shareHost || '—')}</dd>
              </dl>
              <div class="note">مسیر محرمانه و پورت پنل از بخش «تنظیمات» قابل تغییرند. تمام مسیرهای خارج از مسیر محرمانه پاسخ سادهٔ <code>404 Not Found</code> می‌دهند.</div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><div class="card-title">${icon('shield')} راهنمای ساخت و اتصال دامنه</div></div></div>
            <div class="card-body">
              <ol class="steps">
                <li>در سرویس‌دهندهٔ دامنه (DNS) خود، برای دامنه یا زیردامنهٔ دلخواه یک رکورد A (برای IPv4) یا AAAA (برای IPv6) بسازید که به IP عمومی همین سرور اشاره کند؛ مثلاً <code data-no-i18n>panel.example.com → ${esc(a.publicIp || L('IP سرور', 'server IP'))}</code>.</li>
                <li>کمی صبر کنید تا رکورد DNS منتشر شود (معمولاً چند دقیقه تا چند ساعت طول می‌کشد).</li>
                <li>در فرم روبه‌رو، دامنه را در کادر «دامنهٔ پنل» وارد کنید، در صورت تمایل HTTPS خودکار را فعال کنید و ذخیره بزنید.</li>
                <li>پس از ذخیره، ورود به پنل را از این لینک آزمایش کنید: <code>${esc(httpsExample)}</code>.</li>
              </ol>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }

  async function submitAccessForm(form) {
    clearFormError(form);
    const domain = form.querySelector('#a-domain').value.trim();
    const publicIp = form.querySelector('#a-ip').value.trim();
    const loginModeEl = form.querySelector('#a-login-mode');
    const sslEl = form.querySelector('#a-ssl');
    const sslEnabled = Boolean(sslEl && sslEl.checked);
    // Automatic HTTPS always locks login to the domain; IP sign-in is disabled.
    const loginMode = sslEnabled ? 'domain' : (loginModeEl ? loginModeEl.value : 'both');
    if (sslEnabled && !domain) { showFormError(form, 'برای فعال‌سازی SSL خودکار ابتدا دامنه را وارد کنید. گواهی خودکار برای IP صادر نمی‌شود.'); return; }
    if (loginMode === 'domain' && !domain) { showFormError(form, L('برای ورود فقط با دامنه ابتدا دامنهٔ پنل را وارد کنید.', 'For domain-only login, please enter the panel domain first.')); return; }
    if (loginMode === 'ip' && !publicIp) { showFormError(form, L('برای ورود فقط با آی‌پی ابتدا آی‌پی عمومی سرور را وارد کنید.', 'For IP-only login, please enter the server public IP first.')); return; }
    const currentAccess = state.page.access && state.page.access.access ? state.page.access.access : {};
    const panelPort = Number(currentAccess.panelPort) || 8080;

    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      // Initialize progress with pending steps
      const initialProgress = {
        active: true,
        ok: null,
        code: null,
        message: null,
        domain: domain || null,
        sslEnabled,
        panelPort,
        loginMode,
        startedAt: new Date().toISOString(),
        finishedAt: null,
        currentStep: 'dns',
        steps: ACCESS_STEP_IDS.map((id) => ({ id, status: 'pending', detail: null, startedAt: null, finishedAt: null })),
        rollback: null,
      };
      state.ui.accessProgress = initialProgress;
      updateAccessProgressDom(initialProgress);
      startAccessProgressPolling();

      const res = await setBusy(submitBtn, () => api('PUT', '/api/settings/access', { body: { domain, publicIp, sslEnabled, loginMode } }));
      if (!res) return;

      stopAccessProgressPolling();
      state.page.access = res;
      if (res.progress) state.ui.accessProgress = res.progress;
      updateAccessProgressDom(state.ui.accessProgress);
      delete state.page.inbounds;
      delete state.page.dashboard;
      toast(L('تنظیمات دسترسی و HTTPS با موفقیت اعمال شد.', 'Access and HTTPS settings applied successfully.'), 'success', 5000);
      renderContent();
    } catch (err) {
      stopAccessProgressPolling();
      if (err && err.status === 401) return;
      // Use progress from error details if available
      const progressFromError = err && err.data && err.data.details && err.data.details.progress ? err.data.details.progress : null;
      if (progressFromError) {
        state.ui.accessProgress = progressFromError;
        updateAccessProgressDom(progressFromError);
      } else if (err && err.status === 409) {
        // Fetch latest progress for concurrent update
        try {
          const prog = await api('GET', '/api/settings/access/progress');
          if (prog && prog.progress) {
            state.ui.accessProgress = prog.progress;
            updateAccessProgressDom(prog.progress);
          }
        } catch (e) {
          // ignore
        }
      } else {
        // Clear progress on validation errors
        state.ui.accessProgress = null;
        updateAccessProgressDom(null);
      }
      showFormError(form, errMessage(err));
    }
  }

  // --------------------------------------------------------------- settings

  function settingsSessionHtml(item) {
    const currentTag = item.current ? ' <span class="badge badge-green">نشست فعلی</span>' : '';
    const ip = item.ip ? ` <span class="muted ltr" data-no-i18n>${esc(item.ip)}</span>` : '';
    const agent = item.userAgent
      ? `<div class="audit-detail ltr" data-no-i18n>${esc(String(item.userAgent).slice(0, 90))}</div>`
      : '';
    return `<div class="audit-item">
      <span class="audit-dot" aria-hidden="true"></span>
      <div class="audit-main">
        <div class="audit-title"><strong>نشست</strong>${currentTag}${ip}</div>
        <div class="audit-detail"><span>ورود:</span> <span class="ltr" data-no-i18n>${esc(fmtDate(item.createdAt))}</span> · <span>آخرین فعالیت:</span> <span class="ltr" data-no-i18n>${esc(fmtDate(item.lastSeenAt))}</span> · <span>انقضا:</span> <span class="ltr" data-no-i18n>${esc(fmtDate(item.expiresAt))}</span></div>
        ${agent}
      </div>
    </div>`;
  }

  // ---------------------------------------------------------- theme settings UI

  const THEME_GROUPS = [
    {
      key: 'accent',
      titleFa: 'رنگ دکمه‌های انتخاب‌شده',
      titleEn: 'Selected-button color',
      descFa: 'رنگ حاشیه و درخشش دکمه‌ها، تب‌ها و فیلدهای انتخاب‌شده را عوض می‌کند.',
      descEn: 'Changes the border and glow of selected buttons, tabs and focused fields.',
    },
    {
      key: 'background',
      titleFa: 'پس‌زمینهٔ پنل',
      titleEn: 'Panel background',
      descFa: 'رنگ کلی پس‌زمینه، کارت‌ها، منو و پنجره‌ها.',
      descEn: 'Overall color of the background, cards, sidebar and modals.',
    },
    {
      key: 'snow',
      titleFa: 'تم برف',
      titleEn: 'Snow theme',
      descFa: 'رنگ برف‌های متحرک پنل؛ اگر نخواستی می‌توانی کاملاً خاموشش کنی.',
      descEn: 'Color of the animated snowfall; you can also turn it off completely.',
    },
    {
      key: 'snowDensity',
      titleFa: 'تراکم برف',
      titleEn: 'Snow density',
      descFa: 'تعداد برف‌های روی صفحه: کم، معمولی یا زیاد.',
      descEn: 'How many snowflakes fall on screen: light, normal or heavy.',
    },
    {
      key: 'radius',
      titleFa: 'گردی گوشه‌ها',
      titleEn: 'Corner rounding',
      descFa: 'شکل گوشه‌های کارت‌ها، دکمه‌ها و پنجره‌ها.',
      descEn: 'Shape of the corners on cards, buttons and modals.',
    },
    {
      key: 'density',
      titleFa: 'فشردگی نمایش',
      titleEn: 'Interface density',
      descFa: 'فاصله‌ها را کمتر کن تا اطلاعات بیشتری در صفحه جا شود.',
      descEn: 'Tighten spacing so more information fits on screen.',
    },
  ];

  function themeChoiceVisual(group, opt) {
    if (group === 'accent') {
      return `<span class="theme-swatch" style="--swatch-1:${opt.c1};--swatch-2:${opt.c2}" aria-hidden="true"></span>`;
    }
    if (group === 'background') {
      return `<span class="theme-swatch theme-swatch-bg" style="--swatch-1:${opt.c1};--swatch-2:${opt.c2}" aria-hidden="true"></span>`;
    }
    if (group === 'snow') {
      return `<span class="theme-swatch theme-swatch-snow${opt.off ? ' is-off' : ''}" style="--swatch-1:${opt.c1};--swatch-2:${opt.c2}" aria-hidden="true"></span>`;
    }
    if (group === 'snowDensity') {
      return `<span class="theme-density-dots" data-density="${opt.value}" aria-hidden="true"><i></i><i></i><i></i></span>`;
    }
    if (group === 'radius') {
      return `<span class="theme-radius-preview" data-radius="${opt.value}" aria-hidden="true"></span>`;
    }
    return `<span class="theme-density-preview" data-density="${opt.value}" aria-hidden="true"><i></i><i></i><i></i></span>`;
  }

  function themeChoiceHtml(group, opt, theme, disabled) {
    const inputId = `theme-${group}-${opt.value}`;
    const checked = theme[group] === opt.value;
    const hint = opt.hintFa
      ? `<span class="theme-choice-hint">${esc(L(opt.hintFa, opt.hintEn))}</span>`
      : '';
    return `<label class="theme-choice" for="${inputId}">
      <input type="radio" id="${inputId}" name="${themeInputName(group)}" value="${esc(opt.value)}"${checked ? ' checked' : ''}${disabled ? ' disabled' : ''}>
      <span class="theme-choice-body">
        ${themeChoiceVisual(group, opt)}
        <span class="theme-choice-text"><span class="theme-choice-label">${esc(L(opt.fa, opt.en))}</span>${hint}</span>
      </span>
    </label>`;
  }

  function themeGroupHtml(group, theme, disabled) {
    const labelId = `theme-group-${group.key}`;
    const options = THEME_OPTIONS[group.key].map((opt) => themeChoiceHtml(group.key, opt, theme, disabled)).join('');
    return `<div class="theme-group" role="radiogroup" aria-labelledby="${labelId}">
      <div class="theme-group-head">
        <div class="field-label" id="${labelId}">${esc(L(group.titleFa, group.titleEn))}</div>
        <div class="hint">${esc(L(group.descFa, group.descEn))}</div>
      </div>
      <div class="theme-options theme-options-${group.key}">${options}</div>
    </div>`;
  }

  function themeCardHtml(theme, canWrite) {
    const clean = normalizeTheme(theme);
    const disabled = !canWrite;
    return `<div class="card theme-card">
      <div class="card-head">
        <div>
          <div class="card-title">${icon('palette')} ${esc(L('تم و شخصی‌سازی پنل', 'Panel theme & customization'))}</div>
          <div class="card-sub">${esc(L('ظاهر پنل را به سلیقهٔ خودت تغییر بده؛ تغییرات بلافاصله پیش‌نمایش داده می‌شوند.', 'Customize how the panel looks; every change is previewed instantly.'))}</div>
        </div>
        <span class="theme-live-badge">${icon('zap', 'icon-sm')}<span>${esc(L('پیش‌نمایش زنده', 'Live preview'))}</span></span>
      </div>
      <div class="card-body">
        <form id="theme-form" data-form="theme" autocomplete="off" novalidate>
          ${formErrorBox()}
          <div class="theme-grid">
            ${THEME_GROUPS.map((group) => themeGroupHtml(group, clean, disabled)).join('')}
          </div>
          ${canWrite
            ? `<div class="row row-wrap theme-actions">
                <button class="btn btn-primary" type="submit">${icon('check')}<span>${esc(L('ذخیرهٔ تم', 'Save theme'))}</span></button>
                <button class="btn btn-ghost" type="button" data-action="theme-reset">${icon('restart')}<span>${esc(L('بازگردانی به پیش‌فرض', 'Reset to defaults'))}</span></button>
                <span class="hint theme-save-hint">${esc(L('تغییرات بلافاصله پیش‌نمایش داده می‌شوند؛ ذخیره برای اعمال روی همهٔ دستگاه‌ها و صفحهٔ ورود لازم است.', 'Changes preview instantly; save to apply them on every device and the login screen.'))}</span>
              </div>`
            : `<div class="note">${esc(L('فقط مدیران با دسترسی تغییر تنظیمات می‌توانند تم را تغییر دهند.', 'Only admins with settings-write access can change the theme.'))}</div>`}
        </form>
      </div>
    </div>`;
  }

  function renderSettings(data) {
    const s = data.settings || {};
    const theme = normalizeTheme(s.theme);
    const canWrite = can('settings.write');
    const isOwner = Boolean(data.canManageOwner) && Boolean(state.user && (state.user.isOwner || state.user.role === 'owner'));
    const owner = data.owner || { username: (state.user && state.user.username) || 'admin' };
    const sessions = Array.isArray(data.sessions) ? data.sessions : [];
    const otherSessions = sessions.filter((item) => !item.current).length;
    const disabled = canWrite ? '' : 'disabled';
    const ttlValue = Number(s.sessionTtlHours) > 0 ? Number(s.sessionTtlHours) : 168;
    const maxFailValue = Number(s.loginMaxFailures) > 0 ? Number(s.loginMaxFailures) : 8;
    const blockValue = Number(s.loginBlockMinutes) > 0 ? Number(s.loginBlockMinutes) : 10;
    const address = data.address || {};
    const panelPortValue = Number(address.panelPort) > 0 ? Number(address.panelPort) : 8080;
    const basePathValue = address.basePath || '';
    const sslActive = Boolean(data.sslActive);
    const panelPortHint = sslActive
      ? L('عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰). با فعال‌بودن HTTPS خودکار، پنل روی همین پورت از طریق دامنه با HTTPS سرو می‌شود و نباید با پورت اینباندها یکی باشد.', 'A number between 1 and 65535 (excluding 80). While automatic HTTPS is active, the panel is served over HTTPS through the domain on this same port, and it must not match any inbound port.')
      : L('عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰ و ۴۴۳). این پورت برای دسترسی با دامنه و IP (HTTP) یکسان است و نباید با پورت اینباندها یکی باشد.', 'A number between 1 and 65535 (excluding 80 and 443). The same port is used for domain and IP access over HTTP, and it must not match any inbound port.');
    const panelAddressNote = L('این پورت برای دامنه و IP یکسان است. با فعال‌بودن HTTPS خودکار، پیکربندی Caddy هم به‌روزرسانی می‌شود، ورود با IP غیرفعال است و پنل فقط از طریق دامنه روی همین پورت در دسترس خواهد بود. اگر پنل را از طریق دامنه باز کرده‌اید، پس از ذخیره به نشانی جدید هدایت می‌شوید.', 'This port is shared by domain and IP access. While automatic HTTPS is active, the Caddy configuration is updated too, IP sign-in is disabled and the panel is only available through the domain on this same port. If you opened the panel through the domain, you are redirected to the new address after saving.');

    const panelAddressCard = `<div class="card">
        <div class="card-head"><div><div class="card-title">${icon('globe')} ${esc(L('پورت و مسیر پنل', 'Panel port and path'))}</div><div class="card-sub">${esc(L('تغییر پورت و مسیر ورود به پنل؛ پس از ذخیره نشانی پنل عوض می‌شود و به نشانی جدید هدایت می‌شوید.', 'Change the panel port and login path; after saving, the panel address changes and you are redirected to the new address.'))}</div></div></div>
        <div class="card-body">
          <form id="panel-address-form" data-form="panel-address" autocomplete="off" novalidate>
            ${formErrorBox()}
            <div class="stack">
              <div class="form-grid">
                <div class="field">
                  <label for="s-panel-port">${esc(L('پورت پنل', 'Panel port'))}</label>
                  <input class="input ltr" id="s-panel-port" type="number" min="1" max="65535" step="1" inputmode="numeric" value="${esc(panelPortValue)}" ${disabled}>
                  <div class="hint">${esc(panelPortHint)}</div>
                </div>
                <div class="field">
                  <label for="s-base-path">${esc(L('مسیر پنل (Path)', 'Panel path'))}</label>
                  <div class="input-with-btn">
                    <input class="input ltr" id="s-base-path" type="text" maxlength="80" value="${esc(basePathValue)}" placeholder="/pg-..." spellcheck="false" autocapitalize="none" ${disabled}>
                    ${canWrite ? `<button class="btn btn-soft" type="button" data-action="generate-base-path" data-target="s-base-path">${icon('refresh')}<span>${esc(L('ساخت مسیر رندوم', 'Generate random path'))}</span></button>` : ''}
                  </div>
                  <div class="hint">${esc(L('با «/» شروع شود؛ حروف انگلیسی، عدد، خط تیره، زیرخط، نقطه و اسلش (۲ تا ۸۰ کاراکتر). مسیرهای /api، /assets، /health و /favicon.ico رزرو شده‌اند.', 'Starts with "/"; English letters, digits, hyphen, underscore, dot and slash (2 to 80 characters). /api, /assets, /health and /favicon.ico are reserved.'))}</div>
                </div>
              </div>
              ${canWrite
                ? `<div class="row row-wrap"><button class="btn btn-primary" type="submit">${icon('check')}<span>${esc(L('ذخیرهٔ پورت و مسیر پنل', 'Save panel port and path'))}</span></button></div>`
                : `<div class="note">${esc(L('فقط مدیران با دسترسی تغییر تنظیمات می‌توانند پورت و مسیر پنل را تغییر دهند.', 'Only admins with settings-write access can change the panel port and path.'))}</div>`}
              <div class="note warn">${esc(panelAddressNote)}</div>
            </div>
          </form>
        </div>
      </div>`;

    const ownerCard = isOwner
      ? `<div class="card">
          <div class="card-head"><div><div class="card-title">${icon('key')} نام کاربری و رمز عبور مدیر اصلی</div><div class="card-sub">اطلاعات ورود فعلی پنل؛ نام کاربری و رمز عبور هر دو از همین‌جا قابل تغییرند</div></div></div>
          <div class="card-body">
            <form id="owner-credentials-form" data-form="owner-credentials" autocomplete="off" novalidate>
              ${formErrorBox()}
              <div class="stack">
                <div class="note info">رمز عبور به‌صورت هش نگهداری می‌شود و قابل نمایش نیست؛ برای تغییر رمز، رمز جدید را وارد کنید. برای هر تغییر، وارد کردن رمز عبور فعلی لازم است. با تغییر نام کاربری یا رمز عبور، سایر نشست‌های فعال مدیر اصلی خارج می‌شوند و نشست فعلی شما باقی می‌ماند.</div>
                <div class="form-grid">
                  <div class="field">
                    <label for="o-username">نام کاربری فعلی مدیر اصلی</label>
                    <input class="input ltr" id="o-username" type="text" maxlength="32" value="${esc(owner.username || 'admin')}" autocomplete="username" autocapitalize="none" spellcheck="false" required>
                    <div class="hint">۳ تا ۳۲ کاراکتر شامل حروف کوچک انگلیسی، عدد، نقطه، خط تیره یا زیرخط. برای ورود باید همین نام کاربری را در کادر نام کاربری وارد کنید.</div>
                  </div>
                  <div class="field">
                    <label for="o-current">رمز عبور فعلی (برای تأیید تغییر)</label>
                    <div class="input-with-btn">
                      <input class="input ltr" id="o-current" type="password" maxlength="256" autocomplete="current-password" required>
                      <button class="btn btn-ghost btn-icon" type="button" data-action="toggle-secret" data-target="o-current" aria-label="نمایش رمز عبور">${icon('eye')}</button>
                    </div>
                    <div class="hint">برای ذخیرهٔ نام کاربری جدید یا رمز عبور جدید، رمز عبور فعلی خود را وارد کنید.</div>
                  </div>
                  <div class="field">
                    <label for="o-new">رمز عبور جدید (اختیاری)</label>
                    <div class="input-with-btn">
                      <input class="input ltr" id="o-new" type="password" maxlength="256" autocomplete="new-password" placeholder="خالی = بدون تغییر رمز">
                      <button class="btn btn-ghost btn-icon" type="button" data-action="toggle-secret" data-target="o-new" aria-label="نمایش رمز عبور">${icon('eye')}</button>
                    </div>
                    <div class="row row-wrap mt-8">
                      <button class="btn btn-soft btn-sm" type="button" data-action="generate-password" data-target="o-new" data-confirm-target="o-confirm" data-length="8">${icon('key')}<span>ساخت رمز رندوم</span></button>
                    </div>
                    <div class="hint">حداقل ۸ کاراکتر. با دکمهٔ بالا یک رمز رندوم ۸ کاراکتری ساخته و در هر دو کادر رمز جدید و تکرار آن گذاشته می‌شود. اگر نمی‌خواهید رمز عبور تغییر کند، این کادر را خالی بگذارید.</div>
                  </div>
                  <div class="field">
                    <label for="o-confirm">تکرار رمز عبور جدید</label>
                    <div class="input-with-btn">
                      <input class="input ltr" id="o-confirm" type="password" maxlength="256" autocomplete="new-password" placeholder="تکرار رمز عبور جدید">
                      <button class="btn btn-ghost btn-icon" type="button" data-action="toggle-secret" data-target="o-confirm" aria-label="نمایش رمز عبور">${icon('eye')}</button>
                    </div>
                  </div>
                </div>
                <div class="row row-wrap">
                  <button class="btn btn-primary" type="submit">${icon('check')}<span>ذخیرهٔ نام کاربری و رمز عبور</span></button>
                </div>
              </div>
            </form>
          </div>
        </div>`
      : `<div class="card">
          <div class="card-head"><div><div class="card-title">${icon('key')} نام کاربری و رمز عبور مدیر اصلی</div><div class="card-sub">مخصوص مدیر اصلی</div></div></div>
          <div class="card-body"><div class="note">فقط مدیر اصلی می‌تواند نام کاربری و رمز عبور پنل را ببیند و تغییر دهد.</div></div>
        </div>`;

    return `<div class="stack">
      ${themeCardHtml(theme, canWrite)}

      <div class="page-actions">
        <div class="page-desc">${esc(L('تم و شخصی‌سازی پنل، امنیت نشست و ورود و اطلاعات ورود مدیر اصلی.', 'Panel theme and customization, session and sign-in security, and owner login details.'))}</div>
      </div>

      <div class="two-col">
        <div class="stack">
          <div class="card">
            <div class="card-head"><div><div class="card-title">${icon('clock')} امنیت نشست و ورود</div><div class="card-sub">مدت اعتبار نشست و محدودیت تلاش‌های ورود</div></div></div>
            <div class="card-body">
              <form id="settings-form" data-form="settings" autocomplete="off" novalidate>
                ${formErrorBox()}
                <div class="stack">
                  <div class="form-grid">
                    <div class="field">
                      <label for="s-ttl">مدت اعتبار نشست (ساعت)</label>
                      <input class="input ltr" id="s-ttl" type="number" min="1" max="720" step="1" value="${esc(ttlValue)}" inputmode="numeric" ${disabled}>
                      <div class="hint">بین ۱ تا ۷۲۰ ساعت (پیش‌فرض ۱۶۸ ساعت = ۷ روز). برای ورودهای جدید اعمال می‌شود.</div>
                    </div>
                    <div class="field">
                      <label for="s-maxfail">حداکثر تلاش ناموفق ورود</label>
                      <input class="input ltr" id="s-maxfail" type="number" min="3" max="20" step="1" value="${esc(maxFailValue)}" inputmode="numeric" ${disabled}>
                      <div class="hint">بین ۳ تا ۲۰ تلاش ناموفق از یک IP؛ پیش‌فرض ۸.</div>
                    </div>
                    <div class="field">
                      <label for="s-block">مدت قفل‌شدن ورود (دقیقه)</label>
                      <input class="input ltr" id="s-block" type="number" min="1" max="120" step="1" value="${esc(blockValue)}" inputmode="numeric" ${disabled}>
                      <div class="hint">بین ۱ تا ۱۲۰ دقیقه؛ پس از تلاش‌های ناموفق بیش از حد، ورود از آن IP موقتاً مسدود می‌شود. پیش‌فرض ۱۰ دقیقه.</div>
                    </div>
                  </div>
                  ${canWrite
                    ? `<div class="row row-wrap"><button class="btn btn-primary" type="submit">${icon('check')}<span>ذخیرهٔ تنظیمات</span></button></div>`
                    : '<div class="note">فقط مدیران با دسترسی تغییر تنظیمات می‌توانند این مقادیر را ذخیره کنند.</div>'}
                </div>
              </form>
            </div>
          </div>

          ${ownerCard}
        </div>

        <div class="stack">
          ${panelAddressCard}

          <div class="card">
            <div class="card-head"><div><div class="card-title">${icon('shield')} نشست‌های فعال شما</div><div class="card-sub">نشست‌های ورود فعلی این حساب و امکان خروج از بقیه</div></div></div>
            <div class="card-body stack">
              ${sessions.length
                ? `<div class="audit-list">${sessions.map(settingsSessionHtml).join('')}</div>`
                : '<div class="note">نشست فعالی پیدا نشد.</div>'}
              <div class="row row-wrap">
                <button class="btn btn-soft btn-sm" type="button" data-action="revoke-other-sessions" ${otherSessions > 0 ? '' : 'disabled'}>${icon('logout')}<span>خروج از سایر نشست‌ها</span></button>
              </div>
              <div class="note">خروج از سایر نشست‌ها همهٔ نشست‌های دیگر این حساب را در دستگاه‌ها و مرورگرهای دیگر می‌بندد؛ نشست فعلی شما باقی می‌ماند.</div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }

  function generateRandomBasePath() {
    const bytes = new Uint8Array(8);
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') window.crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    return `/pg-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  }

  function panelAddressRedirectUrl(nextPort, nextPath, oldPort) {
    const cleanPath = String(nextPath || '').replace(/\/+$/, '');
    const suffix = `${cleanPath}/`;
    const currentPort = location.port || (location.protocol === 'https:' ? '443' : '80');
    const proxied = Number(currentPort) !== Number(oldPort);
    if (proxied || Number(nextPort) === Number(oldPort)) return `${location.origin}${suffix}`;
    const hostname = location.hostname.includes(':') && !location.hostname.startsWith('[') ? `[${location.hostname}]` : location.hostname;
    return `${location.protocol}//${hostname}:${nextPort}${suffix}`;
  }

  async function submitPanelAddressForm(form) {
    clearFormError(form);
    const portEl = form.querySelector('#s-panel-port');
    const pathEl = form.querySelector('#s-base-path');
    const rawPort = portEl ? String(portEl.value).trim() : '';
    const rawPath = pathEl ? String(pathEl.value).trim() : '';
    const panelPort = Number(rawPort);
    const sslActive = Boolean(state.page.settings && state.page.settings.sslActive);
    const validPanelPort = /^\d{1,5}$/.test(rawPort) && Number.isInteger(panelPort) && panelPort >= 1 && panelPort <= 65535 && panelPort !== 80 && (sslActive || panelPort !== 443);
    if (!validPanelPort) {
      showFormError(form, sslActive
        ? L('پورت پنل باید عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰) باشد.', 'Panel port must be a number between 1 and 65535 (excluding 80).')
        : 'پورت پنل باید عددی بین ۱ تا ۶۵۵۳۵ (به‌جز ۸۰ و ۴۴۳) باشد.');
      return;
    }
    if (!rawPath) {
      showFormError(form, 'مسیر پنل را وارد کنید.');
      return;
    }
    const currentAddress = (state.page.settings && state.page.settings.address) || {};
    const oldPort = Number(currentAddress.panelPort) || 0;
    const oldPath = String(currentAddress.basePath || '');
    if (panelPort === oldPort && rawPath === oldPath) {
      showFormError(form, 'هیچ تغییری برای ذخیره وارد نشده است.');
      return;
    }
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      const res = await setBusy(submitBtn, () => api('PUT', '/api/settings/panel/address', {
        body: { panelPort, basePath: rawPath },
      }));
      if (!res) return;
      const nextPort = res.address && Number(res.address.panelPort) > 0 ? Number(res.address.panelPort) : panelPort;
      const nextPath = res.address && res.address.basePath ? res.address.basePath : rawPath;
      toast(L('پورت و مسیر پنل ذخیره شد. در حال انتقال به نشانی جدید…', 'Panel port and path saved. Redirecting to the new address…'), 'success', 4000);
      await new Promise((resolve) => setTimeout(resolve, 600));
      location.replace(panelAddressRedirectUrl(nextPort, nextPath, oldPort));
    } catch (err) {
      if (err && err.status === 401) return;
      showFormError(form, errMessage(err));
    }
  }

  async function submitSettingsForm(form) {
    clearFormError(form);
    const readInt = (selector) => {
      const el = form.querySelector(selector);
      const raw = el ? String(el.value).trim() : '';
      if (!/^\d+$/.test(raw)) return null;
      return Number.parseInt(raw, 10);
    };
    const sessionTtlHours = readInt('#s-ttl');
    const loginMaxFailures = readInt('#s-maxfail');
    const loginBlockMinutes = readInt('#s-block');
    if (sessionTtlHours === null || sessionTtlHours < 1 || sessionTtlHours > 720) {
      showFormError(form, 'مدت اعتبار نشست باید بین ۱ تا ۷۲۰ ساعت باشد.');
      return;
    }
    if (loginMaxFailures === null || loginMaxFailures < 3 || loginMaxFailures > 20) {
      showFormError(form, 'حداکثر تلاش ناموفق ورود باید بین ۳ تا ۲۰ باشد.');
      return;
    }
    if (loginBlockMinutes === null || loginBlockMinutes < 1 || loginBlockMinutes > 120) {
      showFormError(form, 'مدت قفل‌شدن ورود باید بین ۱ تا ۱۲۰ دقیقه باشد.');
      return;
    }
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      const res = await setBusy(submitBtn, () => api('PUT', '/api/settings/panel', {
        body: { sessionTtlHours, loginMaxFailures, loginBlockMinutes },
      }));
      if (!res) return;
      if (state.page.settings) {
        state.page.settings.settings = res.settings;
        if (res.session) state.page.settings.session = res.session;
      }
      if (res.session && state.session) state.session = { ...state.session, ...res.session };
      toast('تنظیمات پنل ذخیره شد.', 'success');
      renderContent();
    } catch (err) {
      if (err && err.status === 401) return;
      showFormError(form, errMessage(err));
    }
  }

  async function submitThemeForm(form) {
    clearFormError(form);
    const theme = normalizeTheme(readThemeForm(form));
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      const res = await setBusy(submitBtn, () => api('PUT', '/api/settings/panel', { body: { theme } }));
      if (!res) return;
      const saved = normalizeTheme(res.settings && res.settings.theme);
      state.savedTheme = saved;
      state.previewTheme = null;
      if (state.meta) state.meta.theme = saved;
      if (state.page.settings) {
        state.page.settings.settings = { ...(state.page.settings.settings || {}), ...(res.settings || {}), theme: saved };
        if (res.session) state.page.settings.session = res.session;
      }
      if (res.session && state.session) state.session = { ...state.session, ...res.session };
      applyTheme(saved);
      toast(L('تم پنل ذخیره شد.', 'Panel theme saved.'), 'success');
      renderContent();
    } catch (err) {
      if (err && err.status === 401) return;
      showFormError(form, errMessage(err));
    }
  }

  async function submitOwnerCredentials(form) {
    clearFormError(form);
    const usernameEl = form.querySelector('#o-username');
    const currentEl = form.querySelector('#o-current');
    const newEl = form.querySelector('#o-new');
    const confirmEl = form.querySelector('#o-confirm');
    const username = usernameEl ? usernameEl.value.trim().toLowerCase() : '';
    const currentPassword = currentEl ? currentEl.value : '';
    const newPassword = newEl ? newEl.value : '';
    const confirm = confirmEl ? confirmEl.value : '';
    const original = (state.page.settings && state.page.settings.owner && state.page.settings.owner.username)
      || (state.user && state.user.username) || 'admin';
    if (!username) { showFormError(form, 'نام کاربری را وارد کنید.'); return; }
    if (newPassword && newPassword.length < 8) { showFormError(form, 'رمز عبور جدید باید حداقل ۸ کاراکتر باشد.'); return; }
    if (newPassword !== confirm) { showFormError(form, 'رمز عبور جدید و تکرار آن یکسان نیستند.'); return; }
    if (username === original && !newPassword) { showFormError(form, 'هیچ تغییری برای ذخیره وارد نشده است.'); return; }
    if (!currentPassword) { showFormError(form, 'برای تأیید تغییر، رمز عبور فعلی را وارد کنید.'); return; }
    const body = { currentPassword, username };
    if (newPassword) body.newPassword = newPassword;
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      const res = await setBusy(submitBtn, () => api('PUT', '/api/settings/owner', { body }));
      if (!res) return;
      if (res.user) state.user = { ...state.user, ...res.user };
      if (res.panel) state.page.settings = res.panel;
      const message = res.changed && res.changed.password
        ? 'اطلاعات ورود مدیر اصلی ذخیره شد. سایر نشست‌های مدیر اصلی خارج شدند.'
        : 'نام کاربری مدیر اصلی ذخیره شد. سایر نشست‌های مدیر اصلی خارج شدند.';
      toast(message, 'success', 5500);
      renderShell();
      await refreshTab('settings');
    } catch (err) {
      if (err && err.status === 401) return;
      showFormError(form, errMessage(err));
    }
  }

  // ------------------------------------------------------------------ audit

  const AUDIT_FILTERS = [
    { id: 'all', label: 'همهٔ لاگ‌ها', prefix: '' },
    { id: 'auth', label: 'ورود و امنیت', prefix: 'auth.' },
    { id: 'inbounds', label: 'اینباندها', prefix: 'inbound.' },
    { id: 'backups', label: 'بکاپ‌ها', prefix: 'backup.' },
    { id: 'users', label: 'مدیران', prefix: 'user.' },
    { id: 'telegram', label: 'ربات تلگرام', prefix: 'telegram.' },
    { id: 'access', label: 'دسترسی و SSL', prefix: 'access.' },
    { id: 'settings', label: 'تنظیمات پنل', prefix: 'settings.' },
  ];

  function auditListHtml(entries) {
    return `<div class="audit-list">${entries.map((e) => {
      const label = AUDIT_LABELS[e.action] || e.action || 'لاگ';
      return `<div class="audit-item">
        <span class="audit-dot" aria-hidden="true"></span>
        <div class="audit-main">
          <div class="audit-title"><strong>${esc(label)}</strong> <span class="muted">· ${esc(e.actor || 'system')}</span></div>
          ${e.details ? `<div class="audit-detail">${esc(e.details)}</div>` : ''}
        </div>
        <div class="audit-meta">${esc(fmtDate(e.at))}</div>
      </div>`;
    }).join('')}</div>`;
  }

  function renderAudit(data) {
    const entries = Array.isArray(data.entries) ? data.entries : [];
    const filterId = AUDIT_FILTERS.some((f) => f.id === state.ui.auditFilter) ? state.ui.auditFilter : 'all';
    const filter = AUDIT_FILTERS.find((f) => f.id === filterId);
    const filtered = filter.prefix ? entries.filter((e) => String(e.action || '').startsWith(filter.prefix)) : entries;
    return `<div class="stack">
      <div class="page-actions">
        <div class="page-desc">لاگ‌های مدیریتی و امنیتی پنل (حداکثر ۲۰۰ مورد آخر نمایش داده می‌شود). ورودهای ناموفق، تغییرات اینباندها، بکاپ‌ها و تنظیمات همگی ثبت می‌شوند.</div>
        <div class="row row-wrap">
          <label class="small muted" for="audit-filter">${icon('filter', 'icon-sm')} فیلتر:</label>
          <select class="input" id="audit-filter" data-change="audit-filter" style="width:auto;min-width:170px">
            ${AUDIT_FILTERS.map((f) => `<option value="${f.id}" ${f.id === filterId ? 'selected' : ''}>${esc(f.label)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="card">
        <div class="card-head">
          <div><div class="card-title">${icon('activity')} ${esc(filter.label)} <span class="badge badge-gray">${fmtNum(filtered.length)}</span></div><div class="card-sub">جدیدترین لاگ‌ها در بالا نمایش داده می‌شوند</div></div>
        </div>
        <div class="card-body tight">${filtered.length ? auditListHtml(filtered) : '<div class="note">در این دسته لاگی ثبت نشده است.</div>'}</div>
      </div>
    </div>`;
  }

  // --------------------------------------------------------- change password

  function openChangePasswordModal() {
    const html = `
      ${modalHead('تغییر رمز عبور')}
      <form id="change-password-form" data-form="change-password" autocomplete="off" novalidate>
        <div class="modal-body">
          ${formErrorBox()}
          <div class="note info">رمز جدید باید حداقل ۸ کاراکتر و شامل حروف و اعداد باشد. با دکمهٔ «ساخت رمز رندوم» می‌توانید یک رمز تصادفی ۸ کاراکتری بسازید که در هر دو کادر رمز جدید و تکرار آن قرار می‌گیرد. پس از تغییر رمز، سایر نشست‌های فعال شما خارج می‌شوند و نشست فعلی باقی می‌ماند.</div>
          <div class="field">
            <label for="cp-current">رمز عبور فعلی</label>
            <div class="input-with-btn">
              <input class="input ltr" id="cp-current" type="password" autocomplete="current-password" required data-autofocus>
              <button class="btn btn-ghost btn-icon" type="button" data-action="toggle-secret" data-target="cp-current" aria-label="نمایش رمز عبور">${icon('eye')}</button>
            </div>
          </div>
          <div class="field">
            <label for="cp-new">رمز عبور جدید</label>
            <div class="input-with-btn">
              <input class="input ltr" id="cp-new" type="password" autocomplete="new-password" required placeholder="حداقل ۸ کاراکتر شامل حرف و عدد">
              <button class="btn btn-ghost btn-icon" type="button" data-action="toggle-secret" data-target="cp-new" aria-label="نمایش رمز عبور">${icon('eye')}</button>
            </div>
            <div class="row row-wrap mt-8">
              <button class="btn btn-soft btn-sm" type="button" data-action="generate-password" data-target="cp-new" data-confirm-target="cp-confirm" data-length="8">${icon('key')}<span>ساخت رمز رندوم</span></button>
            </div>
          </div>
          <div class="field">
            <label for="cp-confirm">تکرار رمز عبور جدید</label>
            <div class="input-with-btn">
              <input class="input ltr" id="cp-confirm" type="password" autocomplete="new-password" required>
              <button class="btn btn-ghost btn-icon" type="button" data-action="toggle-secret" data-target="cp-confirm" aria-label="نمایش رمز عبور">${icon('eye')}</button>
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn btn-ghost" type="button" data-action="close-modal">انصراف</button>
          <button class="btn btn-primary" type="submit">${icon('key')}<span>تغییر رمز عبور</span></button>
        </div>
      </form>`;
    openModal(html, { size: 'sm' });
  }

  async function submitChangePassword(form) {
    clearFormError(form);
    const currentPassword = form.querySelector('#cp-current').value;
    const newPassword = form.querySelector('#cp-new').value;
    const confirm = form.querySelector('#cp-confirm').value;
    if (!currentPassword) { showFormError(form, 'رمز عبور فعلی را وارد کنید.'); return; }
    if (newPassword.length < 8) { showFormError(form, 'رمز عبور جدید باید حداقل ۸ کاراکتر باشد.'); return; }
    if (newPassword !== confirm) { showFormError(form, 'رمز عبور جدید و تکرار آن یکسان نیستند.'); return; }
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      await setBusy(submitBtn, () => api('POST', '/api/auth/change-password', { body: { currentPassword, newPassword } }));
      closeModal();
      toast('رمز عبور با موفقیت تغییر کرد. سایر نشست‌های شما خارج شدند.', 'success', 5000);
    } catch (err) {
      if (err && err.status === 401) return;
      showFormError(form, errMessage(err));
    }
  }

  function goToLogin(notice, type) {
    closeModal();
    state.user = null;
    state.session = null;
    state.page = {};
    state.loading = {};
    state.errors = {};
    state.ui = defaultUi();
    state.previewTheme = null;
    state.savedTheme = state.meta && state.meta.theme ? normalizeTheme(state.meta.theme) : state.savedTheme;
    applyTheme(savedTheme());
    state.loginNotice = notice || '';
    try { history.replaceState(null, '', apiUrl('/')); } catch (e) { /* ignore */ }
    renderLogin();
    if (notice) toast(notice, type || 'info', 6500);
  }

  async function doLogout(btn) {
    await setBusy(btn, async () => {
      try {
        await api('POST', '/api/auth/logout', { body: {}, auth: false });
      } catch (err) {
        if (!err || err.status !== 401) { toastError(err); return; }
      }
      goToLogin('با موفقیت از حساب خارج شدید.', 'success');
    });
  }

  // ------------------------------------------------------------ form submits

  async function enterPanelAfterAuth(res) {
    state.user = res.user;
    state.session = res.session || null;
    state.loginNotice = '';
    state.page = {};
    state.loading = {};
    state.errors = {};
    state.ui = defaultUi();
    if (state.meta) state.meta.activationRequired = false;
    const loginTheme = normalizeTheme(res.theme || (state.meta && state.meta.theme));
    state.savedTheme = loginTheme;
    state.previewTheme = null;
    if (state.meta) state.meta.theme = loginTheme;
    applyTheme(loginTheme);
    const hashTab = location.hash.replace(/^#\/?/, '');
    const allowed = visibleTabs();
    state.tab = allowed.some((t) => t.id === hashTab) ? hashTab : 'dashboard';
    toast(L(`خوش آمدید، ${res.user.displayName || res.user.username || 'مدیر'}`, `Welcome, ${res.user.displayName || res.user.username || 'Admin'}`), 'success');
    renderShell();
    await navigate(state.tab, { updateHash: false, force: true });
  }

  async function submitLogin(form) {
    clearFormError(form);
    const passwordEl = form.querySelector('#login-password');
    const usernameEl = form.querySelector('#login-username');
    const password = passwordEl ? passwordEl.value : '';
    const username = usernameEl ? usernameEl.value.trim() : '';
    if (!username) {
      showFormError(form, L('نام کاربری را وارد کنید.', 'Enter the username.'));
      return;
    }
    if (!password) {
      showFormError(form, L('رمز عبور را وارد کنید.', 'Enter the password.'));
      return;
    }
    const submitBtn = form.querySelector('#login-submit');
    try {
      const res = await setBusy(submitBtn, () => api('POST', '/api/auth/login', {
        body: { username, password },
        auth: false,
      }));
      if (!res) return;
      await enterPanelAfterAuth(res);
    } catch (err) {
      showFormError(form, errMessage(err));
      if (passwordEl) { try { passwordEl.focus(); passwordEl.select(); } catch (e) { /* ignore */ } }
    }
  }

  function activationErrorMessage(err) {
    const code = err && err.code;
    if (code === 'invalid_activation_code') return L('کد فعال‌سازی نادرست است.', 'The activation code is incorrect.');
    if (code === 'activation_expired' || code === 'activation_unavailable') {
      return L('کد فعال‌سازی منقضی شده یا در دسترس نیست. با دستور «sudo proxygate activation-code» کد جدید بسازید.', 'The activation code has expired or is unavailable. Run "sudo proxygate activation-code" to generate a new one.');
    }
    if (code === 'owner_already_activated') return L('حساب مدیر اصلی قبلاً فعال شده است؛ صفحه را تازه کنید و وارد شوید.', 'The owner account is already activated; refresh the page and sign in.');
    if (code === 'invalid_owner_username') {
      return L('نام کاربری باید ۳ تا ۳۲ کاراکتر و شامل حروف کوچک انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد و قبلاً استفاده نشده باشد.', 'Username must be 3–32 characters using lowercase English letters, digits, dot, dash or underscore and must not be taken.');
    }
    if (code === 'weak_password') return L('رمز عبور باید حداقل ۸ کاراکتر باشد.', 'Password must be at least 8 characters.');
    if (code === 'rate_limited') return L('تلاش‌های ناموفق بیش از حد مجاز بود. کمی بعد دوباره تلاش کنید.', 'Too many failed attempts. Please try again later.');
    if (code === 'login_host_not_allowed') return L('ورود به پنل از این نشانی مجاز نیست.', 'Sign-in from this address is not allowed.');
    return errMessage(err);
  }

  async function submitActivateOwner(form) {
    clearFormError(form);
    const codeEl = form.querySelector('#activate-code');
    const usernameEl = form.querySelector('#activate-username');
    const passwordEl = form.querySelector('#activate-password');
    const password2El = form.querySelector('#activate-password2');
    const code = codeEl ? codeEl.value.trim() : '';
    const username = usernameEl ? usernameEl.value.trim() : '';
    const password = passwordEl ? passwordEl.value : '';
    const password2 = password2El ? password2El.value : '';
    const minLen = (state.meta && Number(state.meta.minPasswordLength)) || 8;
    if (!code) {
      showFormError(form, L('کد فعال‌سازی را وارد کنید.', 'Enter the activation code.'));
      return;
    }
    if (!username) {
      showFormError(form, L('نام کاربری را وارد کنید.', 'Enter the username.'));
      return;
    }
    if (!password) {
      showFormError(form, L('رمز عبور را وارد کنید.', 'Enter the password.'));
      return;
    }
    if (password.length < minLen) {
      showFormError(form, L('رمز عبور باید حداقل ۸ کاراکتر باشد.', 'Password must be at least 8 characters.'));
      return;
    }
    if (password !== password2) {
      showFormError(form, L('رمز عبور و تکرار آن یکسان نیستند.', 'Passwords do not match.'));
      return;
    }
    const submitBtn = form.querySelector('#activate-submit');
    try {
      const res = await setBusy(submitBtn, () => api('POST', '/api/auth/activate', {
        body: { code, username, password },
        auth: false,
      }));
      if (!res) return;
      await enterPanelAfterAuth(res);
    } catch (err) {
      showFormError(form, activationErrorMessage(err));
      if (codeEl) { try { codeEl.focus(); codeEl.select(); } catch (e) { /* ignore */ } }
    }
  }

  async function handleFormSubmit(form) {
    const kind = form.dataset.form;
    switch (kind) {
      case 'login': await submitLogin(form); break;
      case 'activate-owner': await submitActivateOwner(form); break;
      case 'inbound': await submitInboundForm(form); break;
      case 'proxy-user': await submitProxyUserForm(form); break;
      case 'backup-settings': await submitBackupSettings(form); break;
      case 'backup-restore': await submitRestore(form); break;
      case 'user': await submitUserForm(form); break;
      case 'telegram': await submitTelegramForm(form); break;
      case 'access': await submitAccessForm(form); break;
      case 'settings': await submitSettingsForm(form); break;
      case 'panel-address': await submitPanelAddressForm(form); break;
      case 'theme': await submitThemeForm(form); break;
      case 'owner-credentials': await submitOwnerCredentials(form); break;
      case 'change-password': await submitChangePassword(form); break;
      default: break;
    }
  }

  // ------------------------------------------------------------ event wiring

  function closeSidebar() {
    state.sidebarOpen = false;
    const shell = document.getElementById('shell');
    if (shell) shell.classList.remove('sidebar-open');
  }

  /** Returns true when the caller should stop (action fully handled here). */
  async function handleClickAction(target, ev) {
    const action = target.dataset.action;
    const id = target.dataset.id || '';
    switch (action) {
      case 'set-lang':
        setLanguage(target.dataset.lang || 'fa');
        return;
      case 'reload-app':
        location.reload();
        return;
      case 'close-modal':
        closeModal();
        return;
      case 'confirm-cancel': {
        const resolve = confirmResolver;
        confirmResolver = null;
        closeModal();
        if (resolve) resolve(false);
        return;
      }
      case 'confirm-ok': {
        const resolve = confirmResolver;
        confirmResolver = null;
        closeModal();
        if (resolve) resolve(true);
        return;
      }
      case 'toggle-secret': {
        const field = document.getElementById(target.dataset.target || '');
        if (field) {
          const hidden = field.type === 'password';
          field.type = hidden ? 'text' : 'password';
          target.innerHTML = icon(hidden ? 'eyeOff' : 'eye');
          target.setAttribute('aria-label', hidden ? 'پنهان‌کردن رمز عبور' : 'نمایش رمز عبور');
        }
        return;
      }
      case 'generate-password': {
        const field = document.getElementById(target.dataset.target || '');
        if (!field) return;
        const length = Number(target.dataset.length) || 8;
        const password = generateRandomPassword(length);
        const reveal = (input) => {
          if (!input) return;
          input.value = password;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          // Reveal the freshly generated value so it can be copied right away,
          // even if the field had been hidden with the eye button.
          input.type = 'text';
          const toggleWrap = input.closest('.input-with-btn');
          const toggle = toggleWrap ? toggleWrap.querySelector('[data-action="toggle-secret"]') : null;
          if (toggle) {
            toggle.innerHTML = icon('eyeOff');
            toggle.setAttribute('aria-label', 'پنهان‌کردن رمز عبور');
          }
        };
        reveal(field);
        const confirmField = target.dataset.confirmTarget ? document.getElementById(target.dataset.confirmTarget) : null;
        if (confirmField) reveal(confirmField);
        field.focus();
        field.select();
        toast(confirmField
          ? `رمز ${fmtNum(length)} حرفی رندوم ساخته شد و در کادر تکرار هم قرار گرفت.`
          : `رمز ${fmtNum(length)} حرفی رندوم ساخته شد.`, 'success', 2500);
        // The toast is rendered through the shared i18n observer.
        return;
      }
      case 'generate-base-path': {
        const field = document.getElementById(target.dataset.target || '');
        if (!field) return;
        field.value = generateRandomBasePath();
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.focus();
        field.select();
        toast(L('مسیر رندوم پنل ساخته شد؛ برای اعمال، ذخیره کنید.', 'Random panel path generated; save to apply it.'), 'success', 2500);
        return;
      }
      case 'parse-outbound-link':
        applyOutboundLink();
        return;
      case 'nav':
        if (state.modalOpen) closeModal();
        await navigate(target.dataset.tab || 'dashboard');
        return;
      case 'open-sidebar':
        state.sidebarOpen = true;
        if (document.getElementById('shell')) document.getElementById('shell').classList.add('sidebar-open');
        return;
      case 'close-sidebar':
        closeSidebar();
        return;
      case 'refresh-page':
        await setBusy(target, () => refreshTab(state.tab, { force: true }));
        return;
      case 'theme-reset': {
        if (!can('settings.write')) return;
        const form = document.getElementById('theme-form');
        if (!form) return;
        for (const key of Object.keys(THEME_DEFAULTS)) {
          const input = form.querySelector(`input[name="${themeInputName(key)}"][value="${THEME_DEFAULTS[key]}"]`);
          if (input) input.checked = true;
        }
        state.previewTheme = applyTheme(readThemeForm(form));
        clearFormError(form);
        toast(L('تم پیش‌فرض انتخاب شد؛ برای اعمال، «ذخیرهٔ تم» را بزنید.', 'Default theme selected; click "Save theme" to apply it.'), 'info');
        return;
      }
      case 'open-change-password':
        openChangePasswordModal();
        return;
      case 'logout':
        await doLogout(target);
        return;
      case 'copy':
        await copyText(target.dataset.copy || '');
        return;
      case 'new-inbound':
        if (!can('inbounds.write')) return;
        openInboundModal(null);
        return;
      case 'new-proxy-user':
        if (!can('inbounds.write')) return;
        openProxyUserModal(null, null);
        return;
      case 'proxy-users-clear-filters':
        state.ui.proxyUsers = { q: '', inbound: 'all', status: 'all' };
        renderContent();
        return;
      case 'proxy-users-quick-filter':
        if (!state.ui.proxyUsers) state.ui.proxyUsers = { q: '', inbound: 'all', status: 'all' };
        state.ui.proxyUsers.status = target.dataset.status || 'all';
        renderContent();
        return;
      case 'inbound-view-users':
        if (!can('inbounds.read')) return;
        state.ui.proxyUsers = { q: '', inbound: id || 'all', status: 'all' };
        await navigate('proxy-users');
        return;
      case 'proxy-user-add': {
        const ib = findInbound(id);
        if (!ib) { toast('اینباند پیدا نشد؛ فهرست به‌روزرسانی می‌شود.', 'warn'); await refreshInboundsView(); return; }
        if (!can('inbounds.write')) return;
        openProxyUserModal(ib, null);
        return;
      }
      case 'proxy-user-share': {
        const ib = findInbound(id);
        const user = ib ? findProxyUser(ib, target.dataset.userId || '') : null;
        if (!ib || !user) { toast('کاربر پیدا نشد؛ فهرست به‌روزرسانی می‌شود.', 'warn'); await refreshInboundsView(); return; }
        openUserShareModal(ib, user);
        return;
      }
      case 'proxy-user-edit': {
        const ib = findInbound(id);
        const user = ib ? findProxyUser(ib, target.dataset.userId || '') : null;
        if (ib && user) openProxyUserModal(ib, user);
        return;
      }
      case 'proxy-user-toggle': {
        const ib = findInbound(id);
        const user = ib ? findProxyUser(ib, target.dataset.userId || '') : null;
        if (!ib || !user) return;
        if (user.enabled) {
          const ok = await confirmDialog({
            title: 'غیرفعال‌کردن کاربر پروکسی',
            message: `کاربر «${proxyUserDisplayName(user)}» غیرفعال شود؟ اتصال‌های فعلی او قطع می‌شوند و لینک‌هایش تا فعال‌سازی دوباره کار نمی‌کنند. اگر آخرین کاربر فعال این اینباند باشد، موتور پروکسی متوقف می‌شود.`,
            confirmLabel: 'غیرفعال کن',
            danger: true,
          });
          if (!ok) return;
        }
        await setBusy(target, async () => {
          try {
            const res = await api('PATCH', `/api/inbounds/${encodeURIComponent(ib.id)}/users/${encodeURIComponent(user.id)}`, { body: { enabled: !user.enabled } });
            if (res && res.inbound && res.inbound.state && res.inbound.state.status === 'no_users') {
              toast('کاربر غیرفعال شد؛ چون کاربر فعالی باقی نمانده، موتور این اینباند متوقف شد.', 'warn', 5000);
            } else {
              toast(user.enabled ? 'کاربر غیرفعال شد.' : 'کاربر فعال شد.', 'success');
            }
          } catch (err) {
            if (!err || err.status !== 401) toastError(err);
          }
          await refreshInboundsView();
        });
        return;
      }
      case 'proxy-user-regenerate': {
        const ib = findInbound(id);
        const user = ib ? findProxyUser(ib, target.dataset.userId || '') : null;
        if (!ib || !user) return;
        const isMt = ib.protocol === 'mtproto';
        const ok = await confirmDialog({
          title: 'تولید مجدد اعتبارنامهٔ کاربر',
          message: isMt
            ? `سکرت MTProto کاربر «${proxyUserDisplayName(user)}» دوباره تولید می‌شود و لینک‌های اتصال قبلی او دیگر کار نمی‌کنند. ادامه می‌دهید؟`
            : `رمز عبور SOCKS5 کاربر «${proxyUserDisplayName(user)}» دوباره تولید می‌شود و اتصال‌های قبلی او با رمز قدیمی قطع خواهند شد. ادامه می‌دهید؟`,
          confirmLabel: 'تولید مجدد',
          danger: true,
        });
        if (!ok) return;
        try {
          const res = await api('POST', `/api/inbounds/${encodeURIComponent(ib.id)}/users/${encodeURIComponent(user.id)}/regenerate`, { body: {} });
          toast(isMt ? 'سکرت جدید MTProto ساخته شد.' : 'رمز عبور جدید SOCKS5 ساخته شد.', 'success', 5000);
          await refreshInboundsView();
          if (res && res.user && res.user.links) {
            const fresh = findInbound(ib.id) || ib;
            openUserShareModal(fresh, res.user);
          }
        } catch (err) {
          if (!err || err.status !== 401) toastError(err);
        }
        return;
      }
      case 'proxy-user-reset-usage': {
        const ib = findInbound(id);
        const user = ib ? findProxyUser(ib, target.dataset.userId || '') : null;
        if (!ib || !user) { toast('کاربر پیدا نشد؛ فهرست به‌روزرسانی می‌شود.', 'warn'); await refreshInboundsView(); return; }
        const displayName = proxyUserDisplayName(user);
        const usernamePart = user.username && user.username !== displayName ? ` (${user.username})` : '';
        const ok = await confirmDialog({
          title: 'صفرکردن مصرف کاربر پروکسی',
          message: `مصرف ترافیک کاربر «${displayName}»${usernamePart} صفر شود؟ برای اعمال این تغییر، موتور این اینباند لحظه‌ای متوقف و دوباره اجرا می‌شود و اتصال‌های فعال کاربر قطع می‌شوند.${user.blocked ? ' پس از صفرکردن، اگر محدودیت حجم یا تاریخ انقضا مانع نباشد، دسترسی کاربر دوباره برقرار می‌شود.' : ''}`,
          confirmLabel: 'صفر کن',
          danger: false,
        });
        if (!ok) return;
        await setBusy(target, async () => {
          try {
            await api('POST', `/api/inbounds/${encodeURIComponent(ib.id)}/users/${encodeURIComponent(user.id)}/reset-usage`, { body: {} });
            toast('مصرف کاربر پروکسی صفر شد.', 'success');
          } catch (err) {
            if (!err || err.status !== 401) toastError(err);
          }
          await refreshInboundsView();
        });
        return;
      }
      case 'proxy-user-delete': {
        const ib = findInbound(id);
        const user = ib ? findProxyUser(ib, target.dataset.userId || '') : null;
        if (!ib || !user) return;
        const displayName = proxyUserDisplayName(user);
        const usernamePart = user.username && user.username !== displayName ? ` (${user.username})` : '';
        const ok = await confirmDialog({
          title: 'حذف کاربر پروکسی',
          message: `کاربر «${displayName}»${usernamePart} برای همیشه از این اینباند حذف شود؟ لینک اتصال او از کار می‌افتد و این عملیات قابل بازگشت نیست.`,
          confirmLabel: 'حذف کاربر',
          danger: true,
        });
        if (!ok) return;
        try {
          const res = await api('DELETE', `/api/inbounds/${encodeURIComponent(ib.id)}/users/${encodeURIComponent(user.id)}`);
          if (res && res.inbound && res.inbound.state && res.inbound.state.status === 'no_users') {
            toast('کاربر حذف شد؛ چون کاربر فعالی باقی نمانده، موتور این اینباند متوقف شد.', 'warn', 5000);
          } else {
            toast('کاربر حذف شد.', 'success');
          }
        } catch (err) {
          if (!err || err.status !== 401) toastError(err);
        }
        await refreshInboundsView();
        return;
      }
      case 'inbound-edit': {
        const ib = findInbound(id);
        if (ib) openInboundModal(ib);
        return;
      }
      case 'inbound-start':
      case 'inbound-stop':
      case 'inbound-restart': {
        const verb = action === 'inbound-start' ? 'start' : action === 'inbound-stop' ? 'stop' : 'restart';
        const doneMsg = verb === 'start' ? 'اینباند با موفقیت اجرا شد.' : verb === 'stop' ? 'اینباند متوقف شد.' : 'اینباند با موفقیت راه‌اندازی مجدد شد.';
        await setBusy(target, async () => {
          try {
            const res = await api('POST', `/api/inbounds/${encodeURIComponent(id)}/${verb}`, { body: {} });
            if (verb !== 'stop' && res && res.inbound && res.inbound.state && res.inbound.state.status === 'no_users') {
              toast(NO_USERS_MSG, 'warn', 6000);
            } else {
              toast(doneMsg, 'success');
            }
          } catch (err) {
            if (!err || err.status !== 401) toastError(err);
          }
          await refreshInboundsView();
        });
        return;
      }
      case 'inbound-delete': {
        const ib = findInbound(id);
        if (!ib) return;
        const ok = await confirmDialog({
          title: 'حذف اینباند',
          message: `اینباند «${ib.name}» (${protocolLabel(ib.protocol)} روی پورت ${ib.port}) متوقف و برای همیشه حذف شود؟ لینک‌های اتصال آن از کار می‌افتند و این عملیات قابل بازگشت نیست.`,
          confirmLabel: 'حذف اینباند',
          danger: true,
        });
        if (!ok) return;
        try {
          await api('DELETE', `/api/inbounds/${encodeURIComponent(id)}`);
          toast('اینباند حذف شد.', 'success');
        } catch (err) {
          if (!err || err.status !== 401) toastError(err);
        }
        await refreshInboundsView();
        return;
      }
      case 'inbound-logs': {
        const ib = findInbound(id);
        if (ib) openLogsModal(ib);
        return;
      }
      case 'inbound-logs-refresh':
        await setBusy(target, () => refreshLogsBody(id));
        return;
      case 'backup-create':
        await handleBackupCreate(target);
        return;
      case 'backup-download':
        await handleBackupDownload(id, target.dataset.file || '', target);
        return;
      case 'new-user':
        openUserModal(null);
        return;
      case 'user-edit': {
        const list = (state.page.users && state.page.users.users) || [];
        const user = list.find((u) => u.id === id);
        if (user) openUserModal(user);
        return;
      }
      case 'user-toggle': {
        const list = (state.page.users && state.page.users.users) || [];
        const user = list.find((u) => u.id === id);
        if (user) await handleUserToggle(user, target);
        return;
      }
      case 'user-delete': {
        const list = (state.page.users && state.page.users.users) || [];
        const user = list.find((u) => u.id === id);
        if (user) await handleUserDelete(user, target);
        return;
      }
      case 'telegram-test':
        await handleTelegramTest(target);
        return;
      case 'revoke-other-sessions': {
        const ok = await confirmDialog({
          title: 'خروج از سایر نشست‌ها',
          message: 'همهٔ نشست‌های دیگر این حساب بسته شوند؟ نشست فعلی شما باقی می‌ماند و دستگاه‌های دیگر باید دوباره وارد شوند.',
          confirmLabel: 'خروج از سایر نشست‌ها',
          danger: false,
        });
        if (!ok) return;
        await setBusy(target, async () => {
          try {
            const res = await api('POST', '/api/settings/sessions/revoke-others', { body: {} });
            if (res && res.panel && state.page.settings) state.page.settings = res.panel;
            toast('سایر نشست‌ها خارج شدند.', 'success');
          } catch (err) {
            if (!err || err.status !== 401) toastError(err);
          }
          renderContent();
        });
        return;
      }
      default:
        break;
    }
  }

  document.addEventListener('click', (ev) => {
    const target = ev.target.closest ? ev.target.closest('[data-action]') : null;
    if (!target) return;
    const action = target.dataset.action;
    if (action === 'modal-overlay') {
      if (ev.target === target) closeModal();
      return;
    }
    // Let normal anchors behave natively.
    if (target.tagName === 'A' && !action) return;
    ev.preventDefault();
    handleClickAction(target, ev).catch((err) => {
      if (!err || err.status !== 401) toastError(err);
    });
  });

  document.addEventListener('submit', (ev) => {
    const form = ev.target.closest ? ev.target.closest('form[data-form]') : null;
    if (!form) return;
    ev.preventDefault();
    handleFormSubmit(form).catch((err) => {
      if (!err || err.status !== 401) toastError(err);
    });
  });

  document.addEventListener('change', (ev) => {
    const target = ev.target;
    if (!target) return;
    const themeForm = target.closest ? target.closest('#theme-form') : null;
    if (themeForm && target.name && target.name.startsWith('theme-')) {
      // Live preview: apply the theme instantly, persist only when Save is clicked.
      state.previewTheme = applyTheme(readThemeForm(themeForm));
      clearFormError(themeForm);
      return;
    }
    if (target.closest && target.closest('#inbound-form')) {
      if (target.id === 'f-up-link' && target.value.trim()) {
        const modeEl = target.closest('#inbound-form').querySelector('input[name="mode"]:checked');
        if (modeEl && modeEl.value === 'tunnel') applyOutboundLink();
      }
      syncInboundForm();
      return;
    }
    if (target.closest && target.closest('#proxy-user-form')) {
      if (target.id === 'pu-inbound') syncProxyUserForm();
      return;
    }
    if (target.id === 'restore-file') {
      handleRestoreFileSelect(target);
      return;
    }
    // Access form: mark SSL checkbox as manually toggled and lock/unlock the
    // login-method select (HTTPS enabled ⇒ domain-only login).
    if (target.id === 'a-ssl') {
      target.dataset.manual = '1';
      const form = target.closest ? target.closest('#access-form') : null;
      if (form) syncAccessLoginModeForSsl(form);
      return;
    }
    if (target.dataset && target.dataset.change === 'audit-filter') {
      state.ui.auditFilter = target.value;
      renderContent();
      return;
    }
    if (target.dataset && target.dataset.change === 'proxy-users-inbound') {
      if (!state.ui.proxyUsers) state.ui.proxyUsers = { q: '', inbound: 'all', status: 'all' };
      state.ui.proxyUsers.inbound = target.value || 'all';
      updateProxyUsersList();
      return;
    }
    if (target.dataset && target.dataset.change === 'proxy-users-status') {
      if (!state.ui.proxyUsers) state.ui.proxyUsers = { q: '', inbound: 'all', status: 'all' };
      state.ui.proxyUsers.status = target.value || 'all';
      updateProxyUsersList();
    }
  });

  document.addEventListener('input', (ev) => {
    const target = ev.target;
    if (!target || target.id !== 'pu-filter-q') {
      // Access form: auto-check SSL when domain is entered, unless manually toggled
      if (target.id === 'a-domain') {
        const form = target.closest ? target.closest('#access-form') : null;
        if (form) syncAccessSslFromDomain(form);
      }
      return;
    }
    if (!state.ui.proxyUsers) state.ui.proxyUsers = { q: '', inbound: 'all', status: 'all' };
    state.ui.proxyUsers.q = target.value;
    updateProxyUsersList();
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && state.sidebarOpen) closeSidebar();
  });

  window.addEventListener('hashchange', () => {
    if (!state.user) return;
    const tabId = location.hash.replace(/^#\/?/, '');
    if (tabId && TABS.some((t) => t.id === tabId)) navigate(tabId, { updateHash: false });
  });

  // Poll only read-only views that contain no in-progress form state.
  setInterval(() => {
    if (!state.user || document.hidden || state.modalOpen) return;
    if (state.tab !== 'dashboard' && state.tab !== 'stats' && state.tab !== 'inbounds') return;
    if (state.loading[state.tab]) return;
    refreshTab(state.tab, { silent: true });
  }, 15000);

  // -------------------------------------------------------------------- snow

  function initSnow() {
    // The festive snowfall is part of the panel design and is shown on every
    // page regardless of the operating system's reduced-motion preference.
    // Its color/visibility and density come from the panel theme attributes.
    let layer = document.getElementById('snow');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'snow';
      layer.className = 'snow-layer';
      layer.setAttribute('aria-hidden', 'true');
      document.body.appendChild(layer);
    }
    const theme = currentThemeFromDom();
    if (theme.snow === 'off') {
      layer.dataset.renderKey = 'off';
      if (layer.childElementCount > 0) layer.innerHTML = '';
      layer.classList.add('snow-off');
      return;
    }
    layer.classList.remove('snow-off');
    const compact = window.innerWidth < 620;
    const renderKey = `${theme.snow}:${theme.snowDensity}:${compact ? 'm' : 'd'}`;
    if (layer.dataset.renderKey === renderKey && layer.childElementCount > 0) return;
    const counts = {
      light: compact ? 10 : 18,
      normal: compact ? 18 : 36,
      heavy: compact ? 36 : 64,
    };
    const count = counts[theme.snowDensity] || counts.normal;
    layer.dataset.renderKey = renderKey;
    layer.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i += 1) {
      const glyph = i % 6 === 0;
      const flake = document.createElement('span');
      flake.className = `snowflake${glyph ? ' glyph' : ''}`;
      if (glyph) flake.textContent = '\u2744\uFE0E';
      const size = glyph ? 10 + Math.random() * 10 : 4 + Math.random() * 6;
      flake.style.setProperty('--x', `${(Math.random() * 100).toFixed(2)}%`);
      flake.style.setProperty('--size', `${size.toFixed(1)}px`);
      flake.style.setProperty('--dur', `${(8 + Math.random() * 10).toFixed(1)}s`);
      flake.style.setProperty('--delay', `${(-Math.random() * 18).toFixed(1)}s`);
      flake.style.setProperty('--drift', `${Math.round(Math.random() * 90 - 45)}px`);
      flake.style.setProperty('--spin', `${Math.round(Math.random() * 420 + 120)}deg`);
      flake.style.setProperty('--opacity', (0.35 + Math.random() * 0.45).toFixed(2));
      frag.appendChild(flake);
    }
    layer.appendChild(frag);
  }

  // -------------------------------------------------------------------- boot

  async function boot() {
    initSnow();
    try {
      state.meta = await api('GET', '/api/meta', { auth: false });
    } catch (err) {
      app().innerHTML = `<div class="login-wrap"><div class="login-shell"><div class="login-card">
        ${brandBlock()}
        <div class="alert alert-danger">${icon('alert')}<div>${esc(errMessage(err))}</div></div>
        <button class="btn btn-primary btn-block mt-16" type="button" data-action="reload-app">${icon('refresh')}<span>تلاش دوباره</span></button>
      </div></div></div>`;
      return;
    }
    // Apply the panel-wide theme from /api/meta before the login screen paints.
    state.savedTheme = normalizeTheme(state.meta && state.meta.theme);
    state.previewTheme = null;
    applyTheme(state.savedTheme);
    let user = null;
    let me = null;
    try {
      me = await api('GET', '/api/auth/me', { auth: false });
      user = me && me.user ? me.user : null;
    } catch (err) {
      user = null;
    }
    if (!user) {
      state.user = null;
      renderLogin();
      return;
    }
    state.user = user;
    state.session = (me && me.session) || null;
    const hashTab = location.hash.replace(/^#\/?/, '');
    const allowed = visibleTabs();
    state.tab = allowed.some((t) => t.id === hashTab) ? hashTab : 'dashboard';
    renderShell();
    await navigate(state.tab, { updateHash: false, force: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { boot(); });
  else boot();
})();
