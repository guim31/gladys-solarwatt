// -----------------------------------------------------------------------------
// Scene triggers: "battery full" and "battery empty" at the configured levels,
// once per crossing (hysteresis), never on the first reading after a start.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from './helpers/world.js';
import { BATTERY_HYSTERESIS } from '../src/triggers.js';

function setSoc(world, soc) {
  const battery = world.manager.wizard.result.items.find(
    (item) => item.guid === 'aaaaaaaa-bbbb-cccc-dddd-000000000007',
  );
  battery.tagValues.StateOfCharge.value = soc;
}

async function step(world, soc) {
  setSoc(world, soc);
  world.clock.advance(15000);
  await world.app.cycle();
}

const fired = (world, key) => world.gladys.fake.sceneEvents.filter((event) => event.key === key);

test('nothing fires on the first reading, even with a battery already empty', async () => {
  // The MyReserve fixture is at 4 %, below the default 10 % "empty" level.
  const world = await createWorld({ system: 'pro_myreserve' });
  await world.app.cycle();
  assert.deepEqual(world.gladys.fake.sceneEvents, []);
  await world.app.stop();
});

test('battery full: once at the level, again only after dropping 5 points', async () => {
  const world = await createWorld({
    system: 'pro_myreserve',
    config: { battery_full_level: 95 },
  });
  for (const soc of [90, 95, 99, 100, 96, 95]) {
    await step(world, soc);
  }
  assert.equal(fired(world, 'battery_full').length, 1);
  for (const soc of [90, 96]) {
    await step(world, soc);
  }
  const events = fired(world, 'battery_full');
  assert.equal(events.length, 2);
  assert.deepEqual(events[1].data, {
    device: world.device('battery:').external_id,
    battery: 'MyReserve a3a3a3a3a3a3',
    level: 96,
  });
  assert.equal(BATTERY_HYSTERESIS, 5);
  await world.app.stop();
});

test('battery empty: at the configured reserve, on a Manager flex too', async () => {
  const world = await createWorld({ system: 'flex_battery', config: { battery_empty_level: 20 } });
  for (const soc of [30, 21, 20, 18, 22]) {
    world.manager.overview.batterySoc = soc;
    world.clock.advance(15000);
    await world.app.cycle();
  }
  const events = fired(world, 'battery_empty');
  assert.equal(events.length, 1);
  assert.equal(events[0].data.battery, 'Batterie Solarwatt 1');
  assert.equal(events[0].data.level, 20);
  await world.app.stop();
});
