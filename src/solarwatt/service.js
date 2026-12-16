// -----------------------------------------------------------------------------
// What the integration knows about the Solarwatt installation: its inventory
// (which devices exist) and its latest reading (the snapshot).
//
// Generation. The first discovery asks the EnergyManager pro path; a Manager
// flex answers it with a 404 (or its login page), and is then read through
// its session, with the password. The generation found is kept.
//
// Identity, the root of every external id (never changes):
// - EnergyManager pro: the GUID of the Kiwigrid Location (the site);
//   batteries: their Kiwigrid GUID.
// - Manager flex: its serial number (public gateway info); its battery has no
//   id of its own in the energy overview: `<serial>-battery`. A firmware
//   without gateway info falls back on the address, once: the identity of
//   an installation already known at this address is kept.
//
// Inventory. Every reading is merged into it: what was seen once stays known
// (a battery that missed one answer must not disappear from the Discovery
// tab), what appears is added. It is kept in /data, so the devices are
// published again after a restart even if the Manager is down.
// -----------------------------------------------------------------------------

import { SolarwattError } from './client.js';
import { parseGatewayInfo, parseOverview, parseWizard } from './parse.js';

const STORE_KEY = 'inventory';

/** A platform id usable inside an external id (no colon, no space). */
export function sanitizeId(value) {
  return String(value)
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * @param {object} options
 * @param {ReturnType<import('./client.js').createClient>} options.client
 * @param {{ read: Function, write: Function }} options.store
 * @param {boolean} options.hasPassword a password is configured
 * @param {() => number} [options.now]
 */
export function createSolarwattService({ client, store, hasPassword, now = () => Date.now() }) {
  let inventory = null;
  let snapshot = null;

  /** Which generation answers at this address. */
  async function detect() {
    try {
      return { kind: 'pro', body: await client.readWizard() };
    } catch (err) {
      if (!(err instanceof SolarwattError) || !err.notPro) {
        throw err;
      }
      if (!hasPassword) {
        throw new SolarwattError(
          `no EnergyManager pro at this address (${err.message}); a Manager flex needs its password`,
          { kind: 'password_required' },
        );
      }
      return { kind: 'flex', body: null };
    }
  }

  async function flexIdentity() {
    if (inventory?.kind === 'flex') {
      return inventory.system;
    }
    const info = parseGatewayInfo(await client.readGatewayInfo());
    const fallback = `host-${sanitizeId(new URL(client.baseUrl).host)}`;
    return {
      id: info.serial ? sanitizeId(info.serial) : fallback,
      model: 'Manager flex',
      firmware: info.firmware,
      name: null,
    };
  }

  /** One reading, in the common shape, with the platform ids. */
  async function read(kind, body) {
    if (kind === 'pro') {
      const parsed = parseWizard(body ?? (await client.readWizard()));
      return {
        identity: {
          id: sanitizeId(parsed.siteGuid),
          model: parsed.manager?.model ?? null,
          firmware: parsed.manager?.firmware ?? null,
          name: parsed.siteName,
        },
        site: parsed.site,
        batteries: parsed.batteries.map((battery) => ({
          ...battery,
          platformId: sanitizeId(battery.guid),
        })),
      };
    }
    const identity = await flexIdentity();
    const parsed = parseOverview(await client.readOverview());
    return {
      identity,
      site: parsed.site,
      batteries: parsed.battery
        ? [{ ...parsed.battery, platformId: `${identity.id}-battery`, name: null }]
        : [],
    };
  }

  /** Merge a reading into the inventory, keep the snapshot. */
  async function absorb(kind, reading) {
    const { identity, site } = reading;
    const found = {
      host: client.baseUrl,
      kind,
      system: {
        id: identity.id,
        model: identity.model,
        firmware: identity.firmware,
        name: identity.name,
        hasGrid: site.gridImport !== null || site.gridExport !== null,
        hasLoad: site.house !== null,
        hasCounters: site.productionTotal !== null,
      },
      batteries: reading.batteries.map((battery) => ({
        platformId: battery.platformId,
        name: battery.name,
        hasTemperature: battery.temperature !== null,
      })),
    };
    const merged = mergeInventory(
      inventory?.system.id === identity.id && inventory.kind === kind ? inventory : null,
      found,
    );
    const changed = JSON.stringify(merged) !== JSON.stringify(inventory);
    inventory = merged;
    if (changed) {
      await store.write(STORE_KEY, inventory).catch(() => {});
    }
    snapshot = {
      fetchedAt: now(),
      site,
      batteries: Object.fromEntries(
        reading.batteries.map((battery) => [battery.platformId, battery]),
      ),
    };
    return { inventory, snapshot, changed };
  }

  return {
    get inventory() {
      return inventory;
    },
    get snapshot() {
      return snapshot;
    },

    /** Try a refused password again at the next reading. */
    resetAuth() {
      client.resetAuth();
    },

    /** The inventory kept in /data, when it was read from the same address. */
    async load() {
      const saved = await store.read(STORE_KEY);
      if (saved?.host === client.baseUrl && saved.system?.id && saved.kind) {
        inventory = saved;
      }
      return inventory;
    },

    /**
     * Read the installation (detecting its generation the first time) and
     * merge what it has into the inventory.
     * @returns {Promise<{ inventory: object, snapshot: object, changed: boolean }>}
     * @throws SolarwattError when the Manager does not answer or refuses
     */
    async refresh() {
      if (inventory) {
        return absorb(inventory.kind, await read(inventory.kind));
      }
      const { kind, body } = await detect();
      return absorb(kind, await read(kind, body));
    },
  };
}

/** Union of what was known and what was just found: nothing is ever lost. */
export function mergeInventory(known, found) {
  if (!known) {
    return found;
  }
  const batteries = known.batteries.map((battery) => ({ ...battery }));
  for (const battery of found.batteries) {
    const existing = batteries.find((entry) => entry.platformId === battery.platformId);
    if (existing) {
      existing.name = battery.name ?? existing.name;
      existing.hasTemperature = existing.hasTemperature || battery.hasTemperature;
    } else {
      batteries.push(battery);
    }
  }
  return {
    host: found.host,
    kind: found.kind,
    system: {
      ...found.system,
      model: found.system.model ?? known.system.model,
      firmware: found.system.firmware ?? known.system.firmware,
      name: found.system.name ?? known.system.name,
      hasGrid: known.system.hasGrid || found.system.hasGrid,
      hasLoad: known.system.hasLoad || found.system.hasLoad,
      hasCounters: known.system.hasCounters || found.system.hasCounters,
    },
    batteries,
  };
}
