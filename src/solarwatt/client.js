// -----------------------------------------------------------------------------
// HTTP client of the Solarwatt Manager, local network only.
//
// Two generations, two APIs (see CLAUDE.md, "Solarwatt"):
//
// - EnergyManager pro (and the first "Manager" on its firmware):
//   GET /rest/kiwigrid/wizard/devices, without any authentication, answers
//   every Kiwigrid device with its `tagValues` (200 to 400 KB of JSON).
// - Manager flex / rail (kiwiOS edge): the old path is gone. The values come
//   from GET /rest/hems-configurator/energy-overview, behind the password of
//   the local web interface: POST /auth/login (form, user "installer") sets a
//   session cookie. The serial number is public:
//   GET /rest/hems-configurator/public/gateway/info.
//
// - One request at a time: the Manager is a small box.
// - Redirects are followed (3 at most); a Manager flex may redirect to HTTPS
//   with a self-signed certificate, which cannot be checked (no CA, no stable
//   name): HTTPS skips the check, the target being the address the user typed.
// - The password is never part of an error message nor of a log line.
// -----------------------------------------------------------------------------

import http from 'node:http';
import https from 'node:https';

export const PATHS = {
  wizard: '/rest/kiwigrid/wizard/devices',
  login: '/auth/login',
  overview: '/rest/hems-configurator/energy-overview',
  gatewayInfo: '/rest/hems-configurator/public/gateway/info',
};

// The local user of the Manager flex: the web interface only asks for the
// password, the form sends this name (Home Assistant integration, thokaro).
export const FLEX_USER = 'installer';
// A session lasts longer, but logging in again every 15 minutes avoids an
// expiry in the middle of a cycle (the same choice as Home Assistant).
export const SESSION_TTL_MS = 15 * 60 * 1000;
// After a refused password, wait before trying again: a wrong password tried
// every 15 seconds would fill the Manager's logs, or lock the account.
export const AUTH_RETRY_MS = 5 * 60 * 1000;

const MAX_REDIRECTS = 3;
const MAX_BODY_BYTES = 4 * 1024 * 1024;

export class SolarwattError extends Error {
  /**
   * @param {string} message never with the password
   * @param {{ kind: 'network'|'timeout'|'http'|'format'|'auth'|'password_required', status?: number }} details
   */
  constructor(message, { kind, status, notPro = false }) {
    super(message);
    this.name = 'SolarwattError';
    this.kind = kind;
    this.status = status;
    // The EnergyManager pro path is absent here (404, login page...): a
    // Manager flex, or another device.
    this.notPro = notPro;
  }

  /** The Manager did not answer at all (off, wrong address). */
  get unreachable() {
    return this.kind === 'network' || this.kind === 'timeout';
  }
}

/**
 * One HTTP request with node:http(s): `{ status, headers, body }`, headers in
 * lower case (`set-cookie` an array). Injected in the tests (the fake Manager
 * answers without any socket).
 * @param {string} url
 * @param {{ method?: string, headers?: object, body?: string, timeoutMs: number }} options
 */
export function httpRequest(url, { method = 'GET', headers = {}, body, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const lib = target.protocol === 'https:' ? https : http;
    const request = lib.request(
      target,
      {
        method,
        timeout: timeoutMs,
        headers: {
          ...headers,
          ...(body !== undefined ? { 'content-length': Buffer.byteLength(body) } : {}),
        },
        // Self-signed certificate of the Manager flex (see the header).
        ...(target.protocol === 'https:' ? { rejectUnauthorized: false } : {}),
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            request.destroy(new SolarwattError('response too large', { kind: 'format' }));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () =>
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
        response.on('error', reject);
      },
    );
    const timeout = () =>
      request.destroy(new SolarwattError(`no answer within ${timeoutMs} ms`, { kind: 'timeout' }));
    // Idle timeout, and an overall deadline: a Manager that drips its answer
    // must not hold the queue.
    request.on('timeout', timeout);
    const deadline = setTimeout(timeout, timeoutMs * 2);
    request.on('close', () => clearTimeout(deadline));
    request.on('error', reject);
    if (body !== undefined) {
      request.write(body);
    }
    request.end();
  });
}

/** The login page of a Manager flex (what it serves instead of data without a session). */
export function looksLikeLoginPage(body) {
  const lower = String(body ?? '').toLowerCase();
  return (
    lower.includes('action="/auth/login"') ||
    lower.includes('please enter the gateway password') ||
    lower.includes('kiwios-app-frame')
  );
}

function isHtml(response) {
  const type = String(response.headers?.['content-type'] ?? '').toLowerCase();
  return type.includes('text/html') || /^\s*</.test(response.body ?? '');
}

function parseJson(response, what) {
  try {
    return JSON.parse(response.body);
  } catch {
    throw new SolarwattError(`the answer of ${what} is not JSON: is this a Solarwatt Manager?`, {
      kind: 'format',
    });
  }
}

/**
 * @param {object} options
 * @param {string} options.baseUrl e.g. http://192.0.2.10 (no trailing slash)
 * @param {string} [options.password] of the Manager flex web interface
 * @param {typeof httpRequest} [options.request] the transport
 * @param {() => number} [options.now]
 * @param {number} [options.timeoutMs]
 */
export function createClient({
  baseUrl,
  password = '',
  request = httpRequest,
  now = () => Date.now(),
  timeoutMs = 15000,
}) {
  // The origin actually answering: a redirect to HTTPS is remembered.
  let origin = baseUrl;
  const cookies = new Map();
  let loggedInAt = null;
  let authFailure = null; // { at, error }
  // Logins "accepted" that still give no data, in a row: a firmware that sets
  // a cookie even on a refused password must not be retried at every cycle.
  let emptyLogins = 0;
  let queue = Promise.resolve();

  function cookieHeader() {
    return [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  function keepCookies(response) {
    let found = false;
    const raw = response.headers?.['set-cookie'] ?? [];
    for (const line of Array.isArray(raw) ? raw : [raw]) {
      const match = /^\s*([^=;\s]+)=([^;]*)/.exec(line);
      if (match && match[2] !== '') {
        cookies.set(match[1], match[2]);
        found = true;
      }
    }
    return found;
  }

  async function send(url, options) {
    try {
      return await request(url, { timeoutMs, ...options });
    } catch (err) {
      if (err instanceof SolarwattError) {
        throw err;
      }
      throw new SolarwattError(err.code ? `${err.code}` : err.message, { kind: 'network' });
    }
  }

  /** GET a path, following redirects; the session cookie goes along. */
  async function get(path) {
    let url = `${origin}${path}`;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const headers = { accept: 'application/json' };
      if (cookies.size > 0) {
        headers.cookie = cookieHeader();
      }
      const response = await send(url, { method: 'GET', headers });
      keepCookies(response);
      if (response.status >= 300 && response.status < 400 && response.headers?.location) {
        const next = new URL(response.headers.location, url);
        // Same path on another origin (http → https): remember it.
        if (next.pathname === new URL(url).pathname) {
          origin = next.origin;
        }
        url = next.toString();
        continue;
      }
      return response;
    }
    throw new SolarwattError('too many redirects', { kind: 'http' });
  }

  async function login() {
    if (!password) {
      throw new SolarwattError('the Manager flex needs the password of its web interface', {
        kind: 'password_required',
      });
    }
    if (authFailure && now() - authFailure.at < AUTH_RETRY_MS) {
      throw authFailure.error;
    }
    const form = new URLSearchParams({
      username: FLEX_USER,
      password,
      url: '/',
      submit: 'Login',
    }).toString();
    let url = `${origin}${PATHS.login}`;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = await send(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form,
      });
      const gotCookie = keepCookies(response);
      const location = response.headers?.location;
      if (response.status >= 300 && response.status < 400 && location && !gotCookie) {
        const next = new URL(location, url);
        if (next.pathname === PATHS.login && next.origin !== new URL(url).origin) {
          // The login form itself moved to HTTPS: post it there.
          origin = next.origin;
          url = next.toString();
          continue;
        }
      }
      if (response.status === 401 || response.status === 403) {
        return refuse();
      }
      if (response.status === 404) {
        throw new SolarwattError('no login page (HTTP 404): is this a Manager flex?', {
          kind: 'http',
          status: 404,
        });
      }
      if (response.status >= 400) {
        throw new SolarwattError(`login failed (HTTP ${response.status})`, {
          kind: 'http',
          status: response.status,
        });
      }
      // A refused password sends the form back (or a redirect to it), without
      // a session cookie.
      const backToLogin =
        looksLikeLoginPage(response.body) || Boolean(location && /login|error/i.test(location));
      if (!gotCookie && backToLogin) {
        return refuse();
      }
      loggedInAt = now();
      authFailure = null;
      return undefined;
    }
    throw new SolarwattError('too many redirects', { kind: 'http' });
  }

  function refuse() {
    const error = new SolarwattError('the Manager refused the password', { kind: 'auth' });
    authFailure = { at: now(), error };
    loggedInAt = null;
    cookies.clear();
    throw error;
  }

  /** A JSON path behind the session: login when needed, once more on expiry. */
  async function getWithSession(path) {
    if (loggedInAt === null || now() - loggedInAt >= SESSION_TTL_MS) {
      await login();
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await get(path);
      const expired =
        response.status === 401 ||
        response.status === 403 ||
        (response.status === 200 && isHtml(response));
      if (expired && attempt === 0) {
        loggedInAt = null;
        cookies.clear();
        await login();
        continue;
      }
      if (expired) {
        // The login was just accepted: not a password problem (a Manager
        // rebooting, a maintenance page). The next cycle tries again; the
        // third time in a row, it is the password after all.
        loggedInAt = null;
        emptyLogins += 1;
        if (emptyLogins >= 3) {
          emptyLogins = 0;
          return refuse();
        }
        throw new SolarwattError(`no data on ${path} right after a login`, {
          kind: 'http',
          status: response.status,
        });
      }
      if (response.status !== 200) {
        throw new SolarwattError(`HTTP ${response.status} on ${path}`, {
          kind: 'http',
          status: response.status,
        });
      }
      emptyLogins = 0;
      return parseJson(response, path);
    }
    throw new SolarwattError('session lost', { kind: 'auth' });
  }

  function enqueue(job) {
    const run = queue.then(job);
    queue = run.catch(() => {});
    return run;
  }

  return {
    baseUrl,
    get origin() {
      return origin;
    },

    /**
     * The device list of an EnergyManager pro.
     * @returns {Promise<object>} the JSON body
     * @throws SolarwattError (`http` 404/401 or `format` on a Manager flex)
     */
    readWizard() {
      return enqueue(async () => {
        const response = await get(PATHS.wizard);
        if (response.status !== 200) {
          throw new SolarwattError(`HTTP ${response.status} on ${PATHS.wizard}`, {
            kind: 'http',
            status: response.status,
            notPro: [401, 403, 404].includes(response.status),
          });
        }
        if (isHtml(response)) {
          throw new SolarwattError(`a web page on ${PATHS.wizard}, not a device list`, {
            kind: 'format',
            notPro: true,
          });
        }
        return parseJson(response, PATHS.wizard);
      });
    },

    /** The live values of a Manager flex (session handled here). */
    readOverview() {
      return enqueue(() => getWithSession(PATHS.overview));
    },

    /**
     * The public description of a Manager flex (serial number, versions);
     * null when this firmware has none (404, login wall). Any other failure is thrown: the
     * serial number becomes the identity, a glitch must not replace it.
     */
    readGatewayInfo() {
      return enqueue(async () => {
        const response = await get(PATHS.gatewayInfo);
        // No public info on this firmware: 404, or a login wall (401/403, or
        // a login page served with 200). A 5xx page stays an error.
        if (
          [401, 403, 404].includes(response.status) ||
          (response.status === 200 && isHtml(response))
        ) {
          return null;
        }
        if (response.status !== 200) {
          throw new SolarwattError(`HTTP ${response.status} on ${PATHS.gatewayInfo}`, {
            kind: 'http',
            status: response.status,
          });
        }
        return parseJson(response, PATHS.gatewayInfo);
      });
    },

    /** Forget a refused password: the user saved the configuration again. */
    resetAuth() {
      authFailure = null;
    },
  };
}
