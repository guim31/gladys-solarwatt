// -----------------------------------------------------------------------------
// The "Solarwatt" widget: within the budget of the core on every installation,
// bound to features that exist, literal values before the devices are added,
// and never a request to the Manager when the devices refresh anyway.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createWorld } from './helpers/world.js';
import { PRO_SYSTEMS } from './helpers/fakeManager.js';
import { ratios } from '../src/widgets.js';

async function widget(world, settings = {}) {
  const ack = await world.gladys.fake.widgetGet('energy_flow', { language: 'fr', settings });
  assert.equal(ack.success, true, ack.error);
  return ack.data.content;
}

const featureIdsOf = (world) =>
  new Set(world.gladys.fake.discoveredDevices.flatMap((d) => d.features.map((f) => f.external_id)));

for (const system of [...PRO_SYSTEMS, 'flex_battery', 'flex_pv']) {
  test(`${system}: the content fits the core budget and binds only published features`, async () => {
    const world = await createWorld({ system });
    const content = await widget(world);
    assert.deepEqual(validateWidgetContent(content), []);
    assert.ok(content.components.length <= 8);
    const published = featureIdsOf(world);
    for (const component of content.components) {
      for (const id of [component.device_feature, ...(component.device_features ?? [])]) {
        if (id !== undefined) {
          assert.ok(published.has(id), `${id} is bound but not published`);
        }
      }
    }
    await world.app.stop();
  });
}

test('the tiles follow the flows: solar, house, grid both ways, battery, today', async () => {
  const world = await createWorld({ system: 'pro_myreserve' });
  const content = await widget(world);
  const tiles = content.components.filter((c) => c.type === 'value');
  assert.deepEqual(
    tiles.map((t) => t.label.en),
    ['Solar', 'House', 'From the grid', 'To the grid', 'Battery', 'Today'],
  );
  assert.ok(
    tiles.every((t) => t.device_feature),
    'live tiles',
  );
  const chart = content.components.find((c) => c.type === 'chart');
  assert.equal(chart.device_features.length, 2);
  const status = content.components.find((c) => c.type === 'status');
  assert.deepEqual(
    status.items.map((item) => item.label.en),
    ['Self-sufficiency', 'Battery', 'Total production', 'Updated at'],
  );
  assert.equal(status.items[0].value.fr, '0 %', 'all from the grid at night');
  assert.equal(status.items[1].value.fr, 'Au repos');
  assert.equal(status.items[2].value.fr, '31868 kWh');
  assert.equal(status.items[3].value, '10:00', 'Gladys time zone');
  await world.app.stop();
});

test('several batteries: their mean level and their summed flow', async () => {
  const world = await createWorld({ system: 'pro_three_batteries' });
  const content = await widget(world);
  const battery = content.components.find((c) => c.label?.en === 'Battery');
  assert.equal(battery.device_feature, undefined, 'no single feature for three batteries');
  assert.equal(battery.value, 34);
  const status = content.components.find((c) => c.type === 'status');
  const flow = status.items.find((item) => item.label.en === 'Battery');
  assert.equal(flow.value.en, 'Discharging 853 W');
  await world.app.stop();
});

test('a Manager flex: no counters, so no "today" tile nor total', async () => {
  const world = await createWorld({ system: 'flex_pv' });
  const content = await widget(world);
  const labels = content.components.filter((c) => c.type === 'value').map((t) => t.label.en);
  assert.deepEqual(labels, ['Solar', 'House', 'From the grid', 'To the grid']);
  const status = content.components.find((c) => c.type === 'status');
  assert.deepEqual(
    status.items.map((item) => [item.label.en, item.value.en ?? item.value]),
    [
      ['Self-consumption', '31%'],
      ['Self-sufficiency', '100%'],
      ['Updated at', '10:00'],
    ],
  );
  await world.app.stop();
});

test('before the devices are added: literal values from the last reading, no chart', async () => {
  const world = await createWorld({ system: 'pro_varta', create: false });
  const content = await widget(world);
  assert.deepEqual(validateWidgetContent(content), []);
  const tiles = content.components.filter((c) => c.type === 'value');
  assert.equal(tiles[0].value, 1279);
  assert.equal(tiles[0].unit, 'W');
  assert.equal(
    content.components.find((c) => c.type === 'chart'),
    undefined,
  );
  await world.app.stop();
});

test('the widget reads nothing when the devices are refreshed anyway', async () => {
  const world = await createWorld({ system: 'pro_myreserve' });
  const before = world.manager.requests.length;
  world.clock.advance(60000);
  await widget(world);
  await widget(world);
  assert.equal(world.manager.requests.length, before);
  await world.app.stop();
});

test('without devices, the widget reads at most once per interval', async () => {
  const world = await createWorld({ system: 'pro_myreserve', create: false });
  const before = world.manager.requests.length;
  world.clock.advance(20000);
  await widget(world);
  await widget(world);
  assert.equal(world.manager.requests.length, before + 1);
  await world.app.stop();
});

test('not configured: a sentence, in four languages', async () => {
  const world = await createWorld({ config: { host: '' }, create: false });
  const content = await widget(world);
  assert.match(content.components[0].text.de, /IP-Adresse deines Solarwatt Managers/);
  await world.app.stop();
});

test('ratios: self-consumption and self-sufficiency, bounded, null when unknown', () => {
  assert.deepEqual(ratios({ pv: 1000, gridExport: 250, house: 800, gridImport: 200 }), {
    selfConsumption: 75,
    autonomy: 75,
  });
  assert.deepEqual(ratios({ pv: 0, gridExport: 0, house: 0, gridImport: 0 }), {
    selfConsumption: null,
    autonomy: null,
  });
  assert.deepEqual(ratios({ pv: 100, gridExport: 150, house: 100, gridImport: null }), {
    selfConsumption: 0,
    autonomy: null,
  });
});

test('the graph and the status list can be hidden, the tiles stay', async () => {
  const world = await createWorld({ system: 'pro_myreserve' });
  const types = async (settings) =>
    (await widget(world, settings)).components.map((component) => component.type);
  assert.deepEqual(await types({ blocks: ['status'] }), [...Array(6).fill('value'), 'status']);
  assert.deepEqual(await types({ blocks: ['chart'] }), [...Array(6).fill('value'), 'chart']);
  assert.deepEqual(await types({ blocks: [] }), [...Array(6).fill('value'), 'chart', 'status']);
  assert.deepEqual(await types({ blocks: ['unknown'] }), [
    ...Array(6).fill('value'),
    'chart',
    'status',
  ]);
  await world.app.stop();
});
