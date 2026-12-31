'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { startTestApp, Client, loginClient } = require('./helpers');

const PASSWORD = 'TestPassword123!';
const DEFAULT_THEME = {
  accent: 'blue', snow: 'white', snowDensity: 'normal', background: 'midnight', radius: 'rounded', density: 'comfortable',
};

function maxAgeOf(res) {
  const line = res.setCookies.find((item) => item.startsWith('pg_session='));
  assert.ok(line, 'session cookie is set');
  const m = /Max-Age=(\d+)/i.exec(line);
  assert.ok(m, 'session cookie has Max-Age');
  return Number(m[1]);
}

test('settings: panel settings API — defaults, validation, limiter sync and audit', async (t) => {
  const env = await startTestApp();
  t.after(() => env.close());
  const client = new Client(env.baseUrl, env.basePath);

  // Login responses carry the session view; the default TTL is 168 hours.
  const login = await client.login(PASSWORD);
  assert.equal(login.status, 200);
  assert.equal(maxAgeOf(login), 168 * 3600);
  assert.equal('idleMinutes' in login.data.session, false, 'idle auto-logout is no longer part of the session view');
  assert.equal(login.data.session.ttlHours, 168);
  assert.equal(typeof login.data.session.id, 'string');
  assert.equal(typeof login.data.session.lastSeenAt, 'string');
  assert.ok(Date.parse(login.data.session.expiresAt) - Date.parse(login.data.session.createdAt) === 168 * 3600 * 1000);

  // Owner reads the panel settings with the default owner card and own sessions.
  const initial = await client.api('GET', '/api/settings/panel');
  assert.equal(initial.status, 200);
  assert.deepEqual(initial.data.settings, {
    sessionTtlHours: 168,
    loginMaxFailures: 8,
    loginBlockMinutes: 10,
    theme: DEFAULT_THEME,
  });
  assert.equal(initial.data.canManageOwner, true);
  assert.equal(initial.data.owner.username, 'admin');
  assert.equal('idleMinutes' in initial.data.session, false);
  assert.equal(initial.data.sessions.length, 1);
  assert.equal(initial.data.sessions[0].current, true);
  assert.equal(JSON.stringify(initial.data).includes('passwordHash'), false, 'no password hash is exposed');

  // Invalid values are rejected with a precise error and change nothing.
  const invalidCases = [
    [{ sessionTtlHours: 0 }, 'مدت اعتبار نشست'],
    [{ sessionTtlHours: 721 }, 'مدت اعتبار نشست'],
    [{ sessionTtlHours: 2.5 }, 'مدت اعتبار نشست'],
    [{ loginMaxFailures: 2 }, 'حداکثر تلاش'],
    [{ loginMaxFailures: 21 }, 'حداکثر تلاش'],
    [{ loginBlockMinutes: 0 }, 'مدت قفل‌شدن'],
    [{ loginBlockMinutes: 121 }, 'مدت قفل‌شدن'],
  ];
  for (const [body, messagePart] of invalidCases) {
    const res = await client.api('PUT', '/api/settings/panel', { body });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.data.code, 'invalid_settings', JSON.stringify(body));
    assert.ok(res.data.error.includes(messagePart), `${JSON.stringify(body)} -> ${res.data.error}`);
  }
  // A single invalid field rejects the whole request (no partial updates).
  const partialInvalid = await client.api('PUT', '/api/settings/panel', {
    body: { sessionTtlHours: 0, loginMaxFailures: 4 },
  });
  assert.equal(partialInvalid.status, 400);
  assert.equal(env.app.state.settings.sessionTtlHours, 168, 'nothing was saved');
  assert.equal(env.app.state.settings.loginMaxFailures, 8, 'nothing was saved');
  // The removed idle field is ignored (an old client cannot bring it back).
  const legacyIdle = await client.api('PUT', '/api/settings/panel', { body: { sessionIdleMinutes: 5 } });
  assert.equal(legacyIdle.status, 200);
  assert.equal('sessionIdleMinutes' in legacyIdle.data.settings, false);
  assert.equal('sessionIdleMinutes' in env.app.state.settings, false, 'idle setting is not stored');

  // Valid update: persisted, reflected in the session view and in the login limiter.
  const updated = await client.api('PUT', '/api/settings/panel', {
    body: { sessionTtlHours: 24, loginMaxFailures: 3, loginBlockMinutes: 1 },
  });
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.data.settings, {
    sessionTtlHours: 24, loginMaxFailures: 3, loginBlockMinutes: 1, theme: DEFAULT_THEME,
  });
  assert.equal(updated.data.session.ttlHours, 24);
  assert.deepEqual(
    [env.app.state.settings.sessionTtlHours, env.app.state.settings.loginMaxFailures, env.app.state.settings.loginBlockMinutes],
    [24, 3, 1],
  );
  assert.equal(env.app.limiter.maxFailures, 3);
  assert.equal(env.app.limiter.blockMs, 60000);
  const audit = env.app.state.audit.filter((a) => a.action === 'settings.updated').pop();
  assert.ok(audit, 'settings update is audited');
  assert.equal(audit.actor, 'admin');
  assert.match(audit.details, /^ttl=24h maxFailures=3 lock=1m theme=blue\/white\/normal\/midnight\/rounded\/comfortable$/);
  assert.equal(audit.details.includes('idle'), false, 'audit details no longer mention idle logout');
  // Saved to disk.
  const saved = JSON.parse(fs.readFileSync(path.join(env.dataDir, 'state.json'), 'utf8'));
  assert.equal(saved.settings.sessionTtlHours, 24);
  assert.equal('sessionIdleMinutes' in saved.settings, false);

  // The new lockout settings are enforced: 3 failures from one IP block even the right password.
  const attacker = new Client(env.baseUrl, env.basePath);
  const headers = { 'X-Forwarded-For': '198.51.100.77' };
  for (let i = 0; i < 3; i += 1) {
    const fail = await attacker.api('POST', '/api/auth/login', { body: { username: 'admin', password: `wrong-${i}` }, headers });
    assert.equal(fail.status, 401, `failure ${i + 1}`);
  }
  const blocked = await attacker.api('POST', '/api/auth/login', { body: { username: 'admin', password: PASSWORD }, headers });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.data.code, 'rate_limited');
  assert.ok(blocked.data.details.retryAfterSec > 0 && blocked.data.details.retryAfterSec <= 60);

  // Partial updates keep the other values.
  const partial = await client.api('PUT', '/api/settings/panel', { body: { sessionTtlHours: 48 } });
  assert.equal(partial.status, 200);
  assert.deepEqual(partial.data.settings, {
    sessionTtlHours: 48, loginMaxFailures: 3, loginBlockMinutes: 1, theme: DEFAULT_THEME,
  });

  // Unauthenticated callers never reach the settings API.
  const anon = new Client(env.baseUrl, env.basePath);
  assert.equal((await anon.api('GET', '/api/settings/panel')).status, 401);
  assert.equal((await anon.api('PUT', '/api/settings/panel', { body: { sessionTtlHours: 12 } })).status, 401);
});

test('settings: idle auto-logout is gone — old activity still authenticates, lastSeenAt touch and session TTL', async (t) => {
  const env = await startTestApp();
  t.after(() => env.close());
  const owner = await loginClient(env, PASSWORD);

  // Idle auto-logout was removed: an old lastSeenAt must never sign the user out,
  // even if a stale idle value is still lying around in an old state object.
  const session = env.app.state.sessions.find((item) => item.userId === 'owner');
  assert.ok(session, 'owner session exists');
  env.app.state.settings.sessionIdleMinutes = 1;
  session.lastSeenAt = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const me = await owner.api('GET', '/api/auth/me');
  assert.equal(me.status, 200, 'stale activity does not expire the session');
  assert.equal('idleMinutes' in me.data.session, false);
  assert.equal((await owner.api('GET', '/api/dashboard')).status, 200);
  assert.equal(env.app.state.sessions.some((item) => item.id === session.id), true, 'the session is kept');
  assert.equal(env.app.state.sessions.some((item) => item.id === session.id && item.lastSeenAt), true);
  // The request above persisted the refreshed lastSeenAt, but never re-created the idle setting.
  delete env.app.state.settings.sessionIdleMinutes;

  // Activity touch: a request updates lastSeenAt and persists it (at most every 20s).
  const current = env.app.state.sessions.find((item) => item.userId === 'owner');
  current.lastSeenAt = new Date(Date.now() - 30 * 1000).toISOString();
  const touched = await owner.api('GET', '/api/auth/me');
  assert.equal(touched.status, 200);
  assert.ok(Date.now() - Date.parse(current.lastSeenAt) < 5000, 'lastSeenAt was refreshed by the request');
  const disk2 = JSON.parse(fs.readFileSync(path.join(env.dataDir, 'state.json'), 'utf8'));
  const savedSession = disk2.sessions.find((item) => item.id === current.id);
  assert.ok(Date.now() - Date.parse(savedSession.lastSeenAt) < 5000, 'refreshed lastSeenAt is saved to disk');
  assert.equal('sessionIdleMinutes' in disk2.settings, false);
  // A quick follow-up request still refreshes the in-memory stamp even inside the 20s save window.
  const firstStamp = current.lastSeenAt;
  await new Promise((resolve) => setTimeout(resolve, 15));
  await owner.api('GET', '/api/auth/me');
  assert.notEqual(current.lastSeenAt, firstStamp);

  // Session TTL setting applies to new logins (cookie Max-Age + expiresAt) and the response view.
  const setTtl = await owner.api('PUT', '/api/settings/panel', { body: { sessionTtlHours: 2 } });
  assert.equal(setTtl.status, 200);
  const fresh = new Client(env.baseUrl, env.basePath);
  const login = await fresh.login(PASSWORD);
  assert.equal(login.status, 200);
  assert.equal(maxAgeOf(login), 2 * 3600);
  assert.equal(login.data.session.ttlHours, 2);
  assert.equal(Date.parse(login.data.session.expiresAt) - Date.parse(login.data.session.createdAt), 2 * 3600 * 1000);
  // Older sessions keep their original expiry; the policy is not rewritten retroactively.
  const oldSession = env.app.state.sessions.find((item) => item.id === current.id);
  assert.equal(Date.parse(oldSession.expiresAt) - Date.parse(oldSession.createdAt), 168 * 3600 * 1000);

  // An expired-by-TTL session is rejected as unauthenticated.
  const freshSession = env.app.state.sessions.find(
    (item) => Date.parse(item.expiresAt) - Date.parse(item.createdAt) === 2 * 3600 * 1000,
  );
  assert.ok(freshSession, 'the 2-hour session exists');
  freshSession.expiresAt = new Date(Date.now() - 1000).toISOString();
  const ttlExpired = await fresh.api('GET', '/api/auth/me');
  assert.equal(ttlExpired.status, 401);
  assert.equal(ttlExpired.data.code, 'unauthenticated');
  assert.notEqual(ttlExpired.data.code, 'idle_timeout');
});

test('settings: owner username/password changes, login matching, revocation and RBAC', async (t) => {
  const env = await startTestApp();
  t.after(() => env.close());
  const owner = await loginClient(env, PASSWORD);
  const ownerOther = await loginClient(env, PASSWORD);

  // A sub-admin named alice is used for the collision check (and for RBAC below).
  const created = await owner.api('POST', '/api/users', {
    body: { username: 'alice', password: 'alice-Pass123', role: 'admin' },
  });
  assert.equal(created.status, 201);

  // --- Owner credentials endpoint is owner-only.
  const admin = await loginClient(env, 'alice-Pass123', 'alice');
  const adminPanel = await admin.api('GET', '/api/settings/panel');
  assert.equal(adminPanel.status, 200);
  assert.equal(adminPanel.data.canManageOwner, false);
  assert.equal(adminPanel.data.owner, null);
  assert.equal(JSON.stringify(adminPanel.data).includes('passwordHash'), false);
  const adminOwnerTry = await admin.api('PUT', '/api/settings/owner', {
    body: { currentPassword: 'alice-Pass123', username: 'hacked' },
  });
  assert.equal(adminOwnerTry.status, 403);
  assert.equal(adminOwnerTry.data.code, 'forbidden');
  assert.equal(env.app.state.owner.username, 'admin');

  // --- Validation errors on the owner endpoint.
  const putOwner = (body, client = owner) => client.api('PUT', '/api/settings/owner', { body });
  const wrongCurrent = await putOwner({ currentPassword: 'not-the-password', username: 'panelboss' });
  assert.equal(wrongCurrent.status, 400);
  assert.equal(wrongCurrent.data.code, 'invalid_current_password');
  const missingCurrent = await putOwner({ username: 'panelboss' });
  assert.equal(missingCurrent.status, 400);
  assert.equal(missingCurrent.data.code, 'invalid_current_password');
  const collides = await putOwner({ currentPassword: PASSWORD, username: 'alice' });
  assert.equal(collides.status, 400);
  assert.equal(collides.data.code, 'invalid_owner_username');
  const reservedOwner = await putOwner({ currentPassword: PASSWORD, username: 'owner' });
  assert.equal(reservedOwner.status, 400);
  assert.equal(reservedOwner.data.code, 'invalid_owner_username');
  const badFormat = await putOwner({ currentPassword: PASSWORD, username: 'Bad Name' });
  assert.equal(badFormat.status, 400);
  assert.equal(badFormat.data.code, 'invalid_owner_username');
  const nonString = await putOwner({ currentPassword: PASSWORD, username: 12345 });
  assert.equal(nonString.status, 400);
  assert.equal(nonString.data.code, 'invalid_owner_username');
  const noChanges = await putOwner({ currentPassword: PASSWORD, username: 'admin' });
  assert.equal(noChanges.status, 400);
  assert.equal(noChanges.data.code, 'no_changes');
  const weak = await putOwner({ currentPassword: PASSWORD, username: 'admin', newPassword: 'short' });
  assert.equal(weak.status, 400);
  assert.equal(weak.data.code, 'weak_password');
  assert.equal(env.app.state.owner.username, 'admin');
  assert.equal(env.app.state.sessions.filter((s) => s.userId === 'owner').length, 2, 'failures never revoke sessions');

  // --- Rename the owner: normalized, other owner sessions revoked, current one kept.
  const renamed = await putOwner({ currentPassword: PASSWORD, username: '  PanelBoss ' });
  assert.equal(renamed.status, 200, JSON.stringify(renamed.data));
  assert.deepEqual(renamed.data.changed, { username: true, password: false });
  assert.equal(renamed.data.user.username, 'panelboss');
  assert.equal(renamed.data.user.isOwner, true);
  assert.equal(renamed.data.panel.owner.username, 'panelboss');
  assert.equal(renamed.data.panel.canManageOwner, true);
  assert.equal(env.app.state.owner.username, 'panelboss');
  assert.equal((await ownerOther.api('GET', '/api/auth/me')).status, 401, 'other owner session is revoked');
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200, 'current owner session survives');
  const renameAudit = env.app.state.audit.find((a) => a.action === 'auth.username_changed');
  assert.ok(renameAudit, 'username change is audited');
  assert.equal(renameAudit.actor, 'admin', 'audit records the actor name captured at request start');
  assert.match(renameAudit.details, /admin → panelboss/);
  assert.equal((await admin.api('GET', '/api/auth/me')).status, 200, 'sub-admin sessions are untouched');

  // /api/users lists the new owner username; the old default no longer logs in.
  const list = await owner.api('GET', '/api/users');
  assert.equal(list.data.users[0].isOwner, true);
  assert.equal(list.data.users[0].username, 'panelboss');
  const adminWithOldName = new Client(env.baseUrl, env.basePath);
  const oldName = await adminWithOldName.login(PASSWORD, 'admin');
  assert.equal(oldName.status, 401);
  assert.equal(oldName.data.code, 'invalid_credentials');
  const withNewName = new Client(env.baseUrl, env.basePath);
  assert.equal((await withNewName.login(PASSWORD, 'panelboss')).status, 200);
  // The owner must enter a username too; an empty username never signs in.
  const withBlank = new Client(env.baseUrl, env.basePath);
  const blank = await withBlank.login(PASSWORD, '');
  assert.equal(blank.status, 401);
  assert.equal(blank.data.code, 'invalid_credentials');
  const missingName = await withBlank.api('POST', '/api/auth/login', { body: { password: PASSWORD } });
  assert.equal(missingName.status, 401);
  assert.equal(missingName.data.code, 'invalid_credentials');
  assert.equal((await withBlank.api('GET', '/api/auth/me')).status, 401);

  // The configured owner username is reserved for sub-admins (both admin/owner and the custom name).
  for (const username of ['admin', 'owner', 'panelboss']) {
    const res = await owner.api('POST', '/api/users', { body: { username, password: 'password-123', role: 'admin' } });
    assert.equal(res.status, 400, username);
    assert.equal(res.data.code, 'invalid_user');
  }
  // Renaming back to the default "admin" is allowed.
  const back = await putOwner({ currentPassword: PASSWORD, username: 'Admin' });
  assert.equal(back.status, 200);
  assert.equal(back.data.user.username, 'admin');
  assert.equal((await withNewName.api('GET', '/api/auth/me')).status, 401, 'rename revokes other sessions again');
  assert.equal((await withBlank.api('GET', '/api/auth/me')).status, 401);
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200);
  const renameAgain = await putOwner({ currentPassword: PASSWORD, username: 'panelboss' });
  assert.equal(renameAgain.status, 200);

  // --- Password change (with and without username) via the same owner endpoint.
  const opener = new Client(env.baseUrl, env.basePath);
  assert.equal((await opener.login(PASSWORD, 'panelboss')).status, 200);
  const newPassword = 'NewOwnerPass456!';
  const pwChanged = await putOwner({ currentPassword: PASSWORD, newPassword });
  assert.equal(pwChanged.status, 200, JSON.stringify(pwChanged.data));
  assert.deepEqual(pwChanged.data.changed, { username: false, password: true });
  assert.equal(pwChanged.data.user.username, 'panelboss');
  assert.equal((await opener.api('GET', '/api/auth/me')).status, 401, 'password change revokes other owner sessions');
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200, 'current owner session survives');
  const oldPw = new Client(env.baseUrl, env.basePath);
  assert.equal((await oldPw.login(PASSWORD, 'panelboss')).status, 401);
  const newPw = new Client(env.baseUrl, env.basePath);
  assert.equal((await newPw.login(newPassword, 'panelboss')).status, 200);
  assert.equal((await newPw.login(newPassword, '')).status, 401, 'empty username is rejected for the owner');
  const pwAudit = env.app.state.audit.find((a) => a.action === 'auth.password_changed');
  assert.ok(pwAudit, 'password change is audited');
  assert.equal(pwAudit.actor, 'panelboss');
  // Changing the password again with the current one (new) works; wrong current is refused.
  const wrongAgain = await putOwner({ currentPassword: PASSWORD, newPassword: 'AnotherPass789!' });
  assert.equal(wrongAgain.status, 400);
  assert.equal(wrongAgain.data.code, 'invalid_current_password');
  const finalChange = await putOwner({ currentPassword: newPassword, username: 'panelboss', newPassword: 'FinalOwnerPass789!' });
  assert.equal(finalChange.status, 200);
  assert.deepEqual(finalChange.data.changed, { username: false, password: true });
  assert.equal((await newPw.api('GET', '/api/auth/me')).status, 401);
  // Sub-admin password is unchanged and still works.
  assert.equal((await new Client(env.baseUrl, env.basePath).login('alice-Pass123', 'alice')).status, 200);

  // --- RBAC matrix for the settings endpoints.
  const owner2 = await loginClient(env, 'FinalOwnerPass789!', 'panelboss');
  const admin2 = await loginClient(env, 'alice-Pass123', 'alice');
  const adminWrite = await admin2.api('PUT', '/api/settings/panel', { body: { sessionTtlHours: 36 } });
  assert.equal(adminWrite.status, 200);
  assert.equal(env.app.state.settings.sessionTtlHours, 36);
  assert.equal((await admin2.api('GET', '/api/settings/panel')).data.canManageOwner, false);
  assert.equal((await admin2.api('PUT', '/api/settings/owner', { body: { currentPassword: 'alice-Pass123', username: 'x-alice' } })).status, 403);
  assert.equal((await admin2.api('POST', '/api/settings/sessions/revoke-others', { body: {} })).status, 200);

  // Removed roles: creating operator/viewer accounts is rejected; only «admin» exists.
  for (const role of ['operator', 'viewer']) {
    const res = await owner2.api('POST', '/api/users', { body: { username: `${role}1`, password: 'role1-Pass123', role } });
    assert.equal(res.status, 400, role);
    assert.equal(res.data.code, 'invalid_role');
  }

  // A second admin gets the same access as the first one, still without owner-only powers.
  {
    const second = await owner2.api('POST', '/api/users', { body: { username: 'adm2', password: 'adm2-Pass123', role: 'admin' } });
    assert.equal(second.status, 201);
    const admin3 = await loginClient(env, 'adm2-Pass123', 'adm2');
    const read = await admin3.api('GET', '/api/settings/panel');
    assert.equal(read.status, 200);
    assert.equal(read.data.canManageOwner, false);
    assert.equal(read.data.owner, null);
    assert.ok(read.data.sessions.some((s) => s.current));
    assert.equal((await admin3.api('PUT', '/api/settings/owner', { body: { currentPassword: 'adm2-Pass123', username: 'x-adm' } })).status, 403);
    const revoke = await admin3.api('POST', '/api/settings/sessions/revoke-others', { body: {} });
    assert.equal(revoke.status, 200);
  }
});

test('settings: revoke-others signs out every other session of the account only', async (t) => {
  const env = await startTestApp();
  t.after(() => env.close());
  const owner = await loginClient(env, PASSWORD);
  const ownerSecond = await loginClient(env, PASSWORD);
  const ownerThird = await loginClient(env, PASSWORD);

  const panel = await owner.api('GET', '/api/settings/panel');
  assert.equal(panel.data.sessions.length, 3);
  assert.equal(panel.data.sessions.filter((s) => s.current).length, 1);
  assert.equal(panel.data.sessions[0].current, true, 'the current session is listed first');

  // Create two sub-admin accounts and give one of them an extra session.
  assert.equal((await owner.api('POST', '/api/users', { body: { username: 'ops', password: 'ops-Pass123', role: 'admin' } })).status, 201);
  const ops1 = await loginClient(env, 'ops-Pass123', 'ops');
  const ops2 = await loginClient(env, 'ops-Pass123', 'ops');
  const opsPanel = await ops1.api('GET', '/api/settings/panel');
  assert.equal(opsPanel.data.sessions.length, 2);
  assert.equal(opsPanel.data.sessions.every((s) => s.userAgent !== undefined), true);

  const revoked = await owner.api('POST', '/api/settings/sessions/revoke-others', { body: {} });
  assert.equal(revoked.status, 200);
  assert.equal(revoked.data.revoked, 2);
  assert.equal(revoked.data.panel.sessions.length, 1);
  assert.equal(revoked.data.panel.sessions[0].current, true);
  assert.equal((await ownerSecond.api('GET', '/api/auth/me')).status, 401);
  assert.equal((await ownerThird.api('GET', '/api/auth/me')).status, 401);
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200);
  const audit = env.app.state.audit.find((a) => a.action === 'auth.sessions_revoked');
  assert.ok(audit, 'revocation is audited');
  assert.equal(audit.actor, 'admin');
  assert.match(audit.details, /revoked=2/);
  // Other accounts are unaffected.
  assert.equal((await ops1.api('GET', '/api/auth/me')).status, 200);
  assert.equal((await ops2.api('GET', '/api/auth/me')).status, 200);

  // Nothing left to revoke: no extra audit entry, revoked = 0.
  const before = env.app.state.audit.filter((a) => a.action === 'auth.sessions_revoked').length;
  const again = await owner.api('POST', '/api/settings/sessions/revoke-others', { body: {} });
  assert.equal(again.status, 200);
  assert.equal(again.data.revoked, 0);
  assert.equal(env.app.state.audit.filter((a) => a.action === 'auth.sessions_revoked').length, before);

  // A sub-admin revoking others only closes their own other sessions.
  const opsRevoke = await ops1.api('POST', '/api/settings/sessions/revoke-others', { body: {} });
  assert.equal(opsRevoke.status, 200);
  assert.equal(opsRevoke.data.revoked, 1);
  assert.equal((await ops2.api('GET', '/api/auth/me')).status, 401);
  assert.equal((await ops1.api('GET', '/api/auth/me')).status, 200);
  assert.equal((await owner.api('GET', '/api/auth/me')).status, 200);
  const opsAudit = env.app.state.audit.filter((a) => a.action === 'auth.sessions_revoked').pop();
  assert.equal(opsAudit.actor, 'ops');
});

test('settings: panel theme — public meta, login, validation, partial updates and persistence', async (t) => {
  const env = await startTestApp();
  t.after(() => env.close());
  const client = new Client(env.baseUrl, env.basePath);

  // The login screen is themed before sign-in: /api/meta exposes the saved theme.
  const meta0 = await client.api('GET', '/api/meta');
  assert.equal(meta0.status, 200);
  assert.deepEqual(meta0.data.theme, DEFAULT_THEME);
  assert.equal(JSON.stringify(meta0.data).includes('theme'), true);

  const login = await client.login(PASSWORD);
  assert.equal(login.status, 200);
  assert.deepEqual(login.data.theme, DEFAULT_THEME);

  // Full theme update: saved, returned with the unchanged panel settings, audited.
  const chosen = {
    accent: 'violet', snow: 'gold', snowDensity: 'heavy', background: 'ocean', radius: 'square', density: 'compact',
  };
  const updated = await client.api('PUT', '/api/settings/panel', { body: { theme: chosen } });
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.data.settings, {
    sessionTtlHours: 168, loginMaxFailures: 8, loginBlockMinutes: 10, theme: chosen,
  });
  const audit = env.app.state.audit.filter((a) => a.action === 'settings.updated').pop();
  assert.ok(audit, 'theme update is audited');
  assert.match(audit.details, /ttl=168h maxFailures=8 lock=10m theme=violet\/gold\/heavy\/ocean\/square\/compact$/);
  const saved = JSON.parse(fs.readFileSync(path.join(env.dataDir, 'state.json'), 'utf8'));
  assert.deepEqual(saved.settings.theme, chosen);

  // /api/meta and fresh logins immediately expose the saved theme.
  assert.deepEqual((await client.api('GET', '/api/meta')).data.theme, chosen);
  const relogin = await new Client(env.baseUrl, env.basePath).login(PASSWORD);
  assert.equal(relogin.status, 200);
  assert.deepEqual(relogin.data.theme, chosen);

  // Invalid theme inputs are rejected precisely and never partially saved.
  const invalidThemes = [
    ['dark', 'ساختار تنظیمات تم معتبر نیست.'],
    [null, 'ساختار تنظیمات تم معتبر نیست.'],
    [[], 'ساختار تنظیمات تم معتبر نیست.'],
    [{ accent: 'neon' }, 'مقدار انتخاب‌شده برای «accent» در تنظیمات تم معتبر نیست.'],
    [{ accent: 3 }, 'مقدار انتخاب‌شده برای «accent» در تنظیمات تم معتبر نیست.'],
    [{ snow: 'rainbow' }, 'مقدار انتخاب‌شده برای «snow» در تنظیمات تم معتبر نیست.'],
    [{ snowDensity: 'extreme' }, 'مقدار انتخاب‌شده برای «snowDensity» در تنظیمات تم معتبر نیست.'],
    [{ background: 'day' }, 'مقدار انتخاب‌شده برای «background» در تنظیمات تم معتبر نیست.'],
    [{ radius: 'huge' }, 'مقدار انتخاب‌شده برای «radius» در تنظیمات تم معتبر نیست.'],
    [{ density: 'spacious' }, 'مقدار انتخاب‌شده برای «density» در تنظیمات تم معتبر نیست.'],
    [{ accent: '', snow: 'off' }, 'مقدار انتخاب‌شده برای «accent» در تنظیمات تم معتبر نیست.'],
  ];
  for (const [theme, message] of invalidThemes) {
    const res = await client.api('PUT', '/api/settings/panel', { body: { theme } });
    assert.equal(res.status, 400, JSON.stringify(theme));
    assert.equal(res.data.code, 'invalid_theme', JSON.stringify(theme));
    assert.ok(res.data.error.includes(message), `${JSON.stringify(theme)} -> ${res.data.error}`);
  }
  // A mixed request with one bad theme field is rejected as a whole.
  const mixed = await client.api('PUT', '/api/settings/panel', {
    body: { sessionTtlHours: 12, theme: { accent: 'emerald', snow: 'rainbow' } },
  });
  assert.equal(mixed.status, 400);
  assert.equal(mixed.data.code, 'invalid_theme');
  assert.equal(env.app.state.settings.sessionTtlHours, 168, 'panel settings were not changed');
  assert.deepEqual(env.app.state.settings.theme, chosen, 'theme was not changed');

  // Partial theme updates keep every other theme field; unknown keys are ignored.
  const partial = await client.api('PUT', '/api/settings/panel', { body: { theme: { accent: 'emerald' } } });
  assert.equal(partial.status, 200);
  assert.deepEqual(partial.data.settings.theme, { ...chosen, accent: 'emerald' });
  assert.equal(partial.data.settings.sessionTtlHours, 168);
  const extra = await client.api('PUT', '/api/settings/panel', {
    body: { theme: { snow: 'off', unknownKey: 'x' } },
  });
  assert.equal(extra.status, 200);
  assert.deepEqual(extra.data.settings.theme, { ...chosen, accent: 'emerald', snow: 'off' });
  assert.deepEqual(Object.keys(extra.data.settings.theme).sort(),
    ['accent', 'background', 'density', 'radius', 'snow', 'snowDensity']);

  // A subsequent settings-only update leaves the theme untouched.
  const ttlOnly = await client.api('PUT', '/api/settings/panel', { body: { sessionTtlHours: 72 } });
  assert.equal(ttlOnly.status, 200);
  assert.deepEqual(ttlOnly.data.settings.theme, { ...chosen, accent: 'emerald', snow: 'off' });

  // Persisted on disk with the latest theme.
  const disk = JSON.parse(fs.readFileSync(path.join(env.dataDir, 'state.json'), 'utf8'));
  assert.deepEqual(disk.settings.theme, { ...chosen, accent: 'emerald', snow: 'off' });

  // Theme changes are behind normal authentication and CSRF checks.
  const anon = new Client(env.baseUrl, env.basePath);
  assert.equal((await anon.api('PUT', '/api/settings/panel', { body: { theme: chosen } })).status, 401);
  const noCsrf = await client.api('PUT', '/api/settings/panel', { body: { theme: chosen }, csrf: false });
  assert.equal(noCsrf.status, 403);
  assert.equal(noCsrf.data.code, 'csrf_missing');
});
