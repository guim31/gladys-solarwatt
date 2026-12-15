// -----------------------------------------------------------------------------
// The answers of the Manager, turned into one shape for both generations:
//
//   site: { pv, house, gridImport, gridExport }           W, >= 0, or null
//         { productionTotal, gridImportTotal,
//           gridExportTotal, consumptionTotal }           Wh, or null (pro only)
//   batteries: [{ guid, name, soc, charge, discharge,
//                 temperature, health }]                  %, W, °C
//
// EnergyManager pro (`/rest/kiwigrid/wizard/devices`): `result.items`, one per
// Kiwigrid device, each with its `deviceModel` (class hierarchy) and its
// `tagValues` (`{ TagName: { value } }`). The tags read here, with the real
// answers of test/fixtures/solarwatt/pro_*.json:
// - the Location (`com.kiwigrid.devices.location.Location`): the whole site.
//   PowerProduced (PV), PowerConsumed (house), PowerIn (from the grid),
//   PowerOut (to the grid), and their Work* counters in Wh.
// - every BatteryConverter (`com.kiwigrid.devices.batteryconverter.
//   BatteryConverter`: MyReserve, Battery flex, Varta...): StateOfCharge,
//   PowerACIn (charging), PowerACOut (discharging), TemperatureBattery,
//   StateOfHealth. `ModeConverter` is not trusted: a MyReserve says
//   "CHARGING" while PowerACOut shows it discharging (fixture
//   pro_three_batteries).
//
// Manager flex (`/rest/hems-configurator/energy-overview`): one flat object.
// production (PV), householdConsumption (house), feedOut (from the grid),
// feedIn (to the grid: "fed into" the grid), storagePowerIn / storagePowerOut
// (charging / discharging), batterySoc (only when a battery is there).
// -----------------------------------------------------------------------------

import { SolarwattError } from './client.js';

export const CLASSES = {
  location: 'com.kiwigrid.devices.location.Location',
  battery: 'com.kiwigrid.devices.batteryconverter.BatteryConverter',
  manager: 'com.kiwigrid.devices.em.EnergyManager',
};

/** A finite number from a number or a numeric string, null otherwise ("-", null...). */
export function num(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

/** A power as Gladys shows it: never negative (a few mW below zero are noise). */
function watts(value) {
  const n = num(value);
  return n === null ? null : Math.max(n, 0);
}

function text(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function toItem(raw) {
  const classes = new Set(
    (Array.isArray(raw?.deviceModel) ? raw.deviceModel : []).map((model) => model?.deviceClass),
  );
  const tags = {};
  for (const [name, tag] of Object.entries(raw?.tagValues ?? {})) {
    tags[name] = tag && typeof tag === 'object' && 'value' in tag ? tag.value : undefined;
  }
  return { guid: text(raw?.guid), classes, tags };
}

/**
 * The device list of an EnergyManager pro.
 * @returns {{ manager: object|null, site: object, siteGuid: string, siteName: string|null, batteries: object[] }}
 * @throws SolarwattError when it is not such a list, or has no Location
 */
export function parseWizard(body) {
  const rawItems = body?.result?.items;
  if (!Array.isArray(rawItems)) {
    throw new SolarwattError('the answer is not a Kiwigrid device list', { kind: 'format' });
  }
  const items = rawItems.map(toItem).filter((item) => item.guid);
  const location = items.find((item) => item.classes.has(CLASSES.location));
  if (!location) {
    throw new SolarwattError('the EnergyManager lists no location (is it set up?)', {
      kind: 'format',
    });
  }
  const managerItem = items.find((item) => item.classes.has(CLASSES.manager));
  const t = location.tags;
  return {
    manager: managerItem
      ? {
          serial: text(managerItem.tags.IdSerialNumber) ?? managerItem.guid,
          model: text(managerItem.tags.IdModelCode),
          firmware: text(managerItem.tags.IdFirmware),
        }
      : null,
    siteGuid: location.guid,
    siteName: text(t.IdName),
    site: {
      pv: watts(t.PowerProduced),
      house: watts(t.PowerConsumed),
      gridImport: watts(t.PowerIn),
      gridExport: watts(t.PowerOut),
      productionTotal: num(t.WorkProduced),
      gridImportTotal: num(t.WorkIn),
      gridExportTotal: num(t.WorkOut),
      consumptionTotal: num(t.WorkConsumed),
    },
    batteries: items
      .filter((item) => item.classes.has(CLASSES.battery))
      .map(({ guid, tags }) => ({
        guid,
        name: text(tags.IdName),
        soc: num(tags.StateOfCharge),
        charge: watts(tags.PowerACIn),
        discharge: watts(tags.PowerACOut),
        temperature: num(tags.TemperatureBattery),
        health: num(tags.StateOfHealth),
      })),
  };
}

/**
 * The energy overview of a Manager flex.
 * @returns {{ site: object, battery: object|null }}
 * @throws SolarwattError when it is not one
 */
export function parseOverview(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new SolarwattError('the energy overview is not an object', { kind: 'format' });
  }
  const site = {
    pv: watts(body.production),
    house: watts(body.householdConsumption),
    gridImport: watts(body.feedOut),
    gridExport: watts(body.feedIn),
    productionTotal: null,
    gridImportTotal: null,
    gridExportTotal: null,
    consumptionTotal: null,
  };
  if (Object.values(site).every((value) => value === null)) {
    throw new SolarwattError('the energy overview holds no value', { kind: 'format' });
  }
  const soc = num(body.batterySoc);
  return {
    site,
    // The keys storagePower* are there even without a battery (at 0): only
    // a state of charge says that one exists.
    battery:
      soc === null
        ? null
        : {
            soc,
            charge: watts(body.storagePowerIn),
            discharge: watts(body.storagePowerOut),
            temperature: null,
            health: null,
          },
  };
}

/** Serial number and version of a Manager flex, from its public gateway info. */
export function parseGatewayInfo(body) {
  if (!body || typeof body !== 'object') {
    return { serial: null, firmware: null };
  }
  return { serial: text(body.serialNumber), firmware: text(body.kiwiOsEdgeVersion) };
}
