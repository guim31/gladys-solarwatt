// -----------------------------------------------------------------------------
// A fake Solarwatt Manager: the transport of the client, answering like a real
// one from the recorded answers of test/fixtures/solarwatt/ (no socket).
//
// - an EnergyManager pro (`pro_*` fixtures) serves its device list without
//   authentication, and 404 on the Manager flex paths;
// - a Manager flex (`flex_*`) answers 404 on the pro path, serves its public
//   gateway info, and its energy overview only with the session cookie set by
//   POST /auth/login (the login page otherwise, as the real one does).
//
// A test edits `manager.wizard` / `manager.overview`, or makes it go down.
// -----------------------------------------------------------------------------

import { readFileSync, readdirSync } from 'node:fs';

const FIXTURES = new URL('../fixtures/solarwatt/', import.meta.url);

export const PRO_SYSTEMS = readdirSync(FIXTURES)
  .filter((name) => /^pro_.*\.json$/.test(name))
  .map((name) => name.replace(/\.json$/, ''))
  .sort();

export const FLEX_PASSWORD = 'flex-test-password';

/** One recorded answer (a JSON file parsed, any other file as text). */
export function fixture(name) {
  const text = readFileSync(new URL(name, FIXTURES), 'utf8');
  return name.endsWith('.json') ? JSON.parse(text) : text;
}

const json = (body) => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const html = (body, status = 200) => ({
  status,
  headers: { 'content-type': 'text/html;charset=utf-8' },
  body,
});
const notFound = () => ({ status: 404, headers: { 'content-type': 'text/html' }, body: '' });

/**
 * @param {string} system `pro_<name>`, `flex_battery` or `flex_pv`
 * @param {{ password?: string }} [options] the password of the Manager flex
 */
export function createFakeManager(system, { password = FLEX_PASSWORD } = {}) {
  const flex = system.startsWith('flex_');
  const sessions = new Set();
  let sessionCount = 0;
  const manager = {
    flex,
    wizard: flex ? null : fixture(`${system}.json`),
    overview: flex ? fixture(`${system}_overview.json`) : null,
    gatewayInfo: flex ? fixture('flex_gateway_info.json') : null,
    password,
    /** Every request, in order: `{ method, url, path, headers, body }`. */
    requests: [],
    down: null,
    count(path) {
      return manager.requests.filter((request) => request.path === path).length;
    },
    goDown(code = 'EHOSTUNREACH') {
      manager.down = code;
    },
    comeBack() {
      manager.down = null;
    },
    /** The Manager forgets every session (reboot, expiry). */
    expireSessions() {
      sessions.clear();
    },

    /** The transport given to createApp / createClient. */
    async request(url, { method = 'GET', headers = {}, body } = {}) {
      const { pathname } = new URL(url);
      manager.requests.push({ method, url, path: pathname, headers, body });
      if (manager.down) {
        const err = new Error(`connect ${manager.down}`);
        err.code = manager.down;
        throw err;
      }
      if (pathname === '/rest/kiwigrid/wizard/devices' && method === 'GET') {
        return manager.wizard ? json(manager.wizard) : notFound();
      }
      if (!flex) {
        return notFound();
      }
      if (pathname === '/auth/login' && method === 'POST') {
        const form = new URLSearchParams(body);
        if (form.get('password') !== manager.password || form.get('username') !== 'installer') {
          return html(fixture('flex_login_page.html'));
        }
        sessionCount += 1;
        const id = `session-${sessionCount}`;
        sessions.add(id);
        return {
          status: 302,
          headers: { location: '/', 'set-cookie': [`JSESSIONID=${id}; Path=/; HttpOnly`] },
          body: '',
        };
      }
      if (pathname === '/rest/hems-configurator/public/gateway/info') {
        return manager.gatewayInfo ? json(manager.gatewayInfo) : notFound();
      }
      if (pathname === '/rest/hems-configurator/energy-overview') {
        const cookie = /JSESSIONID=([^;\s]+)/.exec(headers.cookie ?? '')?.[1];
        if (!cookie || !sessions.has(cookie)) {
          return html(fixture('flex_login_page.html'));
        }
        return json(manager.overview);
      }
      return notFound();
    },
  };
  return manager;
}
