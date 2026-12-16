// -----------------------------------------------------------------------------
// The life of the integration: its own refresh timer (no onPoll needed), the
// onPoll fallback, reachability (status, badges, one log line per change),
// quiet logs, the inventory kept in /data, the action, the configuration,
// the Manager flex password.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from './helpers/world.js';
import { createMemoryStore } from '../src/store.js';
import { HEARTBEAT_MS } from '../src/app.js';
import { PATHS } from '../src/solarwatt/client.js';
import { FLEX_PASSWORD, fixture } from './helpers/fakeManager.js';

const settle = async () => {
  for (let i = 0; i < 50; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

const locationOf = (world) =>
  world.manager.wizard.result.items.find((item) =>
    item.deviceModel.some((m) => m.deviceClass === 'com.kiwigrid.devices.location.Location'),
  ).tagValues;

test('the states refresh on the container timer, without any onPoll', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const world = await createWorld({
    system: 'pro_varta',
    timers: true,
    config: { poll_interval: '10' },
  });
  const pvPower = `${world.device('installation:').external_id}:pv_power`;
  assert.equal(world.gladys.fake.lastState(pvPower), 1279);
  for (const [pv, expected] of [
    [2000, 2000],
    [2500.6, 2501],
  ]) {
    locationOf(world).PowerProduced.value = pv;
    world.clock.advance(10000);
    t.mock.timers.tick(10000);
    await settle();
    assert.equal(world.gladys.fake.lastState(pvPower), expected);
  }
  assert.ok(
    world.gladys.fake.requests.every((request) => request.path !== '/poll'),
    'no poll involved',
  );
  await world.app.stop();
});

test('onPoll is a fallback: skipped while the timer is on time, a refresh when it is late', async () => {
  const world = await createWorld({ system: 'pro_varta' });
  const installation = world.device('installation:');
  const before = world.manager.count(PATHS.wizard);
  world.clock.advance(5000);
  assert.deepEqual(await world.gladys.fake.poll(installation), { success: true });
  assert.equal(world.manager.count(PATHS.wizard), before, 'read 5 s ago: skipped');
  world.clock.advance(20000);
  await world.gladys.fake.poll(installation);
  assert.equal(world.manager.count(PATHS.wizard), before + 1);
  await world.app.stop();
});

test('the devices declare a core poll in the list, as a fallback', async () => {
  const world = await createWorld({ system: 'pro_varta' });
  for (const device of world.gladys.fake.discoveredDevices) {
    assert.equal(device.should_poll, true);
    assert.equal(device.poll_frequency, 60000);
  }
  await world.app.stop();
});

test('without any device added, the Manager is not read after the discovery', async () => {
  const world = await createWorld({ system: 'pro_varta', create: false });
  const before = world.manager.requests.length;
  world.clock.advance(60000);
  await world.app.cycle();
  await world.app.cycle();
  assert.equal(world.manager.requests.length, before);
  assert.equal(world.gladys.fake.states.length, 0);
  await world.app.stop();
});

test('a device just added receives its states at once, from the last reading', async () => {
  const world = await createWorld({ system: 'pro_varta', create: false });
  const before = world.manager.requests.length;
  const [installation] = world.gladys.fake.discoveredDevices;
  await world.gladys.fake.deviceCreated(installation);
  assert.equal(world.manager.requests.length, before, 'no request to the Manager');
  assert.equal(world.gladys.fake.lastState(`${installation.external_id}:pv_power`), 1279);
  assert.equal(
    world.gladys.fake.lastState(`${installation.external_id}:production_total`),
    14406.254,
  );
  assert.ok(world.gladys.fake.widgetRefreshes.includes('energy_flow'));
  await world.app.stop();
});

test('only what changed is published, and an unchanged value again after the heartbeat', async (t) => {
  // The SDK dates the published values with Date.now().
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const world = await createWorld({ system: 'pro_varta' });
  const count = () => world.gladys.fake.states.length;
  const start = count();
  world.clock.advance(15000);
  await world.app.cycle();
  assert.equal(count(), start, 'same readings: nothing sent');
  locationOf(world).PowerProduced.value = 1500;
  world.clock.advance(15000);
  await world.app.cycle();
  assert.equal(count(), start + 1);
  world.clock.advance(HEARTBEAT_MS);
  t.mock.timers.tick(HEARTBEAT_MS);
  await world.app.cycle();
  assert.ok(count() > start + 5, 'every value sent again after the heartbeat');
  assert.ok(HEARTBEAT_MS <= 12 * 3600 * 1000);
  await world.app.stop();
});

test('a normal cycle writes nothing at info level or above', async () => {
  for (const system of ['pro_three_batteries', 'flex_battery']) {
    const world = await createWorld({ system });
    const before = world.logs.lines.filter((line) => line.level !== 'debug').length;
    for (let i = 0; i < 6; i += 1) {
      world.clock.advance(15000);
      await world.app.cycle();
    }
    await world.gladys.fake.widgetGet('energy_flow');
    world.clock.advance(60000);
    await world.gladys.fake.poll(world.device('installation:'));
    assert.equal(world.logs.lines.filter((line) => line.level !== 'debug').length, before);
    assert.ok(world.logs.at('debug').length > 0, 'the details are in debug');
    await world.app.stop();
  }
});

test('the start writes one info line about the installation found', async () => {
  const world = await createWorld({ system: 'pro_three_batteries' });
  assert.deepEqual(
    world.logs.lines.filter((line) => line.level !== 'debug').map((line) => line.text),
    [
      'Solarwatt installation at http://192.0.2.10: EnergyManager pro aaaaaaaa-bbbb-cccc-dddd-000000000004: 3 battery(ies)',
    ],
  );
  await world.app.stop();
});

test('lost and back: one warning, one info line, the status and the badges follow', async () => {
  const world = await createWorld({ system: 'pro_varta' });
  assert.equal(world.gladys.fake.connectionStatus.connected, true);
  world.manager.goDown('EHOSTUNREACH');
  for (let i = 0; i < 5; i += 1) {
    world.clock.advance(15000);
    await world.app.cycle();
  }
  assert.equal(world.logs.at('warn').length, 1, 'one warning, not one per cycle');
  assert.match(world.logs.at('warn')[0].text, /not read.*EHOSTUNREACH/);
  const lost = world.gladys.fake.connectionStatus;
  assert.equal(lost.connected, false);
  assert.match(lost.message.fr, /ne répond pas \(EHOSTUNREACH\)/);
  assert.ok(world.gladys.fake.transports.some((entry) => entry.transport === 'unreachable'));

  world.manager.comeBack();
  world.clock.advance(15000);
  await world.app.cycle();
  world.clock.advance(15000);
  await world.app.cycle();
  assert.deepEqual(
    world.logs
      .at('info')
      .slice(-1)
      .map((line) => line.text),
    ['Solarwatt Manager answers again'],
  );
  assert.equal(world.gladys.fake.connectionStatus.connected, true);
  assert.equal(world.gladys.fake.transports.at(-1).transport, 'local');
  await world.app.stop();
});

test('the inventory kept in /data publishes the devices even when the Manager is down', async () => {
  const store = createMemoryStore();
  const first = await createWorld({ system: 'flex_battery', store });
  const expected = first.gladys.fake.discoveredDevices.map((device) => device.external_id);
  await first.app.stop();

  const second = await createWorld({
    system: 'flex_battery',
    store,
    create: false,
    before: (manager) => manager.goDown(),
  });
  assert.deepEqual(
    second.gladys.fake.discoveredDevices.map((device) => device.external_id),
    expected,
  );
  assert.equal(second.gladys.fake.connectionStatus.connected, false);
  // The password never lands in /data.
  assert.ok(!JSON.stringify([...store.files]).includes(FLEX_PASSWORD));
  await second.app.stop();
});

test('a battery seen once is never removed; a battery added appears', async () => {
  const world = await createWorld({ system: 'flex_pv' });
  assert.equal(world.device('battery:'), undefined);
  world.manager.overview = fixture('flex_battery_overview.json');
  world.clock.advance(15000);
  await world.app.cycle();
  const battery = world.device('battery:');
  assert.equal(battery.external_id, 'ext:test-integration:battery:EMF-0000TEST01-battery');
  // The battery misses one answer: it stays.
  world.manager.overview = fixture('flex_pv_overview.json');
  world.clock.advance(15000);
  await world.app.cycle();
  await world.gladys.fake.scanRequest();
  assert.ok(world.device('battery:'));
  await world.app.stop();
});

test('not configured, or an invalid address: said in the configuration screen', async () => {
  const empty = await createWorld({ config: { host: '' }, create: false });
  assert.equal(empty.gladys.fake.connectionStatus.connected, false);
  assert.match(empty.gladys.fake.connectionStatus.message.en, /Enter the IP address/);
  assert.equal(empty.manager.requests.length, 0);
  await empty.app.stop();

  const invalid = await createWorld({ config: { host: 'ftp://192.0.2.10' }, create: false });
  assert.match(invalid.gladys.fake.connectionStatus.message.de, /ungültig/);
  await invalid.app.stop();
});

test('a Manager flex without password: the status asks for it', async () => {
  const world = await createWorld({ system: 'flex_pv', config: { password: '' }, create: false });
  assert.deepEqual(world.gladys.fake.discoveredDevices, []);
  const status = world.gladys.fake.connectionStatus;
  assert.equal(status.connected, false);
  assert.match(status.message.fr, /saisissez le mot de passe de son interface web locale/);
  assert.equal(world.manager.count(PATHS.login), 0);

  await world.gladys.fake.configUpdated({ host: '192.0.2.10', password: FLEX_PASSWORD });
  assert.equal(world.gladys.fake.connectionStatus.connected, true);
  assert.ok(world.device('installation:EMF-0000TEST01'));
  await world.app.stop();
});

test('a wrong password: said once, not tried again at every cycle', async () => {
  const world = await createWorld({
    system: 'flex_pv',
    config: { password: 'not-the-password' },
    create: false,
  });
  assert.match(world.gladys.fake.connectionStatus.message.en, /refused the password/);
  for (let i = 0; i < 8; i += 1) {
    world.clock.advance(15000);
    await world.app.cycle();
  }
  assert.equal(world.manager.count(PATHS.login), 1);
  assert.equal(world.logs.at('warn').length, 1);
  const everything = JSON.stringify([world.logs.lines, world.gladys.fake.requests]);
  assert.ok(!everything.includes('not-the-password'), 'the password is never written');
  await world.app.stop();
});

test('test_connection: what was found on success, a red message on failure', async () => {
  const world = await createWorld({ system: 'pro_three_batteries', create: false });
  const ack = await world.gladys.fake.action('test_connection');
  assert.equal(ack.success, true);
  assert.match(ack.data.fr ?? ack.data.message?.fr, /EnergyManager pro Solarwatt. Batteries : 3/);
  world.manager.goDown('ECONNREFUSED');
  const down = await world.gladys.fake.action('test_connection');
  assert.equal(down.success, false);
  assert.match(down.error.fr, /ne répond pas \(ECONNREFUSED\)/);
  assert.match(down.error.en, /does not answer/);
  assert.equal(world.logs.at('info').filter((l) => /Action/.test(l.text)).length, 2);
  await world.app.stop();
});

test('test_connection without address: a red message', async () => {
  const world = await createWorld({ config: { host: '' }, create: false });
  const ack = await world.gladys.fake.action('test_connection');
  assert.equal(ack.success, false);
  assert.match(ack.error.es, /Introduzca la dirección IP/);
  await world.app.stop();
});

test('a router at the address: "not like a Solarwatt Manager"', async () => {
  const world = await createWorld({
    system: 'pro_varta',
    create: false,
    config: { password: 'x' },
    before: (manager) => {
      manager.wizard = null;
    },
  });
  // No wizard (404) and a password: read as a Manager flex, whose login is
  // missing on a pro-only fake.
  const ack = await world.gladys.fake.action('test_connection');
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /not like a Solarwatt Manager/);
  await world.app.stop();
});

test('a new address: the new installation is read and published', async () => {
  const world = await createWorld({ system: 'pro_varta' });
  world.manager.wizard = fixture('pro_no_battery.json');
  await world.gladys.fake.configUpdated({ host: '192.0.2.20' });
  assert.ok(world.manager.requests.at(-1).url.startsWith('http://192.0.2.20/'));
  assert.ok(world.device('installation:aaaaaaaa-bbbb-cccc-dddd-000000000003'));
  await world.app.stop();
});

test('production of the day, counted from the lifetime counter', async () => {
  // 10:00 in Berlin, the night fixture: no production, the counter is the baseline.
  const world = await createWorld({ system: 'pro_myreserve' });
  assert.equal(world.state('installation:', 'production_today'), 0);
  locationOf(world).PowerProduced.value = 3000;
  locationOf(world).WorkProduced.value += 2500;
  world.clock.advance(60000);
  await world.app.cycle();
  assert.equal(world.state('installation:', 'production_today'), 2.5);
  await world.app.stop();
});

test('credentials typed in the address never reach the logs nor Gladys', async () => {
  const world = await createWorld({
    system: 'pro_varta',
    config: { host: 'http://admin:s3cr3t-pw@192.0.2.10' },
  });
  world.manager.goDown();
  world.clock.advance(15000);
  await world.app.cycle();
  await world.gladys.fake.action('test_connection');
  const everything = JSON.stringify([world.logs.lines, world.gladys.fake.requests]);
  assert.ok(!everything.includes('s3cr3t-pw'));
  assert.ok(
    world.manager.requests.every((request) => request.url.startsWith('http://192.0.2.10/')),
  );
  await world.app.stop();
});

test('a refused password is tried again at once when the configuration is saved', async () => {
  const world = await createWorld({
    system: 'flex_pv',
    config: { password: 'not-the-password' },
    create: false,
  });
  assert.equal(world.manager.count(PATHS.login), 1);
  // Fixed on the Manager itself, then "Save" with the same values.
  world.manager.password = 'not-the-password';
  await world.gladys.fake.configUpdated({ host: '192.0.2.10', password: 'not-the-password' });
  assert.equal(world.manager.count(PATHS.login), 2);
  assert.equal(world.gladys.fake.connectionStatus.connected, true);
  await world.app.stop();
});

test('a gateway info that fails is retried, never replaced by the address', async () => {
  const world = await createWorld({
    system: 'flex_battery',
    create: false,
    before: (manager) => {
      const original = manager.request;
      manager.request = async (url, options) =>
        url.endsWith('/gateway/info') && manager.gatewayBroken
          ? { status: 503, headers: { 'content-type': 'text/html' }, body: '<html>busy</html>' }
          : original(url, options);
      manager.gatewayBroken = true;
    },
  });
  assert.deepEqual(world.gladys.fake.discoveredDevices, []);
  world.manager.gatewayBroken = false;
  await world.gladys.fake.scanRequest();
  assert.ok(world.device('installation:EMF-0000TEST01'));
  await world.app.stop();
});

test('without devices and the Manager down, the widget does not wait at every request', async () => {
  const world = await createWorld({ system: 'pro_varta', create: false });
  world.manager.goDown();
  world.clock.advance(20000);
  const before = world.manager.requests.length;
  await world.gladys.fake.widgetGet('energy_flow');
  await world.gladys.fake.widgetGet('energy_flow');
  assert.equal(world.manager.requests.length, before + 1);
  await world.app.stop();
});
