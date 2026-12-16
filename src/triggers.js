// -----------------------------------------------------------------------------
// Scene triggers: things that HAPPEN, worth more than a condition on a state.
//
// - `battery_full` / `battery_empty`: the charge level reaches the configured
//   threshold. Hysteresis of 5 points: a battery hovering at 99-100 % fires
//   once, and again only after it went down to 95 %. A device-state trigger
//   on the charge level cannot do that.
//
// "Solar surplus above X W" is not a trigger: the core's device-state trigger
// on the installation's "Grid export" feature already has the threshold and
// the duration (doc: scene examples).
//
// No event on the first reading after a start: nothing has changed yet, and a
// restart must not replay the "battery full" of the morning.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { batteryIds, batteryName } from './devices/battery.js';

export const SCENE_TRIGGERS = {
  batteryFull: 'battery_full',
  batteryEmpty: 'battery_empty',
};
export const SCENE_TRIGGER_KEYS = Object.values(SCENE_TRIGGERS);

export const BATTERY_HYSTERESIS = 5;

/**
 * @param {object} options
 * @param {object} options.gladys
 * @param {object} [options.logger]
 */
export function createTriggerWatcher({ gladys, logger = createLogger({ name: 'triggers' }) }) {
  const batteries = new Map(); // platformId → { fullArmed, emptyArmed }

  async function fire(key, data) {
    try {
      await gladys.publishSceneEvent(key, data);
    } catch (err) {
      logger.warn(`Scene event ${key} refused by Gladys (${err.message})`);
    }
  }

  return {
    /** Compare a new snapshot with the previous ones and fire what happened. */
    async evaluate(inventory, snapshot, config) {
      const full = config.batteryFullLevel;
      const empty = config.batteryEmptyLevel;
      for (const [index, battery] of inventory.batteries.entries()) {
        const reading = snapshot.batteries[battery.platformId];
        if (!reading || reading.soc === null) {
          continue;
        }
        const soc = Math.round(reading.soc);
        const state = batteries.get(battery.platformId);
        if (!state) {
          batteries.set(battery.platformId, { fullArmed: soc < full, emptyArmed: soc > empty });
          continue;
        }
        const data = {
          device: batteryIds(gladys, battery).device,
          battery: batteryName(battery, index, config.language),
          level: reading.soc,
        };
        if (state.fullArmed && soc >= full) {
          state.fullArmed = false;
          logger.debug(`Battery ${battery.platformId} full (${soc} %)`);
          await fire(SCENE_TRIGGERS.batteryFull, data);
        } else if (!state.fullArmed && soc <= full - BATTERY_HYSTERESIS) {
          state.fullArmed = true;
        }
        if (state.emptyArmed && soc <= empty) {
          state.emptyArmed = false;
          logger.debug(`Battery ${battery.platformId} empty (${soc} %)`);
          await fire(SCENE_TRIGGERS.batteryEmpty, data);
        } else if (!state.emptyArmed && soc >= empty + BATTERY_HYSTERESIS) {
          state.emptyArmed = true;
        }
      }
    },
    /** Another installation was configured: forget the previous states. */
    reset() {
      batteries.clear();
    },
  };
}
