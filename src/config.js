/**
 * Getting the merchant's configuration, without asking our server for it.
 *
 * The addon writes the configuration into the shop's own `<head>` through Shoptet's
 * template-include API, so the common case is reading a `<script type="application/json">`
 * that is already in the document: no request, no waiting, no layout shift. README.md
 * describes the payload.
 *
 * The complete configuration, including the published landing pages, must fit in the
 * 8192-character snippet. The admin API rejects saves that would exceed that limit.
 *
 * Shoptet stores the snippet once per project, so in a Multishop project every online
 * store gets the same one. `load` keeps only what belongs to the store it runs in, and
 * nothing after it has to know that other stores exist.
 */

import { parseInstant } from './countdown.js';

export const SNIPPET_ID = 'cfp-config';

/**
 * @typedef {object} StorefrontTheme
 * @property {string | null} [accentColor]
 */

/**
 * @typedef {object} PresaleCampaign
 * @property {string} productGuid
 * @property {string | null} [startsAt]
 * @property {string | null} [endsAt]
 * @property {string | null} [bannerText]
 * @property {string | null} [infoText]
 * @property {string | null} [discountCode]
 * @property {number | null} [discountPercent]
 * @property {boolean} [inStock]
 * @property {ReadonlyArray<string>} [salesChannels] stores it is limited to
 */

/**
 * @typedef {{ block: { type?: string } & Record<string, unknown> }} LandingEntry
 */

/**
 * @typedef {object} LandingConfig
 * @property {string} urlPath
 * @property {string | null} [title]
 * @property {string | null} [endsAt]
 * @property {ReadonlyArray<LandingEntry>} blocks
 * @property {ReadonlyArray<string>} [salesChannels] stores it is limited to
 */

/**
 * @typedef {object} PresaleConfig
 * @property {ReadonlyArray<PresaleCampaign>} products
 * @property {ReadonlyArray<LandingConfig>} landings
 * @property {StorefrontTheme} [theme]
 * @property {boolean} [partial]
 * @property {boolean} [disabled]
 */

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether an entry belongs to the store this page is in. Without a list it belongs to all
 * of them. An entry limited to certain stores stays hidden when the page does not say
 * which store it is, because the wrong shop is worse than none.
 *
 * @param {{ salesChannels?: unknown }} entry
 * @param {string} store the page's sales channel guid, or an empty string
 * @returns {boolean}
 */
function belongsTo({ salesChannels }, store) {
  if (salesChannels === undefined) return true;
  return Array.isArray(salesChannels) && store !== '' && salesChannels.includes(store);
}

/**
 * @param {unknown} entry
 * @returns {entry is PresaleCampaign}
 */
function isCampaign(entry) {
  return isRecord(entry) && typeof entry.productGuid === 'string' && entry.productGuid !== '';
}

/**
 * @param {unknown} entry
 * @returns {entry is LandingEntry}
 */
function isLandingEntry(entry) {
  return isRecord(entry) && isRecord(entry.block);
}

/**
 * A block's list items (USP cards, gallery pictures, questions), keeping only objects.
 * A block without an `items` field is returned as it is.
 *
 * @param {LandingEntry} entry
 * @returns {LandingEntry}
 */
function withValidItems(entry) {
  const { block } = entry;
  if (!('items' in block)) return entry;
  const items = Array.isArray(block.items) ? block.items.filter(isRecord) : [];
  return { ...entry, block: { ...block, items } };
}

/**
 * @param {unknown} value
 * @returns {LandingConfig | null}
 */
function asLanding(value) {
  if (!isRecord(value) || typeof value.urlPath !== 'string' || value.urlPath === '') {
    return null;
  }
  const blocks = Array.isArray(value.blocks)
    ? value.blocks.filter(isLandingEntry).map(withValidItems)
    : [];
  return { .../** @type {LandingConfig} */ (value), blocks };
}

/**
 * The published landing pages. The first has its own field because bundles released
 * before Multishop read only that one.
 *
 * @param {Record<string, unknown>} value
 * @returns {LandingConfig[]}
 */
function asLandings(value) {
  const more = Array.isArray(value.moreLandings) ? value.moreLandings : [];
  return [value.landing, ...more].map(asLanding).filter((landing) => landing !== null);
}

/**
 * The one place the payload's shape is checked. A malformed entry is dropped here, so a
 * single `null` campaign, block or block item costs only itself and the rest of the
 * code can rely on what it gets.
 *
 * @param {unknown} value
 * @param {string} store
 * @returns {PresaleConfig | null}
 */
function asConfig(value, store) {
  if (!isRecord(value) || !Array.isArray(value.products)) return null;
  return {
    .../** @type {PresaleConfig} */ (value),
    products: value.products.filter(isCampaign).filter((entry) => belongsTo(entry, store)),
    landings: asLandings(value).filter((entry) => belongsTo(entry, store)),
  };
}

/**
 * Read the configuration the addon put into this page.
 *
 * @param {string} [store] the page's sales channel guid
 * @returns {PresaleConfig | null}
 */
export function readInline(store = '') {
  const node = document.getElementById(SNIPPET_ID);
  if (!node || !node.textContent) return null;
  try {
    return asConfig(JSON.parse(node.textContent), store);
  } catch {
    return null;
  }
}

/**
 * Read the complete configuration from the document. Missing, partial and disabled
 * snippets fail closed without making a request to CustomerFlow.
 *
 * @param {string} [store] the page's sales channel guid
 * @returns {PresaleConfig | null}
 */
export function load(store = '') {
  const inline = readInline(store);
  return inline && !inline.partial && !inline.disabled ? inline : null;
}

/**
 * Campaigns that should be on screen right now.
 *
 * The snippet ships campaigns that have not started yet, because it may be sitting in a
 * page that was cached before one began. Deciding here is what lets a campaign start and
 * end at the right moment inside a page nobody reloaded.
 *
 * @param {PresaleConfig | null} config
 * @param {Date} [now]
 * @returns {ReadonlyArray<PresaleCampaign>}
 */
export function activeCampaigns(config, now = new Date()) {
  if (!config) return [];
  const at = now.getTime();
  return config.products.filter((campaign) => {
    const starts = parseInstant(campaign.startsAt);
    const ends = parseInstant(campaign.endsAt);
    if (starts !== null && starts > at) return false;
    if (ends !== null && ends <= at) return false;
    return true;
  });
}

/**
 * The landing pages whose pre-sale is not over. The server stops publishing a page once
 * it ends; this covers the snippet that is still cached in a page after that moment.
 *
 * @param {PresaleConfig | null} config
 * @param {Date} [now]
 * @returns {ReadonlyArray<LandingConfig>}
 */
export function activeLandings(config, now = new Date()) {
  if (!config) return [];
  return config.landings.filter((landing) => {
    const ends = parseInstant(landing.endsAt);
    return ends === null || ends > now.getTime();
  });
}
