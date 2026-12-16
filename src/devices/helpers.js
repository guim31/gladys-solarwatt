// -----------------------------------------------------------------------------
// Shared pieces of the device blueprints.
//
// Every feature is a read-only measurement: the local API of the Manager
// drives nothing, and a battery is not something a scene should switch by
// mistake.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { pick } from '../i18n.js';

// The container refreshes the devices itself (src/app.js). The devices
// still ask the core to poll them once a minute: onPoll is the fallback if
// the container's timer ever stalls (GladysAssistant/Gladys#3198).
export const CORE_POLL_FREQUENCY = DEVICE_POLL_FREQUENCIES.EVERY_MINUTES;

// Display bounds (the core never applies them to the values).
export const KIND = {
  power: { unit: U.WATT, min: 0, max: 100000 },
  dayEnergy: { unit: U.KILOWATT_HOUR, min: 0, max: 10000 },
  index: { unit: U.KILOWATT_HOUR, min: 0, max: 1000000000 },
  percent: { unit: U.PERCENT, min: 0, max: 100 },
  temperature: { unit: U.CELSIUS, min: -40, max: 100 },
};

/**
 * One read-only feature.
 * @param {{ feature: (key: string) => string }} ids
 * @param {string} key the stable feature key (part of the external id: never renamed)
 * @param {Record<string, string>} name multi-language name
 * @param {string} language the language of the names (config)
 * @param {[string, string]} couple [category, type]
 * @param {object} kind one of KIND
 */
export function feature(ids, key, name, language, [category, type], kind) {
  return {
    name: pick(name, language),
    external_id: ids.feature(key),
    category,
    type,
    ...(kind.unit ? { unit: kind.unit } : {}),
    min: kind.min,
    max: kind.max,
    read_only: true,
    has_feedback: false,
    keep_history: true,
  };
}

export const COUPLES = {
  productionPower: [C.ENERGY_PRODUCTION_SENSOR, T.ENERGY_PRODUCTION_SENSOR.POWER],
  productionToday: [C.ENERGY_PRODUCTION_SENSOR, T.ENERGY_PRODUCTION_SENSOR.DAILY_PRODUCTION],
  productionIndex: [C.ENERGY_PRODUCTION_SENSOR, T.ENERGY_PRODUCTION_SENSOR.INDEX],
  homePower: [C.HOME_OUTPUT_SENSOR, T.HOME_OUTPUT_SENSOR.POWER],
  homeIndex: [C.HOME_OUTPUT_SENSOR, T.HOME_OUTPUT_SENSOR.INDEX],
  gridImportPower: [C.GRID_SENSOR, T.GRID_SENSOR.INPUT_POWER],
  gridExportPower: [C.GRID_SENSOR, T.GRID_SENSOR.OUTPUT_POWER],
  gridExportIndex: [C.GRID_SENSOR, T.GRID_SENSOR.OUTPUT_INDEX],
  // The one consumption index: the energy taken from the grid, what the
  // supplier bills. The core derives its 30-minute consumption and its cost
  // from it (ENERGY_INDEX_FEATURE_TYPES), which feeds the Energy screens.
  gridImportIndex: [C.ENERGY_SENSOR, T.ENERGY_SENSOR.INDEX],
  batteryCharge: [C.BATTERY_STORAGE, T.BATTERY_STORAGE.CHARGE_POWER],
  batteryDischarge: [C.BATTERY_STORAGE, T.BATTERY_STORAGE.DISCHARGE_POWER],
  batteryLevel: [C.BATTERY_STORAGE, T.BATTERY_STORAGE.BATTERY_LEVEL],
  temperature: [C.DEVICE_TEMPERATURE_SENSOR, T.SENSOR.DECIMAL],
};

/** A device as Gladys wants it. */
export function device({ name, externalId, features }) {
  return {
    name,
    external_id: externalId,
    should_poll: true,
    poll_frequency: CORE_POLL_FREQUENCY,
    features,
  };
}

/** Round to a number of decimals (the values move less, fewer states are sent). */
export function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** A numeric state, or nothing when the value is unknown. */
export function numericState(list, externalId, value, digits) {
  if (value !== null && value !== undefined && Number.isFinite(value)) {
    list.push({ device_feature_external_id: externalId, state: round(value, digits) });
  }
}

/** Wh → kWh, null kept. */
export const kwh = (wh) => (wh === null || wh === undefined ? null : wh / 1000);
