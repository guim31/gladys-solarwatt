// -----------------------------------------------------------------------------
// The "Solarwatt" dashboard widget: the power flows of the site (solar →
// house → grid → battery), today's production, and a status list.
//
// A widget never costs a request to the Manager: the content is built from
// the snapshot of the last cycle. Tiles and chart are bound to the published
// features when the devices exist in Gladys (the core then animates them live
// from the states); otherwise the tiles carry the cached values.
//
// Budget of the core: 8 components at most. This content uses at most
// 6 tiles + 1 chart + 1 status = 8.
// -----------------------------------------------------------------------------

import { WIDGET_CHART_INTERVALS, WIDGET_CHART_TYPES } from '@gladysassistant/integration-sdk';
import { WIDGET_MESSAGES, WIDGET_TEXT, formatNumber, localize, pick } from './i18n.js';
import { INSTALLATION_FEATURES, installationIds } from './devices/installation.js';
import { BATTERY_FEATURES, batteryIds } from './devices/battery.js';

export const WIDGET_KEY = 'energy_flow';
// The optional blocks, as the widget setting `blocks` lists them (empty: all).
export const WIDGET_BLOCKS = ['chart', 'status'];

/** The blocks to show, from the widget settings. */
export function blocksFrom(settings) {
  const chosen = Array.isArray(settings?.blocks)
    ? settings.blocks.filter((block) => WIDGET_BLOCKS.includes(block))
    : [];
  return new Set(chosen.length > 0 ? chosen : WIDGET_BLOCKS);
}
export const WIDGET_TTL_SECONDS = 60;

/** A sentence instead of data (not configured, nothing read yet). */
export function messageContent(message) {
  return {
    ttl_seconds: WIDGET_TTL_SECONDS,
    components: [{ type: 'text', variant: 'body', text: message }],
  };
}

export const notConfiguredContent = () => messageContent(WIDGET_MESSAGES.notConfigured);
export const noDataContent = () => messageContent(WIDGET_MESSAGES.noData);

/** kWh as a short text: one decimal under 1000 kWh, none above (tiles are narrow). */
function energyText(kwhValue, language) {
  return formatNumber(kwhValue, kwhValue >= 1000 ? 0 : 1, language);
}

function percentText(value, language) {
  return language === 'en' ? `${Math.round(value)}%` : `${Math.round(value)} %`;
}

function clockText(ms, timeZone) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(ms));
}

const clampPercent = (value) => Math.min(Math.max(value, 0), 100);

/**
 * Self-consumption (share of the solar production used on site) and
 * self-sufficiency (share of the house consumption not taken from the grid),
 * right now; null when the flows do not tell.
 */
export function ratios(site) {
  const selfConsumption =
    site.pv > 0 && site.gridExport !== null
      ? clampPercent(((site.pv - site.gridExport) / site.pv) * 100)
      : null;
  const autonomy =
    site.house > 0 && site.gridImport !== null
      ? clampPercent(((site.house - site.gridImport) / site.house) * 100)
      : null;
  return { selfConsumption, autonomy };
}

/**
 * A tile bound to a feature when Gladys has it, the cached value otherwise.
 * @param {Set<string>} created the feature external ids Gladys knows
 */
function tile(created, { label, icon, externalId, value, unit }) {
  if (externalId && created.has(externalId)) {
    return { type: 'value', label, icon, device_feature: externalId };
  }
  if (value === null || value === undefined) {
    return null;
  }
  return { type: 'value', label, icon, value, unit };
}

/**
 * @param {object} input
 * @param {object} input.gladys only for the external ids
 * @param {object} input.inventory
 * @param {object} input.snapshot
 * @param {number|null} input.today Wh produced today
 * @param {Set<string>} input.created feature external ids of the devices Gladys has
 * @param {string} [input.timeZone]
 * @param {Set<string>} [input.blocks] the optional blocks to show (blocksFrom)
 * @returns {object} the widget content
 */
export function buildFlowContent({
  gladys,
  inventory,
  snapshot,
  today,
  created,
  timeZone,
  blocks = new Set(WIDGET_BLOCKS),
}) {
  const ids = installationIds(gladys, inventory);
  const { site } = snapshot;
  const { hasGrid, hasLoad, hasCounters } = inventory.system;
  const F = INSTALLATION_FEATURES;
  const watts = (value) => (value === null ? null : Math.round(value));

  const tiles = [
    tile(created, {
      label: WIDGET_TEXT.solar,
      icon: 'sun',
      externalId: ids.feature(F.pvPower),
      value: watts(site.pv),
      unit: 'W',
    }),
  ];
  if (hasLoad) {
    tiles.push(
      tile(created, {
        label: WIDGET_TEXT.house,
        icon: 'home',
        externalId: ids.feature(F.housePower),
        value: watts(site.house),
        unit: 'W',
      }),
    );
  }
  if (hasGrid) {
    tiles.push(
      tile(created, {
        label: WIDGET_TEXT.fromGrid,
        icon: 'download',
        externalId: ids.feature(F.gridImport),
        value: watts(site.gridImport),
        unit: 'W',
      }),
      tile(created, {
        label: WIDGET_TEXT.toGrid,
        icon: 'upload',
        externalId: ids.feature(F.gridExport),
        value: watts(site.gridExport),
        unit: 'W',
      }),
    );
  }
  const readings = inventory.batteries
    .map((battery) => snapshot.batteries[battery.platformId])
    .filter((reading) => reading && reading.soc !== null);
  if (inventory.batteries.length > 0) {
    // One battery: its level, live. Several: their mean, from the snapshot.
    const single = inventory.batteries.length === 1;
    const mean =
      readings.length > 0
        ? readings.reduce((sum, reading) => sum + reading.soc, 0) / readings.length
        : null;
    tiles.push(
      tile(created, {
        label: WIDGET_TEXT.battery,
        icon: 'battery',
        externalId: single
          ? batteryIds(gladys, inventory.batteries[0]).feature(BATTERY_FEATURES.level)
          : null,
        value: mean === null ? null : Math.round(mean),
        unit: '%',
      }),
    );
  }
  if (hasCounters) {
    tiles.push(
      tile(created, {
        label: WIDGET_TEXT.today,
        icon: 'sunrise',
        externalId: ids.feature(F.productionToday),
        value: today === null ? null : localize((lang) => energyText(today / 1000, lang)),
        unit: 'kWh',
      }),
    );
  }

  const components = tiles.filter(Boolean);

  // The chart needs the history Gladys keeps: only for created features.
  const charted = [ids.feature(F.pvPower), ...(hasLoad ? [ids.feature(F.housePower)] : [])].filter(
    (externalId) => created.has(externalId),
  );
  if (blocks.has('chart') && charted.length > 0) {
    components.push({
      type: 'chart',
      title: WIDGET_TEXT.chartTitle,
      device_features: charted,
      interval: WIDGET_CHART_INTERVALS.LAST_DAY,
      chart_type: WIDGET_CHART_TYPES.LINE,
    });
  }

  if (blocks.has('status')) {
    components.push({
      type: 'status',
      items: statusItems({ inventory, snapshot, readings, timeZone }),
    });
  }
  return { ttl_seconds: WIDGET_TTL_SECONDS, components };
}

function statusItems({ inventory, snapshot, readings, timeZone }) {
  const { site } = snapshot;
  const items = [];
  const { selfConsumption, autonomy } = ratios(site);
  if (selfConsumption !== null) {
    items.push({
      label: WIDGET_TEXT.selfConsumption,
      value: localize((lang) => percentText(selfConsumption, lang)),
      icon: 'refresh-cw',
    });
  }
  if (autonomy !== null) {
    items.push({
      label: WIDGET_TEXT.autonomy,
      value: localize((lang) => percentText(autonomy, lang)),
      icon: 'shield',
    });
  }
  if (inventory.batteries.length > 0 && readings.length > 0) {
    // Positive: discharging. Rounded: an idle battery shows a few watts.
    const flow = Math.round(
      readings.reduce((sum, reading) => sum + (reading.discharge ?? 0) - (reading.charge ?? 0), 0),
    );
    const direction =
      flow > 0
        ? WIDGET_TEXT.discharging
        : flow < 0
          ? WIDGET_TEXT.charging
          : WIDGET_TEXT.batteryIdle;
    items.push({
      label: WIDGET_TEXT.battery,
      value: localize((lang) =>
        flow === 0 ? pick(direction, lang) : `${pick(direction, lang)} ${Math.abs(flow)} W`,
      ),
      icon: 'battery-charging',
    });
  }
  if (site.productionTotal) {
    items.push({
      label: WIDGET_TEXT.total,
      value: localize((lang) => `${energyText(site.productionTotal / 1000, lang)} kWh`),
      icon: 'award',
    });
  }
  items.push({
    label: WIDGET_TEXT.updated,
    value: clockText(snapshot.fetchedAt, timeZone),
    icon: 'clock',
  });
  return items;
}
