// -----------------------------------------------------------------------------
// The answers of the Manager, read from the real ones: four EnergyManager pro
// device lists (Mas2112/solarwatt-energymanager-py, anonymized and trimmed)
// and the Manager flex energy overview published by the Home Assistant
// integration (thokaro/solarwatt-manager-homeassistant).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { num, parseGatewayInfo, parseOverview, parseWizard } from '../src/solarwatt/parse.js';
import { fixture } from './helpers/fakeManager.js';

test('num reads numbers and numeric strings, nothing else', () => {
  assert.equal(num(12.5), 12.5);
  assert.equal(num('97'), 97);
  assert.equal(num('-'), null);
  assert.equal(num(''), null);
  assert.equal(num(null), null);
  assert.equal(num(Number.NaN), null);
  assert.equal(num(true), null);
});

test('EnergyManager pro: the location gives the site flows and counters', () => {
  const parsed = parseWizard(fixture('pro_three_batteries.json'));
  assert.equal(parsed.siteGuid, 'aaaaaaaa-bbbb-cccc-dddd-000000000004');
  assert.deepEqual(parsed.manager, {
    serial: 'ERC05-000012345',
    model: 'ERC05',
    firmware: '7.32.1.0',
  });
  assert.deepEqual(parsed.site, {
    pv: 2481.224,
    house: 3334,
    gridImport: 0,
    gridExport: 0,
    productionTotal: 994824.5478894478,
    gridImportTotal: 1168.7634251943657,
    gridExportTotal: 36.44303735421888,
    consumptionTotal: 978077.2563316077,
  });
});

test('EnergyManager pro: every battery converter, whatever its make', () => {
  const three = parseWizard(fixture('pro_three_batteries.json')).batteries;
  assert.equal(three.length, 3);
  // PowerACOut is the discharge, even when ModeConverter says CHARGING: the
  // location releases 852.8 W from storage, the sum of the two.
  assert.deepEqual(
    three.map(({ soc, charge, discharge }) => [soc, charge, discharge]),
    [
      [51, 0, 481.59999999999997],
      [24, 0, 371.176],
      [28, 0, 0],
    ],
  );
  const [myReserve] = parseWizard(fixture('pro_myreserve.json')).batteries;
  assert.equal(myReserve.guid, 'aaaaaaaa-bbbb-cccc-dddd-000000000007');
  assert.equal(myReserve.temperature, 21);
  assert.equal(myReserve.health, 96);
  const [varta] = parseWizard(fixture('pro_varta.json')).batteries;
  assert.equal(varta.guid, 'urn:varta:batteryconverter:REDACTED');
  assert.equal(varta.health, null, 'a "-" is no value');
  assert.equal(varta.discharge, 136);
  assert.deepEqual(parseWizard(fixture('pro_no_battery.json')).batteries, []);
});

test('EnergyManager pro: neither the MyReserve PV nor the power meter is a battery', () => {
  const body = fixture('pro_myreserve.json');
  const classes = body.result.items.map((item) => item.deviceModel.at(-1).deviceClass);
  assert.ok(classes.includes('com.kiwigrid.devices.solarwatt.MyReserveInverter'));
  assert.ok(classes.includes('com.kiwigrid.devices.solarwatt.MyReservePowermeter'));
  assert.equal(parseWizard(body).batteries.length, 1);
});

test('EnergyManager pro: an answer without device list or location is refused', () => {
  assert.throws(() => parseWizard({}), { kind: 'format' });
  assert.throws(() => parseWizard({ result: { items: [] } }), /no location/);
});

test('Manager flex: feedIn goes to the grid, feedOut comes from it', () => {
  const { site, battery } = parseOverview(fixture('flex_pv_overview.json'));
  assert.deepEqual(site, {
    pv: 730,
    house: 229,
    gridImport: 0,
    gridExport: 501,
    productionTotal: null,
    gridImportTotal: null,
    gridExportTotal: null,
    consumptionTotal: null,
  });
  assert.equal(battery, null, 'storagePower* at 0 without batterySoc: no battery');
});

test('Manager flex: a battery is there when the overview gives its charge level', () => {
  const { site, battery } = parseOverview(fixture('flex_battery_overview.json'));
  assert.equal(site.gridImport, 10);
  assert.deepEqual(battery, {
    soc: 54.444444,
    charge: 0,
    discharge: 945,
    temperature: null,
    health: null,
  });
  assert.throws(() => parseOverview([]), { kind: 'format' });
  assert.throws(() => parseOverview({ other: 1 }), /no value/);
});

test('Manager flex: the gateway info gives the serial number, when there is one', () => {
  assert.deepEqual(parseGatewayInfo(fixture('flex_gateway_info.json')), {
    serial: 'EMF-0000TEST01',
    firmware: '10.26.36.0',
  });
  assert.deepEqual(parseGatewayInfo({ serialNumber: ' ', kiwiOsEdgeVersion: [] }), {
    serial: null,
    firmware: null,
  });
  assert.deepEqual(parseGatewayInfo(null), { serial: null, firmware: null });
});
