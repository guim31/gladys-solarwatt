# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-16

### Added

- Solarwatt installations in Gladys, read on the local network from the
  Solarwatt Manager: the Manager flex (and rail) through its energy overview,
  with the password of its local web interface, and the EnergyManager pro
  through its device list, without password. No cloud, no account.
- An installation device: solar production, house consumption, grid import
  and export; on an EnergyManager pro, the production of the day and the
  lifetime counters of production, grid import, grid export and house
  consumption.
- One device per battery (MyReserve, Battery flex, or another battery behind
  an EnergyManager pro): charge level, charging and discharging power,
  temperature when the battery gives one.
- Energy tracking: on an EnergyManager pro, the grid import counter feeds the
  consumption and cost of the Gladys Energy screens.
- A "Solarwatt" dashboard widget: solar, house, grid and battery flows,
  today's production, 24-hour graph, self-consumption and self-sufficiency.
- Scene triggers "battery full" and "battery empty", at configurable levels,
  with a 5-point hysteresis.
- A "Test the connection" action, which says what was found (in red when the
  Manager does not answer or refuses the password).
- Feature names and texts in English, French, German and Spanish; developed
  without the hardware, feedback welcome.

[Unreleased]: https://github.com/guim31/gladys-solarwatt/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-solarwatt/releases/tag/v1.0.0
