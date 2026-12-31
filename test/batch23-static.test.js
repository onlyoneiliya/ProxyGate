'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('batch 23 UI: activation form, login refactor and removed inbounds description', () => {
  const appSource = read('src/static/app.js');
  const indexHtml = read('src/static/index.html');
  const i18n = require('../src/static/i18n.js');

  const loginStart = appSource.indexOf('function renderLogin()');
  const loginEnd = appSource.indexOf('function onSessionExpired()', loginStart);
  assert.ok(loginStart > 0 && loginEnd > loginStart, 'renderLogin found');
  const loginSource = appSource.slice(loginStart, loginEnd);
  for (const id of ['activate-form', 'activate-code', 'activate-username', 'activate-password', 'activate-password2', 'activate-submit']) {
    assert.ok(loginSource.includes(`id="${id}"`), `activation field ${id} exists`);
  }
  assert.ok(loginSource.includes('id="activate-form" data-form="activate-owner"'), 'activation form is wired to the submit handler');
  assert.ok(loginSource.includes('activationRequired ? activationForm : loginForm'), 'activation form replaces login only while activation is required');
  assert.ok(loginSource.includes('id="login-form" data-form="login"'), 'normal login form is kept for activated owners');
  assert.ok(loginSource.includes("api('POST', '/api/auth/activate'") === false, 'api call happens in submit handler, not in the render function');
  assert.ok(appSource.includes('function enterPanelAfterAuth(res)'), 'shared post-auth flow exists');
  assert.ok(appSource.includes('async function submitLogin(form)') && appSource.includes('await enterPanelAfterAuth(res);'), 'password login uses the shared post-auth flow');
  assert.ok(appSource.includes('async function submitActivateOwner(form)') && appSource.includes("api('POST', '/api/auth/activate'"), 'activation submit posts code + username + password');
  assert.ok(appSource.includes("body: { code, username, password }"), 'activation request sends exactly code, username and password');
  assert.ok(appSource.includes("case 'activate-owner': await submitActivateOwner(form); break;"), 'form dispatcher handles activation');
  assert.ok(appSource.includes('function activationErrorMessage(err)'), 'activation errors are mapped to friendly messages');
  for (const code of ['invalid_activation_code', 'activation_expired', 'activation_unavailable', 'owner_already_activated', 'invalid_owner_username', 'weak_password', 'rate_limited', 'login_host_not_allowed']) {
    assert.ok(appSource.includes(`'${code}'`), `client handles ${code}`);
  }
  assert.ok(appSource.includes("'auth.owner_activated'") && appSource.includes("'auth.owner_activation_failed'"), 'activation audit labels exist');

  // Inbounds page description stays removed; the modal note stays.
  assert.equal(appSource.includes('هر اینباند فقط برای پورت، پروتکل و تانل است'), false);
  assert.equal(appSource.includes('Inbounds are only for ports, protocols and tunnels'), false);
  assert.ok(appSource.includes('این اینباند فقط نقش کانتینر و تانل را دارد'), 'inbound modal note is kept');

  assert.ok(indexHtml.includes('assets/styles.css?v=19') && indexHtml.includes('assets/i18n.js?v=23') && indexHtml.includes('assets/app.js?v=25'), 'batch 25 cache-busts are in place');

  // The bilingual dictionary covers the temp-code/login strings.
  for (const [fa, en] of [
    ['فعال‌سازی مدیر اصلی', 'Activate owner account'],
    ['کد موقت', 'Temp code'],
    ['نام کاربری مدیر اصلی', 'Owner username'],
    ['تکرار رمز عبور', 'Repeat password'],
    ['فعال‌سازی و ورود', 'Activate & sign in'],
    ['کد موقت نادرست است.', 'The temp code is incorrect.'],
    ['کد موقت را وارد کنید.', 'Enter the temp code.'],
    ['رمز عبور و تکرار آن یکسان نیستند.', 'Passwords do not match.'],
    ['این اولین ورود شماست. کد موقت را که پس از نصب دریافت کردید وارد کنید و نام کاربری و رمز عبور دلخواه خود را برای مدیر اصلی انتخاب کنید.', 'This is your first sign-in. Enter the temp code you received after installation and choose the owner username and password.'],
  ]) {
    assert.equal(i18n.dictionary[fa], en, `English translation exists for ${fa}`);
    assert.equal(i18n.translate(fa), en, `translator covers ${fa}`);
  }
  assert.equal(i18n.translate('کد موقت نادرست است.') === 'کد موقت نادرست است.', false, 'temp-code error text translates to English');
  assert.equal(/activation code|کد فعال‌سازی/i.test(appSource + read('src/static/i18n.js')), false, 'user-facing UI and dictionary no longer say activation code');
});

test('batch 23 manager CLI and installer: activation-first flow, wrapper and self-update hooks', () => {
  const install = read('scripts/install.sh');
  const wrapper = read('bin/proxygate');
  const sslHelper = read('bin/proxygate-ssl');

  // Wrapper: root re-exec, service-user state commands, update + temp-code + service commands.
  assert.ok(wrapper.startsWith('#!/usr/bin/env bash'), 'wrapper is a bash script');
  assert.ok(wrapper.includes('exec sudo -- "$SELF" "${ORIG_ARGS[@]}"'), 'wrapper re-execs itself through sudo when not root');
  assert.ok(wrapper.includes('runuser -u "$APP_USER" -- env'), 'state commands run as the proxygate service user');
  assert.ok(wrapper.includes('CLI="${APP_DIR}/src/cli.js"') && wrapper.includes('APP_DIR="${PROXYGATE_APP_DIR:-/opt/proxygate}"'), 'wrapper defaults to /opt/proxygate');
  for (const command of ['update)', 'temp-code|activation-code)', 'info)', 'validate)', 'restart)', 'status)', 'version|--version|-v)']) {
    assert.ok(wrapper.includes(command), `wrapper handles ${command}`);
  }
  assert.ok(wrapper.includes('exec "$NODE_BIN" "$CLI" update "$@"'), 'update runs the root CLI updater');
  assert.ok(wrapper.includes('systemctl stop "$SERVICE_NAME"') && wrapper.includes('systemctl start "$SERVICE_NAME"'), 'temp-code briefly stops and restarts the service so the new hash is loaded');
  assert.equal(wrapper.includes('activation-code  ساخت'), false, 'wrapper help only advertises temp-code');
  assert.ok(wrapper.includes('systemctl restart "$SERVICE_NAME"'), 'restart command restarts the service');
  assert.ok(wrapper.includes("\"$NODE_BIN\" -e 'const pkg = require(process.argv[1]); process.stdout.write(String(pkg.version || \"unknown\") + \"\\n\");'") && !wrapper.includes("\"$NODE_BIN\" -p 'const pkg"), 'version prints only the version number (-p would also echo true)');

  // Installer: prompt order is login method -> port -> domain -> public IP -> base path.
  const accessPrompt = install.indexOf('روش ورود به پنل را انتخاب کنید:');
  const portPrompt = install.indexOf('پورت پنل (برای ورود به پنل وب)');
  const domainPrompt = install.indexOf('دامنهٔ پنل برای HTTPS (مثلاً panel.example.com)');
  const ipPrompt = install.indexOf('آی‌پی عمومی سرور (برای لینک ورود و اینباندها): ');
  const basePrompt = install.indexOf('مسیر مخفی پنل (خالی = تولید تصادفی مثل');
  assert.ok(accessPrompt > 0 && portPrompt > accessPrompt, 'login method (HTTPS vs IP) is asked before the panel port');
  assert.ok(domainPrompt > portPrompt, 'domain is asked after the panel port');
  assert.ok(ipPrompt > portPrompt, 'public IP is asked after the port');
  assert.ok(basePrompt > ipPrompt, 'secret base path is asked last');
  // Domain prompt must appear inside the interactive block before the non-interactive fallback section.
  assert.ok(domainPrompt < install.indexOf('non-interactive fallbacks'), 'domain prompt is part of the interactive wizard');

  // Activation is the default fresh-install mode; explicit password keeps classic mode.
  assert.ok(install.includes('USE_ACTIVATION="yes"') && install.includes('USE_ACTIVATION="no"'), 'installer selects activation vs password mode');
  assert.equal(install.includes('read -r -s -p "رمز عبور مدیر اصلی'), false, 'interactive install no longer asks for an owner password');
  assert.ok(install.includes('args+=(--activation)'), 'init runs in activation mode');
  assert.ok(install.includes('--login-mode "$LOGIN_MODE"'), 'init receives the selected login mode');
  assert.ok(install.includes('sed -n \'s/^کد موقت: //p\''), 'installer captures the temp code');
  assert.ok(install.includes('printf \'  کد موقت: %s\\n\' "$ACTIVATION_CODE"'), 'installer summary prints the temp code');
  assert.ok(install.includes('sudo proxygate temp-code'), 'installer tells the owner how to regenerate the temp code');
  assert.equal(/activation code|activation-code|کد فعال‌سازی/i.test(install), false, 'installer no longer says activation code');
  assert.ok(install.includes('sudo proxygate update --check') && install.includes('به‌روزرسانی: sudo proxygate update'), 'installer summary mentions the update command');
  assert.ok(install.includes('CLI_PATH="/usr/local/bin/proxygate"') && install.includes('install -o root -g root -m 0755 "${SRC_DIR}/bin/proxygate" "$CLI_PATH"'), 'installer installs the proxygate wrapper globally');
  assert.ok(install.includes('--login-mode) need_value "$@"; LOGIN_MODE="$2"; FLAG_LOGIN_MODE="yes"; shift 2 ;;'), 'installer accepts --login-mode');
  assert.ok(install.includes('--login-mode <mode>') && install.includes('--activation'), 'installer help documents login-mode and activation');
  assert.ok(install.includes('if [[ "$SSL_ENABLED" == "yes" ]]; then LOGIN_MODE="domain"; fi'), 'HTTPS forces domain-only login in the installer');

  // Existing SSL helper and installer service integration stay intact.
  assert.ok(sslHelper.includes('"$HELPER_PATH" apply "$actual_domain" "$actual_internal_port" "$PANEL_PORT"') === false, 'helper does not hardcode installer paths');
  assert.ok(install.includes('"$HELPER_PATH" apply "$actual_domain" "$actual_internal_port" "$PANEL_PORT"'), 'installer still applies HTTPS through the helper with the unified public port');
  assert.ok(install.includes('migrate_state()') && install.includes('mark_ssl_applied()'), 'state migration and SSL marking are preserved');
  assert.ok(install.includes('cp -a "${SRC_DIR}/bin" "${APP_DIR}/bin"') && install.includes('chmod 0755 "${APP_DIR}/bin/proxygate-ssl" "${APP_DIR}/bin/proxygate"'), 'both bin files are deployed');
});

test('batch 23 docs: English README with install script, update command and at most three screenshots', () => {
  const readme = read('README.md');
  const persian = (readme.match(/[\u0600-\u06FF]/g) || []).length;
  assert.ok(persian <= 5, `README is English (found ${persian} Persian characters)`);
  assert.ok(readme.includes('# ProxyGate'), 'README has the project title');
  assert.ok(readme.includes('git clone https://github.com/onlyoneiliya/ProxyGate.git'), 'README shows how to fetch the repo');
  assert.ok(readme.includes('sudo bash scripts/install.sh'), 'README includes the single install script command');
  assert.ok(readme.includes('sudo proxygate update'), 'README documents the self-update command');
  assert.ok(readme.includes('sudo proxygate temp-code'), 'README documents temp code regeneration');
  assert.ok(readme.includes('temp code'), 'README explains the install temp code flow');
  assert.equal(/activation code|activation-code|کد فعال‌سازی/i.test(readme), false, 'README no longer says activation code');
  assert.ok(readme.includes('HTTPS') && readme.includes('IP'), 'README explains the HTTPS vs IP login choice');
  assert.ok(readme.includes('MIT') && fs.existsSync(path.join(ROOT, 'LICENSE')), 'README and LICENSE agree on MIT');

  const shotsDir = path.join(ROOT, 'docs', 'screenshots');
  const shots = fs.existsSync(shotsDir) ? fs.readdirSync(shotsDir).filter((name) => /\.(png|jpe?g|webp)$/i.test(name)).sort() : [];
  assert.ok(shots.length >= 1 && shots.length <= 3, `README uses between 1 and 3 screenshots (found ${shots.length})`);
  for (const name of shots) {
    const size = fs.statSync(path.join(shotsDir, name)).size;
    assert.ok(size > 10000, `${name} is a real screenshot (${size} bytes)`);
    assert.ok(readme.includes(`docs/screenshots/${name}`), `README references docs/screenshots/${name}`);
  }
  const referenced = [...readme.matchAll(/docs\/screenshots\/([^)\s]+)/g)].map((m) => m[1]);
  assert.equal(new Set(referenced).size, referenced.length, 'no duplicate screenshot references');
  assert.ok(referenced.length <= 3, 'README references at most three screenshots');
  assert.deepEqual([...new Set(referenced)].sort(), shots, 'every screenshot in docs/screenshots is shown in the README');
});
