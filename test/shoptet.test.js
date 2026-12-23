import { afterEach, describe, expect, it, vi } from 'vitest';

import { pageType, salesChannelGuid } from '../src/shoptet.js';

/** @param {unknown} value */
const dataLayer = (value) => vi.stubGlobal('getShoptetDataLayer', () => value);

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.className = '';
});

describe('the page type', () => {
  it('comes from the data layer', () => {
    dataLayer('category');

    expect(pageType()).toBe('category');
  });

  it('is search on the results page, which the data layer calls an article', () => {
    dataLayer('article');
    document.body.className = 'in-vyhledavani type-search';

    expect(pageType()).toBe('search');
  });

  it('is empty when the data layer has none', () => {
    dataLayer(undefined);

    expect(pageType()).toBe('');
  });
});

describe('the sales channel', () => {
  it('comes from the data layer', () => {
    vi.stubGlobal('getShoptetDataLayer', (/** @type {string} */ key) =>
      key === 'salesChannelGuid' ? 'guid-cz' : undefined,
    );

    expect(salesChannelGuid()).toBe('guid-cz');
  });

  it('is empty when the data layer has none', () => {
    dataLayer(undefined);

    expect(salesChannelGuid()).toBe('');
  });
});
