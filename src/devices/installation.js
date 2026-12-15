// -----------------------------------------------------------------------------
// The installation device: the power flows of the whole site, as the Manager
// measures them, one feature per direction (always >= 0), so a scene reads
// "export above 1500 W" without knowing a sign convention.
//
// A feature exists only when the Manager measures it: no grid meter, no grid
// exchange; no house consumption, no house feature. The energy counters
// (lifetime indexes, production of the day) come from the EnergyManager pro
// only: the local API of the Manager flex gives powers, not energies.
// -----------------------------------------------------------------------------

import { DEVICE_NAMES, FEATURE_NAMES, pick } from '../i18n.js';
import { COUPLES, KIND, device, feature, kwh, numericState } from './helpers.js';

export const INSTALLATION_TYPE = 'installation';

export const INSTALLATION_FEATURES = {
  pvPower: 'pv_power',
  housePower: 'house_power',
  gridImport: 'grid_import_power',
  gridExport: 'grid_export_power',
  productionToday: 'production_today',
  productionTotal: 'production_total',
  gridImportTotal: 'grid_import_total',
  gridExportTotal: 'grid_export_total',
  consumptionTotal: 'consumption_total',
};

export const installationIds = (gladys, inventory) =>
  gladys.externalIds(INSTALLATION_TYPE, inventory.system.id);

export function buildInstallation(gladys, inventory, config) {
  const ids = installationIds(gladys, inventory);
  const { language } = config;
  const { hasGrid, hasLoad, hasCounters } = inventory.system;
  const F = INSTALLATION_FEATURES;
  const N = FEATURE_NAMES;
  const features = [];
  const add = (key, name, couple, kind) =>
    features.push(feature(ids, key, name, language, couple, kind));
  add(F.pvPower, N.pvPower, COUPLES.productionPower, KIND.power);
  if (hasLoad) {
    add(F.housePower, N.housePower, COUPLES.homePower, KIND.power);
  }
  if (hasGrid) {
    add(F.gridImport, N.gridImport, COUPLES.gridImportPower, KIND.power);
    add(F.gridExport, N.gridExport, COUPLES.gridExportPower, KIND.power);
  }
  if (hasCounters) {
    add(F.productionToday, N.productionToday, COUPLES.productionToday, KIND.dayEnergy);
    add(F.productionTotal, N.productionTotal, COUPLES.productionIndex, KIND.index);
    if (hasGrid) {
      add(F.gridImportTotal, N.gridImportTotal, COUPLES.gridImportIndex, KIND.index);
      add(F.gridExportTotal, N.gridExportTotal, COUPLES.gridExportIndex, KIND.index);
    }
    if (hasLoad) {
      add(F.consumptionTotal, N.consumptionTotal, COUPLES.homeIndex, KIND.index);
    }
  }
  return device({
    name: pick(DEVICE_NAMES.installation, language),
    externalId: ids.device,
    features,
  });
}

/** An index never goes to 0: a counter read as 0 is a glitch, not a reset. */
function indexState(states, externalId, wh) {
  if (wh) {
    numericState(states, externalId, kwh(wh), 3);
  }
}

/**
 * @param {object} ctx
 * @param {object} ctx.snapshot
 * @param {number|null} ctx.today Wh produced today (counted from WorkProduced)
 */
export function installationStates(gladys, inventory, { snapshot, today }) {
  const ids = installationIds(gladys, inventory);
  const { site } = snapshot;
  const { hasGrid, hasLoad, hasCounters } = inventory.system;
  const F = INSTALLATION_FEATURES;
  const states = [];
  numericState(states, ids.feature(F.pvPower), site.pv, 0);
  if (hasLoad) {
    numericState(states, ids.feature(F.housePower), site.house, 0);
  }
  if (hasGrid) {
    numericState(states, ids.feature(F.gridImport), site.gridImport, 0);
    numericState(states, ids.feature(F.gridExport), site.gridExport, 0);
  }
  if (hasCounters) {
    numericState(states, ids.feature(F.productionToday), kwh(today), 3);
    indexState(states, ids.feature(F.productionTotal), site.productionTotal);
    if (hasGrid) {
      indexState(states, ids.feature(F.gridImportTotal), site.gridImportTotal);
      indexState(states, ids.feature(F.gridExportTotal), site.gridExportTotal);
    }
    if (hasLoad) {
      indexState(states, ids.feature(F.consumptionTotal), site.consumptionTotal);
    }
  }
  return states;
}
