'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

// GitHub-style heading slug used for README anchor links.
function slugify(heading) {
  return String(heading)
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

test('batch 24 install: one interactive installer script with separate copyable README commands', () => {
  // There is exactly one installer script again; no separate wrapper files.
  const scripts = fs.readdirSync(path.join(ROOT, 'scripts')).filter((n) => n.endsWith('.sh')).sort();
  assert.deepEqual(scripts, ['install.sh'], 'scripts/ contains only the single install.sh');
  assert.equal(exists('scripts/install-https.sh'), false, 'scripts/install-https.sh is removed');
  assert.equal(exists('scripts/install-ip.sh'), false, 'scripts/install-ip.sh is removed');

  const engine = read('scripts/install.sh');
  assert.ok(engine.startsWith('#!/usr/bin/env bash'), 'install.sh is a bash script');
  assert.ok(engine.includes('set -Eeuo pipefail'), 'install.sh uses strict mode');
  assert.ok(!/\r/.test(engine), 'install.sh uses LF line endings');
  assert.ok(engine.includes('sudo bash scripts/install.sh [گزینه‌ها]'), 'install.sh usage shows the single script');
  assert.equal(/install-https|install-ip/.test(engine), false, 'install.sh no longer references separate wrapper scripts');
  // Interactive method prompt in the terminal, with both choices.
  assert.ok(engine.includes('روش ورود به پنل را انتخاب کنید:'), 'installer asks for the login method in the terminal');
  assert.ok(engine.includes("1) دامنه با HTTPS (Let's Encrypt) — ورود فقط از طریق دامنه"), 'installer offers the domain + HTTPS choice');
  assert.ok(engine.includes('2) IP سرور (HTTP) — ورود فقط از طریق IP'), 'installer offers the server IP choice');
  assert.ok(engine.includes('if [[ -z "$SSL_CHOICE" && -z "${FLAG_LOGIN_MODE:-}" ]]; then'), 'the method question is asked unless --ssl/--no-ssl/--login-mode presets it');
  assert.ok(engine.includes('--ssl) SSL_CHOICE="yes"; shift ;;') && engine.includes('--no-ssl) SSL_CHOICE="no"; shift ;;'), 'install.sh accepts --ssl and --no-ssl');
  assert.ok(engine.includes('chmod 0755 "${APP_DIR}/scripts/"*.sh'), 'deployed installer keeps its executable bit');

  // The updater marks the single installer script executable after copying a release.
  const updater = read('src/update.js');
  assert.ok(updater.includes("'scripts/install.sh'"), 'updater chmods scripts/install.sh');
  assert.equal(/install-https|install-ip/.test(updater), false, 'updater no longer references removed scripts');

  // README keeps the shared preparation steps in one block and puts every command in its own copyable block.
  const readme = read('README.md');
  assert.equal(/install-https\.sh|install-ip\.sh/.test(readme), false, 'README no longer mentions removed wrapper scripts');
  const bashBlocks = [...readme.matchAll(/```bash\n([\s\S]*?)```/g)].map((m) => m[1].trim());
  const prepBlocks = bashBlocks.filter((b) => b.includes('git clone https://github.com/onlyoneiliya/ProxyGate.git'));
  assert.equal(prepBlocks.length, 1, 'the clone/setup commands appear in exactly one shared block');
  const prep = prepBlocks[0];
  assert.ok(prep.includes('sudo apt-get update && sudo apt-get install -y git') && prep.includes('cd ProxyGate'), 'the shared prepare block contains apt, clone and cd');
  assert.equal(prep.split(/\r?\n/).length, 3, 'the shared prepare block has three setup lines');
  for (const command of [
    'sudo bash scripts/install.sh --ssl',
    'sudo bash scripts/install.sh --no-ssl',
    'sudo bash scripts/install.sh',
    'sudo proxygate temp-code',
    'sudo proxygate update --check',
    'sudo proxygate update',
    'sudo proxygate update --version v1.1.4',
    'sudo proxygate update --force',
    'proxygate status',
    'proxygate version',
    'sudo proxygate info',
    'sudo proxygate validate',
    'sudo proxygate temp-code --ttl-hours 24',
    'sudo proxygate restart',
    'journalctl -u proxygate -f',
  ]) {
    assert.ok(bashBlocks.includes(command), `README has a dedicated single-command copyable block for: ${command}`);
  }
  const oneLiner = 'curl -fsSL https://raw.githubusercontent.com/onlyoneiliya/ProxyGate/main/scripts/install.sh -o /tmp/proxygate-install.sh && sudo bash /tmp/proxygate-install.sh';
  for (const command of [oneLiner, `${oneLiner} --ssl`, `${oneLiner} --no-ssl`]) {
    assert.ok(bashBlocks.includes(command), `README has a one-command install block: ${command}`);
  }
  assert.ok(readme.includes('### One-command install') && readme.includes('installs completely with one script; no clone is needed'), 'README documents the standalone one-command install');
  assert.ok(engine.includes('bootstrap_source()') && engine.includes('bootstrap_source\n  require_source'), 'installer bootstraps the app when run standalone');
  assert.ok(engine.includes('/releases/latest') && engine.includes('tarball_url') && engine.includes('mktemp -d /tmp/proxygate-src.XXXXXX'), 'installer downloads the latest release tarball into a temp dir');
  assert.ok(engine.includes('PROXYGATE_VERSION') && engine.includes('cleanup_bootstrap'), 'installer supports a pinned version and cleans the temp dir');
  const nonInteractive = bashBlocks.filter((b) => b.includes('--non-interactive'));
  assert.equal(nonInteractive.length, 2, 'non-interactive examples are split into two separate copyable blocks');
  assert.ok(nonInteractive.some((b) => b.includes('--ssl') && b.includes('--domain')) && nonInteractive.some((b) => b.includes('--no-ssl') && b.includes('PROXYGATE_OWNER_PASSWORD')), 'each non-interactive example has its own block');
  assert.ok(readme.includes('sudo bash scripts/install.sh --ssl') && readme.includes('sudo bash scripts/install.sh --no-ssl'), 'README shows the HTTPS and IP shortcuts');
  assert.ok(readme.includes('It asks you in the terminal') || readme.includes('asks you in the terminal'), 'README explains that the single script asks in the terminal');
  assert.ok(readme.includes('Every command below is in its own block'), 'README explains that every command has its own copy button');
});

test('batch 24 wording: "automatic" is removed from every SSL/HTTPS/certificate label', () => {
  const files = [
    'src/static/i18n.js',
    'src/static/app.js',
    'src/ssl.js',
    'src/app.js',
    'src/cli.js',
    'src/state.js',
    'scripts/install.sh',
    'bin/proxygate-ssl',
    'package.json',
    'README.md',
  ];
  const banned = [
    [/HTTPS\s*خودکار/, 'HTTPS خودکار'],
    [/SSL\s*خودکار/, 'SSL خودکار'],
    [/اتوماتیک/, 'اتوماتیک'],
    [/automatic\s+(?:HTTPS|SSL)/i, 'automatic HTTPS/SSL'],
    [/(?:HTTPS|SSL)\s+automatically/i, 'HTTPS/SSL automatically'],
    [/automatic\s+Let's Encrypt/i, 'automatic Let\'s Encrypt'],
    [/certificates?\s+automatically/i, 'certificate automatically'],
    [/(?:صدور|تمدید|دریافت|اعمال)\s+خودکار\s+(?:گواهی|SSL|HTTPS)/, 'خودکار for certificate/SSL/HTTPS'],
    [/گواهی\s+خودکار/, 'گواهی خودکار'],
  ];
  for (const rel of files) {
    const lines = read(rel).split(/\r?\n/);
    lines.forEach((line, index) => {
      for (const [re, label] of banned) {
        assert.equal(re.test(line), false, `${rel}:${index + 1} still contains ${label}: ${line.trim().slice(0, 140)}`);
      }
    });
  }

  // Updated UI labels and their English translations (exact dictionary + patterns).
  const i18n = require('../src/static/i18n.js');
  const expected = {
    'دامنه با HTTPS': 'Domain with HTTPS',
    'دامنه، IP عمومی، لینک‌های ورود و HTTPS': 'Domain, public IP, login links and HTTPS',
    'فعال‌سازی HTTPS با Caddy (فقط دامنه)': 'Enable HTTPS with Caddy (domain only)',
    'راهنمای HTTPS با Caddy': 'HTTPS with Caddy guide',
    'در فرم روبه‌رو دامنه را وارد کنید، تیک «فعال‌سازی HTTPS» را بزنید و ذخیره کنید.': 'Enter the domain in the form, tick "Enable HTTPS" and save.',
    'برای فعال‌سازی SSL ابتدا دامنه را وارد کنید. برای IP گواهی صادر نمی‌شود.': 'To enable SSL, enter a domain first. Certificates are not issued for an IP.',
    'با فعال‌بودن HTTPS، ورود با IP غیرفعال است و ورود فقط از طریق دامنه انجام می‌شود.': 'With HTTPS enabled, IP sign-in is disabled and you can only sign in through the domain.',
    'HTTPS غیرفعال است؛ بررسی DNS لازم نیست.': 'HTTPS is disabled; DNS check not needed.',
    'در حال غیرفعال‌سازی HTTPS و توقف Caddy…': 'Disabling HTTPS and stopping Caddy…',
    'HTTPS غیرفعال شد و سرویس Caddy متوقف گردید.': 'HTTPS is disabled and the Caddy service is stopped.',
    'HTTPS غیرفعال است؛ گواهی SSL بررسی نشد.': 'HTTPS is disabled; SSL certificate not checked.',
    'HTTPS غیرفعال است؛ دسترسی HTTPS بررسی نشد.': 'HTTPS is disabled; HTTPS access not checked.',
    'برای غیرفعال‌سازی HTTPS، ابتدا پورت پنل را در بخش تنظیمات به پورتی غیر از ۸۰ و ۴۴۳ تغییر دهید.': 'To disable HTTPS, first change the panel port in Settings to a port other than 80 or 443.',
    'ابزار SSL': 'SSL tool',
    'SSL': 'SSL',
  };
  for (const [fa, en] of Object.entries(expected)) {
    assert.equal(i18n.dictionary[fa], en, `dictionary translates ${JSON.stringify(fa)}`);
    assert.equal(i18n.translate(fa), en, `translator covers ${JSON.stringify(fa)}`);
  }
  // Placeholder pattern messages use the same cleaned wording.
  assert.equal(i18n.translate('در حال غیرفعال‌سازی HTTPS و توقف Caddy…'), 'Disabling HTTPS and stopping Caddy…');
  assert.equal(i18n.translate('HTTPS غیرفعال است؛ بررسی DNS لازم نیست.'), 'HTTPS is disabled; DNS check not needed.');

  // Installer prompts no longer say "automatic HTTPS".
  const install = read('scripts/install.sh');
  assert.ok(install.includes('دامنهٔ پنل برای HTTPS (مثلاً panel.example.com)'), 'installer domain prompt is cleaned');
  assert.ok(install.includes('دامنهٔ پنل برای HTTPS (Enter = حفظ «${DOMAIN}»):'), 'installer existing-domain prompt is cleaned');
  assert.ok(install.includes('1) دامنه با HTTPS (Let\'s Encrypt) — ورود فقط از طریق دامنه'), 'installer method prompt is cleaned');
  assert.ok(install.includes('printf \'  HTTPS:      %s\\n\' "$ssl_summary"'), 'installer summary label is cleaned');

  // CLI info and SSL helper messages are cleaned too.
  assert.ok(read('src/cli.js').includes('`SSL: ${state.settings.sslEnabled ? \'فعال\' : \'غیرفعال\'}`'), 'CLI info label is cleaned');
  assert.ok(read('bin/proxygate-ssl').includes('✅ HTTPS برای دامنهٔ ${domain} فعال شد.'), 'SSL helper success message is cleaned');
  assert.ok(read('src/ssl.js').includes("label: 'دامنه با HTTPS'"), 'login URL label is cleaned');
  assert.equal(read('package.json').includes('automatic HTTPS'), false, 'package description is cleaned');

  // Unrelated "automatic" wording (backups, rollback, generated credentials, auto-fill) is untouched.
  const appSource = read('src/static/app.js');
  const i18nSource = read('src/static/i18n.js');
  assert.ok(appSource.includes('بکاپ خودکار') && appSource.includes('خودکار تولید می‌شود') && appSource.includes('کپی خودکار ممکن نشد'), 'automatic backup/generation/copy wording stays in the UI');
  assert.ok(i18nSource.includes('"بکاپ خودکار": "Automatic backup"') && i18nSource.includes('"(automatic rollback also failed: {0})"'), 'backup and rollback wording stays translated');
  assert.ok(read('bin/proxygate').includes('به‌صورت خودکار برمی‌گردد'), 'wrapper rollback note stays');
  assert.ok(install.includes('تشخیص خودکار از اینترنت'), 'public IP auto-detection help stays');
});

test('batch 24 README: clickable contents shortcuts at the top match every section', () => {
  const readme = read('README.md');
  const lines = readme.split(/\r?\n/);

  // Headings and their GitHub slugs.
  const headings = [];
  lines.forEach((line) => {
    const m = /^(#{2,3})\s+(.+?)\s*$/.exec(line);
    if (m) headings.push({ level: m[1].length, text: m[2], slug: slugify(m[2]) });
  });
  const featuresIdx = headings.findIndex((h) => h.slug === 'features');
  const contentsIdx = lines.findIndex((line) => line.trim() === '## Contents');
  assert.ok(contentsIdx > 0, 'README has a Contents section');
  assert.ok(contentsIdx < lines.findIndex((line) => line.trim() === '## Features'), 'Contents appears near the top, before Features');
  assert.ok(featuresIdx > 0, 'Features heading exists');

  // Parse the Contents block (between "## Contents" and the next heading).
  const afterContents = lines.slice(contentsIdx + 1);
  const nextHeadingOffset = afterContents.findIndex((line) => /^##\s/.test(line));
  const tocLines = afterContents.slice(0, nextHeadingOffset === -1 ? afterContents.length : nextHeadingOffset);
  const links = tocLines
    .map((line) => /^\s*[-*]\s+\[([^\]]+)\]\(#([a-z0-9-]+)\)\s*$/.exec(line))
    .filter(Boolean)
    .map((m) => ({ label: m[1], anchor: m[2] }));
  assert.ok(links.length >= headings.length - 1, `Contents lists every section (${links.length} links, ${headings.length} headings)`);

  const anchors = new Set(links.map((l) => l.anchor));
  const slugs = new Set(headings.map((h) => h.slug));
  for (const heading of headings) {
    if (heading.slug === 'contents') continue;
    assert.ok(slugs.has(heading.slug), `heading slug ${heading.slug} is unique/valid`);
    assert.ok(anchors.has(heading.slug), `Contents links to "${heading.text}" (#${heading.slug})`);
  }
  for (const link of links) {
    assert.ok(slugs.has(link.anchor), `Contents anchor #${link.anchor} points to a real heading`);
  }
  // Every TOC target appears after the Contents block.
  const featuresLine = lines.findIndex((line) => line.trim() === '## Features');
  assert.ok(tocLines.join('\n').includes('[Features](#features)') && featuresLine > contentsIdx, 'Features shortcut works');

  // The README keeps its English, screenshot and license constraints from batch 23.
  assert.ok((readme.match(/[\u0600-\u06FF]/g) || []).length <= 5, 'README stays English');
  assert.ok(readme.includes('docs/screenshots/dashboard.png') && readme.includes('docs/screenshots/inbounds.png') && readme.includes('docs/screenshots/users.png'), 'README references the three screenshots');
  assert.ok(readme.includes('--version v1.1.4'), 'README update example uses the current version');
});

test('batch 24 version and asset cache-busts', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.version, '1.1.4');
  const indexHtml = read('src/static/index.html');
  assert.ok(indexHtml.includes('assets/styles.css?v=19'), 'styles cache-bust stays at v=19');
  assert.ok(indexHtml.includes('assets/i18n.js?v=23'), 'i18n cache-bust stays at v=23');
  assert.ok(indexHtml.includes('assets/app.js?v=25'), 'app cache-bust stays at v=25');
  assert.ok(exists('scripts/install.sh'), 'the single install.sh exists');
});
