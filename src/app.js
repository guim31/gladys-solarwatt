// -----------------------------------------------------------------------------
// The integration, wired to a Gladys client (the SDK's GladysIntegration, or
// its fake Gladys in the tests).
//
// Life of the integration:
// 1. On connection and on every configuration change: the devices kept in
//    /data are published at once, then the Manager is read (discovery) and
//    its devices published again.
// 2. Every refresh interval (10 to 60 s), the container's own timer runs a
//    cycle: one reading of the Manager, then the states that changed, the
//    scene events, the widget nudge. Gladys's onPoll is only a fallback,
//    skipped when the timer just ran (GladysAssistant/Gladys#3198: a device
//    created without should_poll is never polled by Gladys 5.2).
// 3. Only the devices the user added are refreshed: without any, nothing is
//    read (except for the widget, at most once per interval).
//
// Logs: info for the life cycle only (start, installation found, lost and
// back, one line per user action); a normal cycle writes debug lines only.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { DEFAULT_CONFIG, isConfigured, normalizeConfig } from './config.js';
import { createClient, httpRequest } from './solarwatt/client.js';
import { createSolarwattService } from './solarwatt/service.js';
import { buildDevices, buildStates, deviceIds } from './devices/index.js';
import { createDayEnergyTracker } from './dayEnergy.js';
import { createTriggerWatcher } from './triggers.js';
import { createIssueLog } from './issues.js';
import { MESSAGES } from './i18n.js';
import {
  WIDGET_KEY,
  blocksFrom,
  buildFlowContent,
  noDataContent,
  notConfiguredContent,
} from './widgets.js';

export const ACTIONS = { testConnection: 'test_connection' };
export const WIDGETS = [WIDGET_KEY];

// A value that does not change is published again after this delay, so
// Gladys never shows "no recent value" (it does past 48 hours).
export const HEARTBEAT_MS = 6 * 60 * 60 * 1000;
// The widget content follows the states: one nudge a minute at most.
const WIDGET_NUDGE_MS = 60 * 1000;

/**
 * An action that failed: Gladys shows the message of a thrown error in red,
 * and a returned one in green.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

/** The message shown for a reading error, in four languages. */
export function errorMessage(err) {
  if (err?.unreachable) {
    return MESSAGES.unreachable(err.message);
  }
  if (err?.kind === 'password_required') {
    return MESSAGES.passwordRequired;
  }
  if (err?.kind === 'auth') {
    return MESSAGES.wrongPassword;
  }
  return MESSAGES.unexpected(err?.message ?? String(err));
}

/**
 * @param {object} options
 * @param {object} options.gladys GladysIntegration or the SDK's fake Gladys
 * @param {{ read: Function, write: Function }} options.store /data
 * @param {Function} [options.transport] one HTTP request (node:http by default)
 * @param {object} [options.logger]
 * @param {() => number} [options.now]
 * @param {boolean} [options.timers] run the refresh timer (tests may drive cycles by hand)
 * @param {string} [options.timeZone] defaults to TZ
 */
export function createApp({
  gladys,
  store,
  transport = httpRequest,
  logger = createLogger({ name: 'solarwatt' }),
  now = () => Date.now(),
  timers = true,
  timeZone = process.env.TZ || undefined,
}) {
  const issues = createIssueLog(logger);
  const dayEnergy = createDayEnergyTracker({ store, timeZone });
  const triggers = createTriggerWatcher({ gladys, logger });

  let config = normalizeConfig(DEFAULT_CONFIG);
  let service = null;
  let timer = null;
  let stopped = false;
  let running = null; // the cycle in progress
  let lastCycleAt = -Infinity;
  let lastNudgeAt = -Infinity;
  let widgetReadAt = -Infinity; // the last reading made for the widget
  let today = null; // Wh produced today
  let reachable = null; // null: not known yet

  // --- Helpers -----------------------------------------------------------------

  /** Our devices that the user added to Gladys, and their feature ids. */
  function createdOnGladys() {
    const inventory = service?.inventory;
    const features = new Set();
    const devices = new Set();
    if (!inventory) {
      return { devices, features };
    }
    const ours = new Set(deviceIds(gladys, inventory));
    for (const device of gladys.devices ?? []) {
      if (ours.has(device.external_id)) {
        devices.add(device.external_id);
        for (const feature of device.features ?? []) {
          features.add(feature.external_id);
        }
      }
    }
    return { devices, features };
  }

  async function setStatus(connected, message) {
    await gladys.setConnectionStatus(connected, message).catch((err) => {
      logger.debug(`Connection status not sent (${err.message})`);
    });
  }

  async function publishTransports(transport) {
    const { devices } = createdOnGladys();
    if (devices.size === 0) {
      return;
    }
    await gladys
      .publishTransports([...devices].map((external_id) => ({ external_id, transport })))
      .catch((err) => logger.debug(`Transport badges not sent (${err.message})`));
  }

  async function markReachable() {
    if (reachable === true) {
      return;
    }
    reachable = true;
    issues.ok('manager', 'Solarwatt Manager answers again');
    await setStatus(true);
    await publishTransports('local');
  }

  async function markUnreachable(err) {
    issues.fail('manager', `Solarwatt Manager not read at ${config.baseUrl} (${err.message})`);
    if (reachable === false) {
      return;
    }
    reachable = false;
    await setStatus(false, errorMessage(err));
    await publishTransports('unreachable');
  }

  async function publishDevices() {
    const devices = buildDevices(gladys, service?.inventory, config);
    if (devices.length === 0) {
      return;
    }
    try {
      await gladys.publishDiscoveredDevices(devices);
      issues.ok('publish', 'Devices accepted by Gladys again');
    } catch (err) {
      issues.fail('publish', `Gladys refused the devices (${err.message})`);
      await setStatus(false, MESSAGES.publishFailed(err.message));
    }
  }

  function describe(inventory) {
    const model = inventory.kind === 'flex' ? 'Manager flex' : 'EnergyManager pro';
    return `${model} ${inventory.system.id}: ${inventory.batteries.length} battery(ies)`;
  }

  /**
   * Read the Manager; publish its devices when they changed (or when asked).
   * @throws the reading error (after reporting it)
   */
  async function readAndPublish({ publish = false } = {}) {
    let result;
    try {
      result = await service.refresh();
    } catch (err) {
      await markUnreachable(err);
      throw err;
    }
    lastCycleAt = now();
    // Said once per connection, and when the hardware changes.
    if (result.changed || reachable === null) {
      logger.info(`Solarwatt installation at ${config.baseUrl}: ${describe(result.inventory)}`);
    }
    await markReachable();
    const { productionTotal, pv } = result.snapshot.site;
    if (productionTotal) {
      today = await dayEnergy.update('site', productionTotal, (pv ?? 0) > 0, now());
    }
    if (publish || result.changed) {
      await publishDevices();
    }
    return result;
  }

  function nudgeWidget(force = false) {
    if (!force && now() - lastNudgeAt < WIDGET_NUDGE_MS) {
      return;
    }
    lastNudgeAt = now();
    try {
      // Fire and forget: dropped by the SDK while disconnected.
      gladys.requestWidgetRefresh(WIDGET_KEY);
    } catch (err) {
      logger.debug(`Widget nudge not sent (${err.message})`);
    }
  }

  /** Publish the states of the cached snapshot (no request to the Manager). */
  async function publishSnapshot() {
    const { features } = createdOnGladys();
    const states = buildStates(gladys, service.inventory, service.snapshot, today).filter((state) =>
      features.has(state.device_feature_external_id),
    );
    try {
      const { count } = await gladys.publishChangedStates(states, { heartbeat: HEARTBEAT_MS });
      issues.ok('states', 'States accepted by Gladys again');
      logger.debug(`${count} state(s) published out of ${states.length}`);
    } catch (err) {
      issues.fail('states', `States not published (${err.message})`);
    }
  }

  // --- The cycle -------------------------------------------------------------------

  async function runCycle() {
    if (!isConfigured(config) || !service || gladys.connected === false) {
      logger.debug('Cycle skipped (not configured or Gladys unreachable)');
      return;
    }
    if (service.inventory && createdOnGladys().devices.size === 0) {
      logger.debug('No Solarwatt device added to Gladys yet: nothing to refresh');
      return;
    }
    try {
      await readAndPublish();
    } catch {
      return;
    }
    await publishSnapshot();
    await triggers.evaluate(service.inventory, service.snapshot, config);
    nudgeWidget();
  }

  /** One cycle at a time: a caller arriving during a cycle waits for it. */
  function cycle() {
    if (!running) {
      running = runCycle()
        .catch((err) => logger.error(`Refresh cycle failed (${err.message})`))
        .finally(() => {
          running = null;
        });
    }
    return running;
  }

  function schedule() {
    clearTimeout(timer);
    timer = null;
    if (!timers || stopped || !isConfigured(config)) {
      return;
    }
    timer = setTimeout(async () => {
      timer = null;
      await cycle();
      schedule();
    }, config.pollIntervalMs);
  }

  // --- Configuration -------------------------------------------------------------

  async function applyConfig(raw) {
    const previous = config;
    const next = normalizeConfig(raw ?? {});
    const connectionChanged =
      !service || next.baseUrl !== previous.baseUrl || next.password !== previous.password;
    config = next;
    if (!isConfigured(config)) {
      clearTimeout(timer);
      service = null;
      logger.info(
        config.hostValid
          ? 'Waiting for the address of the Solarwatt Manager'
          : 'Invalid Solarwatt Manager address',
      );
      await setStatus(false, config.hostValid ? MESSAGES.notConfigured : MESSAGES.invalidHost);
      return;
    }
    if (connectionChanged) {
      service = createSolarwattService({
        client: createClient({
          baseUrl: config.baseUrl,
          password: config.password,
          request: transport,
          now,
        }),
        store,
        hasPassword: config.password !== '',
        now,
      });
      triggers.reset();
      reachable = null;
      today = null;
      if (await service.load()) {
        // Known from a previous run: the devices are there even if the
        // Manager does not answer right now.
        await publishDevices();
      }
    } else {
      // Saved again: a refused password is tried again at once.
      service.resetAuth();
    }
    // The discovery has just read everything: its states are published as
    // they are, the timer takes over from there.
    try {
      await readAndPublish({ publish: true });
      if (createdOnGladys().devices.size > 0) {
        await publishSnapshot();
      }
    } catch {
      // Reported by readAndPublish.
    }
    schedule();
  }

  // --- Handlers --------------------------------------------------------------------

  const handlers = {
    async scanRequest() {
      logger.info('Discovery requested from Gladys');
      if (!service) {
        return;
      }
      await readAndPublish({ publish: true }).catch(() => publishDevices());
    },

    /** The core's onPoll: a fallback, skipped while the timer is on time. */
    async poll(device) {
      const { devices } = createdOnGladys();
      if (!devices.has(device.external_id)) {
        return;
      }
      const age = now() - lastCycleAt;
      if (age < config.pollIntervalMs * 0.9) {
        logger.debug(`onPoll ${device.external_id}: read ${age} ms ago, skipped`);
        return;
      }
      await cycle();
    },

    /** A device was just added (or updated): Gladys needs all its states now. */
    async deviceChanged(device) {
      const { devices } = createdOnGladys();
      if (!service || !devices.has(device.external_id)) {
        return;
      }
      // A Manager that does not answer: no stale reading dated now.
      if (service.snapshot && reachable !== false) {
        await publishSnapshot();
      } else if (!service.snapshot) {
        await cycle();
      }
      nudgeWidget(true);
    },

    async testConnection() {
      logger.info('Action: test the connection');
      if (!isConfigured(config)) {
        throw new ActionFailure(config.hostValid ? MESSAGES.notConfigured : MESSAGES.invalidHost);
      }
      // An explicit request: a refused password is tried again at once.
      service?.resetAuth();
      let result;
      try {
        result = await readAndPublish({ publish: true });
      } catch (err) {
        throw new ActionFailure(errorMessage(err));
      }
      return MESSAGES.found({
        flex: result.inventory.kind === 'flex',
        batteries: result.inventory.batteries.length,
      });
    },

    async widgetGet(settings) {
      if (!isConfigured(config) || !service) {
        return notConfiguredContent();
      }
      const { features, devices } = createdOnGladys();
      // Without any device added, no cycle runs: read for the widget, at the
      // configured pace at most.
      if (service.inventory && devices.size === 0) {
        const last = Math.max(widgetReadAt, service.snapshot?.fetchedAt ?? -Infinity);
        if (now() - last >= config.pollIntervalMs) {
          // Counted even when it fails: a Manager down must not cost a
          // timeout at every widget request.
          widgetReadAt = now();
          await readAndPublish().catch((err) =>
            logger.debug(`Widget: Manager not read (${err.message})`),
          );
        }
      }
      if (!service.inventory || !service.snapshot) {
        return noDataContent();
      }
      return buildFlowContent({
        gladys,
        inventory: service.inventory,
        snapshot: service.snapshot,
        today,
        created: features,
        timeZone,
        blocks: blocksFrom(settings),
      });
    },
  };

  return {
    handlers,
    get config() {
      return config;
    },
    get service() {
      return service;
    },
    cycle,

    /** Register every handler on the Gladys client (before connect()). */
    register() {
      gladys.onScanRequest(() => handlers.scanRequest());
      gladys.onPoll((device) => handlers.poll(device));
      gladys.onDeviceCreated((device) => handlers.deviceChanged(device));
      gladys.onDeviceUpdated((device) => handlers.deviceChanged(device));
      gladys.onDeviceDeleted(() => nudgeWidget(true));
      gladys.onAction(ACTIONS.testConnection, () => handlers.testConnection());
      gladys.onWidgetGet(WIDGET_KEY, ({ settings } = {}) => handlers.widgetGet(settings));
      gladys.onConfigUpdated(async (raw) => {
        logger.info('Configuration updated');
        await applyConfig(raw);
      });
      gladys.on('connected', async () => {
        try {
          await applyConfig(await gladys.getConfig());
        } catch (err) {
          logger.error(`Initialization failed (${err.message})`);
        }
      });
    },

    async stop() {
      stopped = true;
      clearTimeout(timer);
      timer = null;
      await running;
      await dayEnergy.flush(now());
    },
  };
}
