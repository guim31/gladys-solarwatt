// -----------------------------------------------------------------------------
// The devices of a Solarwatt installation, built from its inventory, and their
// states, built from the latest snapshot: one installation device (the power
// flows of the site), one device per battery.
// -----------------------------------------------------------------------------

import { buildInstallation, installationIds, installationStates } from './installation.js';
import { batteryIds, batteryStates, buildBattery } from './battery.js';

/** Every device of the installation, ready for publishDiscoveredDevices. */
export function buildDevices(gladys, inventory, config) {
  if (!inventory) {
    return [];
  }
  return [
    buildInstallation(gladys, inventory, config),
    ...inventory.batteries.map((battery, index) => buildBattery(gladys, battery, index, config)),
  ];
}

/** The device external ids of the installation. */
export function deviceIds(gladys, inventory) {
  return [
    installationIds(gladys, inventory).device,
    ...inventory.batteries.map((battery) => batteryIds(gladys, battery).device),
  ];
}

/**
 * The states of every device, from a snapshot.
 * @param {number|null} today Wh produced today
 */
export function buildStates(gladys, inventory, snapshot, today) {
  return [
    ...installationStates(gladys, inventory, { snapshot, today }),
    ...inventory.batteries.flatMap((battery) =>
      batteryStates(gladys, battery, { reading: snapshot.batteries[battery.platformId] }),
    ),
  ];
}
