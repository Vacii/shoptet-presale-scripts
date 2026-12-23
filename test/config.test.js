import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { activeCampaigns, activeLandings, load, readInline, SNIPPET_ID } from '../src/config.js';

/** @param {unknown} payload */
function putSnippet(payload) {
  const node = document.createElement('script');
  node.type = 'application/json';
  node.id = SNIPPET_ID;
  node.textContent = JSON.stringify(payload);
  document.head.appendChild(node);
}

beforeEach(() => {
  document.head.innerHTML = '';
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('reading the configuration out of the page', () => {
  it('reads campaign and landing data from the inline snippet without a request', () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    putSnippet({
      v: 3,
      eshopId: 1,
      products: [{ productGuid: 'a' }],
      landing: {
        urlPath: '/predprodej',
        title: 'Předprodej',
        blocks: [{ block: { type: 'sale', text: '</script>100 Kč' } }],
      },
      theme: { accentColor: '#123456' },
    });

    const config = load();

    expect(config?.products).toHaveLength(1);
    expect(config?.theme?.accentColor).toBe('#123456');
    expect(activeLandings(config)[0]?.urlPath).toBe('/predprodej');
    expect(activeLandings(config)[0]?.blocks[0]?.block).toEqual({
      type: 'sale',
      text: '</script>100 Kč',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', null],
    ['partial', { eshopId: 1, products: [{ productGuid: 'a' }], partial: true }],
    ['disabled', { eshopId: 1, products: [], disabled: true }],
  ])('fails closed for a %s config without making a request', (_name, payload) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    if (payload) putSnippet(payload);

    expect(load()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('drops a malformed entry and keeps everything else', () => {
    // One `null` used to throw inside the handler, which then rendered no campaign and
    // no landing block at all.
    putSnippet({
      products: [null, { productGuid: 'a' }, { productGuid: 7 }, 'b'],
      landing: {
        urlPath: '/predprodej',
        blocks: [null, { block: null }, { block: { type: 'sale', text: 'x' } }, 'faq'],
      },
    });

    const config = load();

    expect(config?.products.map((campaign) => campaign.productGuid)).toEqual(['a']);
    expect(config?.landings[0]?.blocks).toEqual([{ block: { type: 'sale', text: 'x' } }]);
  });

  it('drops a malformed item inside a block and keeps the block', () => {
    // A `null` card, picture or question used to throw while rendering and took the
    // whole landing page down with it.
    putSnippet({
      products: [],
      landing: {
        urlPath: '/predprodej',
        blocks: [
          { block: { type: 'usps', items: [null, { title: 'Rychle' }] } },
          { block: { type: 'ugc', items: ['x', { kind: 'image', url: 'https://a/b.jpg' }] } },
          { block: { type: 'faq', items: [{ question: 'Kdy?', answer: 'Brzy' }, 3] } },
          { block: { type: 'usps', items: 'none' } },
        ],
      },
    });

    const items = load()?.landings[0]?.blocks.map((entry) => entry.block.items);

    expect(items).toEqual([
      [{ title: 'Rychle' }],
      [{ kind: 'image', url: 'https://a/b.jpg' }],
      [{ question: 'Kdy?', answer: 'Brzy' }],
      [],
    ]);
  });

  it('leaves a block without items as it is', () => {
    putSnippet({
      products: [],
      landing: { urlPath: '/predprodej', blocks: [{ block: { type: 'sale', text: 'x' } }] },
    });

    expect(load()?.landings[0]?.blocks[0]?.block).toEqual({ type: 'sale', text: 'x' });
  });

  it('treats landing blocks that are not a list as none', () => {
    putSnippet({ products: [], landing: { urlPath: '/predprodej', blocks: { type: 'sale' } } });

    expect(load()?.landings[0]?.blocks).toEqual([]);
  });

  it('survives a snippet that is not valid JSON', () => {
    const node = document.createElement('script');
    node.type = 'application/json';
    node.id = SNIPPET_ID;
    node.textContent = '{ not json';
    document.head.appendChild(node);

    expect(readInline()).toBeNull();
  });
});

describe('a project with several online stores', () => {
  const landing = (/** @type {string} */ title, /** @type {object} */ extra) => ({
    urlPath: '/predprodej',
    title,
    blocks: [],
    ...extra,
  });

  beforeEach(() => {
    putSnippet({
      products: [
        { productGuid: 'everywhere' },
        { productGuid: 'cz', salesChannels: ['guid-cz'] },
        { productGuid: 'sk', salesChannels: ['guid-sk', 'guid-hu'] },
        { productGuid: 'broken', salesChannels: 'guid-cz' },
      ],
      landing: landing('Česká', { salesChannels: ['guid-cz'] }),
      moreLandings: [landing('Slovenská', { salesChannels: ['guid-sk'] }), null],
    });
  });

  it.each([
    ['guid-cz', ['everywhere', 'cz'], ['Česká']],
    ['guid-sk', ['everywhere', 'sk'], ['Slovenská']],
    ['guid-hu', ['everywhere', 'sk'], []],
    ['guid-new', ['everywhere'], []],
  ])('keeps only what belongs to %s', (store, products, landings) => {
    const config = load(store);

    expect(config?.products.map((campaign) => campaign.productGuid)).toEqual(products);
    expect(config?.landings.map((page) => page.title)).toEqual(landings);
  });

  it('hides everything limited to a store when the page does not say which one it is', () => {
    const config = load('');

    expect(config?.products.map((campaign) => campaign.productGuid)).toEqual(['everywhere']);
    expect(config?.landings).toEqual([]);
  });
});

describe('which campaigns belong on screen', () => {
  const now = new Date('2026-06-15T12:00:00Z');
  /** @param {Record<string, unknown>} [extra] */
  const campaign = (extra) => ({ productGuid: 'a', ...extra });

  it('shows one with no dates at all', () => {
    expect(activeCampaigns({ products: [campaign({})], landings: [] }, now)).toHaveLength(1);
  });

  it('holds back one that has not started', () => {
    const scheduled = campaign({ startsAt: '2026-07-01T00:00:00Z' });
    expect(activeCampaigns({ products: [scheduled], landings: [] }, now)).toHaveLength(0);

    const later = new Date('2026-07-02T00:00:00Z');
    expect(activeCampaigns({ products: [scheduled], landings: [] }, later)).toHaveLength(1);
  });

  it('drops one that has ended, in a page nobody reloaded', () => {
    const ending = campaign({ endsAt: '2026-06-15T12:00:01Z' });
    expect(activeCampaigns({ products: [ending], landings: [] }, now)).toHaveLength(1);

    const after = new Date('2026-06-15T12:00:02Z');
    expect(activeCampaigns({ products: [ending], landings: [] }, after)).toHaveLength(0);
  });

  it('ignores an unparseable date rather than hiding the campaign', () => {
    expect(
      activeCampaigns({ products: [campaign({ endsAt: 'soon' })], landings: [] }, now),
    ).toHaveLength(1);
  });
});

describe('the landing page', () => {
  const now = new Date('2026-06-15T12:00:00Z');
  /** @param {Record<string, unknown>} [extra] */
  const config = (extra) => ({
    products: [],
    landings: [{ urlPath: '/predprodej', blocks: [], ...extra }],
  });

  it('is shown while its pre-sale runs, or when it has no end', () => {
    expect(activeLandings(config({ endsAt: '2026-06-16T00:00:00Z' }), now)).toHaveLength(1);
    expect(activeLandings(config({ endsAt: null }), now)).toHaveLength(1);
  });

  it('is gone once its pre-sale has ended, in a page nobody reloaded', () => {
    expect(activeLandings(config({ endsAt: '2026-06-15T11:59:59Z' }), now)).toEqual([]);
  });

  it('is absent when the shop has no landing page', () => {
    expect(activeLandings({ products: [], landings: [] })).toEqual([]);
    expect(activeLandings(null)).toEqual([]);
  });
});
