// -----------------------------------------------------------------------------
// The HTTP client against the fake Manager: the session of the Manager flex
// (login, cookie, expiry, refused password and its back-off, HTTPS redirect),
// the errors, and the password never written anywhere.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTH_RETRY_MS,
  PATHS,
  SESSION_TTL_MS,
  SolarwattError,
  createClient,
  looksLikeLoginPage,
} from '../src/solarwatt/client.js';
import { FLEX_PASSWORD, createFakeManager, fixture } from './helpers/fakeManager.js';

function setup(system, { password = FLEX_PASSWORD } = {}) {
  const manager = createFakeManager(system);
  const clock = { time: 0 };
  const client = createClient({
    baseUrl: 'http://192.0.2.10',
    password,
    request: manager.request,
    now: () => clock.time,
  });
  return { manager, client, clock };
}

test('EnergyManager pro: the device list, without any login', async () => {
  const { manager, client } = setup('pro_varta', { password: '' });
  const body = await client.readWizard();
  assert.ok(Array.isArray(body.result.items));
  assert.deepEqual(
    manager.requests.map((request) => `${request.method} ${request.path}`),
    [`GET ${PATHS.wizard}`],
  );
});

test('Manager flex: one login, then the session cookie on every reading', async () => {
  const { manager, client, clock } = setup('flex_battery');
  await assert.rejects(client.readWizard(), { kind: 'http', status: 404 });
  const first = await client.readOverview();
  assert.equal(first.batterySoc, 54.444444);
  clock.time += 15000;
  await client.readOverview();
  assert.equal(manager.count(PATHS.login), 1);
  const login = manager.requests.find((request) => request.path === PATHS.login);
  assert.equal(login.method, 'POST');
  assert.equal(new URLSearchParams(login.body).get('username'), 'installer');
  const readings = manager.requests.filter((request) => request.path === PATHS.overview);
  assert.ok(readings.every((request) => /JSESSIONID=session-1/.test(request.headers.cookie)));
});

test('Manager flex: an expired session logs in again, once', async () => {
  const { manager, client, clock } = setup('flex_pv');
  await client.readOverview();
  manager.expireSessions();
  clock.time += 15000;
  assert.equal((await client.readOverview()).production, 730);
  assert.equal(manager.count(PATHS.login), 2);
  // And the session is renewed before it gets old.
  clock.time += SESSION_TTL_MS;
  await client.readOverview();
  assert.equal(manager.count(PATHS.login), 3);
});

test('Manager flex: a wrong password is refused, then not tried again for 5 minutes', async () => {
  const { manager, client, clock } = setup('flex_pv', { password: 'wrong' });
  await assert.rejects(client.readOverview(), { kind: 'auth' });
  clock.time += 60000;
  await assert.rejects(client.readOverview(), { kind: 'auth' });
  assert.equal(manager.count(PATHS.login), 1, 'no second attempt within 5 minutes');
  clock.time += AUTH_RETRY_MS;
  await assert.rejects(client.readOverview(), { kind: 'auth' });
  assert.equal(manager.count(PATHS.login), 2);
});

test('Manager flex: no password configured is said as such', async () => {
  const { client } = setup('flex_pv', { password: '' });
  await assert.rejects(client.readOverview(), { kind: 'password_required' });
});

test('Manager flex: a login form moved to HTTPS is posted there', async () => {
  const manager = createFakeManager('flex_pv');
  const request = async (url, options) => {
    if (url.startsWith('http://')) {
      manager.requests.push({ method: options.method, url, path: new URL(url).pathname });
      return {
        status: 301,
        headers: { location: url.replace('http://', 'https://') },
        body: '',
      };
    }
    return manager.request(url, options);
  };
  const client = createClient({ baseUrl: 'http://192.0.2.10', password: FLEX_PASSWORD, request });
  assert.equal((await client.readOverview()).production, 730);
  assert.equal(client.origin, 'https://192.0.2.10');
});

test('network failures and timeouts are "unreachable", with the system code', async () => {
  const { manager, client } = setup('pro_varta');
  manager.goDown('ECONNREFUSED');
  const err = await client.readWizard().catch((error) => error);
  assert.ok(err instanceof SolarwattError);
  assert.equal(err.unreachable, true);
  assert.equal(err.message, 'ECONNREFUSED');
});

test('an answer that is not JSON is a format error', async () => {
  const client = createClient({
    baseUrl: 'http://192.0.2.10',
    request: async () => ({ status: 200, headers: {}, body: '<html>router</html>' }),
  });
  await assert.rejects(client.readWizard(), { kind: 'format' });
});

test('the password never appears in an error message', async () => {
  const secret = 'S3cr3t-P4ss';
  const { client, clock } = setup('flex_pv', { password: secret });
  const errors = [];
  for (let i = 0; i < 2; i += 1) {
    errors.push(await client.readOverview().catch((err) => err));
    clock.time += AUTH_RETRY_MS;
  }
  assert.ok(errors.every((err) => err instanceof SolarwattError));
  assert.ok(!JSON.stringify(errors.map((err) => [err.message, err.kind])).includes(secret));
});

test('the login page of the Manager flex is recognized', () => {
  assert.ok(looksLikeLoginPage(fixture('flex_login_page.html')));
  assert.ok(!looksLikeLoginPage('{"production":0}'));
});

test('Manager flex: no data right after an accepted login is not a wrong password', async () => {
  const manager = createFakeManager('flex_pv');
  const request = async (url, options) =>
    url.endsWith('/energy-overview')
      ? { status: 200, headers: { 'content-type': 'text/html' }, body: '<html>maintenance</html>' }
      : manager.request(url, options);
  const client = createClient({ baseUrl: 'http://192.0.2.10', password: FLEX_PASSWORD, request });
  const err = await client.readOverview().catch((error) => error);
  assert.equal(err.kind, 'http');
});

test('EnergyManager pro path answering 500: an error, not "a Manager flex"', async () => {
  const client = createClient({
    baseUrl: 'http://192.0.2.10',
    request: async () => ({ status: 500, headers: {}, body: '' }),
  });
  const err = await client.readWizard().catch((error) => error);
  assert.equal(err.notPro, false);
  const notFound = createClient({
    baseUrl: 'http://192.0.2.10',
    request: async () => ({ status: 404, headers: {}, body: '' }),
  });
  assert.equal((await notFound.readWizard().catch((error) => error)).notPro, true);
});

test('Manager flex: logins that never give data end as a refused password', async () => {
  const manager = createFakeManager('flex_pv');
  const request = async (url, options) =>
    url.endsWith('/energy-overview')
      ? { status: 200, headers: { 'content-type': 'text/html' }, body: '<html>login</html>' }
      : manager.request(url, options);
  const client = createClient({ baseUrl: 'http://192.0.2.10', password: FLEX_PASSWORD, request });
  const kinds = [];
  for (let i = 0; i < 4; i += 1) {
    kinds.push((await client.readOverview().catch((error) => error)).kind);
  }
  assert.deepEqual(kinds, ['http', 'http', 'auth', 'auth']);
  assert.equal(manager.count(PATHS.login), 6, 'no login during the back-off');
});

test('Manager flex: a gateway info behind a login wall is "none", a 503 an error', async () => {
  const answer =
    (status, body = '') =>
    async () => ({
      status,
      headers: { 'content-type': 'text/html' },
      body,
    });
  const read = (request) =>
    createClient({ baseUrl: 'http://192.0.2.10', request }).readGatewayInfo();
  assert.equal(await read(answer(401)), null);
  assert.equal(await read(answer(200, '<html>login</html>')), null);
  await assert.rejects(read(answer(503)), { kind: 'http' });
});
