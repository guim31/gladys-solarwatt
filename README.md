# Solarwatt for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that reads a **Solarwatt** installation — solar production, house, grid and
batteries — from the **Solarwatt Manager on the local network**: the Manager
flex (and rail) and the older EnergyManager pro. No cloud, no account.

> **Developed without the hardware: feedback welcome.** The code is tested
> against real answers of Solarwatt Managers published by community projects
> (four EnergyManager pro device lists, the Manager flex energy overview), not
> yet on a real installation. Please report what works and what does not in an
> issue.

Not affiliated with SOLARWATT GmbH. Solarwatt, Manager flex, EnergyManager,
MyReserve and Battery flex are trademarks of their owners.

## What it does

- **Installation device**: solar production, house consumption, grid import,
  grid export (every flow positive, one feature per direction). On an
  EnergyManager pro, also the production of the day and the lifetime counters
  of production, grid import, grid export and house consumption.
- **One device per battery** (MyReserve, Battery flex, or another battery
  behind an EnergyManager pro, Varta…): charge level, charging and discharging
  power, temperature when the battery gives one.
- **Energy tracking** (EnergyManager pro): the grid import counter is an energy
  index, from which Gladys computes the consumption and cost of the Energy
  screens.
- **Dashboard widget "Solarwatt"**: solar → house → grid → battery flows,
  today's production, 24-hour graph, self-consumption, self-sufficiency.
- **Scene triggers**: battery full, battery empty (configurable levels, with
  hysteresis).
- **Action**: test the connection, saying what was found.
- Feature names and texts in English, French, German or Spanish.

The full user documentation is in [`docs/`](docs/en.md) (English, French,
German, Spanish); Gladys shows it from the Configuration screen.

## Supported hardware

| Manager                                   | Local API                                                                | Password                           |
| ----------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------- |
| **Manager flex**, **Manager rail**        | `/rest/hems-configurator/energy-overview` (powers, battery charge level) | the one of its local web interface |
| **EnergyManager pro** (and early Manager) | `/rest/kiwigrid/wizard/devices` (Kiwigrid devices: powers and counters)  | none                               |

The generation is detected at the first connection. Not supported: the cloud
data of the Solarwatt portal (statistics, other devices), any control
(battery mode, reserve, smart plugs), Solarwatt Vision inverters on their own
(Modbus).

## Requirements

- Gladys **5.3.0** or later.
- The Manager on the same network as Gladys, with a fixed IP address (DHCP
  reservation).

## Installation

1. In Gladys, open **Integrations → Install from GitHub** and enter
   `https://github.com/guim31/gladys-solarwatt` (or install it from the store
   once it is listed).
2. In the **Configuration** tab, enter the IP address of the Manager (and, for
   a Manager flex, the password of its local web interface), and save. **Test
   the connection** says what was found.
3. In the **Discovery** tab, add the devices you want: only the devices added
   are refreshed.
4. Add the **Solarwatt** widget to a dashboard, and use the triggers in your
   scenes.

## How it works

- The Manager is read every 10 to 60 seconds (15 by default), one request at a
  time, like Home Assistant and ioBroker. Solarwatt sets no quota on this local
  API; an EnergyManager pro answers 200 to 400 KB each time.
- Manager flex: `POST /auth/login` (user `installer`, the password of the web
  interface) sets a session cookie, renewed every 15 minutes or when it
  expires; a refused password is tried again only every 5 minutes. The serial
  number comes from the public `/rest/hems-configurator/public/gateway/info`.
- External ids: the Kiwigrid GUID of the location and of each battery
  (EnergyManager pro), the serial number of the Manager flex.
- The integration refreshes the devices with its own timer; the poll of the
  Gladys core (once a minute) is only a fallback (GladysAssistant/Gladys#3198).
- Only the values that changed are sent to Gladys, plus every value again
  every 6 hours.
- The production of the day is counted from the lifetime counter of the
  EnergyManager pro, with a baseline taken while the panels are idle, kept in
  `/data`.
- The devices found are kept in `/data`, so they are published again after a
  restart even if the Manager is off. A device seen once is never removed.

## Limits

- Developed without the hardware (see above).
- Manager flex: its local API gives powers and the battery charge level only:
  no energy counters, so no production of the day nor energy tracking.
- No automatic discovery: the address is entered by hand.
- Self-consumption and self-sufficiency are in the widget only (no feature
  type for a ratio).
- One Manager (one IP address) per integration.

## Development

Node.js 22 or later, ESM, no build step. The only runtime dependency is
[`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js).

```bash
npm install
npm test                 # node --test, against the SDK's fake Gladys and a fake Manager
npm run lint             # ESLint
npm run format:check     # Prettier, as the CI runs it
npx github:GladysAssistant/integration-store --skip-image-check .   # store checks
```

Run it against a real Manager, outside Docker:

```bash
GLADYS_HOST_API_URL="http://localhost:1443" \
GLADYS_INTEGRATION_TOKEN="<token>" \
GLADYS_INTEGRATION_SELECTOR="solarwatt" \
SOLARWATT_DATA_DIR=./data \
LOG_LEVEL=debug \
npm start
```

Project layout:

```
index.js                SDK wiring
src/app.js              handlers, refresh cycle, reachability, widget, action
src/solarwatt/          local API client (session), parsers, service (inventory + readings)
src/devices/            installation and battery: devices and states
src/dayEnergy.js        production of the day, from the lifetime counter
src/triggers.js         scene triggers
src/widgets.js          the "Solarwatt" widget
src/i18n.js             every user-visible text, in en / fr / de / es
test/                   node --test; test/fixtures/solarwatt holds real answers
```

`test/gladys-rules.test.js` checks every device built from the fixtures
against the couples, units and polling values the Gladys core accepts.

## Releasing

Releases are made from GitHub: describe the change under `## [Unreleased]` in
[`CHANGELOG.md`](CHANGELOG.md), then **Actions → Release → Run workflow**
(`patch`, `minor` or `major`). The workflow bumps the version in `package.json`
and in the manifest (`version` and `docker_image`), builds the multi-arch image
to `ghcr.io/guim31/gladys-solarwatt`, tags and publishes the GitHub Release.

> A hand-pushed `vX.Y.Z` tag triggers the same build, but does not touch
> `package.json`, the manifest or the changelog: bump `version` in
> `package.json` and in `gladys-assistant-integration.json` (with the
> `docker_image` tag) and commit it before tagging.

## Credits

- [**solarwatt-energymanager-py**](https://github.com/Mas2112/solarwatt-energymanager-py)
  by Masaru Shimizu (MIT): the reading of the EnergyManager pro device list,
  and its recorded answers, anonymized and trimmed, used as test fixtures
  (`test/fixtures/solarwatt/pro_*.json`).
- [**solarwatt-manager-homeassistant**](https://github.com/thokaro/solarwatt-manager-homeassistant)
  by thokaro (Apache 2.0): the local API of the Manager flex (login, energy
  overview, gateway info) and the published answers used for the Manager flex
  fixtures.
- [**solarwatt-energymanager-homeassistant**](https://github.com/Mas2112/solarwatt-energymanager-homeassistant)
  by Masaru Shimizu, the ioBroker adapter
  [**energymanager**](https://github.com/iobroker-community-adapters/ioBroker.energymanager)
  (MIT) and [**homebridge-kiwigrid**](https://github.com/awaescher/homebridge-kiwigrid)
  by Andreas Wäscher (Apache 2.0): the Kiwigrid tags and the reading pace.
- Cover: the Solarwatt logo from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:SOLARWATT_Marke_deutsch.jpg)
  (the logo of the brand, for identification only).

## License

[Apache-2.0](LICENSE)
