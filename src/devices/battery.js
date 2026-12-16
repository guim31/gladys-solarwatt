// -----------------------------------------------------------------------------
// One device per battery the Manager drives: MyReserve, Battery flex, or
// another make behind an EnergyManager pro (Varta...).
//
// Charge level, charging and discharging power (AC side, one feature per
// direction), and the temperature when the battery reports one (a MyReserve
// does, a Varta does not). The state of health stays out: Gladys has no
// feature type for it.
// -----------------------------------------------------------------------------

import { DEVICE_NAMES, FEATURE_NAMES, pick } from '../i18n.js';
import { COUPLES, KIND, device, feature, numericState } from './helpers.js';

export const BATTERY_TYPE = 'battery';

export const BATTERY_FEATURES = {
  level: 'level',
  charge: 'charge_power',
  discharge: 'discharge_power',
  temperature: 'temperature',
};

export const batteryIds = (gladys, battery) => gladys.externalIds(BATTERY_TYPE, battery.platformId);

/** The name of a battery: the one the Manager gives, or a numbered one. */
export function batteryName(battery, index, language) {
  return battery.name ?? pick(DEVICE_NAMES.battery(index + 1), language);
}

export function buildBattery(gladys, battery, index, config) {
  const ids = batteryIds(gladys, battery);
  const { language } = config;
  const F = BATTERY_FEATURES;
  const N = FEATURE_NAMES;
  const features = [
    feature(ids, F.level, N.batteryLevel, language, COUPLES.batteryLevel, KIND.percent),
    feature(ids, F.charge, N.batteryCharge, language, COUPLES.batteryCharge, KIND.power),
    feature(ids, F.discharge, N.batteryDischarge, language, COUPLES.batteryDischarge, KIND.power),
  ];
  if (battery.hasTemperature) {
    features.push(
      feature(
        ids,
        F.temperature,
        N.batteryTemperature,
        language,
        COUPLES.temperature,
        KIND.temperature,
      ),
    );
  }
  return device({
    name: batteryName(battery, index, language),
    externalId: ids.device,
    features,
  });
}

/**
 * @param {object} ctx
 * @param {object|undefined} ctx.reading the battery's last reading
 */
export function batteryStates(gladys, battery, { reading }) {
  if (!reading) {
    return [];
  }
  const ids = batteryIds(gladys, battery);
  const F = BATTERY_FEATURES;
  const states = [];
  numericState(states, ids.feature(F.level), reading.soc, 1);
  numericState(states, ids.feature(F.charge), reading.charge, 0);
  numericState(states, ids.feature(F.discharge), reading.discharge, 0);
  if (battery.hasTemperature) {
    numericState(states, ids.feature(F.temperature), reading.temperature, 1);
  }
  return states;
}
