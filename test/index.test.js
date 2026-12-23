import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  activeCampaigns: vi.fn(() => []),
  load: vi.fn(
    /** @type {() => import('../src/config.js').PresaleConfig} */ (
      () => ({
        products: [],
        landings: [],
      })
    ),
  ),
  activeLandings: vi.fn(
    /** @type {(value: import('../src/config.js').PresaleConfig | null) => ReadonlyArray<import('../src/config.js').LandingConfig>} */ (
      (value) => value?.landings ?? []
    ),
  ),
  applyCatalogue: vi.fn(),
  translator: vi.fn(() => vi.fn()),
  applyLanding: vi.fn(),
  currentProductGuid: vi.fn(() => 'product-1'),
  onContentReady: vi.fn((handler) => handler()),
  pageType: vi.fn(),
  salesChannelGuid: vi.fn(() => 'guid-cz'),
  applyProductPage: vi.fn(),
  currentPath: vi.fn(() => '/'),
}));

vi.mock('../src/config.js', () => ({
  activeCampaigns: mocks.activeCampaigns,
  activeLandings: mocks.activeLandings,
  load: mocks.load,
}));
vi.mock('../src/catalogue.js', () => ({ applyCatalogue: mocks.applyCatalogue }));
vi.mock('../src/i18n.js', () => ({ translator: mocks.translator }));
vi.mock('../src/landing.js', () => ({ applyLanding: mocks.applyLanding }));
vi.mock('../src/product-page.js', () => ({ applyProductPage: mocks.applyProductPage }));
vi.mock('../src/shoptet.js', () => ({
  currentProductGuid: mocks.currentProductGuid,
  onContentReady: mocks.onContentReady,
  pageType: mocks.pageType,
  salesChannelGuid: mocks.salesChannelGuid,
}));
vi.mock('../src/url.js', () => ({ currentPath: mocks.currentPath }));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.load.mockReturnValue({ products: [], landings: [] });
  mocks.activeLandings.mockReturnValue([]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the storefront entry point', () => {
  it.each(['productDetail', 'category', 'homepage', 'search', 'article', ''])(
    'does not fetch configuration on %s pages',
    async (type) => {
      mocks.pageType.mockReturnValue(type);
      const fetchMock = vi.spyOn(globalThis, 'fetch');

      await import('../src/index.js');

      expect(mocks.load).toHaveBeenCalledExactlyOnceWith('guid-cz');
      expect(mocks.applyLanding).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('offers every landing page of the store to the article', async () => {
    const landing = { urlPath: '/predprodej', blocks: [{ block: { type: 'sale' } }] };
    const second = { urlPath: '/vanoce', blocks: [{ block: { type: 'sale' } }] };
    const config = { products: [], landings: [landing, second], theme: { accentColor: '#123456' } };
    mocks.pageType.mockReturnValue('article');
    mocks.currentPath.mockReturnValue('/predprodej');
    mocks.load.mockReturnValue(config);
    mocks.activeLandings.mockImplementation((value) => value?.landings ?? []);
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    await import('../src/index.js');

    expect(mocks.activeLandings).toHaveBeenCalledWith(config);
    expect(mocks.applyLanding.mock.calls.map(([page]) => page)).toEqual([landing, second]);
    expect(mocks.applyLanding).toHaveBeenCalledWith(
      landing,
      expect.any(Function),
      '/predprodej',
      config.theme,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
